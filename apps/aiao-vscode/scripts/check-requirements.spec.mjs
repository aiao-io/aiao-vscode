// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkRequirementLinks, PINNED_RXDB_COMMITS, renderedLinks, REQUIREMENT_ROOTS } from './check-requirements.mjs';

const SHA = '3e75ddd35af44a056dc4794555642fde17c15e35';
const RXDB = 'https://github.com/aiao-io/rxdb';
const PULL = `${RXDB}/pull/275`;
const UNPINNED = 'aiao-io/rxdb 文件引用没有钉 40 位提交 SHA';
const UNKNOWN =
  'aiao-io/rxdb 链接无法识别：不是文件引用，也不在放行的写法里（仓库根、pull/<N>、issues/<N>、commit/<40 位 SHA>）';
const SWALLOWED =
  'aiao-io/rxdb 裸 URL 把紧跟的非 ASCII 文字也算进了链接（GitHub 渲染出的就是这个坏链接），在 URL 后面加空格或改用 <URL> / [文字](URL)';

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'vscode-requirements-'));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

/** 单个 docs/a.md 的检查结果。 */
async function check(lines) {
  const root = await fixture({ 'docs/a.md': lines.join('\n') });
  return checkRequirementLinks(root, ['docs']);
}

test('相对链接指向不存在的文件即报错（带行号），存在的文件与目录通过', async () => {
  const root = await fixture({
    'docs/a.md': '[有](b.md) [目录](sub/) [锚点](b.md#标题)\n[缺](missing.md) [本页](#x)',
    'docs/b.md': '# 标题',
    'docs/sub/c.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), ['docs/a.md:2: 链接目标不存在 → missing.md']);
});

test('aiao-io/rxdb 的文件链接必须钉 40 位提交 SHA；仓库首页、issue 与 PR 不受限', async () => {
  assert.deepEqual(
    await check([
      `[钉住](${RXDB}/blob/${SHA}/requirements/README.md)`,
      `[目录](${RXDB}/tree/${SHA}/requirements)`,
      `[分支](${RXDB}/blob/main/requirements/README.md)`,
      `[短 SHA](${RXDB}/tree/3e75ddd35/requirements)`,
      `[首页](${RXDB}) [issue](${RXDB}/issues/1)`
    ]),
    [
      `docs/a.md:3: ${UNPINNED} → ${RXDB}/blob/main/requirements/README.md`,
      `docs/a.md:4: ${UNPINNED} → ${RXDB}/tree/3e75ddd35/requirements`
    ]
  );
});

// GitHub 会渲染成链接的写法都要查：引用式定义、尖括号自动链接、裸 URL、raw.githubusercontent.com、大小写变体、
// 不带路径的 tree/<ref>；行内代码里的 URL 也查。
test('指向 aiao-io/rxdb 的文件引用不论写法都要钉 SHA', async () => {
  const urls = [
    `${RXDB}/blob/main/a.md`,
    `${RXDB}/raw/main/a.md`,
    `${RXDB}/tree/main/docs`,
    'https://raw.githubusercontent.com/aiao-io/rxdb/main/a.md',
    'https://github.com/Aiao-io/RxDB/blob/main/a.md',
    `${RXDB}/tree/main`,
    'http://www.github.com/aiao-io/rxdb/blob/v1.0.0/a.md'
  ];
  assert.deepEqual(
    await check([
      `[r]: ${urls[0]}`,
      '',
      `<${urls[1]}>`,
      `裸链接 ${urls[2]} 。`,
      `[raw](${urls[3]})`,
      `[大小写](${urls[4]})`,
      `[无路径](${urls[5]})`,
      `代码里也算：\`${urls[6]}\``
    ]),
    [1, 3, 4, 5, 6, 7, 8].map((line, index) => `docs/a.md:${line}: ${UNPINNED} → ${urls[index]}`)
  );
});

test('钉了登记 SHA 的各种写法都通过；非文件引用只放行仓库根、pull、issues、commit/<40 位 SHA>', async () => {
  assert.deepEqual(
    await check([
      `[r]: ${RXDB}/blob/${SHA}/a.md`,
      '',
      `<https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/a.md>`,
      `${RXDB}/tree/${SHA}`,
      `${RXDB} ${RXDB}/ ${RXDB}#readme`,
      `${RXDB}/pull/12 ${RXDB}/issues/3#issuecomment-1 ${RXDB}/pull/12/files`,
      `${RXDB}/commit/${SHA}`,
      '别的仓库不管：https://github.com/aiao-io/rxdb-tools/blob/main/a.md',
      `${RXDB}/commit/3e75ddd35`,
      `${RXDB}/releases/tag/v1`,
      `${RXDB}/pulls`
    ]),
    [
      `docs/a.md:9: ${UNKNOWN} → ${RXDB}/commit/3e75ddd35`,
      `docs/a.md:10: ${UNKNOWN} → ${RXDB}/releases/tag/v1`,
      `docs/a.md:11: ${UNKNOWN} → ${RXDB}/pulls`
    ]
  );
});

test('GFM 的 www 自动链接也查', async () => {
  assert.deepEqual(
    await check(['见 www.github.com/aiao-io/rxdb/blob/main/a.md 与 www.github.com/aiao-io/rxdb/pull/1']),
    [`docs/a.md:1: ${UNPINNED} → http://www.github.com/aiao-io/rxdb/blob/main/a.md`]
  );
});

// 分类用 new URL().pathname 归一化之后的路径：带 .. 的写法看起来是放行的页面，浏览器打开的却是未钉提交的文件。
test('带 .. 或 %2e%2e 的路径按归一化后的目标判定，不能伪装成放行的页面', async () => {
  const urls = [
    `${RXDB}/pull/275/../../blob/main/a.md`,
    `${RXDB}/pull/275/%2e%2e/%2e%2e/blob/main/a.md`,
    `${RXDB}/actions/runs/1/../../../blob/main/a.md`,
    `${RXDB}/issues/9/../../tree/main`
  ];
  assert.deepEqual(
    await check(urls.map(url => `[x](${url})`)),
    urls.map((url, index) => `docs/a.md:${index + 1}: ${UNPINNED} → ${url}`)
  );
});

// 放行页面限定段数：pull/<N> 后面只允许 GitHub 的子页（白名单），issues/<N>、commit/<SHA> 后面不允许再有路径。
test('放行页面限定段数，pull 的子页走白名单，其余路径报无法识别', async () => {
  const ok = [
    `${PULL}/files`,
    `${PULL}/commits`,
    `${PULL}/checks`,
    `${PULL}/`,
    `${RXDB}/issues/9/`,
    `${RXDB}/commit/${SHA}/`
  ];
  const bad = [
    `${PULL}/blob/main/a.md`,
    `${PULL}/files/extra`,
    `${RXDB}/issues/9/blob/main/a.md`,
    `${RXDB}/commit/${SHA}/blob/main/a.md`,
    `${RXDB}/pull/abc`
  ];
  assert.deepEqual(
    await check([...ok, ...bad].map(url => `[x](${url})`)),
    bad.map((url, index) => `docs/a.md:${ok.length + index + 1}: ${UNKNOWN} → ${url}`)
  );
});

test('钉住的 SHA 必须在登记名单里：拆分源 3e75ddd35 与模板来源 bc30421ef', () => {
  assert.deepEqual(PINNED_RXDB_COMMITS, [
    '3e75ddd35af44a056dc4794555642fde17c15e35',
    'bc30421ef23bed54ea596377141a8b91e7f42eb6'
  ]);
});

test('钉了 40 位 SHA 但不在登记名单里也报错', async () => {
  const other = '0123456789abcdef0123456789abcdef01234567';
  assert.deepEqual(await check([`[别的提交](${RXDB}/blob/${other}/README.md)`]), [
    `docs/a.md:1: aiao-io/rxdb 文件引用钉的提交不在登记名单里 → ${RXDB}/blob/${other}/README.md`
  ]);
});

// J 的用例：裸 URL 后面紧跟 ASCII 标点、强调符号时，GFM 不把它们算进链接，合法引用不误报。
// 紧跟全角标点、CJK 括号与引号时，GFM（也就是 GitHub）会把它们连同后文一起算进链接：渲染出的是坏链接，照实报出来。
test('裸 URL 结尾的 ASCII 标点与强调符号不算进链接；紧跟的全角标点会被 GitHub 算进链接，报出来', async () => {
  assert.deepEqual(
    await check([
      `见 ${PULL}.`,
      `${PULL}, 已合并`,
      `${RXDB}/commit/${SHA}.`,
      `${RXDB}/tree/${SHA}.`,
      `「${PULL}」`,
      `【${PULL}】`,
      `**${PULL}**`,
      `_${PULL}_`,
      `${PULL}！`,
      `“${PULL}”`,
      `‘${PULL}’；`,
      `(${PULL})`,
      `${PULL}?`,
      `${RXDB}/blob/main/a.md**`
    ]),
    [
      `docs/a.md:5: ${SWALLOWED} → ${PULL}」`,
      `docs/a.md:6: ${SWALLOWED} → ${PULL}】`,
      `docs/a.md:9: ${SWALLOWED} → ${PULL}！`,
      `docs/a.md:10: ${SWALLOWED} → ${PULL}”`,
      `docs/a.md:11: ${SWALLOWED} → ${PULL}’；`,
      `docs/a.md:14: ${UNPINNED} → ${RXDB}/blob/main/a.md`
    ]
  );
});

// M 的用例：中文正文紧跟裸 URL。GFM 的裸 URL 一直延续到空白或 <，后文会进链接——这正是 GitHub 渲染出的链接，
// 门禁按「GitHub 渲染成什么就查什么」报出来；URL 后面留一个空格就是合法写法。
test('中文正文紧跟裸 URL 时报出 GitHub 渲染出的坏链接，留空格后通过', async () => {
  assert.deepEqual(
    await check([
      `${PULL}，已合并到 main`,
      `${PULL}。后续`,
      `${RXDB}/tree/${SHA}，里面有实现`,
      `${RXDB}/commit/${SHA}、${PULL} 都已合并`,
      `“${PULL}”`,
      `‘${RXDB}/pull/276’`,
      `（${PULL}）里`,
      `「${PULL}」中提到`,
      `${PULL} ，已合并到 main`,
      `「 ${PULL} 」中提到`
    ]),
    [
      `docs/a.md:1: ${SWALLOWED} → ${PULL}，已合并到`,
      `docs/a.md:2: ${SWALLOWED} → ${PULL}。后续`,
      `docs/a.md:3: ${SWALLOWED} → ${RXDB}/tree/${SHA}，里面有实现`,
      `docs/a.md:4: ${SWALLOWED} → ${RXDB}/commit/${SHA}、${PULL}`,
      `docs/a.md:5: ${SWALLOWED} → ${PULL}”`,
      `docs/a.md:6: ${SWALLOWED} → ${RXDB}/pull/276’`,
      `docs/a.md:7: ${SWALLOWED} → ${PULL}）里`,
      `docs/a.md:8: ${SWALLOWED} → ${PULL}」中提到`
    ]
  );
});

test('两个 URL 用 ，或 、相连：GitHub 渲染成一个坏链接，报出来；被吞进去的第二个 rxdb URL 拆出来单独检查', async () => {
  const pinned = `${RXDB}/blob/${SHA}/a.md`;
  assert.deepEqual(
    await check([
      `${pinned}，${RXDB}/blob/main/b.md`,
      `${pinned}、${RXDB}/blob/main/c.md`,
      `${RXDB}/commit/${SHA}、${PULL} 都已合并`,
      `https://example.com/x，${RXDB}/blob/main/d.md`
    ]),
    [
      `docs/a.md:1: ${SWALLOWED} → ${pinned}，${RXDB}/blob/main/b.md`,
      `docs/a.md:1: ${UNPINNED} → ${RXDB}/blob/main/b.md`,
      `docs/a.md:2: ${SWALLOWED} → ${pinned}、${RXDB}/blob/main/c.md`,
      `docs/a.md:2: ${UNPINNED} → ${RXDB}/blob/main/c.md`,
      `docs/a.md:3: ${SWALLOWED} → ${RXDB}/commit/${SHA}、${PULL}`,
      `docs/a.md:4: ${UNPINNED} → ${RXDB}/blob/main/d.md`
    ]
  );
});

// GitHub 实际渲染的取样（gh api markdown，取样日期见 fixture）：提取出的链接必须和 GitHub 渲染出的 href 一致，
// 包括裸 URL 后面紧跟的中文、全角标点被并进 href 的情况。
test('提取出的链接与 GitHub 实际渲染的 href 一致（fixture）', async () => {
  const fixture = JSON.parse(await readFile(join(import.meta.dirname, 'fixtures/github-gfm-autolinks.json'), 'utf8'));
  assert.equal(fixture.sampledAt, '2026-12-15');
  for (const { text, html } of fixture.samples) {
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map(match => decodeURI(match[1].replaceAll('&amp;', '&')));
    assert.deepEqual(renderedLinks(text), hrefs, text);
  }
});

test('URL 里配对的括号与以 _ 结尾的文件名不被误去掉', async () => {
  assert.deepEqual(
    await check([
      `${RXDB}/blob/main/docs/a_(b).md`,
      `[行内](${RXDB}/blob/main/c_(d).md)`,
      `${RXDB}/blob/main/foo_.md`,
      `${RXDB}/blob/${SHA}/foo_.md`
    ]),
    [
      `docs/a.md:1: ${UNPINNED} → ${RXDB}/blob/main/docs/a_(b).md`,
      `docs/a.md:2: ${UNPINNED} → ${RXDB}/blob/main/c_(d).md`,
      `docs/a.md:3: ${UNPINNED} → ${RXDB}/blob/main/foo_.md`
    ]
  );
});

// 以解析器结果为准：GFM 只要求裸 URL 的协议前面不是字母，所以 foo_https://… 也会渲染成链接；foohttps:// 不会。
test('_https:// 与 foo_https:// 都会渲染成链接，照查；foohttps:// 不是链接', async () => {
  assert.deepEqual(
    await check([`_${RXDB}/blob/main/y.md_`, `foo_${RXDB}/blob/main/x.md`, `foo${RXDB}/blob/main/z.md`]),
    [`docs/a.md:1: ${UNPINNED} → ${RXDB}/blob/main/y.md`, `docs/a.md:2: ${UNPINNED} → ${RXDB}/blob/main/x.md`]
  );
});

// 手写正则把这些写法里的第一个 URL 吞成一整段，第二个 URL 根本没检查（fail open）；两个合法 pull 链接挨着还会误报。
test('相邻链接、徽章、图片、加粗包裹、一行三个、; 连接、仓库根后紧跟链接：每个链接各自检查', async () => {
  const bad = name => `${RXDB}/blob/main/${name}`;
  assert.deepEqual(
    await check([
      `[a](${PULL})[b](${bad('b.md')})`,
      `[a](${PULL}),[b](${bad('c.md')})/[c](${bad('d.md')})`,
      `[![b1](https://img.shields.io/a)](${PULL})[![b2](https://img.shields.io/b)](${bad('e.md')})`,
      `![a](https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/a.png)![b](https://raw.githubusercontent.com/aiao-io/rxdb/main/b.png)`,
      `**[a](${PULL})[b](${bad('f.md')})**`,
      `[a](${PULL}) [b](${RXDB}/pull/276) [c](${bad('g.md')})`,
      `${PULL}; ${bad('h.md')}`,
      `[a](${PULL})[b](${RXDB}/pull/276)`,
      `[${'github.com/aiao-io/rxdb'}](<${bad('i.md')}>)`,
      `${RXDB}[x](${bad('j.md')})`
    ]),
    [
      `docs/a.md:1: ${UNPINNED} → ${bad('b.md')}`,
      `docs/a.md:2: ${UNPINNED} → ${bad('c.md')}`,
      `docs/a.md:2: ${UNPINNED} → ${bad('d.md')}`,
      `docs/a.md:3: ${UNPINNED} → ${bad('e.md')}`,
      `docs/a.md:4: ${UNPINNED} → https://raw.githubusercontent.com/aiao-io/rxdb/main/b.png`,
      `docs/a.md:5: ${UNPINNED} → ${bad('f.md')}`,
      `docs/a.md:6: ${UNPINNED} → ${bad('g.md')}`,
      `docs/a.md:7: ${UNPINNED} → ${bad('h.md')}`,
      `docs/a.md:9: ${UNPINNED} → ${bad('i.md')}`,
      // 仓库根后面紧跟 [，GitHub 渲染出的第一个链接是 …/rxdb[x，路径不是任何合法写法
      `docs/a.md:10: ${UNKNOWN} → ${RXDB}[x`,
      `docs/a.md:10: ${UNPINNED} → ${bad('j.md')}`
    ]
  );
});

test('协议相对的 //github.com/… 与 //raw.githubusercontent.com/… 按 https 判定', async () => {
  assert.deepEqual(
    await check([
      '[a](//github.com/aiao-io/rxdb/blob/main/a.md)',
      '![b](//raw.githubusercontent.com/aiao-io/rxdb/main/b.png)',
      `[c](//github.com/aiao-io/rxdb/blob/${SHA}/c.md)`
    ]),
    [
      `docs/a.md:1: ${UNPINNED} → //github.com/aiao-io/rxdb/blob/main/a.md`,
      `docs/a.md:2: ${UNPINNED} → //raw.githubusercontent.com/aiao-io/rxdb/main/b.png`
    ]
  );
});

test('百分号编码的中文路径照常判定', async () => {
  assert.deepEqual(
    await check([
      `[中](${RXDB}/blob/${SHA}/%E9%9C%80%E6%B1%82/a.md)`,
      `[中](${RXDB}/blob/main/%E9%9C%80%E6%B1%82/b.md)`
    ]),
    [`docs/a.md:2: ${UNPINNED} → ${RXDB}/blob/main/%E9%9C%80%E6%B1%82/b.md`]
  );
});

test('代码块与行内代码里的 rxdb URL 也查；里面的相对链接不查', async () => {
  assert.deepEqual(
    await check([
      '```yaml',
      `refs: ['${PULL}','${RXDB}/blob/main/a.md']`,
      `fetch("${RXDB}/blob/${SHA}/b.md")`,
      '[缺](missing.md)',
      '```',
      `行内 \`curl ${RXDB}/raw/main/c.sh\` 与 \`[行内](missing.md)\``,
      '',
      '    缩进代码块 //raw.githubusercontent.com/aiao-io/rxdb/main/d.md'
    ]),
    [
      `docs/a.md:2: ${UNPINNED} → ${RXDB}/blob/main/a.md`,
      `docs/a.md:6: ${UNPINNED} → ${RXDB}/raw/main/c.sh`,
      `docs/a.md:8: ${UNPINNED} → //raw.githubusercontent.com/aiao-io/rxdb/main/d.md`
    ]
  );
});

test('frontmatter 里的 URL 也查（含 YAML 单引号列表）；frontmatter 不是合法 YAML 直接报错', async () => {
  assert.deepEqual(
    await check([
      '---',
      `pr: ${PULL}`,
      `refs: ['${PULL}', '${RXDB}/blob/main/a.md']`,
      'note: 见 https://github.com/aiao-io/rxdb/tree/main，里面有实现',
      '---',
      '',
      `[正文](${RXDB}/blob/main/b.md)`
    ]),
    [
      `docs/a.md:3: ${UNPINNED} → ${RXDB}/blob/main/a.md`,
      `docs/a.md:4: ${UNPINNED} → ${RXDB}/tree/main`,
      `docs/a.md:7: ${UNPINNED} → ${RXDB}/blob/main/b.md`
    ]
  );
  const broken = await check(['---', 'refs: [', '---', 'body']);
  assert.equal(broken.length, 1);
  assert.match(broken[0], /^docs\/a\.md:2: frontmatter 不是合法的 YAML/);
});

test('html 里的 href / src 也查', async () => {
  assert.deepEqual(
    await check([
      `<a href="${RXDB}/blob/main/a.md">a</a>`,
      `<img src='https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/b.png'>`
    ]),
    [`docs/a.md:1: ${UNPINNED} → ${RXDB}/blob/main/a.md`]
  );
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
    'app/stories/story.template.md:1: 复制到 stories/<domain>/ 后链接目标不存在 → ../CONVENTIONS.md',
    'repo/requirements/reviews/review.template.md:1: 复制到 reviews/<projectKey>/ 后链接目标不存在 → README.md'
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
    'docs/epics/epic.template.md:1: 链接目标不存在 → ../gone.md'
  ]);
});

test('模板里带占位符的 rxdb 链接跳过可达性，但 SHA 检查不跳过', async () => {
  const root = await fixture({
    'docs/x.template.md': [
      `[钉住](${RXDB}/blob/${SHA}/stories/<domain>/XXX.md)`,
      `[占位 SHA](${RXDB}/blob/<sha>/a.md)`
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    `docs/x.template.md:2: ${UNPINNED} → ${RXDB}/blob/<sha>/a.md`
  ]);
});

test('仓库现状：两处需求根目录全部通过（回归护栏）', async () => {
  const root = join(import.meta.dirname, '../../..');
  assert.deepEqual(await checkRequirementLinks(root, REQUIREMENT_ROOTS), []);
});
