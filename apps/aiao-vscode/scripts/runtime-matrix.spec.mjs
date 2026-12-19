import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schedule, summarize } from './runtime-matrix.mjs';

test('同一模板各运行时交替跑，轮换首位，保留同一组合的轮次', () => {
  const cells = schedule(['a', 'b'], ['vanilla', 'react'], 3);
  assert.equal(cells.length, 12);
  assert.deepEqual(
    cells.filter(cell => cell.template === 'react').map(({ runtime, round }) => runtime + round),
    ['a1', 'b1', 'b2', 'a2', 'a3', 'b3']
  );
  for (const repeat of [0, NaN, 1.5]) assert.throws(() => schedule(['a'], ['x'], repeat));
  assert.throws(() => schedule([], ['x'], 1));
  assert.throws(() => schedule(['a'], ['x', 'x'], 1));
});

test('汇总保留失败次数、极值和缺测项，失败前下载量不混入成功样本', () => {
  const sample = (v, errors = []) => ({ steps: { runToPageMs: v }, runDownloadedBytes: v, errors });
  const row = summarize([sample(90), sample(10), sample(50), sample(222, ['失败'])]);
  assert.equal(row.passed, 3);
  assert.equal(row.total, 4);
  assert.equal(row.runToPageMs, 50);
  assert.deepEqual(row.ranges.runToPageMs, [10, 90]);
  assert.deepEqual(row.ranges.runDownloadedBytes, [10, 90]);
  assert.equal(row.ranges.editToUpdateMs, null);
  assert.equal(summarize([sample(9, ['失败'])]).runToPageMs, null);
});
