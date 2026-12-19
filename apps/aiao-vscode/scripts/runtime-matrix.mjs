/** 每轮先固定模板，交替测各运行时；改变首位，减小缓存和网络时段的偏差。 */
export function schedule(runtimes, templates, repeat) {
  if (!Number.isSafeInteger(repeat) || repeat < 1) throw new Error('repeat 必须是正整数');
  for (const values of [runtimes, templates])
    if (!values.length || new Set(values).size !== values.length) throw new Error('运行方式与模板不能为空或重复');
  const result = [];
  for (let round = 1; round <= repeat; round++)
    for (const template of templates)
      for (let i = 0; i < runtimes.length; i++)
        result.push({ runtime: runtimes[(i + round - 1) % runtimes.length], template, round });
  return result;
}

const metrics = [
  'localPreviewMs',
  'runToPageMs',
  'installStartMs',
  'serverStartMs',
  'editToUpdateMs',
  'stopMs',
  'rerunToPageMs',
  'pageMemoryBytes',
  'browserRssBytes',
  'appLoadBytes',
  'runDownloadedBytes',
  'loadavg'
];

/** 仅成功轮次参与跨运行时比较，原始报告保留所有失败轮次及其已采集的指标。 */
export function summarize(cells) {
  const passed = cells.filter(cell => !cell.errors.length);
  const result = { passed: passed.length, total: cells.length, ranges: {} };
  for (const metric of metrics) {
    const values = passed
      .map(cell => cell.steps[metric] ?? cell[metric])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    result[metric] =
      !values.length ? null
      : values.length % 2 ? values[middle]
      : (values[middle - 1] + values[middle]) / 2;
    result.ranges[metric] = values.length ? [values[0], values.at(-1)] : null;
  }
  return result;
}
