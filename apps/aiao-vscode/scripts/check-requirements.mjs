// 需求文档的最小门禁：通过 pnpm nx run aiao-vscode:requirements-check 运行。
//
// 本仓库的故事（US-404～US-413，从 aiao-io/rxdb 迁来时的编号）还没有改成 <APP>-US-XXX 的 frontmatter 结构，
// 兄弟仓库那套完整的故事门禁（YAML、AC 编号、依赖、派生视图）套不上，这里只守两条能机械判定的规则：
//   1. 相对链接的目标必须存在（文件或目录；锚点不核对）；
//   2. 指向 aiao-io/rxdb 文件的链接（blob / tree / raw）必须钉 40 位提交 SHA，而且这个 SHA 在 PINNED_RXDB_COMMITS
//      登记过：分支名与短 SHA 会随上游漂移，随手换一个提交也没人核对过它的内容。路径不核实（离线拿不到 rxdb 的文件树）。
// `*.template.md` 是模板：链接里带占位符（`<…>`、`XXX`、`*`、`...`）的不当真，其余相对链接按模板复制到的目录解析
// （TEMPLATE_DESTINATIONS），照模板新建的文件落地后才不是死链。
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
const RXDB_FILE = /^https:\/\/github\.com\/aiao-io\/rxdb\/(?:blob|tree|raw)\/([^/]+)\//;
const PINNED = /^[0-9a-f]{40}$/;
const PLACEHOLDER = /<[^>]*>|XXX|\*|^\.\.\.$/;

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
      for (const [, target] of stripCode(await readFile(file, 'utf8')).matchAll(LINK)) {
        if (target.startsWith('#') || /^mailto:/i.test(target)) continue;
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
          const pinned = RXDB_FILE.exec(target);
          if (pinned && !PINNED.test(pinned[1]))
            errors.push(`${name}: aiao-io/rxdb 链接没有钉 40 位提交 SHA → ${target}`);
          else if (pinned && !PINNED_RXDB_COMMITS.includes(pinned[1]))
            errors.push(`${name}: aiao-io/rxdb 链接钉的提交不在登记名单里 → ${target}`);
          continue;
        }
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
