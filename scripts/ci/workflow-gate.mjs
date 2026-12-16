/**
 * scripts/ci/workflow-gate.mjs
 *
 * 校验 `.github/workflows/ci.yml` 的汇总 job `gate`（对应 aiao-io/rxdb ci-template.yml 的 gate）：
 *   - `needs` 恰好覆盖其余全部 job：新增 job 忘了加进 needs，它失败时 gate 照样绿；
 *   - `if: always()`：否则任何上游失败都会让 gate 被跳过，分支保护看到的是 skipped；
 *   - `name: gate`：分支保护把这个检查设为必需。
 *
 * 用 YAML 解析器取 `jobs` 的键：逐行正则会漏掉行尾注释、带引号的键、flow style、顶格注释后的 job，
 * 漏掉一个 job 审计就误报通过。解析失败或结构不是预期的形状一律抛错（fail closed），不猜。
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @param {string} yaml workflow 内容
 * @returns {string[]} 违规项，空数组表示通过
 * @throws YAML 解析失败、没有 jobs 映射、gate 的 needs 不是 job 名列表
 */
export function checkGateJob(yaml) {
  let workflow;
  try {
    workflow = parse(yaml);
  } catch (cause) {
    throw new Error(`workflow 不是合法的 YAML：${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  if (!isRecord(workflow) || !isRecord(workflow.jobs)) throw new Error('workflow 没有 jobs 映射');
  const jobs = workflow.jobs;
  const gate = jobs.gate;
  if (gate === undefined) return ['ci.yml 没有 gate job'];
  if (!isRecord(gate)) throw new Error('gate job 不是映射');
  if (!Array.isArray(gate.needs) || !gate.needs.every(name => typeof name === 'string'))
    throw new Error(`gate 的 needs 必须是 job 名列表，实际：${JSON.stringify(gate.needs)}`);
  const listed = gate.needs;
  const others = Object.keys(jobs).filter(name => name !== 'gate');
  const errors = [];
  const missing = others.filter(name => !listed.includes(name));
  if (missing.length) errors.push(`gate 的 needs 缺少 job：${missing.join('、')}`);
  const unknown = listed.filter(name => !others.includes(name));
  if (unknown.length) errors.push(`gate 的 needs 里有不存在的 job：${unknown.join('、')}`);
  if (gate.if !== 'always()') errors.push('gate 必须写 if: always()，否则上游失败时它被跳过，分支保护看到的是 skipped');
  if (gate.name !== 'gate') errors.push('gate 的 name 必须是 gate（分支保护按这个名字设必需检查）');
  return errors;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = checkGateJob(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
  for (const error of errors) console.error(`❌ ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log('✅ ci.yml 的 gate 覆盖全部 job');
}
