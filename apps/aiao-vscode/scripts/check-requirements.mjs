// 需求文档的最小门禁：通过 pnpm nx run aiao-vscode:requirements-check 运行。
//
// 本仓库的故事（US-404～US-413，从 aiao-io/rxdb 迁来时的编号）还没有改成 <APP>-US-XXX 的 frontmatter 结构，
// 兄弟仓库那套完整的故事门禁（YAML、AC 编号、依赖、派生视图）套不上，这里只守两条能机械判定的规则：
//   1. 相对链接的目标必须存在（文件或目录；锚点不核对）；
//   2. 指向 aiao-io/rxdb 的 URL：文件引用（github.com 的 blob / tree / raw，tree/<ref> 不带路径也算；以及
//      raw.githubusercontent.com）必须钉 40 位提交 SHA，而且这个 SHA 在 PINNED_RXDB_COMMITS 登记过——分支名与短 SHA
//      会随上游漂移，随手换一个提交也没人核对过它的内容。路径不核实（离线拿不到 rxdb 的文件树）。非文件引用只放行仓库根、
//      pull/<N>（子页只允许 files / commits / checks）、issues/<N>、commit/<40 位 SHA>；其它写法一律报「无法识别」，不猜。
//      分类用 new URL().pathname 归一化后的路径：pull/275/../../blob/main/a.md 按 blob 判定，不能伪装成放行的页面。
//
// 链接用 GFM 解析器（mdast-util-from-markdown + micromark-extension-gfm）提取，不手写正则切 Markdown：GitHub 渲染成
// 什么链接，门禁就查什么链接。检查范围：
//   - link / image / definition 节点的 url：行内链接、引用式定义、<…> 自动链接、GFM 裸 URL 与 www. 自动链接；
//   - html 节点里的 href / src；
//   - 不会渲染成链接、但同样会被人照着点的地方：code / inlineCode 的文本，以及 frontmatter（YAML）里的每个字符串值。
//     这些文本里从 `https://`、`http://`、`//` 起，到空白、非 ASCII 字符或下一个 `http(s)://` 为止算一个 URL，再去掉
//     末尾的 ASCII 标点。
// 判定用 `new URL()`：协议相对的 `//…` 按 https 补全，host 不分大小写、`www.` 视为同一 host，路径前两段不分大小写等于
// aiao-io/rxdb。GFM 的裸 URL 与 www. 自动链接要遇到空白或 `<` 才结束，紧跟的非 ASCII 文字（`，已合并`、`」`）会被并进
// href——GitHub 渲染出的就是这个坏链接（fixtures/github-gfm-autolinks.json 是 gh api markdown 的实测取样），门禁照实
// 报出来，提示在 URL 后面加空格或改用 <URL> / [文字](URL)；被吞进同一个 href 的后续 URL（`A，B`）按代码文本的规则
// 拆出来单独检查。
// `*.template.md` 是模板：相对链接里带占位符（`<…>`、`XXX`、`*`、`...`）的跳过可达性检查，其余相对链接按模板复制到的
// 目录解析（TEMPLATE_DESTINATIONS），照模板新建的文件落地后才不是死链。rxdb 链接的 SHA 检查对模板一样生效。
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { visit } from 'unist-util-visit';
import { LineCounter, parseDocument, visit as visitYaml } from 'yaml';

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

/** 模板复制到的目录（相对模板所在目录），说明里用的写法，以及按哪个子目录解析相对链接。 */
const TEMPLATE_DESTINATIONS = {
  'story.template.md': { label: 'stories/<domain>/', subdirectory: '_domain_' },
  'review.template.md': { label: 'reviews/<projectKey>/', subdirectory: '_projectKey_' }
};

