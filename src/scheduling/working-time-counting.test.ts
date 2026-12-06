import { describe, expect, it } from 'vitest';
import { entryId } from '../model/index.js';
import type { Instant } from '../model/index.js';
import { createZonedTime } from '../time/index.js';
import { dayCountingFor } from './day-counting.js';
import { schedule } from './schedule.js';
import { workingTimeCounting } from './working-time-counting.js';
import { buildCalendar } from './working-calendar.js';
import type { CalendarOptions, WorkingCalendar } from './working-calendar.js';

const UTC = createZonedTime('UTC');
const OFFICE: CalendarOptions = {
  workdays: [1, 2, 3, 4, 5],
  hours: [
    { from: '08:00', to: '12:00' },
    { from: '13:00', to: '17:00' },
  ],
};
// Friday 2026-12-11 is a part day and Saturday 2026-12-12 is an extra day, as in the plan's examples.
const WITH_OVERRIDES: CalendarOptions = {
  ...OFFICE,
  dayOverrides: [
    { date: '2026-12-11', hours: [{ from: '08:00', to: '12:00' }] },
    { date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] },
  ],
};

const build = (options: CalendarOptions): WorkingCalendar => buildCalendar(options, 'calendar()');
const at = (text: string): Instant => UTC.toInstant(text);
const countingOf = (options: CalendarOptions = OFFICE) =>
  workingTimeCounting(build(options), UTC, { unit: 'day' });

describe('workingTimeCounting settles a date into working time', () => {
  it('moves a start in off time to the next work start', () => {
    const counting = countingOf();

    expect(counting.settle('start', at('2026-12-07T17:30:00'))).toBe(at('2026-12-08T08:00:00'));
    expect(counting.settle('start', at('2026-12-07T12:30:00'))).toBe(at('2026-12-07T13:00:00'));
    expect(counting.settle('start', at('2026-12-12T09:00:00'))).toBe(at('2026-12-14T08:00:00'));
  });

  it('moves an end in off time back to the last work stop', () => {
    const counting = countingOf();

    expect(counting.settle('end', at('2026-12-07T18:00:00'))).toBe(at('2026-12-07T17:00:00'));
    expect(counting.settle('end', at('2026-12-07T12:30:00'))).toBe(at('2026-12-07T12:00:00'));
  });

  it('keeps a date that is already in working time', () => {
    const counting = countingOf();

    expect(counting.settle('start', at('2026-12-07T10:00:00'))).toBe(at('2026-12-07T10:00:00'));
    expect(counting.settle('end', at('2026-12-07T10:00:00'))).toBe(at('2026-12-07T10:00:00'));
  });
});

describe('workingTimeCounting lands a lag', () => {
  it('starts a zero-day lag from a Thursday 17:00 end on Friday 08:00', () => {
    const landing = countingOf().lagLanding(at('2026-12-10T17:00:00'), { value: 0, unit: 'day' }, 'start');

    expect(landing).toBe(at('2026-12-11T08:00:00'));
  });

  it('counts a one-day lag as one workday and keeps the place inside the day', () => {
    const counting = countingOf();

    expect(counting.lagLanding(at('2026-12-10T17:00:00'), { value: 1, unit: 'day' }, 'start')).toBe(
      at('2026-12-14T08:00:00'),
    );
    expect(counting.lagLanding(at('2026-12-07T10:00:00'), { value: 1, unit: 'day' }, 'start')).toBe(
      at('2026-12-08T10:00:00'),
    );
  });

  it('counts a one-day lag over a dated part day and a dated extra day', () => {
    const counting = countingOf(WITH_OVERRIDES);

    expect(counting.lagLanding(at('2026-12-10T17:00:00'), { value: 1, unit: 'day' }, 'start')).toBe(
      at('2026-12-12T08:00:00'),
    );
  });

  it('lands an end on the stop of its workday', () => {
    const counting = countingOf();

    expect(counting.lagLanding(at('2026-12-10T17:00:00'), { value: 1, unit: 'day' }, 'end')).toBe(
      at('2026-12-11T17:00:00'),
    );
  });

  it('refuses a week, a month, a year and a part of a day', () => {
    const counting = countingOf();

    expect(counting.supports({ value: 1, unit: 'week' })).toBe(false);
    expect(counting.supports({ value: 1, unit: 'month' })).toBe(false);
    expect(counting.supports({ value: 1, unit: 'year' })).toBe(false);
    expect(counting.supports({ value: 1.5, unit: 'day' })).toBe(false);
    expect(counting.supports({ value: 2, unit: 'day' })).toBe(true);
    expect(counting.lagLanding(at('2026-12-07T10:00:00'), { value: 1.5, unit: 'day' }, 'start')).toBe(
      undefined,
    );
  });
});

