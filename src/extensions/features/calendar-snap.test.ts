import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Dataset } from '../../api/dataset.js';
import type { ZonedTime } from '../../api/time-facade.js';
import { entryId } from '../../model/index.js';
import type { Instant } from '../../model/index.js';
import { calendar } from './calendar.js';
import type { CalendarOptions, WorkingTimeSnapOptions } from './calendar.js';

const time: ZonedTime = new Dataset({ entries: [], timeZone: 'UTC' }).time;
const OFFICE: CalendarOptions = {
  workdays: [1, 2, 3, 4, 5],
  hours: [
    { from: '08:00', to: '12:00' },
    { from: '13:00', to: '17:00' },
  ],
};
const ID = entryId('a');

// 2026-12-07 is a Monday. 12-11 is a Friday, 12-12 a Saturday, 12-13 a Sunday.
const at = (text: string): Instant => time.toInstant(text);

function snapOf(options: CalendarOptions = OFFICE, snap: WorkingTimeSnapOptions = {}) {
  const snapper = calendar(options).workingTimeSnap(snap);
  const start = (text: string) => ({ entryId: ID, edge: 'start' as const, at: at(text) });
  const end = (text: string) => ({ entryId: ID, edge: 'end' as const, at: at(text) });
  return {
    snapper,
    /** Where a start lands after `steps` whole steps. */
    startAfter: (text: string, steps: number) => time.toPlain(snapper.shift(start(text), steps, time)),
    endAfter: (text: string, steps: number) => time.toPlain(snapper.shift(end(text), steps, time)),
    stepsOfStart: (text: string, to: string) => snapper.stepsTo(start(text), at(to), time),
    stepsOfEnd: (text: string, to: string) => snapper.stepsTo(end(text), at(to), time),
  };
}

const plain = (text: string) => time.toPlain(at(text));

describe('the working-time snap, by the day', () => {
  const day = snapOf(OFFICE, { unit: 'day' });

  it('A-1 moves a date-only bar one workday and lands it on working hours', () => {
    const moved = day.snapper.follow?.(
      { entryId: ID, start: at('2026-12-07T00:00:00'), end: at('2026-12-09T00:00:00') },
      1,
      time,
    );
    expect(moved && [time.toPlain(moved.start), time.toPlain(moved.end)]).toEqual([
      plain('2026-12-08T08:00:00'),
      plain('2026-12-09T17:00:00'),
    ]);
    const again = day.snapper.follow?.(
      { entryId: ID, ...(moved as { start: Instant; end: Instant }) },
      1,
      time,
    );
    expect(again && [time.toPlain(again.start), time.toPlain(again.end)]).toEqual([
      plain('2026-12-09T08:00:00'),
      plain('2026-12-10T17:00:00'),
    ]);
  });

  it('A-2 an end at Fri 17:00 resized one workday later lands Mon 17:00', () => {
    expect(day.endAfter('2026-12-11T17:00:00', 1)).toEqual(plain('2026-12-14T17:00:00'));
  });

  it('A-3 a start dropped on Sunday lands Monday 08:00', () => {
    const steps = day.stepsOfStart('2026-12-09T08:00:00', '2026-12-13T12:00:00');
    expect(day.startAfter('2026-12-09T08:00:00', steps)).toEqual(plain('2026-12-14T08:00:00'));
  });

  it('A-4 a Monday 10:00 start dragged one hour later does not move', () => {
    expect(day.stepsOfStart('2026-12-07T10:00:00', '2026-12-07T11:00:00')).toBe(0);
    expect(day.startAfter('2026-12-07T10:00:00', 0)).toEqual(plain('2026-12-07T10:00:00'));
  });

  it('A-5 a nudge keeps the place inside the day, later and earlier', () => {
    expect(day.startAfter('2026-12-07T10:00:00', 1)).toEqual(plain('2026-12-08T10:00:00'));
    expect(day.startAfter('2026-12-07T10:00:00', -1)).toEqual(plain('2026-12-04T10:00:00'));
  });

  it('A-11 a part day counts as one day and keeps the share', () => {
    const part = snapOf(
      { ...OFFICE, dayOverrides: [{ date: '2026-12-11', hours: [{ from: '08:00', to: '12:00' }] }] },
      { unit: 'day' },
    );
    expect(part.startAfter('2026-12-10T15:00:00', 1)).toEqual(plain('2026-12-11T11:00:00'));
    expect(part.startAfter('2026-12-11T11:00:00', 1)).toEqual(plain('2026-12-14T15:00:00'));
  });

  it('A-13 two selected starts keep their distance', () => {
    expect(day.startAfter('2026-12-07T08:00:00', 1)).toEqual(plain('2026-12-08T08:00:00'));
    expect(day.startAfter('2026-12-07T10:00:00', 1)).toEqual(plain('2026-12-08T10:00:00'));
  });

  it('A-15 a dated Saturday is one more workday', () => {
    const saturday = snapOf(
      { ...OFFICE, dayOverrides: [{ date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] }] },
      { unit: 'day' },
    );
    expect(saturday.startAfter('2026-12-11T08:00:00', 1)).toEqual(plain('2026-12-12T08:00:00'));
  });

  it('A-16 a calendar with no hours moves whole workdays from midnight', () => {
    const plainDays = snapOf({ workdays: [1, 2, 3, 4, 5] }, { unit: 'day' });
    expect(plainDays.startAfter('2026-12-11T00:00:00', 1)).toEqual(plain('2026-12-14T00:00:00'));
    expect(plainDays.snapper.land?.(at('2026-12-12T10:00:00'), time)).toEqual(at('2026-12-14T00:00:00'));
  });
});

