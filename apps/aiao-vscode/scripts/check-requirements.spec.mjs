// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  checkRequirementLinks,
  PINNED_AIAO_COMMITS,
  PINNED_RXDB_COMMITS,
  REQUIREMENT_ROOTS
} from './check-requirements.mjs';

const SHA = '3e75ddd35af44a056dc4794555642fde17c15e35';
const RXDB = 'https://github.com/aiao-io/rxdb';
const PULL = `${RXDB}/pull/275`;

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'vscode-requirements-'));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

/** 检查一个文件（默认 docs/a.md），返回违规项。 */
async function check(lines, name = 'docs/a.md') {
  const root = await fixture({ [name]: lines.join('\n') });
  return checkRequirementLinks(root, ['docs']);
}

/** 违规项里的「文件:行号: 原因」部分，按行号排好；原因取冒号前的类别，省掉修正提示与原文片段。 */
const kinds = errors => errors.map(error => error.replace(/^([^:]+:\d+): aiao-io\/rxdb (\S+?)：.*$/, '$1 $2'));
const UNPINNED = '文件引用没有钉40位提交SHA';
const UNREGISTERED = '文件引用钉的提交不在登记名单里';
const DOT = '路径里有点段';
const UNKNOWN = '链接无法识别';

test('相对链接指向不存在的文件即报错（带行号），存在的文件与目录通过；代码里的不检查', async () => {
  const root = await fixture({
    'docs/a.md': [
      '[有](b.md) [目录](sub/) [锚点](b.md#标题)',
      '[缺](missing.md) [本页](#x)',
      '[r]: gone.md',
      '```md',
      '[示例](missing.md)',
      '```',
      '`[行内](missing.md)`'
    ].join('\n'),
    'docs/b.md': '# 标题',
    'docs/sub/c.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md:2: 链接目标不存在 → missing.md',
    'docs/a.md:3: 链接目标不存在 → gone.md'
  ]);
});

test('报错带文件、行号、原因、修正提示与原文片段', async () => {
  const errors = await check(['', `见 [文档](${RXDB}/blob/main/a.md)`]);
  assert.equal(errors.length, 1);
  assert.match(
    errors[0],
    /^docs\/a\.md:2: aiao-io\/rxdb 文件引用没有钉40位提交SHA：.*PINNED_RXDB_COMMITS.* → https:\/\/github\.com\/aiao-io\/rxdb\/blob\/main\/a\.md$/
  );
});

test('钉住的 SHA 必须在登记名单里：拆分源 3e75ddd35 与模板来源 bc30421ef', async () => {
  assert.deepEqual(PINNED_RXDB_COMMITS, [
    '3e75ddd35af44a056dc4794555642fde17c15e35',
    'bc30421ef23bed54ea596377141a8b91e7f42eb6'
  ]);
  assert.deepEqual(
    kinds(
      await check([
        `[钉住](${RXDB}/blob/${SHA}/a.md) [目录](${RXDB}/tree/${SHA}/docs) [blame](${RXDB}/blame/${SHA}/a.md)`,
        `[分支](${RXDB}/blob/main/a.md)`,
        `[短 SHA](${RXDB}/tree/3e75ddd35/docs)`,
        `[别的提交](${RXDB}/blob/0123456789abcdef0123456789abcdef01234567/a.md)`,
        `[大写 SHA](${RXDB}/blob/${SHA.toUpperCase()}/a.md)`
      ])
    ),
    ['docs/a.md:2 ' + UNPINNED, 'docs/a.md:3 ' + UNPINNED, 'docs/a.md:4 ' + UNREGISTERED]
  );
});

