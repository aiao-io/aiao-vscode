// 故事元数据门禁：由 check-requirements.mjs 调用（pnpm nx run aiao-vscode:requirements-check）。
//
// 故事的 YAML `status` 是唯一真相源，这里核对三件事：故事自身是否成立（frontmatter、编号、AC 与状态对得上），
// status-overview.md 的逐条状态、标题、AC 进度与合计是否跟着它走，roadmap.md 的当前任务是否正好是没做完的故事。
// 存量故事 US-404～US-413 保留 aiao-io/rxdb 的编号与史诗，按原样放行；新故事必须是 VSCODE-US-XXX。
import { readdir, readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { parse } from 'yaml';

const FIELDS = ['id', 'title', 'status', 'priority', 'epic', 'created', 'updated', 'tags'];
const STATUSES = ['Backlog', 'In Progress', 'In Review', 'Done', 'Blocked'];
const PRIORITIES = ['High', 'Medium', 'Low'];
const AC_STATES = ['✅', '⚠️', '⬜'];
const FILE_ID = /^((?:VSCODE-)?US-\d{3})-/;
const NEW_ID = /^VSCODE-US-\d{3}$/;
const LEGACY_IDS = Array.from({ length: 10 }, (_, index) => `US-${404 + index}`);
const LEGACY_EPIC = 'epic-003-ui-developer-tools';
/** 验收标准写在别的仓库、本仓库只留索引的存量故事，值是那边的故事编号。 */
const EXTERNAL_ACCEPTANCE = { 'US-412': 'ADESK-US-208' };
const CURRENT_TASKS = '当前任务顺序';

async function markdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true });
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.md') && !entry.name.endsWith('.template.md'))
    .map(entry => join(entry.parentPath, entry.name))
    .sort();
}

/** 表格一行的单元格；`\|` 是单元格里的字面竖线。 */
const cells = line =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(cell => cell.trim());

