/**
 * 最近秩法百分位：升序后取第 ⌈p/100·n⌉ 个样本，不插值、不剔除离群值。
 * @param samples 样本（不会被改动）
 * @param percentile 百分位，取值 (0, 100]
 */
export function nearestRankPercentile(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) throw new Error('没有样本，无法计算百分位');
  if (!(percentile > 0 && percentile <= 100)) throw new Error(`百分位必须在 (0, 100] 内，收到 ${percentile}`);
  const sorted = samples.toSorted((left, right) => left - right);
  return sorted[Math.ceil((percentile / 100) * sorted.length) - 1];
}