// 前几轮审查列出的写法：引用式定义、尖括号自动链接、裸 URL、raw.githubusercontent.com、大小写变体、
// 不带路径的 tree/<ref>、www.、协议相对、没有协议、行内代码与代码块、frontmatter、HTML 属性。
test('不论写法、也不论 GitHub 是否渲染成链接，每一处都检查', async () => {
  assert.deepEqual(
    kinds(
      await check([
        '---',
        `refs: ['${PULL}', '${RXDB}/blob/main/a.md']`,
        '---',
        `[r]: ${RXDB}/blob/main/a.md`,
        `<${RXDB}/raw/main/a.md>`,
        `裸链接 ${RXDB}/tree/main/docs`,
        '[raw](https://raw.githubusercontent.com/aiao-io/rxdb/main/a.md)',
        '[大小写](HTTPS://GitHub.com/Aiao-io/RxDB/blob/main/a.md)',
        `[无路径](${RXDB}/tree/main)`,
        'www.github.com/aiao-io/rxdb/blob/main/a.md',
        '[协议相对](//github.com/aiao-io/rxdb/blob/main/a.md)',
        '没有协议 github.com/aiao-io/rxdb/blob/main/a.md',
        `行内 \`curl ${RXDB}/raw/main/c.sh\``,
        '```yaml',
        `url: "${RXDB}/blob/main/d.md"`,
        '```',
        `<img src="${RXDB}/raw/main/e.png">`
      ])
    ),
    [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 17].map(line => `docs/a.md:${line} ${UNPINNED}`)
  );
});

// model-design#7 第七轮：解析器模拟渲染漏判的 6 类写法。
test('未闭合的 [ 后面跟裸 URL', async () => {
  assert.deepEqual(kinds(await check([`[见 ${RXDB}/blob/main/a.md`])), ['docs/a.md:1 ' + UNPINNED]);
});

test('HTML 块（details、div、td）里的裸 URL', async () => {
  assert.deepEqual(
    kinds(
      await check([
        '<details>',
        `${RXDB}/blob/main/a.md`,
        '</details>',
        `<div>${RXDB}/blob/main/b.md</div>`,
        `<table><tr><td>${RXDB}/blob/main/c.md</td></tr></table>`
      ])
    ),
    ['docs/a.md:2 ' + UNPINNED, 'docs/a.md:4 ' + UNPINNED, 'docs/a.md:5 ' + UNPINNED]
  );
});

test('实体编码（&#104;ttps、&#47;、命名实体）、开头带空白、用 \\ 代替 / 的 href', async () => {
  assert.deepEqual(
    kinds(
      await check([
        '<a href="&#104;ttps://github.com/aiao-io/rxdb/blob/main/a.md">a</a>',
        '<a href="https://github.com&#47;aiao-io&#x2F;rxdb&sol;blob&#47;main&#47;b.md">b</a>',
        '<a href="https://github&period;com/aiao-io/rxdb/blob/main/c.md">c</a>',
        `<a href="  ${RXDB}/blob/main/d.md">d</a>`,
        '<a href="https:\\\\github.com\\aiao-io\\rxdb\\blob\\main\\e.md">e</a>',
        `<a href="${RXDB}/blob/${SHA}/&#46;&#46;/&#46;&#46;/blob/main/f.md">f</a>`
      ])
    ),
    [1, 2, 3, 4, 5].map(line => `docs/a.md:${line} ${UNPINNED}`).concat(['docs/a.md:6 ' + DOT])
  );
});

test('srcset 里的每个 URL', async () => {
  assert.deepEqual(
    kinds(
      await check([
        `<img srcset="https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/a.png 1x, https://raw.githubusercontent.com/aiao-io/rxdb/main/b.png 2x, https://raw.githubusercontent.com/aiao-io/rxdb/dev/c.png 3x">`
      ])
    ),
    ['docs/a.md:1 ' + UNPINNED, 'docs/a.md:1 ' + UNPINNED]
  );
});

test('百分号编码的 owner / repo / 路径', async () => {
  assert.deepEqual(
    kinds(
      await check([
        'https://github.com/%61iao-io/%72xdb/blob/main/a.md',
        'https://github.com/aiao-io/rxdb/%62lob/main/b.md',
        `https://github.com/aiao-io/rxdb/blob/${SHA}/%E9%9C%80%E6%B1%82.md`,
        `[中](${RXDB}/blob/main/%E9%9C%80%E6%B1%82/c.md)`
      ])
    ),
    ['docs/a.md:1 ' + UNPINNED, 'docs/a.md:2 ' + UNPINNED, 'docs/a.md:4 ' + UNPINNED]
  );
});

