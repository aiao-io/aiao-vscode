// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkRequirementLinks, PINNED_RXDB_COMMITS, REQUIREMENT_ROOTS } from './check-requirements.mjs';

const SHA = '3e75ddd35af44a056dc4794555642fde17c15e35';

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'vscode-requirements-'));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

test('相对链接指向不存在的文件即报错，存在的文件与目录通过', async () => {
  const root = await fixture({
    'docs/a.md': '[有](b.md) [目录](sub/) [锚点](b.md#标题) [缺](missing.md) [本页](#x)',
    'docs/b.md': '# 标题',
    'docs/sub/c.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), ['docs/a.md: 链接目标不存在 → missing.md']);
});

test('aiao-io/rxdb 的文件链接必须钉 40 位提交 SHA；仓库首页、issue 与 PR 不受限', async () => {
  const root = await fixture({
    'docs/a.md': [
      `[钉住](https://github.com/aiao-io/rxdb/blob/${SHA}/requirements/README.md)`,
      `[目录](https://github.com/aiao-io/rxdb/tree/${SHA}/requirements)`,
      '[分支](https://github.com/aiao-io/rxdb/blob/main/requirements/README.md)',
      '[短 SHA](https://github.com/aiao-io/rxdb/tree/3e75ddd35/requirements)',
      '[首页](https://github.com/aiao-io/rxdb) [issue](https://github.com/aiao-io/rxdb/issues/1)'
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/requirements/README.md',
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/tree/3e75ddd35/requirements'
  ]);
});

// 只认行内链接时，引用式定义、尖括号自动链接、裸 URL、raw.githubusercontent.com、大小写变体和不带路径的
// tree/<ref> 都能绕过。全文扫描指向 aiao-io/rxdb 的 URL，不区分大小写，不限写法。
test('指向 aiao-io/rxdb 的文件引用不论写法都要钉 SHA', async () => {
  const urls = [
    'https://github.com/aiao-io/rxdb/blob/main/a.md',
    'https://github.com/aiao-io/rxdb/raw/main/a.md',
    'https://github.com/aiao-io/rxdb/tree/main/docs',
    'https://raw.githubusercontent.com/aiao-io/rxdb/main/a.md',
    'https://github.com/Aiao-io/RxDB/blob/main/a.md',
    'https://github.com/aiao-io/rxdb/tree/main',
    'http://www.github.com/aiao-io/rxdb/blob/v1.0.0/a.md'
  ];
  const root = await fixture({
    'docs/a.md': [
      `[r]: ${urls[0]}`,
      `<${urls[1]}>`,
      `裸链接 ${urls[2]}。`,
      `[raw](${urls[3]})`,
      `[大小写](${urls[4]})`,
      `[无路径](${urls[5]})`,
      `代码里也算：\`${urls[6]}\``
    ].join('\n')
  });
  assert.deepEqual(
    await checkRequirementLinks(root, ['docs']),
    urls.map(url => `docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → ${url}`)
  );
});

test('钉了登记 SHA 的各种写法都通过；非文件引用只放行仓库根、pull、issues、commit/<40 位 SHA>', async () => {
  const root = await fixture({
    'docs/a.md': [
      `[r]: https://github.com/aiao-io/rxdb/blob/${SHA}/a.md`,
      `<https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/a.md>`,
      `https://github.com/aiao-io/rxdb/tree/${SHA}`,
      'https://github.com/aiao-io/rxdb https://github.com/aiao-io/rxdb/ https://github.com/aiao-io/rxdb#readme',
      'https://github.com/aiao-io/rxdb/pull/12 https://github.com/aiao-io/rxdb/issues/3#issuecomment-1',
      `https://github.com/aiao-io/rxdb/commit/${SHA}`,
      '别的仓库不管：https://github.com/aiao-io/rxdb-tools/blob/main/a.md',
      'https://github.com/aiao-io/rxdb/commit/3e75ddd35',
      'https://github.com/aiao-io/rxdb/releases/tag/v1',
      'https://github.com/aiao-io/rxdb/pulls'
    ].join('\n')
  });
  const form = '不是文件引用，也不在放行的写法里（仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>）';
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    `docs/a.md: aiao-io/rxdb 链接${form} → https://github.com/aiao-io/rxdb/commit/3e75ddd35`,
    `docs/a.md: aiao-io/rxdb 链接${form} → https://github.com/aiao-io/rxdb/releases/tag/v1`,
    `docs/a.md: aiao-io/rxdb 链接${form} → https://github.com/aiao-io/rxdb/pulls`
  ]);
});

// 裸 URL 后面紧跟的标点、CJK 右括号 / 右引号和 markdown 强调符号不算 URL：分类前就去掉，分类与报错用同一个 URL。
// （J 的用例，按 M 的分词规则保留。）
test('裸 URL 结尾的标点与强调符号不算进链接，合法引用不误报', async () => {
  const pull = 'https://github.com/aiao-io/rxdb/pull/275';
  const root = await fixture({
    'docs/a.md': [
      `见 ${pull}.`,
      `${pull}, 已合并`,
      `https://github.com/aiao-io/rxdb/commit/${SHA}.`,
      `https://github.com/aiao-io/rxdb/tree/${SHA}.`,
      `「${pull}」`,
      `【${pull}】`,
      `**${pull}**`,
      `_${pull}_`,
      `${pull}！`,
      `“${pull}”`,
      `‘${pull}’；`,
      `(${pull})`,
      `${pull}?`,
      `https://github.com/aiao-io/rxdb/blob/main/a.md**`
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/a.md'
  ]);
});

// 分词按 GFM 自动链接：URL 只由 RFC 3986 的 ASCII 字符组成，遇到非 ASCII（全角标点、CJK 括号与引号、中文正文）就截止。
// 排除字符表的补法会把 URL 后面紧跟的中文和下一个 URL 吞进来：既漏判（第二个 URL 没检查）又误报。
test('中文正文紧跟 URL 时截在非 ASCII 字符处，不吞后文', async () => {
  const pull = 'https://github.com/aiao-io/rxdb/pull/275';
  const root = await fixture({
    'docs/a.md': [
      `${pull}，已合并到 main`,
      `${pull}。后续`,
      `https://github.com/aiao-io/rxdb/tree/${SHA}，里面有实现`,
      `https://github.com/aiao-io/rxdb/commit/${SHA}、${pull} 都已合并`,
      `“${pull}”`,
      `‘https://github.com/aiao-io/rxdb/pull/276’`,
      `（${pull}）里`,
      `「${pull}」中提到`
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), []);
});

test('两个 URL 用 ，或 、相连时各自检查，第二个没钉 SHA 也报出来', async () => {
  const pinned = `https://github.com/aiao-io/rxdb/blob/${SHA}/a.md`;
  const root = await fixture({
    'docs/a.md': [
      `${pinned}，https://github.com/aiao-io/rxdb/blob/main/b.md`,
      `${pinned}、https://github.com/aiao-io/rxdb/blob/main/c.md`
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/b.md',
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/c.md'
  ]);
});

// 括号配平：URL 里成对的 (…) 保留，只有多出来的右括号才是外面的标点；文件名里的 _ 不是强调符号。
test('URL 里配对的括号与以 _ 结尾的文件名不被误去掉', async () => {
  const root = await fixture({
    'docs/a.md': [
      'https://github.com/aiao-io/rxdb/blob/main/docs/a_(b).md',
      '[行内](https://github.com/aiao-io/rxdb/blob/main/c_(d).md)',
      'https://github.com/aiao-io/rxdb/blob/main/foo_.md',
      `https://github.com/aiao-io/rxdb/blob/${SHA}/foo_.md`
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/docs/a_(b).md',
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/c_(d).md',
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/foo_.md'
  ]);
});

test('_https://… 强调前缀照样扫到，foo_https://… 这种前面是单词字符的不扫', async () => {
  const root = await fixture({
    'docs/a.md': [
      '_https://github.com/aiao-io/rxdb/blob/main/y.md_',
      'foo_https://github.com/aiao-io/rxdb/blob/main/x.md',
      'foohttps://github.com/aiao-io/rxdb/blob/main/z.md'
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/y.md'
  ]);
});

test('模板里带占位符的 rxdb 链接跳过可达性，但 SHA 检查不跳过', async () => {
  const root = await fixture({
    'docs/x.template.md': [
      `[钉住](https://github.com/aiao-io/rxdb/blob/${SHA}/stories/<domain>/XXX.md)`,
      '[占位 SHA](https://github.com/aiao-io/rxdb/blob/<sha>/a.md)'
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    // `<` 不是 URL 字符，占位符处截止；截下来的 …/blob/ 没有钉 SHA，照样报
    'docs/x.template.md: aiao-io/rxdb 文件引用没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/'
  ]);
});

test('钉住的 SHA 必须在登记名单里：拆分源 3e75ddd35 与模板来源 bc30421ef', () => {
  assert.deepEqual(PINNED_RXDB_COMMITS, [
    '3e75ddd35af44a056dc4794555642fde17c15e35',
    'bc30421ef23bed54ea596377141a8b91e7f42eb6'
  ]);
});

test('钉了 40 位 SHA 但不在登记名单里也报错', async () => {
  const other = '0123456789abcdef0123456789abcdef01234567';
  const root = await fixture({ 'docs/a.md': `[别的提交](https://github.com/aiao-io/rxdb/blob/${other}/README.md)` });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    `docs/a.md: aiao-io/rxdb 文件引用钉的提交不在登记名单里 → https://github.com/aiao-io/rxdb/blob/${other}/README.md`
  ]);
});

// 模板要复制到规定目录才用：故事放 stories/<domain>/、review 放 requirements/reviews/<projectKey>/，
// 比模板本身深一层。相对链接必须按复制后的位置解析，否则照模板新建的文件一落地就是死链。
test('故事模板与 review 模板的相对链接按复制后的目录解析', async () => {
  const root = await fixture({
    'app/CONVENTIONS.md': '',
    'app/stories/story.template.md': '[约定](../CONVENTIONS.md)',
    'repo/requirements/reviews/review.template.md': '[说明](README.md)',
    'repo/requirements/reviews/README.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['app', 'repo']), [
    'app/stories/story.template.md: 复制到 stories/<domain>/ 后链接目标不存在 → ../CONVENTIONS.md',
    'repo/requirements/reviews/review.template.md: 复制到 reviews/<projectKey>/ 后链接目标不存在 → README.md'
  ]);
  const fixed = await fixture({
    'app/CONVENTIONS.md': '',
    'app/stories/story.template.md': '[约定](../../CONVENTIONS.md)'
  });
  assert.deepEqual(await checkRequirementLinks(fixed, ['app']), []);
});

test('模板里的占位链接（<…>、XXX、*、...）不当真；模板里的其它链接照常检查', async () => {
  const root = await fixture({
    'docs/epics/epic.template.md':
      '[故事](../stories/<domain>/VSCODE-US-XXX-*.md) [文档](...) [约定](../CONVENTIONS.md) [缺](../gone.md)',
    'docs/CONVENTIONS.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/epics/epic.template.md: 链接目标不存在 → ../gone.md'
  ]);
});

test('代码块里的链接不检查', async () => {
  const root = await fixture({ 'docs/a.md': '```md\n[缺](missing.md)\n```\n`[行内](missing.md)`' });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), []);
});

test('仓库现状：两处需求根目录全部通过（回归护栏）', async () => {
  const root = join(import.meta.dirname, '../../..');
  assert.deepEqual(REQUIREMENT_ROOTS, ['apps/aiao-vscode/requirements', 'requirements']);
  assert.deepEqual(await checkRequirementLinks(root, REQUIREMENT_ROOTS), []);
});
