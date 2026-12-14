/** 计时预算的判定结果；是否断言由调用方按 `enforced` 决定。 */
export interface TimingBudgetResult {
  name: string;
  observedMs: number;
  budgetMs: number;
  enforced: boolean;
  withinBudget: boolean;
}

const SWITCH = 'AIAO_ENFORCE_TIMING_BUDGETS';

/**
 * 计时预算只在参考机器上强制：共享 CI runner 的计时随负载漂移，常规门禁只断言功能正确并记录实测值。
 * `AIAO_ENFORCE_TIMING_BUDGETS=1` 时强制判定（`aiao-vscode:test-browser-budgets` 会设置它）；未设置或为 `0` 时不判定，
 * 两种情况都会打印一行日志说明；其余取值直接报错。
 * @param name 预算名称，写进日志
 * @param observedMs 实测耗时
 * @param budgetMs 预算上限（含）
 * @param options 读取开关的环境变量表与日志输出
 */
export function checkTimingBudget(
  name: string,
  observedMs: number,
  budgetMs: number,
  {
    env = process.env,
    log = console.info
  }: { env?: Readonly<Record<string, string | undefined>>; log?: (message: string) => void } = {}
): TimingBudgetResult {
  const raw = env[SWITCH];
  if (raw !== undefined && raw !== '0' && raw !== '1')
    throw new Error(`${SWITCH} 只能是 1 或 0，收到 ${JSON.stringify(raw)}`);
  const enforced = raw === '1';
  const withinBudget = observedMs <= budgetMs;
  const observed = `${name} 实测 ${observedMs.toFixed(2)} ms，预算 ${budgetMs} ms`;
  log(
    enforced ?
      `[timing] ${observed}：${SWITCH}=1，强制判定计时预算`
    : `[timing] ${observed}：未设置 ${SWITCH}=1，不判定计时预算（共享 runner 的计时随负载漂移，预算只在参考机器上强制）`
  );
  return { name, observedMs, budgetMs, enforced, withinBudget };
}
