import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { Instant, TimeSpan } from '../model/index.js';
import { MS, addMs, createZonedTime } from '../time/index.js';
import { buildCalendar } from './working-calendar.js';
import type { CalendarOptions, WorkingCalendar } from './working-calendar.js';
import { instantAt, placeOf } from './working-time.js';
import type { WorkingTimeUnit } from './working-time.js';

const UTC = createZonedTime('UTC');
const CHICAGO = createZonedTime('America/Chicago');
const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const OFFICE_HOURS = [
  { from: '08:00', to: '12:00' },
  { from: '13:00', to: '17:00' },
];
const OFFICE = { workdays: WEEKDAYS, hours: OFFICE_HOURS } as const;

type Time = typeof UTC;

function build(options: CalendarOptions): WorkingCalendar {
  return buildCalendar(options, 'calendar()');
}

function at(text: string, time: Time = UTC): Instant {
  return time.toInstant(text);
}

// The place of `to`, counted from `from`.
function place(calendar: WorkingCalendar, from: string, to: string, unit: 'day' | 'hour' | 'minute') {
  return placeOf(calendar, at(from), at(to), unit, UTC);
}

// The instant of the place that `target` has when counted from `from`.
function landing(
  calendar: WorkingCalendar,
  from: string,
  target: string,
  edge: 'start' | 'end',
  unit: 'day' | 'hour' | 'minute',
) {
  const wanted = placeOf(calendar, at(from), at(target), unit, UTC);
  return instantAt(calendar, at(from), wanted, edge, unit, UTC);
}

describe('the place of an instant', () => {
  const office = build(OFFICE);

  it('gives off time the place of the next work start', () => {
    const monday = place(office, '2026-12-07T08:00:00', '2026-12-14T08:00:00', 'day');
    expect(place(office, '2026-12-07T08:00:00', '2026-12-13T12:00:00', 'day')).toBe(monday);
    expect(place(office, '2026-12-07T08:00:00', '2026-12-11T17:00:00', 'day')).toBe(monday);
    const afterLunch = place(office, '2026-12-07T08:00:00', '2026-12-07T13:00:00', 'hour');
    expect(place(office, '2026-12-07T08:00:00', '2026-12-07T12:30:00', 'hour')).toBe(afterLunch);
    expect(afterLunch).toBe(4);
  });

  it('counts one day as the share of its working time already worked', () => {
    expect(place(office, '2026-12-07T00:00:00', '2026-12-07T10:00:00', 'day')).toBe(0.25);
    expect(place(office, '2026-12-07T00:00:00', '2026-12-07T13:00:00', 'day')).toBe(0.5);
    expect(place(office, '2026-12-07T00:00:00', '2026-12-08T08:00:00', 'day')).toBe(1);
  });

  it('counts a Friday-to-Monday step as one workday', () => {
    expect(place(office, '2026-12-11T08:00:00', '2026-12-14T08:00:00', 'day')).toBe(1);
  });

  it('is negative for an instant before the origin', () => {
    expect(place(office, '2026-12-08T08:00:00', '2026-12-07T08:00:00', 'day')).toBe(-1);
    expect(place(office, '2026-12-08T08:00:00', '2026-12-07T16:00:00', 'hour')).toBe(-1);
  });

  it('restarts the hour count at each working span', () => {
    const shifted = build({
      workdays: WEEKDAYS,
      hours: [
        { from: '08:30', to: '12:30' },
        { from: '13:00', to: '17:00' },
      ],
    });
    expect(place(shifted, '2026-12-07T08:30:00', '2026-12-07T13:00:00', 'hour')).toBe(4);
    expect(landing(shifted, '2026-12-07T08:30:00', '2026-12-07T13:00:00', 'start', 'hour')).toBe(
      at('2026-12-07T13:00:00'),
    );
  });

  it('ends the last hour of a short span with the span', () => {
    const short = build({ workdays: WEEKDAYS, hours: [{ from: '08:00', to: '10:30' }] });
    expect(place(short, '2026-12-07T08:00:00', '2026-12-07T10:00:00', 'hour')).toBe(2);
    expect(place(short, '2026-12-07T08:00:00', '2026-12-07T10:15:00', 'hour')).toBe(2.5);
    expect(place(short, '2026-12-07T08:00:00', '2026-12-08T08:00:00', 'hour')).toBe(3);
  });

  it('counts a night shift on the date it starts', () => {
    const night = build({ workdays: WEEKDAYS, hours: [{ from: '22:00', to: '06:00' }] });
    expect(place(night, '2026-12-07T22:00:00', '2026-12-08T03:00:00', 'hour')).toBe(5);
    // From 03:00 Tuesday, the count starts at Monday's first hour: 03:00 is hour 5, 04:00 is hour 6.
    expect(place(night, '2026-12-08T03:00:00', '2026-12-08T04:00:00', 'hour')).toBe(6);
  });

  it('counts a dated Saturday as a workday', () => {
    const dated = build({
      ...OFFICE,
      dayOverrides: [{ date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] }],
    });
    expect(place(dated, '2026-12-11T08:00:00', '2026-12-12T08:00:00', 'day')).toBe(1);
  });

  it('counts a part day as one day', () => {
    const part = build({
      ...OFFICE,
      dayOverrides: [{ date: '2026-12-11', hours: [{ from: '08:00', to: '12:00' }] }],
    });
    expect(place(part, '2026-12-10T15:00:00', '2026-12-11T11:00:00', 'day')).toBe(1.75);
    expect(place(part, '2026-12-10T15:00:00', '2026-12-14T08:00:00', 'day')).toBe(2);
  });

  it('counts a calendar without hours as whole days from midnight to midnight', () => {
    const plain = build({ workdays: WEEKDAYS });
    expect(place(plain, '2026-12-07T00:00:00', '2026-12-08T00:00:00', 'day')).toBe(1);
    expect(place(plain, '2026-12-07T00:00:00', '2026-12-07T06:00:00', 'day')).toBe(0.25);
    expect(place(plain, '2026-12-11T00:00:00', '2026-12-14T00:00:00', 'hour')).toBe(24);
  });

  it('counts the real hours of a daylight saving day', () => {
    const plain = build({ workdays: [1, 2, 3, 4, 5, 6, 7] });
    const sunday = at('2026-03-08T00:00:00', CHICAGO);
    const monday = at('2026-03-09T00:00:00', CHICAGO);
    expect(placeOf(plain, sunday, monday, 'hour', CHICAGO)).toBe(23);
    expect(instantAt(plain, sunday, 23, 'start', 'hour', CHICAGO)).toBe(monday);
  });
});

