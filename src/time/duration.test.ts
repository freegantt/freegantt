import { describe, expect, it } from 'vitest';
import { isUsableDuration } from './duration.js';
import type { TimeUnit } from '../model/index.js';

describe('isUsableDuration', () => {
  it('accepts zero and a whole number of days', () => {
    expect(isUsableDuration({ value: 0, unit: 'day' })).toBe(true);
    expect(isUsableDuration({ value: 2, unit: 'day' })).toBe(true);
  });

  it('accepts a fraction of an hour, a minute or a millisecond', () => {
    expect(isUsableDuration({ value: 1.5, unit: 'hour' })).toBe(true);
    expect(isUsableDuration({ value: 0.5, unit: 'minute' })).toBe(true);
    expect(isUsableDuration({ value: 2.5, unit: 'millisecond' })).toBe(true);
  });

  it('refuses a fraction of a day, a week, a month or a year', () => {
    for (const unit of ['day', 'week', 'month', 'year'] as const) {
      expect(isUsableDuration({ value: 1.5, unit })).toBe(false);
    }
  });

  it('refuses a negative or a non-finite value', () => {
    expect(isUsableDuration({ value: -1, unit: 'day' })).toBe(false);
    expect(isUsableDuration({ value: Number.NaN, unit: 'hour' })).toBe(false);
    expect(isUsableDuration({ value: Number.POSITIVE_INFINITY, unit: 'hour' })).toBe(false);
  });

  it('refuses a unit Gantt does not know', () => {
    expect(isUsableDuration({ value: 1, unit: 'fortnight' as TimeUnit })).toBe(false);
  });
});
