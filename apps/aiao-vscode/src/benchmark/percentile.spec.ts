import { describe, expect, it } from 'vitest';
import { nearestRankPercentile } from './percentile.js';

describe('nearestRankPercentile', () => {
  it('按最近秩法取第 p 百分位：100 个样本的 P95 是第 95 小的值', () => {
    const samples = Array.from({ length: 100 }, (_, index) => 100 - index);
    expect(nearestRankPercentile(samples, 95)).toBe(95);
    expect(nearestRankPercentile(samples, 50)).toBe(50);
    expect(nearestRankPercentile(samples, 100)).toBe(100);
  });

  it('不改动传入的样本顺序', () => {
    const samples = [3, 1, 2];
    nearestRankPercentile(samples, 95);
    expect(samples).toEqual([3, 1, 2]);
  });

  it('空样本或越界的百分位直接报错', () => {
    expect(() => nearestRankPercentile([], 95)).toThrow(/样本/);
    expect(() => nearestRankPercentile([1], 0)).toThrow(/百分位/);
    expect(() => nearestRankPercentile([1], 101)).toThrow(/百分位/);
  });
});
