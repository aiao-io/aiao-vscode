/**
 * scripts/ci/workflow-gate.mjs
 *
 * 校验 `.github/workflows/ci.yml` 的汇总 job `gate`（对应 aiao-io/rxdb ci-template.yml 的 gate）：
 *   - `needs` 恰好覆盖其余全部 job：新增 job 忘了加进 needs，它失败时 gate 照样绿；
 *   - `if: always()`：否则任何上游失败都会让 gate 被跳过，分支保护看到的是 skipped；
 *   - `name: gate`：分支保护只需把这个检查设为必需。
 *
 * 只解析本仓库 ci.yml 用到的写法（顶层 `jobs:` 下两格缩进的 job、单行 `needs: [a, b]`），
 * 看不懂的写法直接报错，不猜。
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * @param {string} yaml workflow 内容
 * @returns {string[]} 违规项，空数组表示通过
 */
export function checkGateJob(yaml) {
  const lines = yaml.split('\n');
  const start = lines.findIndex(line => /^jobs:\s*$/.test(line));
  if (start < 0) throw new Error('workflow 没有顶层 jobs:');
  /** @type {Map<string, string[]>} */
  const jobs = new Map();
  let current;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const job = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (job) jobs.set((current = job[1]), []);
    else if (current && /^ {4}\S/.test(line)) jobs.get(current).push(line.trim());
  }
  const gate = jobs.get('gate');
  if (!gate) return ['ci.yml 没有 gate job'];
  const needsLine = gate.find(line => line.startsWith('needs:'));
  const needs = /^needs:\s*\[([^\]]*)\]\s*$/.exec(needsLine ?? '');
  if (!needs) throw new Error(`gate 的 needs 必须写成单行列表 needs: [a, b]，实际：${needsLine}`);
  const listed = needs[1]
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);
  const others = [...jobs.keys()].filter(name => name !== 'gate');
  const errors = [];
  const missing = others.filter(name => !listed.includes(name));
  if (missing.length) errors.push(`gate 的 needs 缺少 job：${missing.join('、')}`);
  const unknown = listed.filter(name => !others.includes(name));
  if (unknown.length) errors.push(`gate 的 needs 里有不存在的 job：${unknown.join('、')}`);
  if (!gate.includes('if: always()'))
    errors.push('gate 必须写 if: always()，否则上游失败时它被跳过，分支保护看到的是 skipped');
  if (!gate.includes('name: gate')) errors.push('gate 的 name 必须是 gate（分支保护按这个名字设必需检查）');
  return errors;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = checkGateJob(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
  for (const error of errors) console.error(`❌ ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log('✅ ci.yml 的 gate 覆盖全部 job');
}