// 前 4 段里出现 . 或 .. 一律报错：放行页面后面跟 /../.. 实际指向未钉提交的文件。
test('点段伪装：pull/275/../../blob、%2e%2e、actions/runs/1/../..、issues/9/../..、裸 URL 截断点后的 /../..', async () => {
  assert.deepEqual(
    kinds(
      await check([
        `${PULL}/../../blob/main/a.md`,
        `${PULL}/%2e%2e/%2e%2e/blob/main/a.md`,
        `${RXDB}/actions/runs/1/../../../blob/main/a.md`,
        `${RXDB}/issues/9/../../tree/main`,
        `${RXDB}/./blob/main/a.md`,
        `${RXDB}/blob/${SHA}/../../tree/main`
      ])
    ),
    [1, 2, 3, 4, 5, 6].map(line => `docs/a.md:${line} ${DOT}`)
  );
});

test('相邻链接、徽章、图片、加粗包裹、一行多个、; 与 ， 连接、YAML 列表：每一处单独判定', async () => {
  const bad = name => `${RXDB}/blob/main/${name}`;
  assert.deepEqual(
    kinds(
      await check([
        `[a](${PULL})[b](${bad('b.md')})`,
        `[a](${PULL}),[b](${bad('c.md')})/[c](${bad('d.md')})`,
        `[![b1](https://img.shields.io/a)](${PULL})[![b2](https://img.shields.io/b)](${bad('e.md')})`,
        `![a](https://raw.githubusercontent.com/aiao-io/rxdb/${SHA}/a.png)![b](https://raw.githubusercontent.com/aiao-io/rxdb/main/b.png)`,
        `**[a](${PULL})[b](${bad('f.md')})**`,
        `${PULL}; ${bad('g.md')}；${bad('h.md')}，${bad('i.md')}`,
        `- ['${PULL}','${bad('j.md')}']`,
        `[github.com/aiao-io/rxdb](<${bad('k.md')}>)`,
        `${RXDB}[x](${bad('l.md')})`
      ])
    ),
    [
      'docs/a.md:1 ' + UNPINNED,
      'docs/a.md:2 ' + UNPINNED,
      'docs/a.md:2 ' + UNPINNED,
      'docs/a.md:3 ' + UNPINNED,
      'docs/a.md:4 ' + UNPINNED,
      'docs/a.md:5 ' + UNPINNED,
      'docs/a.md:6 ' + UNPINNED,
      'docs/a.md:6 ' + UNPINNED,
      'docs/a.md:6 ' + UNPINNED,
      'docs/a.md:7 ' + UNPINNED,
      'docs/a.md:8 ' + UNPINNED,
      'docs/a.md:9 ' + UNPINNED
    ]
  );
});

test('合法写法不误报：相邻 pull、仓库根、放行页面与子页、钉了 SHA 的中文路径', async () => {
  assert.deepEqual(
    await check([
      `[a](${PULL})[b](${RXDB}/pull/276)`,
      `${RXDB} ${RXDB}/ ${RXDB}#readme ${RXDB}?tab=readme-ov-file <${RXDB}> (${RXDB})`,
      `${PULL} ，已合并到 main；${RXDB}/issues/3#issuecomment-1 、${RXDB}/commit/${SHA} 。`,
      `“ ${PULL} ”**${PULL}** _${PULL}_ ${PULL}.`,
      `${PULL}/files ${PULL}/commits ${PULL}/checks ${PULL}/ ${RXDB}/actions/runs/123`,
      `${RXDB}/blob/${SHA}/a.md，里面有实现 ${RXDB}/tree/${SHA}`,
      `${RXDB}/blob/${SHA}/%E9%9C%80%E6%B1%82/需求.md`
    ]),
    []
  );
});

