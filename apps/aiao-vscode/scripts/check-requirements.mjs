// 需求文档的最小门禁：通过 pnpm nx run aiao-vscode:requirements-check 运行。
//
// 本仓库的故事（US-404～US-413，从 aiao-io/rxdb 迁来时的编号）还没有改成 <APP>-US-XXX 的 frontmatter 结构，
// 兄弟仓库那套完整的故事门禁（YAML、AC 编号、依赖、派生视图）套不上，这里只守两条能机械判定的规则：
//   1. 相对链接的目标必须存在（文件或目录；锚点不核对；代码块与行内代码里的不算）；
//   2. 全文（含代码块，不区分大小写，不限写法：行内链接、引用式定义、尖括号自动链接、裸 URL）里指向 aiao-io/rxdb 的 URL：
//      - 文件引用必须钉 40 位提交 SHA，而且这个 SHA 在 PINNED_RXDB_COMMITS 登记过——分支名与短 SHA 会随上游漂移，
//        随手换一个提交也没人核对过它的内容。文件引用指 github.com 的 blob / tree / raw（tree/<ref> 不带路径也算）
//        与 raw.githubusercontent.com。路径不核实（离线拿不到 rxdb 的文件树）。
//      - 非文件引用只放行仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>；其它写法一律报错，不猜。
//      - 分词参照 GFM 自动链接：URL 只认 RFC 3986 的 ASCII 字符，遇到非 ASCII 就截止，再去掉末尾的 ASCII 标点与强调符号
//        （括号配平）；分类与报错用同一个处理后的 URL，一行里的多个 URL 各自检查。
// `*.template.md` 是模板：相对链接里带占位符（`<…>`、`XXX`、`*`、`...`）的跳过可达性检查，其余相对链接按模板复制到的
// 目录解析（TEMPLATE_DESTINATIONS），照模板新建的文件落地后才不是死链。rxdb 链接的 SHA 检查对模板一样生效。
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

const LINK = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
/**
 * 指向 aiao-io/rxdb 的 URL 的开头（协议可省，不区分大小写）。带协议的不能紧跟在字母数字（中间可隔若干 `_`）后面：
 * `_https://…` 是强调符号，照样扫；`foo_https://…` 不扫。省略协议的还不能紧跟在 `/`、`.`、`:`、`@`、`-` 后面，免得从
 * 上面那种不扫的 URL 中间（`//github.com/…`）重新开始匹配。
 */
const RXDB_START =
  /(?:(?<![A-Za-z0-9]_*)https?:\/\/|(?<![A-Za-z0-9]_*|[/.:@-]))(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\/aiao-io\/rxdb/gi;
/**
 * URL 主体只由 RFC 3986 允许的 ASCII 字符组成（参照 GFM 自动链接），遇到别的字符就截止：非 ASCII（全角标点、CJK 括号与
 * 引号、中文正文、“”‘’）、空白、`<`、`>`、反引号、`"`。不靠排除字符表打补丁，后面紧跟的中文和下一个 URL 就不会被吞进来。
 */
const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
/** 截止后反复去掉的末尾 ASCII 标点与 markdown 强调符号。 */
const TRAILING = /[.,;:!?*_'"]$/;
/** 括号配平（GFM）：`)`、`]` 只有在 URL 里没有对应的左括号时才算外面的标点。 */
const BRACKETS = { ')': '(', ']': '[' };

const count = (text, char) => text.split(char).length - 1;

/** 去掉 URL 末尾不属于它的标点，直到末尾不再是这些字符。 */
function trimUrl(url) {
  let end = url.length;
  for (;;) {
    const last = url[end - 1];
    const body = url.slice(0, end);
    if (TRAILING.test(last)) end -= 1;
    else if (last in BRACKETS && count(body, last) > count(body, BRACKETS[last])) end -= 1;
    else return body;
  }
}

/** 全文里每个指向 aiao-io/rxdb 的 URL（分类与报错共用同一个处理后的 URL）。 */
function* rxdbUrls(text) {
  RXDB_START.lastIndex = 0;
  for (let match = RXDB_START.exec(text); match; match = RXDB_START.exec(text)) {
    let end = RXDB_START.lastIndex;
    while (end < text.length && URL_CHAR.test(text[end])) end += 1;
    RXDB_START.lastIndex = end;
    const url = trimUrl(text.slice(match.index, end));
    // 仓库名后面紧跟别的字符是另一个仓库（如 rxdb-tools、rxdb_x），不归这里管
    if (/^(?:[/#?]|$)/.test(RXDB_PARTS.exec(url)[2])) yield url;
  }
}

const RXDB_PARTS = /^(?:https?:\/\/)?(?:www\.)?(github\.com|raw\.githubusercontent\.com)\/aiao-io\/rxdb(.*)$/i;
const FILE_ROUTE = /^\/(?:blob|tree|raw)\/([^/?#]*)/i;
/** 放行的非文件引用：仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>（后面可带子路径、锚点、查询）。 */
const ALLOWED_ROUTES = [
  /^\/?(?:[#?].*)?$/,
  /^\/(?:pull|issues)\/\d+(?:[/#?].*)?$/i,
  /^\/commit\/[0-9a-f]{40}(?:[/#?].*)?$/
];
const PINNED = /^[0-9a-f]{40}$/;
const PLACEHOLDER = /<[^>]*>|XXX|\*|^\.\.\.$/;

/**
 * 检查一个指向 aiao-io/rxdb 的 URL。
 * @returns {string | undefined} 违规原因，通过时为 undefined
 */
function rxdbViolation(url) {
  const [, host, rest] = RXDB_PARTS.exec(url);
  const file = host.toLowerCase() === 'raw.githubusercontent.com' ? /^\/([^/?#]*)/.exec(rest) : FILE_ROUTE.exec(rest);
  if (!file) {
    if (host.toLowerCase() === 'github.com' && ALLOWED_ROUTES.some(route => route.test(rest))) return undefined;
    return '链接不是文件引用，也不在放行的写法里（仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>）';
  }
  if (!PINNED.test(file[1])) return '文件引用没有钉 40 位提交 SHA';
  if (!PINNED_RXDB_COMMITS.includes(file[1])) return '文件引用钉的提交不在登记名单里';
  return undefined;
}

/** 去掉围栏代码块与行内代码，里面的 `[x](y)` 只是示例。 */
const stripCode = text => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');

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
 * @returns {Promise<string[]>} 违规项，形如 `<文件>: <原因> → <链接>`
 */
export async function checkRequirementLinks(root, roots) {
  const errors = [];
  for (const directory of roots)
    for (const file of (await markdownFiles(join(root, directory))).sort()) {
      const name = relative(root, file);
      const template = file.endsWith('.template.md');
      const text = await readFile(file, 'utf8');
      for (const url of rxdbUrls(text)) {
        const violation = rxdbViolation(url);
        if (violation) errors.push(`${name}: aiao-io/rxdb ${violation} → ${url}`);
      }
      for (const [, target] of stripCode(text).matchAll(LINK)) {
        if (target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        if (template && PLACEHOLDER.test(target)) continue;
        const path = decodeURI(target.split('#')[0]);
        const destination = template ? TEMPLATE_DESTINATIONS[basename(file)] : undefined;
        const base = destination ? join(dirname(file), destination.subdirectory) : dirname(file);
        if (!(await exists(resolve(base, path))))
          errors.push(
            destination ?
              `${name}: 复制到 ${destination.label} 后链接目标不存在 → ${target}`
            : `${name}: 链接目标不存在 → ${target}`
          );
      }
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