describe('the instant of a place', () => {
  const office = build(OFFICE);
  const friday = '2026-12-04T08:00:00';
  const mondayStart = '2026-12-07T08:00:00';

  it('lands a start where work starts', () => {
    expect(landing(office, friday, mondayStart, 'start', 'day')).toBe(at(mondayStart));
    expect(landing(office, friday, '2026-12-06T12:00:00', 'start', 'day')).toBe(at(mondayStart));
  });

  it('lands an end where work stops', () => {
    expect(landing(office, friday, mondayStart, 'end', 'day')).toBe(at('2026-12-04T17:00:00'));
    expect(landing(office, friday, '2026-12-07T12:30:00', 'end', 'hour')).toBe(at('2026-12-07T12:00:00'));
    expect(landing(office, friday, '2026-12-07T12:30:00', 'start', 'hour')).toBe(at('2026-12-07T13:00:00'));
  });

  it('lands a place inside a day at the matching work time', () => {
    const quarter = placeOf(office, at('2026-12-07T00:00:00'), at('2026-12-07T10:00:00'), 'day', UTC);
    expect(instantAt(office, at('2026-12-07T00:00:00'), quarter, 'start', 'day', UTC)).toBe(
      at('2026-12-07T10:00:00'),
    );
    expect(instantAt(office, at('2026-12-07T00:00:00'), 1.5, 'start', 'day', UTC)).toBe(
      at('2026-12-08T13:00:00'),
    );
  });

  it('lands a negative place before the origin', () => {
    const origin = at('2026-12-08T08:00:00');
    expect(instantAt(office, origin, -1, 'start', 'day', UTC)).toBe(at('2026-12-07T08:00:00'));
    expect(instantAt(office, origin, -1, 'start', 'hour', UTC)).toBe(at('2026-12-07T16:00:00'));
    expect(instantAt(office, origin, -1, 'end', 'hour', UTC)).toBe(at('2026-12-07T16:00:00'));
  });

  it('lands a start at midnight when the calendar has no hours', () => {
    const plain = build({ workdays: WEEKDAYS });
    const origin = at('2026-12-11T00:00:00');
    expect(instantAt(plain, origin, 1, 'start', 'day', UTC)).toBe(at('2026-12-14T00:00:00'));
    expect(instantAt(plain, origin, 1, 'end', 'day', UTC)).toBe(at('2026-12-12T00:00:00'));
  });

  it('rounds a start down and an end up to the millisecond', () => {
    const odd = build({ workdays: WEEKDAYS, hours: [{ from: '08:00:00', to: '08:00:01' }] });
    const origin = at('2026-12-07T08:00:00');
    // Three equal shares of one second: 333.33 ms each.
    expect(instantAt(odd, origin, 1 / 3, 'start', 'day', UTC)).toBe(addMs(origin, 333));
    expect(instantAt(odd, origin, 1 / 3, 'end', 'day', UTC)).toBe(addMs(origin, 334));
  });
});

