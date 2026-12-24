// 需求文档的门禁：通过 pnpm nx run aiao-vscode:requirements-check 运行。
//
// 故事的 frontmatter、编号、AC 与派生视图由 check-stories.mjs 核对；本文件守两条链接规则：
//   1. 相对链接（行内链接与引用式定义，代码里的不算）的目标必须存在（文件或目录；锚点不核对）；
//   2. 需求文档（含模板、frontmatter、代码块）里出现的每一处平台仓库链接（github.com 或 raw.githubusercontent.com 上的
//      aiao-io/rxdb，以及 0.0.30 起平台迁去的 aiao-io/aiao）都会被检查，不论写法、也不论 GitHub 是否把它渲染成链接：
//      文件引用必须钉该仓库登记名单（PINNED_RXDB_COMMITS / PINNED_AIAO_COMMITS）里的 40 位提交 SHA，
//      放行页面之外的写法一律报错（fail closed）。
//
// 规则 2 不模拟 GitHub 渲染（解析器和真实渲染在边角上对不上，每一处都是漏判），而是在原文上做严格的超集扫描：
//   - 逐行预处理一份副本：解码 HTML 字符实体（命名与数字），把 `\` 换成 `/`，把 `%XX` 中属于 ASCII 字母、数字、
//     `-._~` 的解码回原字符；只在副本上扫描，报错显示原文片段；
//   - 不区分大小写，按位置逐个找出每一处「主机 + /aiao-io/<rxdb|aiao>」：主机是 github.com、www.github.com 或
//     raw.githubusercontent.com，前面不能是字母、数字、`.`、`-`（排除 notgithub.com），主机、owner、repo 之间可以有
//     多个斜杠（GitHub 照样打开），仓库名后面不能紧跟仓库名字符（排除 rxdb-test、rxdb.git、aiao-vscode）；有没有协议都算；
//   - 从仓库名之后读路径段：连续的 / 折叠成一个（GitHub 照样打开），每段一直读到边界字符（/、空白、?、#、
//     < > " ' ` ( ) [ ] { } |）为止，段里可以有非 ASCII 字符，判定前对每段做百分号解码。判定：没有段（仓库根）放行；
//     任何一段是 `.` / `..` 都报错（点段伪装）；查完点段后，最后一段末尾的 `.,;:!?*_~`（句末标点、强调符号）不算；blob / tree / raw / blame 与
//     raw.githubusercontent.com 是文件引用，ref 必须是该仓库登记过的 SHA（模板文件里允许 `<…>` / `XXX` 占位）；
//     pull/<N>（子页只允许 files、commits、checks）、issues/<N>、commit/<40 位十六进制>、actions/runs/<N> 放行；
//     其余一律报「无法识别」。`pull/275，已合并` 的第 2 段是「275，已合并」，报无法识别并提示在 URL 后面加空格——
//     GitHub 也会把这些字并进链接，渲染出的本来就是坏链接。
// `*.template.md` 是模板：相对链接里带占位符（`<…>`、`XXX`、`*`、`...`）的跳过可达性检查，其余相对链接按模板复制到的
// 目录解析（TEMPLATE_DESTINATIONS），照模板新建的文件落地后才不是死链。
import { decodeHTML } from 'entities';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkStories } from './check-stories.mjs';

/** 需求根目录（相对仓库根）：应用需求与仓库级的调研 / review 模板。 */
export const REQUIREMENT_ROOTS = ['apps/aiao-vscode/requirements', 'requirements'];

/**
 * 登记过的 aiao-io/rxdb 固定提交：拆分源（0.0.29 发布提交）与需求模板的来源（rxdb main）。
 * 新链接要钉别的提交时，先核对那个提交里的目标内容，再登记到这里。
 */
export const PINNED_RXDB_COMMITS = [
  '3e75ddd35af44a056dc4794555642fde17c15e35',
  'bc30421ef23bed54ea596377141a8b91e7f42eb6'
];

/**
 * 登记过的 aiao-io/aiao 固定提交：0.0.31 发布提交（tag v0.0.31，与 package.json 里的 `@aiao/*` 版本一致）。
 * 两个仓库的提交互不通用：拿 rxdb 的 SHA 钉 aiao 的链接同样报「不在登记名单里」。
 */
export const PINNED_AIAO_COMMITS = ['595bb8c7383fca991c764b31726fa9299261c511'];