describe('the working-time snap, by the hour', () => {
  const hour = snapOf(OFFICE, { unit: 'hour' });

  it('A-6 a nudge from 11:00 lands 13:00, since lunch is not work', () => {
    expect(hour.startAfter('2026-12-07T11:00:00', 1)).toEqual(plain('2026-12-07T13:00:00'));
  });

  it('A-7 an end at 11:00 resized one hour later lands 12:00, not 13:00', () => {
    expect(hour.endAfter('2026-12-07T11:00:00', 1)).toEqual(plain('2026-12-07T12:00:00'));
  });

  it('A-8 a bar Fri 15:00-17:00 nudged later lands Fri 16:00-Mon 09:00', () => {
    const moved = hour.snapper.follow?.(
      { entryId: ID, start: at('2026-12-11T15:00:00'), end: at('2026-12-11T17:00:00') },
      1,
      time,
    );
    expect(moved && [time.toPlain(moved.start), time.toPlain(moved.end)]).toEqual([
      plain('2026-12-11T16:00:00'),
      plain('2026-12-14T09:00:00'),
    ]);
  });

  it('A-9 an end at Fri 17:00 dragged to Fri 19:00 does not move', () => {
    expect(hour.stepsOfEnd('2026-12-11T17:00:00', '2026-12-11T19:00:00')).toBe(0);
  });

  it('A-10 a 09:17 start keeps its place: no move to 09:25, 10:17 on a nudge', () => {
    expect(hour.stepsOfStart('2026-12-07T09:17:00', '2026-12-07T09:25:00')).toBe(0);
    expect(hour.startAfter('2026-12-07T09:17:00', 1)).toEqual(plain('2026-12-07T10:17:00'));
  });

  it('A-12 a night shift counts the spill after midnight as Monday work', () => {
    const night = snapOf(
      { workdays: [1, 2, 3, 4, 5], hours: [{ from: '22:00', to: '06:00' }] },
      { unit: 'hour' },
    );
    expect(night.startAfter('2026-12-08T03:00:00', 1)).toEqual(plain('2026-12-08T04:00:00'));
  });

  it('A-14 increment 2 nudges from 09:00 to 11:00, then 14:00', () => {
    const two = snapOf(OFFICE, { unit: 'hour', increment: 2 });
    expect(two.startAfter('2026-12-07T09:00:00', 1)).toEqual(plain('2026-12-07T11:00:00'));
    expect(two.startAfter('2026-12-07T11:00:00', 1)).toEqual(plain('2026-12-07T14:00:00'));
  });

  it('S5 a start dropped at 12:30 lands 13:00', () => {
    expect(hour.snapper.land?.(at('2026-12-07T12:30:00'), time)).toEqual(at('2026-12-07T13:00:00'));
  });

  it('a point at working time stays where it is', () => {
    expect(hour.snapper.land?.(at('2026-12-07T09:17:00'), time)).toEqual(at('2026-12-07T09:17:00'));
  });

  it('rounds a drag to the nearest whole step, half away from zero', () => {
    expect(hour.stepsOfStart('2026-12-07T09:00:00', '2026-12-07T10:30:00')).toBe(2);
    expect(hour.stepsOfStart('2026-12-07T10:00:00', '2026-12-07T08:30:00')).toBe(-2);
    expect(hour.stepsOfStart('2026-12-07T09:00:00', '2026-12-07T10:29:00')).toBe(1);
  });
});

