// 通过 pnpm nx run @aiao-vscode/source:scripts-test 运行。
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  ALLOWED_PREFIXES,
  buildSubjectRegex,
  parseCommitLog,
  parseMessage,
  parseRange,
  validateCommitMessage,
  visualizeWhitespace
} from './commit-lint.mjs';
import commitizen from './commitizen.mjs';

const ok = message => validateCommitMessage(message, commitizen).ok;

test('合规首行：type(scope): subject，可带 ! 与正文', () => {
  assert.equal(ok('feat(aiao-vscode): 工作台支持 Markdown 预览'), true);
  assert.equal(ok('fix(aiao-vscode-e2e)!: 换成 Playwright 自带的 chromium\n\n正文'), true);
  assert.equal(ok('chore(deps): bump the aiao group with 9 updates'), true);
});

// nx release 的 ConventionalCommitRegex 要求冒号后紧跟一个 ASCII 空格，否则提交被归为 __INVALID__（不升版、丢 !）。
test('冒号后必须恰好一个 ASCII 空格再接描述', () => {
  for (const message of [
    'chore(deps):升级 @aiao/* 到 0.0.30',
    'feat(aiao-vscode):  两个空格',
    'feat(aiao-vscode):\t制表符',
    'feat(aiao-vscode):\u3000全角空格',
    'feat(aiao-vscode): '
  ])
    assert.equal(ok(message), false, JSON.stringify(message));
});

test('缺 scope、未知 type / scope、前后缀都不放行', () => {
  for (const message of [
    'chore: 依赖升到 0.0.29',
    'feature(aiao-vscode): x',
    'feat(rxdb): rxdb 的包名不是本仓库的 scope',
    '[skip ci] fix(aiao-vscode): x',
    'feat(aiao-vscode):',
    '123'
  ])
    assert.equal(ok(message), false, message);
});

// rxdb 的 wip / Release 例外是给本地 husky 中间提交用的；本仓库没有 husky，留着会放过 `WIP`、`Release xxx` 这类标题。
test('只有 GitHub 自动生成的 Revert "…" 例外，wip / Release 不再放行', () => {
  assert.deepEqual(ALLOWED_PREFIXES, ['Revert']);
  assert.equal(ok('Revert "feat(aiao-vscode): x"'), true);
  for (const message of ['wip: 先存一下', 'WIP', 'Release 0.0.30', 'Reverting my decision', 'Revert x'])
    assert.equal(ok(message), false, message);
});

test('首行正则锚定两端', () => {
  const regex = buildSubjectRegex([{ value: 'feat' }], [{ value: 'a' }]);
  assert.equal(regex.test('feat(a): x'), true);
  assert.equal(regex.test(' feat(a): x'), false);
});

test('--message / --range 两种写法都能解析，缺值报错', () => {
  assert.equal(parseMessage(['node', 'x', '--message=feat(aiao): x']), 'feat(aiao): x');
  assert.equal(parseMessage(['node', 'x', '--message', 'feat(aiao): x']), 'feat(aiao): x');
  assert.equal(parseMessage(['node', 'x']), null);
  assert.throws(() => parseMessage(['node', 'x', '--message=']), /--message 需要一个参数/);
  assert.equal(parseRange(['node', 'x', '--range=main..HEAD']), 'main..HEAD');
});

test('git log 按 NUL 切分，空 message 的提交不砍 sha', () => {
  assert.deepEqual(parseCommitLog('aaa feat(aiao): x\n\nbody\0bbb\0'), [
    { sha: 'aaa', message: 'feat(aiao): x\n\nbody' },
    { sha: 'bbb', message: '' }
  ]);
});

test('空白可视化', () => {
  assert.equal(visualizeWhitespace('a b\tc'), 'a·b→c');
});

test('本仓库每个 Nx 项目都是合法 scope', () => {
  const projects = readdirSync(new URL('../apps', import.meta.url)).map(
    app =>
      JSON.parse(readFileSync(join(new URL('../apps', import.meta.url).pathname, app, 'project.json'), 'utf8')).name
  );
  const scopes = commitizen.scopes.map(scope => scope.value);
  for (const project of projects) assert.ok(scopes.includes(project), `scope 缺少 Nx 项目 ${project}`);
});
