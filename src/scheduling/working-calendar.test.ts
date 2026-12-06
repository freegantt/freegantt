import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BuiltInThrownCode, Instant } from '../model/index.js';
import { MS, addMs, createZonedTime } from '../time/index.js';
import { InvalidWorkingCalendarError } from '../model/index.js';
import { buildCalendar, workingCalendar } from './working-calendar.js';

const CHICAGO = createZonedTime('America/Chicago');
const UTC = createZonedTime('UTC');
const WEEKDAYS = [1, 2, 3, 4, 5] as const;

function at(time: ReturnType<typeof createZonedTime>, text: string): Instant {
  return time.toInstant(text);
}

describe('workingCalendar()', () => {
  describe('isWorkday', () => {
    const calendar = workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-25'] });

    it('reads weekdays', () => {
      expect(calendar.isWorkday('2026-12-24', UTC)).toBe(true); // Thursday
      expect(calendar.isWorkday('2026-12-26', UTC)).toBe(false); // Saturday
    });

    it('treats a holiday as a day off', () => {
      expect(calendar.isWorkday('2026-12-25', UTC)).toBe(false); // Friday
    });

    it('reads a time inside the day as that day', () => {
      expect(calendar.isWorkday('2026-12-24T23:30:00', CHICAGO)).toBe(true);
      expect(calendar.isWorkday('2026-12-25T00:30:00', CHICAGO)).toBe(false);
    });

    it('keeps a holiday on a weekend harmless', () => {
      const weekendHoliday = workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-26'] });
      expect(weekendHoliday.isWorkday('2026-12-26', UTC)).toBe(false);
      expect(weekendHoliday.addWorkdays('2026-12-25', 1, UTC)).toBe(at(UTC, '2026-12-28'));
      expect(weekendHoliday.workdaysBetween('2026-12-21', '2026-12-28', UTC)).toBe(5);
    });

    it('reads a DST day as one day', () => {
      const spring = workingCalendar({ workdays: [7], holidays: [] }); // Sunday, 23 hours in Chicago
      expect(spring.isWorkday('2026-03-08T23:59:00', CHICAGO)).toBe(true);
      expect(spring.isWorkday('2026-03-09T00:00:00', CHICAGO)).toBe(false);
    });
  });

  describe('addWorkdays', () => {
    const calendar = workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-25', '2026-12-28'] });

    it('returns the instant for a count of 0', () => {
      expect(calendar.addWorkdays('2026-12-26T10:00:00', 0, UTC)).toBe(at(UTC, '2026-12-26T10:00:00'));
    });

    it('moves forward over a weekend', () => {
      expect(calendar.addWorkdays('2026-12-18', 1, UTC)).toBe(at(UTC, '2026-12-21'));
      expect(calendar.addWorkdays('2026-12-18', 4, UTC)).toBe(at(UTC, '2026-12-24'));
    });

    it('skips a holiday and the weekend after it', () => {
      expect(calendar.addWorkdays('2026-12-24', 1, UTC)).toBe(at(UTC, '2026-12-29'));
    });

    it('moves back', () => {
      expect(calendar.addWorkdays('2026-12-29', -1, UTC)).toBe(at(UTC, '2026-12-24'));
      expect(calendar.addWorkdays('2026-12-24', -5, UTC)).toBe(at(UTC, '2026-12-17'));
    });

    it('starts from a non-workday: 1 is the next workday, -1 the previous', () => {
      expect(calendar.addWorkdays('2026-12-26', 1, UTC)).toBe(at(UTC, '2026-12-29'));
      expect(calendar.addWorkdays('2026-12-26', -1, UTC)).toBe(at(UTC, '2026-12-24'));
    });

    it('keeps the wall-clock time across a DST change', () => {
      const result = calendar.addWorkdays('2026-03-06T09:30:00', 1, CHICAGO); // Friday, spring forward Sunday
      expect(result).toBe(at(CHICAGO, '2026-03-09T09:30:00'));
    });

    it('adds 5,000 workdays in one step', () => {
      const result = calendar.addWorkdays('2026-01-05', 5000, UTC);
      expect(calendar.isWorkday(result, UTC)).toBe(true);
      expect(calendar.workdaysBetween('2026-01-05', result, UTC)).toBe(5000);
    });
  });

  describe('workdaysBetween', () => {
    const calendar = workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-25'] });

    it('counts the half-open range from a up to b', () => {
      expect(calendar.workdaysBetween('2026-12-21', '2026-12-28', UTC)).toBe(4);
      expect(calendar.workdaysBetween('2026-12-21', '2026-12-21', UTC)).toBe(0);
    });

    it('is negative when b is earlier', () => {
      expect(calendar.workdaysBetween('2026-12-28', '2026-12-21', UTC)).toBe(-4);
    });
  });

  describe('construction', () => {
    it('is immutable', () => {
      const holidays = ['2026-12-25'];
      const calendar = workingCalendar({ workdays: WEEKDAYS, holidays });
      holidays.push('2026-12-24');
      expect(Object.isFrozen(calendar)).toBe(true);
      expect(calendar.isWorkday('2026-12-24', UTC)).toBe(true);
    });

    it('refuses an empty weekday set, a bad weekday and a bad holiday', () => {
      // The code sits in the closed union, so a consumer's exhaustive `switch (error.code)` sees it.
      const builtInCode: BuiltInThrownCode = 'invalid-working-calendar';
      expect(new InvalidWorkingCalendarError('x').code).toBe(builtInCode);
      expect(() => workingCalendar({ workdays: [] })).toThrow(InvalidWorkingCalendarError);
      expect(() => workingCalendar({ workdays: [8 as 7] })).toThrow(InvalidWorkingCalendarError);
      expect(() => workingCalendar({ workdays: WEEKDAYS, holidays: ['25/12/2026'] })).toThrow(
        InvalidWorkingCalendarError,
      );
      expect(() => workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-02-30'] })).toThrow(
        InvalidWorkingCalendarError,
      );
    });
  });

  describe('offTime', () => {
    const calendar = workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-25'] });
    const cover = calendar.offTime();

    it('hides above the day tick', () => {
      expect(cover.hideWhenCoarserThan).toBe('day');
    });

    it('covers weekends and holidays, clipped to the window', () => {
      const window = { start: at(UTC, '2026-12-24T12:00:00'), end: at(UTC, '2026-12-27T12:00:00') };
      expect(cover.coveredSpans(window, UTC)).toEqual([
        { start: at(UTC, '2026-12-25'), end: at(UTC, '2026-12-26') },
        { start: at(UTC, '2026-12-26'), end: at(UTC, '2026-12-27') },
        { start: at(UTC, '2026-12-27'), end: window.end },
      ]);
    });

    it('covers a 23-hour day whole', () => {
      const sunday = workingCalendar({ workdays: [1, 2, 3, 4, 5, 6] }).offTime();
      const window = { start: at(CHICAGO, '2026-03-07'), end: at(CHICAGO, '2026-03-10') };
      expect(sunday.coveredSpans(window, CHICAGO)).toEqual([
        { start: at(CHICAGO, '2026-03-08'), end: at(CHICAGO, '2026-03-09') },
      ]);
    });
  });

  it('property: isWorkday agrees with offTime over random windows, zones and DST days', () => {
    const zones = ['UTC', 'America/Chicago', 'Europe/Berlin', 'Pacific/Auckland', 'Asia/Kolkata'];
    const dstDays = ['2026-03-08', '2026-11-01', '2026-03-29', '2026-10-25', '2026-09-27'];
    fc.assert(
      fc.property(
        fc.constantFrom(...zones),
        fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 6 }),
        fc.array(fc.integer({ min: 0, max: 400 }), { maxLength: 12 }),
        fc.oneof(
          fc.constantFrom(...dstDays),
          fc.integer({ min: 0, max: 365 }).map((n) => `d${n}`),
        ),
        fc.integer({ min: 0, max: 86_399 }),
        fc.integer({ min: 1, max: 20 }),
        (zone, weekdays, holidayOffsets, base, secondOfDay, windowDays) => {
          const time = createZonedTime(zone);
          const origin = base.startsWith('d')
            ? time.addDays(at(time, '2026-01-01'), Number(base.slice(1)))
            : at(time, base);
          const start = addMs(origin, secondOfDay * MS.SECOND);
          const end = time.addDays(start, windowDays);
          const holidays = holidayOffsets.map((n) => {
            const plain = time.toPlain(time.addDays(at(time, '2026-01-01'), n));
            return `${plain.year}-${String(plain.month).padStart(2, '0')}-${String(plain.day).padStart(2, '0')}`;
          });
          const calendar = workingCalendar({ workdays: weekdays as never, holidays });
          const covered = calendar.offTime().coveredSpans({ start, end }, time);
          for (const day of time.eachDay({ start: time.startOfDay(start), end })) {
            const middle = time.addDays(day, 0);
            const probe = Math.max(middle, start) as Instant;
            if (probe >= end) continue;
            const inCover = covered.some((span) => span.start <= probe && probe < span.end);
            if (inCover === calendar.isWorkday(probe, time)) return false;
          }
          return true;
        },
      ),
    );
  });

  it('property: addWorkdays and workdaysBetween agree', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 7 }),
        fc.array(fc.integer({ min: 0, max: 200 }), { maxLength: 10 }),
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: -300, max: 300 }),
        (weekdays, holidayOffsets, startOffset, count) => {
          const holidays = holidayOffsets.map((n) => {
            const plain = UTC.toPlain(UTC.addDays(at(UTC, '2026-01-01'), n));
            return `${plain.year}-${String(plain.month).padStart(2, '0')}-${String(plain.day).padStart(2, '0')}`;
          });
          const calendar = workingCalendar({ workdays: weekdays as never, holidays });
          const start = UTC.addDays(at(UTC, '2026-01-01'), startOffset);
          const result = calendar.addWorkdays(start, count, UTC);
          if (count === 0) return result === start;
          if (!calendar.isWorkday(result, UTC)) return false;
          const between = calendar.workdaysBetween(start, result, UTC);
          // Forward ends one past the count at the start day itself; see `addWorkdays`' contract.
          return count > 0 ? between === count - (calendar.isWorkday(start, UTC) ? 0 : 1) : between === count;
        },
      ),
    );
  });
});