/** 受检查的平台仓库（aiao-io 下）与各自的登记名单。 */
const PINNED_BY_REPO = { rxdb: PINNED_RXDB_COMMITS, aiao: PINNED_AIAO_COMMITS };
const LIST_NAME = { rxdb: 'PINNED_RXDB_COMMITS', aiao: 'PINNED_AIAO_COMMITS' };
const REPOS = Object.keys(PINNED_BY_REPO);

/** 模板复制到的目录（相对模板所在目录），说明里用的写法，以及按哪个子目录解析相对链接。 */
const TEMPLATE_DESTINATIONS = {
  'story.template.md': { label: 'stories/<domain>/', subdirectory: '_domain_' },
  'review.template.md': { label: 'reviews/<projectKey>/', subdirectory: '_projectKey_' }
};

const PINNED = /^[0-9a-f]{40}$/i;
const PLACEHOLDER = /<[^>]*>|XXX|\*|^\.\.\.$/;
/** pull/<N> 后面允许的 GitHub 子页。 */
const PULL_SUBPAGES = ['files', 'commits', 'checks'];
/** 文件引用的路由（github.com）：第 2 段是 ref。 */
const FILE_ROUTES = ['blob', 'tree', 'raw', 'blame'];
const OWNER = 'aiao-io';
/** 最后一段末尾不算的句末标点与 markdown 强调符号。 */
const TRAILING = /[.,;:!?*_~]+$/;
const HOSTS = ['github.com', 'raw.githubusercontent.com'];
/** 路径段的边界字符：/、空白、?、#，以及 ASCII 定界符。 */
const BOUNDARY = /[\s/?#<>"'`()[\]{}|]/;
const REPO_NAME_CHAR = /[a-z0-9._-]/;
const HOST_BOUNDARY = /[a-z0-9.-]/;
const ENTITY = /&(?:#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[A-Za-z][A-Za-z0-9]*;?)/y;
const PERCENT = /%([0-9A-Fa-f]{2})/y;
const UNRESERVED = /^[A-Za-z0-9._~-]$/;
const fixPin = repo => `改成 blob/<登记的 40 位 SHA>/…（新提交先核对内容，再登记到 ${LIST_NAME[repo]}）`;
const FIX_SPACE = 'URL 后面紧跟了非 ASCII 文字（GitHub 会把它们并进链接，渲染出的是坏链接），在 URL 后面加空格；';
const FIX_PAGE =
  '改成钉 SHA 的文件引用，或仓库根、pull/<N>[/files|commits|checks]、issues/<N>、commit/<40 位 SHA>、actions/runs/<N>';

/**
 * 逐行预处理：解码 HTML 实体、`\` → `/`、解码 `%XX` 中的 ASCII 字母数字与 `-._~`。
 * @param {string} line 原文的一行
 * @returns {{ text: string, from: number[], to: number[] }} 副本，以及副本每个字符对应的原文区间
 */
export function decodeLine(line) {
  let text = '';
  const from = [];
  const to = [];
  for (let index = 0; index < line.length;) {
    ENTITY.lastIndex = index;
    const entity = line[index] === '&' ? ENTITY.exec(line) : null;
    const decoded = entity ? decodeHTML(entity[0]) : line[index];
    const length = entity && decoded !== entity[0] ? entity[0].length : 1;
    const chars = length === 1 ? line[index] : decoded;
    for (let char = 0; char < chars.length; char += 1) {
      text += chars[char] === '\\' ? '/' : chars[char];
      from.push(index);
      to.push(index + length);
    }
    index += length;
  }
  let percent = '';
  const percentFrom = [];
  const percentTo = [];
  for (let index = 0; index < text.length;) {
    PERCENT.lastIndex = index;
    const match = text[index] === '%' ? PERCENT.exec(text) : null;
    const char = match ? String.fromCharCode(parseInt(match[1], 16)) : '';
    if (match && UNRESERVED.test(char)) {
      percent += char;
      percentFrom.push(from[index]);
      percentTo.push(to[index + 2]);
      index += 3;
    } else {
      percent += text[index];
      percentFrom.push(from[index]);
      percentTo.push(to[index]);
      index += 1;
    }
  }
  return { text: percent, from: percentFrom, to: percentTo };
}

/** 只把 ASCII 大写字母转小写，长度不变，下标和副本一一对应。 */
const asciiLower = text => text.replace(/[A-Z]/g, char => char.toLowerCase());

/**
 * 一行副本里每一处平台仓库的主机 + 仓库名。
 * @returns {{ start: number, host: string, repo: string, end: number }[]} start 含协议，end 是 /aiao-io/<repo> 之后的下标
 */
function repoOccurrences(lower) {
  const found = [];
  // 按 owner 逐个定位，再往前认斜杠与主机、往后认斜杠与仓库名：主机用相等比较，不拿主机名做子串查找
  for (let at = lower.indexOf(OWNER); at !== -1; at = lower.indexOf(OWNER, at + 1)) {
    let slashes = at;
    while (slashes > 0 && lower[slashes - 1] === '/') slashes -= 1;
    if (slashes === at) continue;
    const host = HOSTS.find(
      candidate => slashes >= candidate.length && lower.slice(slashes - candidate.length, slashes) === candidate
    );
    if (!host) continue;
    let hostStart = slashes - host.length;
    if (host === 'github.com' && hostStart >= 4 && lower.slice(hostStart - 4, hostStart) === 'www.') hostStart -= 4;
    if (hostStart > 0 && HOST_BOUNDARY.test(lower[hostStart - 1])) continue;
    let repoStart = at + OWNER.length;
    const afterOwner = repoStart;
    while (lower[repoStart] === '/') repoStart += 1;
    if (repoStart === afterOwner) continue;
    const repo = REPOS.find(name => lower.slice(repoStart, repoStart + name.length) === name);
    if (!repo) continue;
    const end = repoStart + repo.length;
    if (end < lower.length && REPO_NAME_CHAR.test(lower[end])) continue;
    const scheme = ['https://', 'http://', '//'].find(
      prefix => hostStart >= prefix.length && lower.slice(hostStart - prefix.length, hostStart) === prefix
    );
    found.push({ start: hostStart - (scheme?.length ?? 0), host, repo, end });
  }
  return found;
}

/**
 * 从仓库名之后读路径段：连续的 / 折叠，每段读到边界字符为止（段里可以有非 ASCII 字符）。模板占位符 `<…>` 当作一整段
 * 读进来，判定时只有模板文件放行。
 * @returns {{ segments: string[], end: number }} segments 已做百分号解码
 */
function readSegments(text, start) {
  const segments = [];
  let index = start;
  while (text[index] === '/') {
    while (text[index] === '/') index += 1;
    let segment = '';
    const placeholder = /^<[^<>\s]*>/.exec(text.slice(index));
    if (placeholder) {
      segment = placeholder[0];
      index += segment.length;
    }
    while (index < text.length && !BOUNDARY.test(text[index])) segment += text[index++];
    if (segment) segments.push(safeDecodeComponent(segment));
  }
  return { segments, end: index };
}

const safeDecodeComponent = text => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const nonAscii = text => /\P{ASCII}/u.test(text ?? '');

/**
 * 一处平台仓库引用的违规原因（`类别：修正提示`），合规返回 undefined。
 * @param {string} host 主机（去掉 www.）
 * @param {string[]} segments 路径段（已折叠空段、已百分号解码）
 * @param {boolean} template 是否模板文件
 * @param {'rxdb' | 'aiao'} repo aiao-io 下的仓库名，决定用哪份登记名单
 */
export function referenceViolation(host, segments, template = false, repo = 'rxdb') {
  if (segments.some(segment => segment === '.' || segment === '..'))
    return '路径里有点段：. / .. 会让放行的页面实际指向别的文件，写出归一化后的路径';
  // 点段查完之后，最后一段末尾的句末标点与强调符号（…/pull/275.、**…/pull/275**）不算；中间的段原样判定
  const last = segments.at(-1)?.replace(TRAILING, '');
  const judged = last ? [...segments.slice(0, -1), last] : segments.slice(0, -1);
  if (judged.length === 0) return undefined;
  return judge(host, judged, template, repo);
}

function judge(host, segments, template, repo) {
  const route = segments[0].toLowerCase();
  const raw = host === 'raw.githubusercontent.com';
  if (raw || FILE_ROUTES.includes(route)) {
    const ref = raw ? segments[0] : segments[1];
    if (template && (ref === 'XXX' || /^<[^<>\s]*>$/.test(ref ?? ''))) return undefined;
    if (!PINNED.test(ref ?? '')) return `文件引用没有钉40位提交SHA：${nonAscii(ref) ? FIX_SPACE : ''}${fixPin(repo)}`;
    return PINNED_BY_REPO[repo].includes(ref.toLowerCase()) ?
        undefined
      : `文件引用钉的提交不在登记名单里：${fixPin(repo)}`;
  }
  const [, id, sub, extra] = segments;
  const number = /^\d+$/.test(id ?? '');
  if (
    route === 'pull' &&
    number &&
    (sub === undefined || (extra === undefined && PULL_SUBPAGES.includes(sub.toLowerCase())))
  )
    return undefined;
  if (route === 'issues' && number && sub === undefined) return undefined;
  if (route === 'commit' && PINNED.test(id ?? '') && sub === undefined) return undefined;
  if (route === 'actions' && id?.toLowerCase() === 'runs' && /^\d+$/.test(sub ?? '') && extra === undefined)
    return undefined;
  return `链接无法识别：${segments.slice(0, 4).some(nonAscii) ? FIX_SPACE : ''}${FIX_PAGE}`;
}

/**
 * 一个文件里每一处平台仓库引用的违规项。
 * @returns {string[]} 形如 `<文件>:<行>: aiao-io/<repo> <类别>：<修正提示> → <原文片段>`
 */
export function checkRepoReferences(name, text, template = false) {
  const errors = [];
  text.split('\n').forEach((line, index) => {
    const decoded = decodeLine(line);
    for (const { start, host, repo, end } of repoOccurrences(asciiLower(decoded.text))) {
      const { segments, end: stop } = readSegments(decoded.text, end);
      const violation = referenceViolation(host, segments, template, repo);
      if (!violation) continue;
      const fragment = line.slice(decoded.from[start], decoded.to[stop - 1]);
      errors.push(`${name}:${index + 1}: aiao-io/${repo} ${violation} → ${fragment}`);
    }
  });
  return errors;
}

const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const DEFINITION = /^\s{0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/** 去掉围栏代码块与行内代码（换成空行 / 空格，行号不变），里面的 `[x](y)` 只是示例。 */
function maskCode(text) {
  let fence = null;
  return text.split('\n').map(line => {
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return '';
    }
    if (marker) {
      fence = marker;
      return '';
    }
    return line.replace(/`[^`]*`/g, code => ' '.repeat(code.length));
  });
}

async function markdownFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await markdownFiles(path)));
    else if (entry.name.endsWith('.md')) files.push(path);
  }
  return files;
}

const exists = path =>
  stat(path).then(
    () => true,
    error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  );

/**
 * 检查需求目录下全部 Markdown 的链接。
 * @param {string} root 仓库根
 * @param {readonly string[]} roots 需求根目录（相对 root）
 * @returns {Promise<string[]>} 违规项，形如 `<文件>:<行>: <原因> → <原文>`
 */
export async function checkRequirementLinks(root, roots) {
  const errors = [];
  for (const directory of roots)
    for (const file of (await markdownFiles(join(root, directory))).sort()) {
      const name = relative(root, file);
      const template = file.endsWith('.template.md');
      const text = await readFile(file, 'utf8');
      const fileErrors = checkRepoReferences(name, text, template).map(error => ({ error, line: lineOf(error) }));
      const lines = maskCode(text);
      for (const [index, line] of lines.entries()) {
        const targets = [...line.matchAll(LINK)].map(match => match[1]);
        const definition = DEFINITION.exec(line);
        if (definition) targets.push(definition[1]);
        for (const target of targets) {
          if (target.startsWith('#') || target.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
          const path = safeDecode(target.split('#')[0]);
          if (template && PLACEHOLDER.test(path)) continue;
          const destination = template ? TEMPLATE_DESTINATIONS[basename(file)] : undefined;
          const base = destination ? join(dirname(file), destination.subdirectory) : dirname(file);
          if (await exists(resolve(base, path))) continue;
          const reason = destination ? `复制到 ${destination.label} 后链接目标不存在` : '链接目标不存在';
          fileErrors.push({ error: `${name}:${index + 1}: ${reason} → ${target}`, line: index + 1 });
        }
      }
      errors.push(...fileErrors.sort((a, b) => a.line - b.line).map(({ error }) => error));
    }
  return errors;
}

const lineOf = error => Number(/^[^:]+:(\d+):/.exec(error)[1]);

const safeDecode = text => {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '../../..');
  const storyErrors = await checkStories(join(root, REQUIREMENT_ROOTS[0]));
  const errors = [
    ...(await checkRequirementLinks(root, REQUIREMENT_ROOTS)),
    ...storyErrors.map(error => `${REQUIREMENT_ROOTS[0]}/${error}`)
  ];
  for (const error of errors) console.error(`❌ ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log(`✅ 需求文档检查通过：链接（${REQUIREMENT_ROOTS.join('、')}）、故事与派生视图`);
}