describe('the working-time snap, by the minute', () => {
  it('S6 increment 30 nudges from 11:45 to 13:15', () => {
    const half = snapOf(OFFICE, { unit: 'minute', increment: 30 });
    expect(half.startAfter('2026-12-07T11:45:00', 1)).toEqual(plain('2026-12-07T13:15:00'));
  });
});

describe('a zero-length stretch of working time', () => {
  it('moves a bar that sits in off time as one piece and keeps its elapsed length', () => {
    const day = snapOf(OFFICE, { unit: 'day' });
    const moved = day.snapper.follow?.(
      { entryId: ID, start: at('2026-12-12T10:00:00'), end: at('2026-12-13T10:00:00') },
      1,
      time,
    );
    expect(moved && [time.toPlain(moved.start), time.toPlain(moved.end)]).toEqual([
      plain('2026-12-15T08:00:00'),
      plain('2026-12-16T08:00:00'),
    ]);
  });

  it('keeps a milestone one instant', () => {
    const hour = snapOf(OFFICE, { unit: 'hour' });
    const moved = hour.snapper.follow?.(
      { entryId: ID, start: at('2026-12-07T10:20:00'), end: at('2026-12-07T10:20:00') },
      3,
      time,
    );
    expect(moved?.start).toBe(moved?.end);
  });
});

describe('the step contract, for any calendar', () => {
  const MINUTES = fc.integer({ min: 0, max: 3 * 7 * 24 * 60 });
  const origin = at('2026-12-07T00:00:00');
  const instantAfter = (minutes: number): Instant => time.step(origin, 'minute', minutes);
  const UNITS = ['day', 'hour', 'minute'] as const;
  const office = calendar(OFFICE);

  // Working milliseconds inside one bar.
  const workedBy = (start: Instant, end: Instant): number =>
    (office.workingSpans?.({ start, end }, time) ?? []).reduce(
      (sum, span) =>
        sum +
        Math.max(0, Math.min(Number(end), Number(span.end)) - Math.max(Number(start), Number(span.start))),
      0,
    );

  it('S1 a step count never has the opposite sign of the travel', () => {
    fc.assert(
      fc.property(
        MINUTES,
        MINUTES,
        fc.constantFrom(...UNITS),
        fc.constantFrom('start' as const, 'end' as const),
        (a, b, unit, edge) => {
          const snapper = office.workingTimeSnap({ unit });
          const steps = snapper.stepsTo({ entryId: ID, edge, at: instantAfter(a) }, instantAfter(b), time);
          expect(Number.isInteger(steps)).toBe(true);
          if (b >= a) expect(steps).toBeGreaterThanOrEqual(0);
          if (b <= a) expect(steps).toBeLessThanOrEqual(0);
        },
      ),
      { numRuns: 80 },
    );
  });

  it('S3 a move never shrinks a bar', () => {
    fc.assert(
      fc.property(
        MINUTES,
        fc.integer({ min: 1, max: 24 * 60 }),
        fc.integer({ min: -3, max: 3 }),
        fc.constantFrom(...UNITS),
        (startMinutes, length, steps, unit) => {
          const span = {
            entryId: ID,
            start: instantAfter(startMinutes),
            end: instantAfter(startMinutes + length),
          };
          const moved = office.workingTimeSnap({ unit }).follow?.(span, steps, time) ?? span;
          expect(workedBy(moved.start, moved.end)).toBeGreaterThanOrEqual(workedBy(span.start, span.end));
        },
      ),
      { numRuns: 80 },
    );
  });
});
