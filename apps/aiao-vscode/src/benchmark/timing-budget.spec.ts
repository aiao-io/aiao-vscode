import { describe, expect, it, vi } from 'vitest';
import { checkTimingBudget } from './timing-budget.js';

describe('checkTimingBudget', () => {
  it('未设置开关时不判定计时预算，并在日志里写明实测值与预算', () => {
    const log = vi.fn();
    const result = checkTimingBudget('回显 P95', 306.71, 300, { env: {}, log });
    expect(result).toEqual({
      name: '回显 P95',
      observedMs: 306.71,
      budgetMs: 300,
      enforced: false,
      withinBudget: false
    });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain('AIAO_ENFORCE_TIMING_BUDGETS');
    expect(log.mock.calls[0][0]).toContain('306.71 ms');
    expect(log.mock.calls[0][0]).toContain('不判定');
  });

  it('开关为 1 时强制判定，结果交给调用方断言', () => {
    const log = vi.fn();
    const result = checkTimingBudget('回显 P95', 253.57, 300, { env: { AIAO_ENFORCE_TIMING_BUDGETS: '1' }, log });
    expect(result).toMatchObject({ enforced: true, withinBudget: true });
    expect(log.mock.calls[0][0]).toContain('强制判定');
  });

  it('开关为 0 时与未设置相同，其余取值直接报错而不是猜', () => {
    expect(checkTimingBudget('x', 1, 2, { env: { AIAO_ENFORCE_TIMING_BUDGETS: '0' }, log: vi.fn() }).enforced).toBe(
      false
    );
    expect(() => checkTimingBudget('x', 1, 2, { env: { AIAO_ENFORCE_TIMING_BUDGETS: 'true' }, log: vi.fn() })).toThrow(
      /AIAO_ENFORCE_TIMING_BUDGETS/
    );
  });
});