/** 二级标题（完全匹配）下面、到下一个二级标题为止的行；没有这个标题时为空。 */
function section(lines, titles) {
  const start = lines.findIndex(line => titles.includes(line.replace(/^## /, '')) && line.startsWith('## '));
  if (start === -1) return [];
  const length = lines.slice(start + 1).findIndex(line => line.startsWith('## '));
  return length === -1 ? lines.slice(start + 1) : lines.slice(start + 1, start + 1 + length);
}

/**
 * 故事的验收标准：末列是「状态」的表（首列是 `#` 时用它编号，否则按出现顺序），或「1. ✅ …」编号列表。
 * @returns {{ id: string, state: string }[]}
 */
export function acceptanceCriteria(text) {
  const criteria = [];
  let header;
  for (const line of section(text.split('\n'), ['验收标准', '验收'])) {
    const item = /^(\d+)\. (\S+)/.exec(line);
    if (item && AC_STATES.includes(item[2])) criteria.push({ id: item[1], state: item[2] });
    if (!line.startsWith('|')) {
      header = undefined;
      continue;
    }
    const row = cells(line);
    if (!header) header = row;
    else if (header.at(-1) === '状态' && !/^:?-+:?$/.test(row[0]))
      criteria.push({ id: header[0] === '#' ? row[0] : String(criteria.length + 1), state: row.at(-1) });
  }
  return criteria;
}

const validDate = text => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
};

/** frontmatter 的错误；后面的检查都要用这些字段，有错时先修它。 */
function metadataErrors(meta) {
  const missing = FIELDS.filter(field => meta[field] === undefined || meta[field] === null);
  if (missing.length) return [`frontmatter 缺少 ${missing.join('、')}`];
  const errors = [];
  if (!STATUSES.includes(meta.status)) errors.push(`status 只能是 ${STATUSES.join(' / ')} → ${meta.status}`);
  if (!PRIORITIES.includes(meta.priority)) errors.push(`priority 只能是 ${PRIORITIES.join(' / ')} → ${meta.priority}`);
  const invalid = ['created', 'updated'].filter(field => !validDate(meta[field]));
  errors.push(...invalid.map(field => `${field} 不是有效日期 → ${meta[field]}`));
  if (!invalid.length && meta.updated < meta.created)
    errors.push(`updated（${meta.updated}）早于 created（${meta.created}）`);
  return errors;
}

/** 编号与史诗：存量故事保留原样，新故事用本应用的编号，史诗必须存在。 */
function identityErrors(meta, epics) {
  if (LEGACY_IDS.includes(meta.id))
    return meta.epic === LEGACY_EPIC ? [] : [`存量故事的 epic 应为 ${LEGACY_EPIC} → ${meta.epic}`];
  if (!NEW_ID.test(meta.id)) return [`新故事用 VSCODE-US-XXX 编号，只有存量的 US-404～US-413 保留原编号 → ${meta.id}`];
  return epics.has(meta.epic) ? [] : [`epic 在 epics/ 里不存在 → ${meta.epic}`];
}

const pendingOf = criteria => criteria.filter(({ state }) => state !== '✅').map(({ id }) => id);

function acceptanceErrors(meta, criteria) {
  if (EXTERNAL_ACCEPTANCE[meta.id]) return [];
  if (!criteria.length) return ['没有验收标准（「## 验收」或「## 验收标准」下的状态表或编号列表）'];
  const errors = criteria
    .filter(({ state }) => !AC_STATES.includes(state))
    .map(({ id, state }) => `AC ${id} 的状态只能是 ${AC_STATES.join(' / ')} → ${state}`);
  const ids = criteria.map(({ id }) => id);
  const repeated = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  errors.push(...[...repeated].map(id => `AC 编号重复 → ${id}`));
  if (errors.length) return errors;
  const pending = pendingOf(criteria);
  if (meta.status === 'Done' && pending.length)
    return [`状态是 Done，但还有 ${pending.length} 条 AC 未通过（AC ${pending.join('、')}）`];
  if (meta.status === 'In Review' && !pending.length) return ['状态是 In Review，但 AC 已全部通过，应改成 Done'];
  return [];
}

/** 当前承诺范围里的 AC：`candidate_acs` 登记的候选项不算。 */
const committed = (meta, criteria) => {
  const candidates = new Set((meta.candidate_acs ?? []).map(String));
  return criteria.filter(({ id }) => !candidates.has(id));
};

function parseFrontmatter(yaml) {
  try {
    return { meta: parse(yaml) ?? {} };
  } catch (error) {
    return { error: `frontmatter 不是有效的 YAML：${error.message.split('\n')[0]}` };
  }
}

const ignoreMissing = error => {
  if (error.code === 'ENOENT') return [];
  throw error;
};

/** 读出全部故事；没有 frontmatter 的是同目录的研究或证据文档，不算故事。 */
async function readStories(root) {
  const stories = new Map();
  const errors = [];
  const epicFiles = await markdownFiles(join(root, 'epics')).catch(ignoreMissing);
  const epics = new Set(epicFiles.map(file => basename(file, '.md')));

  /** 登记一条 frontmatter 有效的故事，返回它的错误；编号冲突的不登记，免得派生视图跟着报一遍。 */
  const register = (file, meta, text) => {
    if (meta.id !== FILE_ID.exec(basename(file))?.[1]) return [`id 与文件名不一致 → ${meta.id}`];
    if (stories.has(meta.id)) return [`id 与 ${stories.get(meta.id).file} 重复 → ${meta.id}`];
    const criteria = committed(meta, acceptanceCriteria(text));
    stories.set(meta.id, { file, meta, criteria });
    return [...identityErrors(meta, epics), ...acceptanceErrors(meta, criteria)];
  };

  for (const path of await markdownFiles(join(root, 'stories'))) {
    const text = await readFile(path, 'utf8');
    const yaml = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
    if (yaml === undefined) continue;
    const file = relative(root, path);
    const { meta, error } = parseFrontmatter(yaml);
    const invalid = error ? [error] : metadataErrors(meta);
    const found = invalid.length ? invalid : register(file, meta, text);
    errors.push(...found.map(message => `${file}: ${message}`));
  }
  return { stories: [...stories.values()], errors };
}

const summaryOf = stories => {
  const counts = STATUSES.map(status => [status, stories.filter(({ meta }) => meta.status === status).length]);
  // 完成的写在最前面，其余按状态推进的顺序
  const ordered = [
    ...counts.filter(([status]) => status === 'Done'),
    ...counts.filter(([status]) => status !== 'Done')
  ];
  const parts = ordered.filter(([, count]) => count).map(([status, count]) => `${count} 条 ${status}`);
  return `共 ${stories.length} 条正式故事，${parts.join('，')}。`;
};

/** 总览备注里的「N/M 项通过」与「（AC …）」，没做完的故事必须写进度。 */
function progressErrors({ meta, criteria }, note) {
  if (EXTERNAL_ACCEPTANCE[meta.id]) return [];
  const pending = pendingOf(criteria);
  const expected = `${criteria.length - pending.length}/${criteria.length} 项通过`;
  const written = /\d+\/\d+ 项通过/.exec(note)?.[0];
  if (!written && meta.status !== 'Done' && meta.status !== 'Backlog')
    return [`${meta.id} 还没完成，要写明「${expected}」`];
  if (written && written !== expected) return [`${meta.id} 应为 ${expected} → ${written}`];
  const listed = /（AC ([\d、]+)）/.exec(note)?.[1];
  if (listed && listed !== pending.join('、'))
    return [`${meta.id} 未通过的 AC 应为 ${pending.join('、')} → AC ${listed}`];
  return [];
}

function overviewErrors(text, stories) {
  const lines = text.split('\n');
  const rows = lines.flatMap(line => {
    const match = /^\| \[((?:VSCODE-)?US-\d{3}) ([^\]]+)\]\(([^)]+)\)/.exec(line);
    if (!match) return [];
    const [, status, note] = cells(line);
    return [{ id: match[1], title: match[2], file: match[3], status, note }];
  });
  const errors = [];
  for (const story of stories) {
    const { meta, file } = story;
    const own = rows.filter(({ id }) => id === meta.id);
    if (!own.length) errors.push(`缺少故事 ${meta.id}`);
    if (own.length > 1) errors.push(`${meta.id} 出现了 ${own.length} 次`);
    if (own.length !== 1) continue;
    const [row] = own;
    if (row.title !== meta.title) errors.push(`${meta.id} 的标题与 YAML 不一致 → ${row.title}`);
    if (row.file !== file) errors.push(`${meta.id} 的链接应指向 ${file} → ${row.file}`);
    if (row.status !== meta.status) errors.push(`${meta.id} 的状态与 YAML（${meta.status}）不一致 → ${row.status}`);
    else errors.push(...progressErrors(story, row.note));
  }
  const known = new Set(stories.map(({ meta }) => meta.id));
  errors.push(...rows.filter(({ id }) => !known.has(id)).map(({ id }) => `${id} 没有对应的故事文件`));
  const summary = summaryOf(stories);
  if (!errors.length && !lines.some(line => line.startsWith(summary)))
    errors.push(`合计与 YAML 不一致，应为「${summary}」`);
  return errors.map(error => `status-overview.md: ${error}`);
}

function roadmapErrors(text, stories) {
  const current = section(text.split('\n'), [CURRENT_TASKS]).join('\n');
  return stories.flatMap(({ file, meta }) => {
    const listed = current.includes(`(${file})`);
    if (listed && meta.status === 'Done') return [`roadmap.md: 「${CURRENT_TASKS}」里还列着已经 Done 的 ${meta.id}`];
    if (!listed && meta.status !== 'Done')
      return [`roadmap.md: 「${CURRENT_TASKS}」缺少未完成的 ${meta.id}（${meta.status}）`];
    return [];
  });
}

/**
 * 核对故事与两份派生视图。
 * @param {string} root 应用需求目录（含 stories/、status-overview.md、roadmap.md）
 * @returns {Promise<string[]>} 违规项，形如 `<相对 root 的文件>: <原因>`
 */
export async function checkStories(root) {
  const { stories, errors } = await readStories(root);
  const [overview, roadmap] = await Promise.all(
    ['status-overview.md', 'roadmap.md'].map(file => readFile(join(root, file), 'utf8'))
  );
  return [...errors, ...overviewErrors(overview, stories), ...roadmapErrors(roadmap, stories)];
}