const PINNED = /^[0-9a-f]{40}$/;
const PLACEHOLDER = /<[^>]*>|XXX|\*|^\.\.\.$/;
/** pull/<N> 后面允许的 GitHub 子页。 */
const PULL_SUBPAGES = ['files', 'commits', 'checks'];
const ALLOWED_RXDB = '（仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>）';
/** 代码与 frontmatter 文本里 URL 的起点。 */
const URL_START = /(?:https?:)?\/\//gi;
/** 代码与 frontmatter 文本里 URL 的终点：空白、非 ASCII 字符，或下一个 URL 的起点。 */
// 不能加 i 标志：/\P{ASCII}/iu 会按大小写等价匹配到 s、k（ſ、K 是它们的非 ASCII 等价字符）
const URL_END = /\s|\P{ASCII}|[Hh][Tt][Tt][Pp][Ss]?:\/\//u;
const TRAILING_PUNCTUATION = /[!-/:-@[-`{-~]+$/;
/** html 节点里的 href / src 属性值。 */
const HTML_URL = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** 仓库段：恰好是 rxdb 返回 'exact'；以 rxdb 开头、后面跟着仓库名里不可能有的字符（渲染出的坏链接）返回 'mangled'。 */
function rxdbRepo(segment) {
  if (segment === undefined) return undefined;
  const name = safeDecode(segment).toLowerCase();
  if (name === 'rxdb') return 'exact';
  return /^rxdb[^a-z0-9._-]/.test(name) ? 'mangled' : undefined;
}

const safeDecode = text => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * 指向 aiao-io/rxdb 的 URL 的违规原因。
 * @param {string} raw 链接原文
 * @param {boolean} literal 是否 GFM 裸 URL 自动链接
 * @returns {string | null | undefined} 不是 rxdb URL 返回 null，合规返回 undefined，违规返回原因
 */
export function rxdbViolation(raw, literal = false) {
  let url;
  try {
    url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\./, '');
  if (host !== 'github.com' && host !== 'raw.githubusercontent.com') return null;
  const [owner, repo, ...rest] = url.pathname.split('/').slice(1);
  const kind = owner?.toLowerCase() === 'aiao-io' ? rxdbRepo(repo) : undefined;
  if (!kind) return null;
  if (literal && /\P{ASCII}/u.test(raw))
    return '裸 URL 把紧跟的非 ASCII 文字也算进了链接（GitHub 渲染出的就是这个坏链接），在 URL 后面加空格或改用 <URL> / [文字](URL)';
  const unknown = `链接无法识别：不是文件引用，也不在放行的写法里${ALLOWED_RXDB}`;
  if (kind === 'mangled') return unknown;
  const route = host === 'raw.githubusercontent.com' ? 'raw' : rest[0]?.toLowerCase();
  const ref = host === 'raw.githubusercontent.com' ? rest[0] : rest[1];
  if (route === 'blob' || route === 'tree' || route === 'raw') {
    if (!PINNED.test(ref ?? '')) return '文件引用没有钉 40 位提交 SHA';
    return PINNED_RXDB_COMMITS.includes(ref) ? undefined : '文件引用钉的提交不在登记名单里';
  }
  // 放行页面限定段数（末尾的 / 不算一段）：pull/<N> 后面只允许 PULL_SUBPAGES 里的子页，issues/<N>、commit/<SHA> 后面
  // 不能再有路径。路径已经过 new URL 归一化，pull/275/../../blob/… 到这里已经是 blob/…
  const segments = rest.at(-1) === '' ? rest.slice(0, -1) : rest;
  const [page, id, ...tail] = segments.map(segment => segment.toLowerCase());
  if (page === undefined) return undefined;
  if (
    page === 'pull' &&
    /^\d+$/.test(id ?? '') &&
    (tail.length === 0 || (tail.length === 1 && PULL_SUBPAGES.includes(tail[0])))
  )
    return undefined;
  if (page === 'issues' && /^\d+$/.test(id ?? '') && tail.length === 0) return undefined;
  if (page === 'commit' && PINNED.test(id ?? '') && tail.length === 0) return undefined;
  return unknown;
}

/**
 * 代码与 frontmatter 文本里的 URL：从 `https://`、`http://`、`//` 起，到空白、非 ASCII 字符或下一个 `http(s)://`
 * 为止，再去掉末尾的 ASCII 标点。
 * @returns {{ url: string, offset: number }[]}
 */
function textUrls(text) {
  const urls = [];
  for (const match of text.matchAll(URL_START)) {
    const rest = text.slice(match.index + match[0].length);
    const end = rest.search(URL_END);
    const url = (match[0] + (end === -1 ? rest : rest.slice(0, end))).replace(TRAILING_PUNCTUATION, '');
    if (url.length > match[0].length) urls.push({ url, offset: match.index });
  }
  return urls;
}

const linesBefore = (text, offset) => text.slice(0, offset).split('\n').length - 1;

/**
 * 一个 Markdown 文件里要检查的全部链接。
 * @returns {{ url: string, line: number, kind: 'markdown' | 'literal' | 'other' }[]} markdown 是可做相对链接检查的
 *   link / image / definition，literal 是 GFM 裸 URL 自动链接，other 是 html、代码与 frontmatter 里的 URL
 */
function collectLinks(name, text, errors) {
  const links = [];
  let markdown = text;
  const frontmatter = FRONTMATTER.exec(text);
  if (frontmatter) {
    // 用空行顶替 frontmatter，正文的行号保持不变
    markdown = frontmatter[0].replace(/[^\n]/g, '') + text.slice(frontmatter[0].length);
    const lineCounter = new LineCounter();
    const document = parseDocument(frontmatter[1], { lineCounter });
    if (document.errors.length) errors.push(`${name}:2: frontmatter 不是合法的 YAML：${document.errors[0].message}`);
    else
      visitYaml(document, {
        Scalar(_, node) {
          if (typeof node.value !== 'string') return;
          const line = 1 + lineCounter.linePos(node.range[0]).line;
          for (const { url } of textUrls(node.value)) links.push({ url, line, kind: 'other' });
        }
      });
  }
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  visit(tree, node => {
    const start = node.position?.start;
    if (!start) return;
    if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
      const first = markdown[start.offset];
      const literal = node.type === 'link' && first !== '[' && first !== '<';
      links.push({ url: node.url, line: start.line, kind: literal ? 'literal' : 'markdown' });
    } else if (node.type === 'html') {
      for (const match of node.value.matchAll(HTML_URL))
        links.push({
          url: match[1] ?? match[2] ?? match[3],
          line: start.line + linesBefore(node.value, match.index),
          kind: 'other'
        });
    } else if (node.type === 'code' || node.type === 'inlineCode') {
      // 围栏代码块的内容从围栏下一行开始
      const first =
        start.line + (node.type === 'code' && /^(?:```|~~~)/.test(markdown.slice(start.offset).trimStart()) ? 1 : 0);
      for (const { url, offset } of textUrls(node.value))
        links.push({ url, line: first + linesBefore(node.value, offset), kind: 'other' });
    }
  });
  return links;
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
 * 一段 Markdown 里 GitHub 会渲染成链接的 URL（link / image / definition，不含 html、代码与 frontmatter），
 * 用来和 GitHub 的实际渲染取样核对。
 * @param {string} text Markdown 原文
 * @returns {string[]}
 */
export function renderedLinks(text) {
  return collectLinks('', text, [])
    .filter(link => link.kind !== 'other')
    .map(link => link.url);
}

/**
 * 检查需求目录下全部 Markdown 的链接。
 * @param {string} root 仓库根
 * @param {readonly string[]} roots 需求根目录（相对 root）
 * @returns {Promise<string[]>} 违规项，形如 `<文件>:<行>: <原因> → <链接>`
 */
export async function checkRequirementLinks(root, roots) {
  const errors = [];
  for (const directory of roots)
    for (const file of (await markdownFiles(join(root, directory))).sort()) {
      const name = relative(root, file);
      const template = file.endsWith('.template.md');
      const fileErrors = [];
      for (const { url, line, kind } of collectLinks(name, await readFile(file, 'utf8'), fileErrors)) {
        const violation = rxdbViolation(url, kind === 'literal');
        if (violation) fileErrors.push(`${name}:${line}: aiao-io/rxdb ${violation} → ${url}`);
        // 裸 URL 把后文并进了 href：被吞进去的后续 URL 拆出来单独检查（第一个就是 href 本身，上面已经判过）
        if (kind === 'literal' && /\P{ASCII}/u.test(url))
          for (const { url: swallowed } of textUrls(url).slice(1)) {
            const inner = rxdbViolation(swallowed);
            if (inner) fileErrors.push(`${name}:${line}: aiao-io/rxdb ${inner} → ${swallowed}`);
          }
        if (violation !== null || kind !== 'markdown') continue;
        if (url.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) continue;
        const path = safeDecode(url.split('#')[0]);
        if (template && PLACEHOLDER.test(path)) continue;
        const destination = template ? TEMPLATE_DESTINATIONS[basename(file)] : undefined;
        const base = destination ? join(dirname(file), destination.subdirectory) : dirname(file);
        if (!(await exists(resolve(base, path))))
          fileErrors.push(
            destination ?
              `${name}:${line}: 复制到 ${destination.label} 后链接目标不存在 → ${url}`
            : `${name}:${line}: 链接目标不存在 → ${url}`
          );
      }
      errors.push(...fileErrors);
    }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '../../..');
  const errors = await checkRequirementLinks(root, REQUIREMENT_ROOTS);
  for (const error of errors) console.error(`❌ ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log(`✅ 需求文档链接检查通过（${REQUIREMENT_ROOTS.join('、')}）`);
}