function dateText(day: Instant): string {
  const plain = UTC.toPlain(day);
  return `${plain.year}-${String(plain.month).padStart(2, '0')}-${String(plain.day).padStart(2, '0')}`;
}

describe('workingCalendar() and the hours', () => {
  it('keeps its four 0.3.0 keys', () => {
    const keys = Object.keys(workingCalendar({ workdays: WEEKDAYS, holidays: ['2026-12-25'] }));
    expect(keys).toEqual(['isWorkday', 'addWorkdays', 'workdaysBetween', 'offTime']);
  });

  it('ignores hours that a caller outside the types passes', () => {
    const options = { workdays: WEEKDAYS, hours: [{ from: '08:00', to: '17:00' }] };
    expect(Object.keys(workingCalendar(options))).toEqual([
      'isWorkday',
      'addWorkdays',
      'workdaysBetween',
      'offTime',
    ]);
  });
});

describe('buildCalendar() with hours', () => {
  const hours = [{ from: '08:00', to: '17:00' }];
  const base = fc.record({
    workdays: fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 7 }),
    holidayOffsets: fc.array(fc.integer({ min: 0, max: 60 }), { maxLength: 8 }),
  });
  const origin = at(UTC, '2026-12-01');
  const holidaysOf = (offsets: readonly number[]) => offsets.map((n) => dateText(UTC.addDays(origin, n)));

  it('answers the day questions the same with or without hours', () => {
    fc.assert(
      fc.property(
        base,
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: -40, max: 40 }),
        ({ workdays, holidayOffsets }, startOffset, count) => {
          const options = { workdays: workdays as never, holidays: holidaysOf(holidayOffsets) };
          const plainCalendar = buildCalendar(options, 'calendar()');
          const hourCalendar = buildCalendar({ ...options, hours }, 'calendar()');
          const start = UTC.addDays(origin, startOffset);
          const end = UTC.addDays(origin, startOffset + count);
          expect(hourCalendar.isWorkday(start, UTC)).toBe(plainCalendar.isWorkday(start, UTC));
          expect(hourCalendar.addWorkdays(start, count, UTC)).toBe(
            plainCalendar.addWorkdays(start, count, UTC),
          );
          expect(hourCalendar.workdaysBetween(start, end, UTC)).toBe(
            plainCalendar.workdaysBetween(start, end, UTC),
          );
        },
      ),
    );
  });

  it('agrees with a day-by-day count when dated days exist', () => {
    fc.assert(
      fc.property(
        base,
        fc.array(fc.integer({ min: 0, max: 60 }), { maxLength: 8 }),
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: -30, max: 30 }),
        ({ workdays, holidayOffsets }, datedOffsets, startOffset, count) => {
          const holidays = holidaysOf(holidayOffsets);
          const dated = [...new Set(holidaysOf(datedOffsets))].filter((date) => !holidays.includes(date));
          const calendar = buildCalendar(
            {
              workdays: workdays as never,
              holidays,
              hours,
              dayOverrides: dated.map((date) => ({ date, hours })),
            },
            'calendar()',
          );
          const start = UTC.addDays(origin, startOffset);
          // The oracle walks one day at a time and counts the workdays it passes.
          let cursor = start;
          for (let left = Math.abs(count); left > 0;) {
            cursor = UTC.addDays(cursor, count > 0 ? 1 : -1);
            if (calendar.isWorkday(cursor, UTC)) left -= 1;
          }
          expect(calendar.addWorkdays(start, count, UTC)).toBe(cursor);
          const target = UTC.addDays(origin, startOffset + count);
          let walked = 0;
          for (let day = start; day < target; day = UTC.addDays(day, 1)) {
            if (calendar.isWorkday(day, UTC)) walked += 1;
          }
          for (let day = target; day < start; day = UTC.addDays(day, 1)) {
            if (calendar.isWorkday(day, UTC)) walked -= 1;
          }
          expect(calendar.workdaysBetween(start, target, UTC)).toBe(walked);
        },
      ),
    );
  });
});

describe('buildCalendar() dayLength', () => {
  const hours = [{ from: '08:00', to: '17:00' }];

  it('states the day length on a calendar with hours, defaulting to a workday', () => {
    expect(buildCalendar({ workdays: WEEKDAYS, hours }, 'calendar()').dayLength).toBe('workday');
    expect(
      buildCalendar({ workdays: WEEKDAYS, hours, dayLength: { hours: 6 } }, 'calendar()').dayLength,
    ).toEqual({
      hours: 6,
    });
  });

  it('has no dayLength on a calendar without hours', () => {
    const plain = buildCalendar({ workdays: WEEKDAYS, dayLength: { hours: 6 } }, 'calendar()');
    expect('dayLength' in plain).toBe(false);
  });

  it('keeps the day length it was given even if the caller changes the option later', () => {
    const dayLength = { hours: 6 };
    const built = buildCalendar({ workdays: WEEKDAYS, hours, dayLength }, 'calendar()');
    dayLength.hours = 2;
    expect(built.dayLength).toEqual({ hours: 6 });
  });
});
