import { describe, expect, it } from 'vitest';
import { instant } from '../time/index.js';
import { spanDuration } from './span-duration.js';

const NEW_YORK = 'America/New_York';

describe('spanDuration', () => {
  it('counts calendar days for a span that starts and ends at midnight', () => {
    const start = instant('2026-03-06T05:00:00Z'); // midnight EST
    const end = instant('2026-03-09T04:00:00Z'); // midnight EDT, 3 days later in 71 real hours
    expect(spanDuration(NEW_YORK, { start, end })).toEqual({ value: 3, unit: 'day' });
  });

  it('counts elapsed milliseconds for a span that does not sit on day boundaries', () => {
    const start = instant('2026-06-15T14:00:00Z');
    const end = instant('2026-06-15T16:30:00Z');
    expect(spanDuration('UTC', { start, end })).toEqual({ value: 9_000_000, unit: 'millisecond' });
  });

  it('reads a span with no start or no end as a zero-day milestone', () => {
    const at = instant('2026-06-15T00:00:00Z');
    expect(spanDuration('UTC', { start: at })).toEqual({ value: 0, unit: 'day' });
    expect(spanDuration('UTC', { end: at })).toEqual({ value: 0, unit: 'day' });
    expect(spanDuration('UTC', {})).toEqual({ value: 0, unit: 'day' });
  });

  it('reads a span whose start equals its end as zero days', () => {
    const at = instant('2026-06-15T00:00:00Z');
    expect(spanDuration('UTC', { start: at, end: at })).toEqual({ value: 0, unit: 'day' });
  });
});
