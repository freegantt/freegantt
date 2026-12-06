import { describe, expect, it } from 'vitest';
import { Dataset } from '../../api/dataset.js';
import type { DataPlugin } from '../../api/gantt.js';
import {
  InvalidSnapIncrementError,
  InvalidWorkingCalendarError,
  UnsupportedWorkingTimeUnitError,
} from '../../model/index.js';
import type { WorkingCalendar } from '../../api/schedule-facade.js';
import { CALENDAR_ID, calendar } from './calendar.js';
import type { Calendar, WorkingTimeUnit } from './calendar.js';

const OFFICE = { workdays: [1, 2, 3, 4, 5], hours: [{ from: '08:00', to: '17:00' }] } as const;

describe('calendar()', () => {
  it('is a Dataset plugin with its own id', () => {
    const office: DataPlugin = calendar(OFFICE);
    expect(office.id).toBe(CALENDAR_ID);
    expect(CALENDAR_ID).toBe('freegantt.calendar');
  });

  it('installs in two Datasets', () => {
    const office = calendar(OFFICE);
    const first = new Dataset({ entries: [], plugins: [office] });
    const second = new Dataset({ entries: [], plugins: [office] });
    expect([first.plugins, second.plugins]).toEqual([[office], [office]]);
  });

  it('assigns to WorkingCalendar and answers the day questions', () => {
    const office: WorkingCalendar = calendar(OFFICE);
    const { time } = new Dataset({ entries: [], timeZone: 'UTC' });
    expect(office.isWorkday(time.toInstant('2026-12-12'), time)).toBe(false);
    expect(office.addWorkdays(time.toInstant('2026-12-11T09:00:00'), 1, time)).toBe(
      time.toInstant('2026-12-14T09:00:00'),
    );
  });

  it('has working spans only when it states hours', () => {
    expect('workingSpans' in calendar(OFFICE)).toBe(true);
    expect('workingSpans' in calendar({ workdays: [1, 2, 3, 4, 5] })).toBe(false);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(calendar(OFFICE))).toBe(true);
  });

  it('covers the off hours of its workdays', () => {
    const { time } = new Dataset({ entries: [], timeZone: 'UTC' });
    const window = { start: time.toInstant('2026-12-07'), end: time.toInstant('2026-12-08') };
    expect(calendar(OFFICE).offHours().coveredSpans(window, time)).toEqual([
      { start: time.toInstant('2026-12-07T00:00:00'), end: time.toInstant('2026-12-07T08:00:00') },
      { start: time.toInstant('2026-12-07T17:00:00'), end: time.toInstant('2026-12-08T00:00:00') },
    ]);
  });

  it('starts every error with calendar():', () => {
    expect(() => calendar({ workdays: [] })).toThrow(/^calendar\(\): /);
    expect(() => calendar({ workdays: [1], hours: [{ from: '08:00', to: '08:00' }] })).toThrow(
      /^calendar\(\): /,
    );
  });
});

describe('calendar() dayLength', () => {
  it('accepts workday and a length of working hours up to 24', () => {
    expect(() => calendar({ ...OFFICE, dayLength: 'workday' })).not.toThrow();
    expect(() => calendar({ ...OFFICE, dayLength: { hours: 8 } })).not.toThrow();
    expect(() => calendar({ ...OFFICE, dayLength: { hours: 24 } })).not.toThrow();
    expect(() => calendar({ ...OFFICE, dayLength: { hours: 0.5 } })).not.toThrow();
  });

  it('states the day length on the calendar, a workday by default', () => {
    expect(calendar(OFFICE).dayLength).toBe('workday');
    expect(calendar({ ...OFFICE, dayLength: { hours: 6 } }).dayLength).toEqual({ hours: 6 });
  });

  it.each([0, -1, 24.5, Number.NaN, Number.POSITIVE_INFINITY])('refuses %s hours', (hours) => {
    expect(() => calendar({ ...OFFICE, dayLength: { hours } })).toThrow(InvalidWorkingCalendarError);
    expect(() => calendar({ ...OFFICE, dayLength: { hours } })).toThrow(/^calendar\(\): /);
  });
});

describe('calendar().workingTimeSnap()', () => {
  const office: Calendar = calendar(OFFICE);

  it('refuses a unit that is not day, hour or minute', () => {
    const week = 'week' as unknown as WorkingTimeUnit;
    expect(() => office.workingTimeSnap({ unit: week })).toThrow(UnsupportedWorkingTimeUnitError);
    expect(() => office.workingTimeSnap({ unit: week })).toThrow(
      'workingTimeSnap(): a working-time snap counts days, hours or minutes, not "week".',
    );
  });

  it.each([0, 1.5, -1, Number.NaN])('refuses an increment of %s', (increment) => {
    expect(() => office.workingTimeSnap({ unit: 'hour', increment })).toThrow(InvalidSnapIncrementError);
  });

  it('counts days, one step at a time, by default', () => {
    const snap = office.workingTimeSnap();
    const { time } = new Dataset({ entries: [], timeZone: 'UTC' });
    const date = { entryId: 'a' as never, edge: 'start' as const, at: time.toInstant('2026-12-07T10:00:00') };
    expect(snap.shift(date, 1, time)).toBe(time.toInstant('2026-12-08T10:00:00'));
  });

  it('returns a date unchanged on zero steps, also in off time', () => {
    const snap = office.workingTimeSnap({ unit: 'hour' });
    const { time } = new Dataset({ entries: [], timeZone: 'UTC' });
    const date = { entryId: 'a' as never, edge: 'start' as const, at: time.toInstant('2026-12-12T10:00:00') };
    expect(snap.shift(date, 0, time)).toBe(date.at);
  });
});