describe('the round trip', () => {
  const unit = fc.constantFrom<WorkingTimeUnit[]>('day', 'hour', 'minute');
  const dayOffset = fc.integer({ min: -20, max: 20 });
  const workedMs = fc.integer({ min: 0, max: 8 * MS.HOUR - 1 });

  // The instant `worked` ms into the working time of a day of the office calendar.
  function inOffice(offsetDays: number, worked: number): Instant {
    const monday = at('2026-12-07T00:00:00');
    const clockMs = worked < 4 * MS.HOUR ? 8 * MS.HOUR + worked : 13 * MS.HOUR + (worked - 4 * MS.HOUR);
    return addMs(monday, offsetDays * 24 * MS.HOUR + clockMs);
  }

  it('lands the start of every instant of working time on that instant', () => {
    const office = build(OFFICE);
    const origin = at('2026-12-09T10:00:00');
    fc.assert(
      fc.property(unit, dayOffset, workedMs, (chosen, offset, worked) => {
        const target = inOffice(offset, worked);
        fc.pre(UTC.dayOfWeek(target) <= 5);
        const wanted = placeOf(office, origin, target, chosen, UTC);
        expect(instantAt(office, origin, wanted, 'start', chosen, UTC)).toBe(target);
      }),
    );
  });

  it('lands the end of an instant inside a unit on that instant', () => {
    const office = build(OFFICE);
    const origin = at('2026-12-09T10:00:00');
    fc.assert(
      fc.property(unit, dayOffset, workedMs, (chosen, offset, worked) => {
        const target = inOffice(offset, worked);
        fc.pre(UTC.dayOfWeek(target) <= 5);
        const wanted = placeOf(office, origin, target, chosen, UTC);
        fc.pre(!Number.isInteger(wanted));
        expect(instantAt(office, origin, wanted, 'end', chosen, UTC)).toBe(target);
      }),
    );
  });

  it('keeps the order of instants in the order of places', () => {
    const office = build(OFFICE);
    const origin = at('2026-12-09T10:00:00');
    fc.assert(
      fc.property(unit, dayOffset, workedMs, dayOffset, workedMs, (chosen, d1, w1, d2, w2) => {
        const first = inOffice(d1, w1);
        const second = inOffice(d2, w2);
        const a = placeOf(office, origin, first, chosen, UTC);
        const b = placeOf(office, origin, second, chosen, UTC);
        if (first < second) expect(a).toBeLessThanOrEqual(b);
      }),
    );
  });
});

describe('the cost of a place', () => {
  function spied(options: CalendarOptions) {
    const calendar = build(options);
    const windows: TimeSpan[] = [];
    const workingSpans = vi.fn((window: TimeSpan, time: Time) => {
      windows.push(window);
      return calendar.workingSpans ? calendar.workingSpans(window, time) : [];
    });
    return { calendar: { ...calendar, workingSpans } as WorkingCalendar, windows };
  }

  it('reads no window inside a 30-day shutdown', () => {
    const shutdown = Array.from({ length: 30 }, (_, index) => {
      const day = 4 + index; // 2027-01-04 up to 2027-02-02
      return day <= 31
        ? `2027-01-${String(day).padStart(2, '0')}`
        : `2027-02-${String(day - 31).padStart(2, '0')}`;
    });
    const { calendar, windows } = spied({ ...OFFICE, holidays: shutdown });
    const from = at('2026-12-31T10:00:00');
    const to = at('2027-02-04T10:00:00');
    expect(placeOf(calendar, from, to, 'hour', UTC)).toBeGreaterThan(0);
    const closed: TimeSpan = { start: at('2027-01-04'), end: at('2027-02-03') };
    const inside = windows.filter((window) => window.start >= closed.start && window.start < closed.end);
    expect(inside).toEqual([]);
  });

  it('reads at most one window per workday crossed in a one-year drag', () => {
    const { calendar, windows } = spied(OFFICE);
    const from = at('2026-12-07T10:00:00');
    const to = at('2027-12-06T10:00:00');
    const crossed = 260;
    placeOf(calendar, from, to, 'hour', UTC);
    expect(windows.length).toBeLessThanOrEqual(crossed + 3);
  });

  it('reads no window for a drag under day', () => {
    const { calendar, windows } = spied(OFFICE);
    placeOf(calendar, at('2026-12-07T10:00:00'), at('2027-12-06T10:00:00'), 'day', UTC);
    expect(windows.length).toBeLessThanOrEqual(3);
  });
});
