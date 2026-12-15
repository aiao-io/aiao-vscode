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
  assert.equal(ok('chore(deps):升级 @aiao/* 到 0.0.30'), true);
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

test('Revert / Release / wip 前缀必须在开头且是完整的词', () => {
  assert.deepEqual(ALLOWED_PREFIXES, ['Revert', 'Release', 'wip']);
  assert.equal(ok('Revert "feat(aiao-vscode): x"'), true);
  assert.equal(ok('wip: 先存一下'), true);
  assert.equal(ok('wipe out the cache'), false);
  assert.equal(ok('Released 1.2.3'), false);
  assert.equal(ok('fix the release notes'), false);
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
