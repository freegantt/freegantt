import { describe, expect, it } from 'vitest';
import { cursorInstantForX, cursorLabelAt, cursorLabelForX } from './gesture-draft.js';
import { dragLabelContext } from './drag-label.js';
import type { DragLabelSubject } from './drag-label.js';
import { entryDouble } from './entry-double.js';
import { instant, createTimeScale, MS } from '../time/index.js';

const ZONE = 'Europe/Warsaw';
const scale = createTimeScale({
  timeZone: ZONE,
  range: { start: instant('2026-03-01T00:00:00Z'), end: instant('2026-04-30T00:00:00Z') },
  pxPerMs: 1 / MS.MINUTE,
});

const entry = entryDouble({
  id: 'a',
  start: instant('2026-03-27T23:00:00Z'),
  end: instant('2026-03-30T22:00:00Z'),
});

const subject: DragLabelSubject = {
  kind: 'move',
  entry,
  start: instant('2026-03-27T23:00:00Z'),
  end: instant('2026-03-30T22:00:00Z'),
};

describe('dragLabelContext', () => {
  it('carries the subject, the instant, the zone and the locale', () => {
    const at = instant('2026-03-29T23:00:00Z');
    const context = dragLabelContext(subject, at, scale, 'pl');
    expect(context).toMatchObject({ ...subject, instant: at, timeZone: ZONE, locale: 'pl' });
  });

  it('counts the proposed days in the Dataset zone across a DST change', () => {
    const context = dragLabelContext(subject, subject.start, scale, 'en-US');
    expect(context.time.diffDays(context.start, context.end)).toBe(3);
  });

  it('leaves the edge out for a move', () => {
    expect('edge' in dragLabelContext(subject, subject.start, scale, 'en-US')).toBe(false);
  });
});

describe('cursor label pieces', () => {
  it('cursorLabelForX equals cursorLabelAt of cursorInstantForX', () => {
    const x = scale.xForInstant(instant('2026-03-15T11:40:00Z'));
    const snap = { unit: 'day', increment: 1 } as const;
    expect(cursorLabelForX(x, scale, snap, 'en-US')).toBe(
      cursorLabelAt(cursorInstantForX(x, scale, snap), scale, 'en-US'),
    );
  });
});
