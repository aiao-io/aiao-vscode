// 通过 pnpm nx run @aiao-vscode/source:scripts-test 运行。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { checkGateJob } from './workflow-gate.mjs';

const workflow = jobs => `name: CI\non: [push]\njobs:\n${jobs}`;

test('gate 的 needs 覆盖全部其它 job、if: always()、名字固定为 gate 时通过', () => {
  const yaml = workflow(
    [
      '  main:',
      '    runs-on: ubuntu-26.04',
      '  e2e:',
      '    needs: main',
      '  gate:',
      '    name: gate',
      '    needs: [main, e2e]',
      '    if: always()'
    ].join('\n')
  );
  assert.deepEqual(checkGateJob(yaml), []);
});

test('漏加的 job、多余的 needs、缺 if: always() 与改名都报出来', () => {
  const yaml = workflow(
    [
      '  main:',
      '    runs-on: ubuntu-26.04',
      '  verify:',
      '    needs: main',
      '  gate:',
      '    name: all green',
      '    needs: [main, ghost]',
      '    if: success()'
    ].join('\n')
  );
  assert.deepEqual(checkGateJob(yaml), [
    'gate 的 needs 缺少 job：verify',
    'gate 的 needs 里有不存在的 job：ghost',
    'gate 必须写 if: always()，否则上游失败时它被跳过，分支保护看到的是 skipped',
    'gate 的 name 必须是 gate（分支保护按这个名字设必需检查）'
  ]);
});

// 逐行正则会漏掉的合法写法：行尾注释、带引号的键、flow style、前一行顶格注释。漏掉一个 job，审计就会误报通过。
test('行尾注释、带引号的键、flow style 与顶格注释后的 job 都算进来', () => {
  const yaml = workflow(
    [
      '  main: # 主检查',
      '    runs-on: ubuntu-26.04',
      "  'quoted':",
      '    runs-on: ubuntu-26.04',
      '  "double": { runs-on: ubuntu-26.04 }',
      '# 顶格注释',
      '  after-comment:',
      '    runs-on: ubuntu-26.04',
      '  gate:',
      '    name: gate',
      '    needs: [main]',
      '    if: always()'
    ].join('\n')
  );
  assert.deepEqual(checkGateJob(yaml), ['gate 的 needs 缺少 job：quoted、double、after-comment']);
});

test('needs 写成块列表也能读', () => {
  const yaml = workflow(
    ['  main: {}', '  gate:', '    name: gate', '    needs:', '      - main', '    if: always()'].join('\n')
  );
  assert.deepEqual(checkGateJob(yaml), []);
});

test('解析失败或结构不对直接抛错，不报通过（fail closed）', () => {
  assert.throws(() => checkGateJob('jobs: [\n'), /YAML/);
  assert.throws(() => checkGateJob('name: CI\n'), /jobs/);
  assert.throws(() => checkGateJob(workflow('  gate:\n    name: gate\n    needs: main\n    if: always()')), /needs/);
});

test('没有 gate job 直接报错', () => {
  assert.deepEqual(checkGateJob(workflow('  main:\n    runs-on: ubuntu-26.04')), ['ci.yml 没有 gate job']);
});

test('仓库现状：ci.yml 的 gate 覆盖全部 job（回归护栏）', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.deepEqual(checkGateJob(yaml), []);
});
