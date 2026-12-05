import { describe, expect, it } from 'vitest';
import { resolveSnapUnit } from './snap-unit.js';
import type { ViewPreset } from '../layout/index.js';

const weekPreset = { tickUnit: 'week', tickIncrement: 2 } as unknown as ViewPreset;

describe('resolveSnapUnit', () => {
  it('resolves a tick snap to the showing preset tick', () => {
    expect(resolveSnapUnit('tick', weekPreset, false)).toEqual({ unit: 'week', increment: 2 });
  });

  it('holds snapping off while Alt is down', () => {
    expect(resolveSnapUnit('tick', weekPreset, true)).toBe('none');
    expect(resolveSnapUnit({ unit: 'day', increment: 1 }, weekPreset, true)).toBe('none');
  });

  it('passes a custom unit, a rule and none through', () => {
    const unit = { unit: 'day', increment: 1 } as const;
    const rule = (_zone: string, at: number) => at;
    expect(resolveSnapUnit(unit, weekPreset, undefined)).toBe(unit);
    expect(resolveSnapUnit(rule as never, weekPreset, false)).toBe(rule);
    expect(resolveSnapUnit('none', weekPreset, false)).toBe('none');
  });
});
