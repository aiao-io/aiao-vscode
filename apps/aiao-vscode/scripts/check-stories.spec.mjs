// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkStories } from './check-stories.mjs';

const story = ({ acs = ['✅', '✅'], body, ...fields } = {}) => {
  const meta = {
    id: 'US-404',
    title: '工作台',
    status: 'Done',
    priority: 'Medium',
    epic: 'epic-003-ui-developer-tools',
    created: '2026-11-02',
    updated: '2026-12-20',
    tags: '[a]',
    ...fields
  };
  const yaml = Object.entries(meta)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${value}`);
  const table = ['## 验收标准', '', '| # | 操作 | 状态 |', '| --- | --- | --- |'];
  const rows = acs.map((state, index) => `| ${index + 1} | a \\| b | ${state} |`);
  return ['---', ...yaml, '---', '', '# 标题', '', body ?? [...table, ...rows].join('\n'), ''].join('\n');
};

const overview = (rows, summary) =>
  [
    '# 状态概览',
    '',
    summary,
    '',
    '| 故事 | 状态 | 验收结果与缺项 |',
    '| --- | --- | --- |',
    ...rows.map(
      ([id, title, file, status, note = '通过。']) => `| [${id} ${title}](stories/${file}) | ${status} | ${note} |`
    ),
    ''
  ].join('\n');

const roadmap = links =>
  [
    '# 路线图',
    '',
    '## 当前任务顺序',
    '',
    ...links.map(link => `- [x](stories/${link})`),
    '',
    '## 边界备忘',
    '',
    '[x](stories/US-404-a.md)'
  ].join('\n');

const DONE = ['US-404', '工作台', 'US-404-a.md', 'Done'];
const VALID = {
  'stories/US-404-a.md': story(),
  'stories/US-404-research.md': '# 研究，没有 frontmatter，不是故事',
  'stories/story.template.md': '---\nid: VSCODE-US-XXX\n---\n',
  'status-overview.md': overview([DONE], '共 1 条正式故事，1 条 Done。'),
  'roadmap.md': roadmap([])
};

async function check(files) {
  const root = await mkdtemp(join(tmpdir(), 'vscode-stories-'));
  for (const [path, content] of Object.entries({ ...VALID, ...files })) {
    if (content === undefined) continue;
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return checkStories(root);
}

/** 单条故事的检查：总览与路线图跟着故事的状态走，只看故事本身的错。 */
const checkOne = async fields =>
  (await check({ 'stories/US-404-a.md': story(fields) })).filter(error => error.startsWith('stories/'));

test('合规的故事、总览与路线图通过；研究文档与模板不算故事', async () => {
  assert.deepEqual(await check({}), []);
});

test('frontmatter：缺字段、未知状态与优先级、无效或倒置的日期都报错', async () => {
  assert.deepEqual(await checkOne({ title: undefined }), ['stories/US-404-a.md: frontmatter 缺少 title']);
  assert.deepEqual(await checkOne({ status: 'Finished' }), [
    'stories/US-404-a.md: status 只能是 Backlog / In Progress / In Review / Done / Blocked → Finished'
  ]);
  assert.deepEqual(await checkOne({ priority: 'P1' }), [
    'stories/US-404-a.md: priority 只能是 High / Medium / Low → P1'
  ]);
  assert.deepEqual(await checkOne({ updated: '2026-02-30' }), [
    'stories/US-404-a.md: updated 不是有效日期 → 2026-02-30'
  ]);
  assert.deepEqual(await checkOne({ created: '2026-12-21' }), [
    'stories/US-404-a.md: updated（2026-12-20）早于 created（2026-12-21）'
  ]);
  assert.deepEqual(await checkOne({ title: '"未闭合' }).then(errors => errors.map(error => error.split('：')[0])), [
    'stories/US-404-a.md: frontmatter 不是有效的 YAML'
  ]);
});

test('编号：与文件名一致且唯一；存量编号只有 US-404～US-413，新故事的史诗必须存在', async () => {
  assert.deepEqual(await checkOne({ id: 'US-405' }), ['stories/US-404-a.md: id 与文件名不一致 → US-405']);
  assert.deepEqual(await check({ 'stories/US-404-b.md': story() }), [
    'stories/US-404-b.md: id 与 stories/US-404-a.md 重复 → US-404'
  ]);
  const rows = [DONE, ['US-414', '新', 'US-414-a.md', 'Done']];
  const two = { 'status-overview.md': overview(rows, '共 2 条正式故事，2 条 Done。') };
  assert.deepEqual(await check({ ...two, 'stories/US-414-a.md': story({ id: 'US-414', title: '新' }) }), [
    'stories/US-414-a.md: 新故事用 VSCODE-US-XXX 编号，只有存量的 US-404～US-413 保留原编号 → US-414'
  ]);
  const file = 'stories/runtime/VSCODE-US-101-a.md';
  const added = {
    'status-overview.md': overview(
      [DONE, ['VSCODE-US-101', '新', 'runtime/VSCODE-US-101-a.md', 'Done']],
      '共 2 条正式故事，2 条 Done。'
    )
  };
  const fresh = story({ id: 'VSCODE-US-101', title: '新', epic: 'VSCODE-EPIC-001' });
  assert.deepEqual(await check({ ...added, [file]: fresh }), [`${file}: epic 在 epics/ 里不存在 → VSCODE-EPIC-001`]);
  assert.deepEqual(
    await check({ ...added, [file]: fresh, 'epics/VSCODE-EPIC-001.md': '---\nid: VSCODE-EPIC-001\n---\n' }),
    []
  );
});

test('Done 的故事不能有未通过的 AC；In Review 必须还有未通过的 AC', async () => {
  assert.deepEqual(await checkOne({ acs: ['✅', '⚠️', '⬜'] }), [
    'stories/US-404-a.md: 状态是 Done，但还有 2 条 AC 未通过（AC 2、3）'
  ]);
  assert.deepEqual(await checkOne({ status: 'In Review' }), [
    'stories/US-404-a.md: 状态是 In Review，但 AC 已全部通过，应改成 Done'
  ]);
  assert.deepEqual(await checkOne({ status: 'In Progress', acs: ['✅', '⬜'] }), []);
});

test('AC 的状态符号、编号与缺失都核对；编号列表与「行为 / 证据 / 状态」表同样算 AC', async () => {
  assert.deepEqual(await checkOne({ acs: ['✅', '通过'] }), [
    'stories/US-404-a.md: AC 2 的状态只能是 ✅ / ⚠️ / ⬜ → 通过'
  ]);
  assert.deepEqual(await checkOne({ body: '## 验收\n\n没有表格' }), [
    'stories/US-404-a.md: 没有验收标准（「## 验收」或「## 验收标准」下的状态表或编号列表）'
  ]);
  const duplicated = [
    '## 验收标准',
    '',
    '| # | 操作 | 状态 |',
    '| --- | --- | --- |',
    '| 1 | a | ✅ |',
    '| 1 | b | ✅ |'
  ];
  assert.deepEqual(await checkOne({ body: duplicated.join('\n') }), ['stories/US-404-a.md: AC 编号重复 → 1']);
  assert.deepEqual(await checkOne({ body: '## 验收标准\n\n1. ✅ 甲\n2. ⚠️ 乙' }), [
    'stories/US-404-a.md: 状态是 Done，但还有 1 条 AC 未通过（AC 2）'
  ]);
  const behaviours = [
    '## 验收',
    '',
    '| 行为 | 证据 | 状态 |',
    '| --- | --- | --- |',
    '| 甲 | x | ✅ |',
    '| 乙 | y | ⬜ |',
    '',
    '## 历史验收记录',
    '',
    '| 行为 | 状态 |',
    '| --- | --- |',
    '| 旧 | ⬜ |'
  ];
  assert.deepEqual(await checkOne({ body: behaviours.join('\n') }), [
    'stories/US-404-a.md: 状态是 Done，但还有 1 条 AC 未通过（AC 2）'
  ]);
});

test('验收标准在别处的存量故事要登记，不能静默跳过', async () => {
  const rows = [['US-412', '工作台', 'US-412-a.md', 'Done']];
  const files = {
    'stories/US-404-a.md': undefined,
    'status-overview.md': overview(rows, '共 1 条正式故事，1 条 Done。'),
    'roadmap.md': roadmap([]).replace('US-404-a.md', 'US-412-a.md')
  };
  assert.deepEqual(
    await check({ ...files, 'stories/US-412-a.md': story({ id: 'US-412', body: '以桌面侧故事为准' }) }),
    []
  );
});

test('总览：故事缺行、多行、标题或状态不符、合计不符都报错', async () => {
  const at = async (rows, summary = '共 1 条正式故事，1 条 Done。') =>
    check({ 'status-overview.md': overview(rows, summary) });
  assert.deepEqual(await at([]), ['status-overview.md: 缺少故事 US-404']);
  assert.deepEqual(await at([DONE, DONE]), ['status-overview.md: US-404 出现了 2 次']);
  assert.deepEqual(await at([['US-404', '旧标题', 'US-404-a.md', 'Done']]), [
    'status-overview.md: US-404 的标题与 YAML 不一致 → 旧标题'
  ]);
  assert.deepEqual(await at([['US-404', '工作台', 'US-404-a.md', 'In Review']]), [
    'status-overview.md: US-404 的状态与 YAML（Done）不一致 → In Review'
  ]);
  assert.deepEqual(await at([DONE], '共 2 条正式故事，1 条 Done，1 条 In Review。'), [
    'status-overview.md: 合计与 YAML 不一致，应为「共 1 条正式故事，1 条 Done。」'
  ]);
  assert.deepEqual(await at([DONE, ['US-405', '别的', 'US-405-a.md', 'Done']]), [
    'status-overview.md: US-405 没有对应的故事文件'
  ]);
});

test('总览里写的通过数与待验 AC 编号要和故事一致', async () => {
  const at = note =>
    check({
      'stories/US-404-a.md': story({ status: 'In Review', acs: ['✅', '⚠️', '⬜'] }),
      'status-overview.md': overview(
        [['US-404', '工作台', 'US-404-a.md', 'In Review', note]],
        '共 1 条正式故事，1 条 In Review。'
      ),
      'roadmap.md': roadmap(['US-404-a.md'])
    });
  assert.deepEqual(await at('1/3 项通过。待验证（AC 2、3）。'), []);
  assert.deepEqual(await at('2/3 项通过。待验证（AC 2、3）。'), [
    'status-overview.md: US-404 应为 1/3 项通过 → 2/3 项通过'
  ]);
  assert.deepEqual(await at('1/3 项通过。待验证（AC 2）。'), [
    'status-overview.md: US-404 未通过的 AC 应为 2、3 → AC 2'
  ]);
  assert.deepEqual(await at('待验证。'), ['status-overview.md: US-404 还没完成，要写明「1/3 项通过」']);
});

test('路线图的当前任务只列没做完的故事，且不能漏', async () => {
  assert.deepEqual(await check({ 'roadmap.md': roadmap(['US-404-a.md']) }), [
    'roadmap.md: 「当前任务顺序」里还列着已经 Done 的 US-404'
  ]);
  const open = {
    'stories/US-404-a.md': story({ status: 'In Progress', acs: ['⬜'] }),
    'status-overview.md': overview(
      [['US-404', '工作台', 'US-404-a.md', 'In Progress', '0/1 项通过。']],
      '共 1 条正式故事，1 条 In Progress。'
    )
  };
  assert.deepEqual(await check(open), ['roadmap.md: 「当前任务顺序」缺少未完成的 US-404（In Progress）']);
});

test('仓库现状：故事、总览与路线图一致（回归护栏）', async () => {
  assert.deepEqual(await checkStories(join(import.meta.dirname, '../requirements')), []);
});