describe('workingTimeCounting moves a span', () => {
  it('keeps a span of two workdays when it moves over a part day', () => {
    const span = { start: at('2026-12-07T08:00:00'), end: at('2026-12-08T17:00:00') };

    const moved = countingOf(WITH_OVERRIDES).follow(span, 'start', at('2026-12-10T08:00:00'));

    expect(moved).toEqual({ start: at('2026-12-10T08:00:00'), end: at('2026-12-11T12:00:00') });
  });

  it('keeps the share of a workday for a span inside one day', () => {
    const span = { start: at('2026-12-07T10:00:00'), end: at('2026-12-07T14:00:00') };

    const moved = countingOf(WITH_OVERRIDES).follow(span, 'start', at('2026-12-11T08:00:00'));

    expect(moved).toEqual({ start: at('2026-12-11T08:00:00'), end: at('2026-12-11T09:30:00') });
  });

  it('moves a span whose end follows', () => {
    const span = { start: at('2026-12-07T08:00:00'), end: at('2026-12-08T17:00:00') };

    const moved = countingOf().follow(span, 'end', at('2026-12-10T17:00:00'));

    expect(moved).toEqual({ start: at('2026-12-09T08:00:00'), end: at('2026-12-10T17:00:00') });
  });

  it('measures the days between two dates in workday places', () => {
    const counting = countingOf(WITH_OVERRIDES);

    expect(counting.daysBetween(at('2026-12-07T08:00:00'), at('2026-12-09T08:00:00'))).toBe(2);
    expect(counting.daysBetween(at('2026-12-11T08:00:00'), at('2026-12-11T10:00:00'))).toBe(0.5);
    expect(counting.daysBetween(at('2026-12-09T08:00:00'), at('2026-12-07T08:00:00'))).toBe(-2);
  });
});

describe('the engine counts working time for a calendar with hours', () => {
  const office = build(OFFICE);
  const weekdays = build({ workdays: [1, 2, 3, 4, 5] });
  const a = entryId('a');
  const b = entryId('b');
  const request = (successorCalendar: WorkingCalendar | undefined) => ({
    entries: [
      { id: a, start: at('2026-12-10T08:00:00'), end: at('2026-12-10T17:30:00'), hasChildren: false },
      { id: b, start: at('2026-12-10T09:00:00'), end: at('2026-12-10T12:00:00'), hasChildren: false },
    ],
    dependencies: [
      { id: 'd1', fromId: a, toId: b, type: 'FS' as const, lag: { value: 0, unit: 'day' as const } },
    ],
    calendar: {
      time: UTC,
      ofEntry: new Map([[a, office], ...(successorCalendar ? [[b, successorCalendar] as const] : [])]),
    },
  });

  it('starts a successor that would start at 17:30 at 08:00 the next workday', () => {
    const { patch } = schedule(request(office));

    expect(patch.find((change) => change.id === b && change.field === 'start')?.to).toBe(
      at('2026-12-11T08:00:00'),
    );
  });

  it('counts the lag in the calendar of the successor', () => {
    const withLag = (calendarOfSuccessor: WorkingCalendar) => {
      const base = request(calendarOfSuccessor);
      const lagged = base.dependencies.map((dependency) => ({
        ...dependency,
        lag: { value: 1, unit: 'day' as const },
      }));
      return schedule({ ...base, dependencies: lagged }).patch.find(
        (change) => change.id === b && change.field === 'start',
      )?.to;
    };

    expect(withLag(office)).toBe(at('2026-12-14T08:00:00'));
    expect(withLag(weekdays)).toBe(at('2026-12-11T17:30:00'));
  });

  it('counts each Entry its own way in one run', () => {
    const mixed = request(weekdays);
    const hours = dayCountingFor(mixed.calendar, a);
    const days = dayCountingFor(mixed.calendar, b);

    expect(hours.settle('start', at('2026-12-10T17:30:00'))).toBe(at('2026-12-11T08:00:00'));
    expect(days.settle('start', at('2026-12-10T17:30:00'))).toBe(at('2026-12-10T17:30:00'));
  });
});