// 最后一段末尾的句末标点、强调符号不算；中间的段原样判定，点段在去掉标点之前查。
test('只有最后一段末尾的标点不算，不能借此藏住点段或改变中间的段', async () => {
  assert.deepEqual(
    kinds(
      await check([
        `${RXDB}/tree/${SHA}. ${RXDB}/blob/${SHA}/a.md; ${PULL}!`,
        `${RXDB}/blob/main.`,
        `${PULL}.../blob/main`,
        `${PULL}/..`,
        `${RXDB}/blob/${SHA}*/a.md`
      ])
    ),
    ['docs/a.md:2 ' + UNPINNED, 'docs/a.md:3 ' + UNKNOWN, 'docs/a.md:4 ' + DOT, 'docs/a.md:5 ' + UNPINNED]
  );
});

test('放行页面限定段数，子页走白名单，其余报无法识别', async () => {
  assert.deepEqual(
    kinds(
      await check([
        `${PULL}/blob/main/a.md`,
        `${PULL}/files/extra`,
        `${RXDB}/issues/9/blob`,
        `${RXDB}/commit/${SHA}/blob`,
        `${RXDB}/commit/3e75ddd35`,
        `${RXDB}/pull/abc`,
        `${RXDB}/actions/runs/1/job`,
        `${RXDB}/releases/tag/v1`,
        `${RXDB}/pulls`
      ])
    ),
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map(line => `docs/a.md:${line} ${UNKNOWN}`)
  );
});

// P 补充（GitHub 实测能打开）：owner、repo 之间允许多个斜杠；路径里连续的 / 折叠成一个。
test('owner / repo 之间的多个斜杠与路径里的空段都按 GitHub 的实际行为折叠', async () => {
  assert.deepEqual(
    kinds(
      await check([
        'https://github.com//aiao-io//rxdb/tree/main',
        'https://raw.githubusercontent.com///aiao-io/rxdb//main/a.md',
        `${RXDB}//blob/main/a.md`,
        `${RXDB}//blob//${SHA}//a.md ${RXDB}///pull//275 https://github.com/aiao-io//rxdb//`
      ])
    ),
    ['docs/a.md:1 ' + UNPINNED, 'docs/a.md:2 ' + UNPINNED, 'docs/a.md:3 ' + UNPINNED]
  );
});

// 段一直读到边界字符（/、空白、?、#、< > " ' ` ( ) [ ] { } |），段里可以有非 ASCII 字符；点段检测覆盖整条路径。
test('段读到边界字符为止，非 ASCII 不截断；任何位置的点段都报错', async () => {
  assert.deepEqual(
    kinds(
      await check([
        `${PULL}中/../../blob/main/a.md`,
        `${RXDB}/blob/${SHA}/a/b/c/../../../../tree/main`,
        `${RXDB}/blob/${SHA}/a/b/c/d/%2e%2e/x`,
        `${RXDB}/blob/${SHA}/a/b/c/d/%252e%252e/x`
      ])
    ),
    ['docs/a.md:1 ' + DOT, 'docs/a.md:2 ' + DOT, 'docs/a.md:3 ' + DOT]
  );
});

// pull/275，已合并 的第 2 段是「275，已合并」：GitHub 也会把这些字并进链接，渲染出的是坏链接，修法是在 URL 后加空格。
test('URL 后面紧跟中文或全角标点：报无法识别并提示在 URL 后加空格', async () => {
  const errors = await check([
    `${PULL}，已合并到 main`,
    `“${PULL}”`,
    `（${PULL}）里`,
    `「${PULL}」中提到`,
    `${RXDB}/commit/${SHA}。`,
    `${RXDB}/tree/main，见`
  ]);
  assert.deepEqual(kinds(errors), [
    'docs/a.md:1 ' + UNKNOWN,
    'docs/a.md:2 ' + UNKNOWN,
    'docs/a.md:3 ' + UNKNOWN,
    'docs/a.md:4 ' + UNKNOWN,
    'docs/a.md:5 ' + UNKNOWN,
    'docs/a.md:6 ' + UNPINNED
  ]);
  for (const error of errors) assert.match(error, /在 URL 后面加空格/, error);
  assert.match(errors[0], / → https:\/\/github\.com\/aiao-io\/rxdb\/pull\/275，已合并到$/);
});

