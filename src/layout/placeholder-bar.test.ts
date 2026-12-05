import { describe, expect, it } from 'vitest';
import { externalDropSpan, placeholderBarBox } from './placeholder-bar.js';
import { barPlacementIn } from './frame.js';
import { instant, createTimeScale, MS } from '../time/index.js';

const NEW_YORK = 'America/New_York';

describe('externalDropSpan', () => {
  it('ends a two-day drop snapped to days two calendar days later across a DST change', () => {
    // 2026-03-08 02:00 New York is the spring-forward. Two calendar days from March 7 midnight end at
    // March 9 midnight, which is 47 real hours later, so the wall time survives.
    const span = externalDropSpan({
      zone: NEW_YORK,
      at: instant('2026-03-07T07:30:00Z'), // 02:30 EST, closer to midnight than to the next day
      snap: { unit: 'day', increment: 1 },
      duration: { value: 2, unit: 'day' },
    });
    expect(span.start).toBe(instant('2026-03-07T05:00:00Z')); // midnight EST
    expect(span.end).toBe(instant('2026-03-09T04:00:00Z')); // midnight EDT
  });

  it('makes a zero duration drop a milestone', () => {
    const span = externalDropSpan({
      zone: 'UTC',
      at: instant('2026-06-15T10:00:00Z'),
      snap: { unit: 'day', increment: 1 },
      duration: { value: 0, unit: 'day' },
    });
    expect(span.end).toBe(span.start);
  });

  it('keeps the raw instant when snap is none, and steps in minutes', () => {
    const at = instant('2026-06-15T10:17:00Z');
    const span = externalDropSpan({
      zone: 'UTC',
      at,
      snap: 'none',
      duration: { value: 90, unit: 'minute' },
    });
    expect(span.start).toBe(at);
    expect(span.end).toBe(instant('2026-06-15T11:47:00Z'));
  });
});

describe('placeholderBarBox', () => {
  const scale = createTimeScale({
    timeZone: 'UTC',
    range: { start: instant('2026-06-01T00:00:00Z'), end: instant('2026-07-01T00:00:00Z') },
    pxPerMs: 1 / MS.HOUR, // 1px per hour
  });
  const span = { start: instant('2026-06-02T00:00:00Z'), end: instant('2026-06-03T00:00:00Z') };
  const base = { scale, span, rowTop: 100, rowHeight: 36, lanes: [], lane: undefined, barHeightPx: 20 };

  it('sits where a bar of that span sits in a row with no Lanes', () => {
    const box = placeholderBarBox({ ...base, minBarWidthPx: 12 });
    expect(box.x).toBe(scale.xForInstant(span.start));
    expect(box.width).toBe(24);
    expect(box).toMatchObject(barPlacementIn([], undefined, 100, 36, 20));
  });

  it('sits in the Lane band a bar of that Lane sits in', () => {
    const lanes = [
      { top: 104, height: 12 },
      { top: 120, height: 12 },
    ];
    const box = placeholderBarBox({ ...base, lanes, lane: 1, minBarWidthPx: 12 });
    expect(box.y).toBe(120);
    expect(box.height).toBe(12);
  });

  it('paints the bar floor width for a short span', () => {
    const milestone = { start: span.start, end: span.start };
    const box = placeholderBarBox({ ...base, span: milestone, minBarWidthPx: 12 });
    expect(box.width).toBe(12);
  });
});