test('rxdb-test、rxdb.git、notgithub.com、github.community 不误扫', async () => {
  assert.deepEqual(
    await check([
      'https://github.com/aiao-io/rxdb-test/blob/main/a.md',
      'https://github.com/aiao-io/rxdb.git',
      'https://github.com/aiao-io/rxdb_x/blob/main/a.md',
      'https://notgithub.com/aiao-io/rxdb/blob/main/a.md',
      'https://my-github.com/aiao-io/rxdb/blob/main/a.md',
      'https://raw.githubusercontent.com.evil/aiao-io/rxdb/main/a.md',
      'https://github.com/aiao-io/rxdbx/blob/main/a.md'
    ]),
    []
  );
});

// 平台仓库从 aiao-io/rxdb 迁到 aiao-io/aiao（0.0.30 起）：新仓库的链接同样要钉登记过的 SHA，两边的名单互不通用。
test('aiao-io/aiao 与 aiao-io/rxdb 一样检查，各用各的登记名单', async () => {
  const AIAO = 'https://github.com/aiao-io/aiao';
  const RELEASE = '555ccb5a68171c8db7c1cc2ae2eb78eb41c8a996';
  assert.deepEqual(PINNED_AIAO_COMMITS, [RELEASE]);
  const errors = await check([
    `[发布](${AIAO}/blob/${RELEASE}/website/docs/migration/package-rename.md) [根](${AIAO}) [PR](${AIAO}/pull/1)`,
    `[分支](${AIAO}/blob/main/CHANGELOG.md)`,
    `[借用 rxdb 的 SHA](${AIAO}/blob/${SHA}/a.md)`,
    `[借用 aiao 的 SHA](${RXDB}/blob/${RELEASE}/a.md)`,
    '[raw](https://raw.githubusercontent.com/AIAO-IO/Aiao/main/a.md)',
    '[兄弟仓库](https://github.com/aiao-io/aiao-vscode/blob/main/a.md) https://github.com/aiao-io/aiao-desktop/tree/main'
  ]);
  assert.deepEqual(
    errors.map(error => error.replace(/^([^:]+:\d+): (aiao-io\/\S+) (\S+?)：.*$/, '$1 $2 $3')),
    [
      `docs/a.md:2 aiao-io/aiao ${UNPINNED}`,
      `docs/a.md:3 aiao-io/aiao ${UNREGISTERED}`,
      `docs/a.md:4 aiao-io/rxdb ${UNREGISTERED}`,
      `docs/a.md:5 aiao-io/aiao ${UNPINNED}`
    ]
  );
  assert.match(errors[0], /PINNED_AIAO_COMMITS/);
  assert.match(errors[2], /PINNED_RXDB_COMMITS/);
});

// 只有模板文件允许 ref 写成占位符（<…> 或 XXX）。
test('模板占位符：模板里的 <…> / XXX ref 放行，普通文档里照样报错', async () => {
  const lines = [
    `[a](${RXDB}/blob/<sha>/a.md)`,
    `[b](https://raw.githubusercontent.com/aiao-io/rxdb/XXX/b.md)`,
    `[c](${RXDB}/blob/main/c.md)`
  ];
  assert.deepEqual(kinds(await check(lines, 'docs/x.template.md')), ['docs/x.template.md:3 ' + UNPINNED]);
  assert.deepEqual(
    kinds(await check(lines)),
    [1, 2, 3].map(line => `docs/a.md:${line} ${UNPINNED}`)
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

test('模板里的相对占位链接（<…>、XXX、*、...）跳过可达性；模板里的其它相对链接照常检查', async () => {
  const root = await fixture({
    'docs/epics/epic.template.md':
      '[故事](../stories/<domain>/VSCODE-US-XXX-*.md) [文档](...) [约定](../CONVENTIONS.md) [缺](../gone.md)',
    'docs/CONVENTIONS.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/epics/epic.template.md:1: 链接目标不存在 → ../gone.md'
  ]);
});

test('仓库现状：两处需求根目录全部通过（回归护栏）', async () => {
  const root = join(import.meta.dirname, '../../..');
  assert.deepEqual(await checkRequirementLinks(root, REQUIREMENT_ROOTS), []);
});
