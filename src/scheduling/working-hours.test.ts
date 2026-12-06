import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { InvalidPlainTimeError, InvalidWorkingCalendarError } from '../model/index.js';
import type { Instant, TimeSpan } from '../model/index.js';
import { MS, addMs, createZonedTime, diffMs, mergeSpans, overlap } from '../time/index.js';
import { buildCalendar } from './working-calendar.js';
import type { CalendarOptions } from './working-calendar.js';

const UTC = createZonedTime('UTC');
const CHICAGO = createZonedTime('America/Chicago');
const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const OFFICE_HOURS = [
  { from: '08:00', to: '12:00' },
  { from: '13:00', to: '17:00' },
];

type Time = typeof UTC;

function build(options: CalendarOptions) {
  return buildCalendar(options, 'calendar()');
}

function at(time: Time, text: string): Instant {
  return time.toInstant(text);
}

function span(time: Time, start: string, end: string): TimeSpan {
  return { start: at(time, start), end: at(time, end) };
}

function spansOf(options: CalendarOptions, window: TimeSpan, time: Time = UTC): readonly TimeSpan[] {
  const calendar = build(options);
  if (!calendar.workingSpans) throw new Error('the calendar has no workingSpans');
  return calendar.workingSpans(window, time);
}

describe('a calendar with no hours', () => {
  it('has no workingSpans member', () => {
    expect('workingSpans' in build({ workdays: WEEKDAYS })).toBe(false);
    expect('workingSpans' in build({ workdays: WEEKDAYS, dayOverrides: [] })).toBe(false);
  });

  it('has a workingSpans member when it states hours or dayOverrides', () => {
    expect('workingSpans' in build({ workdays: WEEKDAYS, hours: OFFICE_HOURS })).toBe(true);
    const dated = build({
      workdays: WEEKDAYS,
      dayOverrides: [{ date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] }],
    });
    expect('workingSpans' in dated).toBe(true);
  });

  it('covers no off hours', () => {
    const window = span(UTC, '2026-12-07', '2026-12-14');
    expect(build({ workdays: WEEKDAYS }).offHours().coveredSpans(window, UTC)).toEqual([]);
  });

  it('shades its days off as 0.3.0 did', () => {
    const window = span(UTC, '2026-12-07', '2026-12-14');
    expect(build({ workdays: WEEKDAYS }).offTime().coveredSpans(window, UTC)).toEqual([
      span(UTC, '2026-12-12', '2026-12-13'),
      span(UTC, '2026-12-13', '2026-12-14'),
    ]);
  });
});

describe('working spans', () => {
  const night = { workdays: [1], hours: [{ from: '22:00', to: '06:00' }] } as const;

  it('keeps a night shift on the date it starts, also in a window that opens after midnight', () => {
    const window = span(UTC, '2026-12-08T03:00:00', '2026-12-08T04:00:00');
    expect(spansOf(night, window)).toEqual([span(UTC, '2026-12-07T22:00:00', '2026-12-08T06:00:00')]);
  });

  it('ends a piece that stops at 00:00 at the next midnight', () => {
    const window = span(UTC, '2026-12-07', '2026-12-09');
    expect(spansOf({ workdays: [1], hours: [{ from: '08:00', to: '00:00' }] }, window)).toEqual([
      span(UTC, '2026-12-07T08:00:00', '2026-12-08T00:00:00'),
    ]);
  });

  it('reads a second in a plain time', () => {
    const window = span(UTC, '2026-12-07', '2026-12-08');
    expect(spansOf({ workdays: [1], hours: [{ from: '08:00:30', to: '09:00' }] }, window)).toEqual([
      span(UTC, '2026-12-07T08:00:30', '2026-12-07T09:00:00'),
    ]);
  });

  it('answers one span for two pieces of one date that touch', () => {
    const touching = [
      { from: '08:00', to: '12:00' },
      { from: '12:00', to: '17:00' },
    ];
    const window = span(UTC, '2026-12-07', '2026-12-08');
    expect(spansOf({ workdays: WEEKDAYS, hours: touching }, window)).toEqual([
      span(UTC, '2026-12-07T08:00:00', '2026-12-07T17:00:00'),
    ]);
  });

  it('answers the pieces in order, whatever the order they were written in', () => {
    const window = span(UTC, '2026-12-07', '2026-12-08');
    const spans = spansOf({ workdays: WEEKDAYS, hours: [...OFFICE_HOURS].reverse() }, window);
    expect(spans).toEqual([
      span(UTC, '2026-12-07T08:00:00', '2026-12-07T12:00:00'),
      span(UTC, '2026-12-07T13:00:00', '2026-12-07T17:00:00'),
    ]);
  });

  it('answers a whole span when it crosses a window edge', () => {
    const window = span(UTC, '2026-12-07T10:00:00', '2026-12-07T11:00:00');
    expect(spansOf({ workdays: WEEKDAYS, hours: OFFICE_HOURS }, window)).toEqual([
      span(UTC, '2026-12-07T08:00:00', '2026-12-07T12:00:00'),
    ]);
  });

  it('answers nothing for an empty window', () => {
    const at10 = at(UTC, '2026-12-07T10:00:00');
    expect(spansOf({ workdays: WEEKDAYS, hours: OFFICE_HOURS }, { start: at10, end: at10 })).toEqual([]);
  });

  it('works all 24 hours of a dated off day when the calendar states no hours', () => {
    const window = span(UTC, '2026-12-11', '2026-12-15');
    const spans = spansOf(
      { workdays: WEEKDAYS, dayOverrides: [{ date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] }] },
      window,
    );
    expect(spans).toEqual([
      span(UTC, '2026-12-11', '2026-12-12'),
      span(UTC, '2026-12-12T08:00:00', '2026-12-12T12:00:00'),
      span(UTC, '2026-12-14', '2026-12-15'),
    ]);
  });
});

describe('refusals', () => {
  const refuse = (options: CalendarOptions) => {
    expect(() => build(options)).toThrow(InvalidWorkingCalendarError);
    expect(() => build(options)).toThrow(/^calendar\(\): /);
  };
  const one = (date: string, hours = OFFICE_HOURS) => ({ date, hours });

  it('refuses a plain time that is not one, 24:00 included', () => {
    expect(() => build({ workdays: WEEKDAYS, hours: [{ from: '5pm', to: '18:00' }] })).toThrow(
      InvalidPlainTimeError,
    );
    expect(() => build({ workdays: WEEKDAYS, hours: [{ from: '08:00', to: '24:00' }] })).toThrow(
      InvalidPlainTimeError,
    );
  });

  it('refuses hours whose from equals to', () => {
    refuse({ workdays: WEEKDAYS, hours: [{ from: '08:00', to: '08:00' }] });
  });

  it('refuses an empty hours list and an empty dated hours list', () => {
    refuse({ workdays: WEEKDAYS, hours: [] });
    refuse({ workdays: WEEKDAYS, dayOverrides: [one('2026-12-24', [])] });
  });

  it('refuses a dayOverrides date that is not a real date', () => {
    refuse({ workdays: WEEKDAYS, dayOverrides: [one('2026-02-30')] });
    refuse({ workdays: WEEKDAYS, dayOverrides: [one('24 Dec')] });
  });

  it('refuses a date named twice in dayOverrides', () => {
    refuse({ workdays: WEEKDAYS, dayOverrides: [one('2026-12-24'), one('2026-12-24')] });
  });

  it('refuses a date in holidays and in dayOverrides', () => {
    refuse({ workdays: WEEKDAYS, holidays: ['2026-12-24'], dayOverrides: [one('2026-12-24')] });
  });

  it('refuses two pieces of one date that share time', () => {
    refuse({
      workdays: WEEKDAYS,
      hours: [
        { from: '08:00', to: '12:00' },
        { from: '11:00', to: '13:00' },
      ],
    });
  });

  it('refuses overlapping pieces in a dated hours list', () => {
    refuse({
      workdays: WEEKDAYS,
      dayOverrides: [
        one('2026-12-24', [
          { from: '08:00', to: '12:00' },
          { from: '11:00', to: '13:00' },
        ]),
      ],
    });
  });

  const shiftAndMorning = [
    { from: '22:00', to: '06:00' },
    { from: '05:00', to: '07:00' },
  ];

  it('passes a wrap that overlaps another piece only on the next date, when no workday follows', () => {
    expect(() => build({ workdays: [1, 3, 5], hours: shiftAndMorning })).not.toThrow();
  });

  it('refuses a night shift that runs into the hours of the next workday', () => {
    refuse({ workdays: [1, 2], hours: shiftAndMorning });
  });

  it('refuses the spill of Sunday into Monday when both work', () => {
    refuse({ workdays: [7, 1], hours: shiftAndMorning });
  });

  it('refuses a dated Saturday that starts before Friday night shift ends', () => {
    refuse({
      workdays: WEEKDAYS,
      hours: [{ from: '22:00', to: '06:00' }],
      dayOverrides: [one('2026-12-12', [{ from: '05:00', to: '07:00' }])],
    });
  });

  it('refuses a dated night shift that runs into the next workday hours', () => {
    refuse({
      workdays: WEEKDAYS,
      hours: [{ from: '05:00', to: '12:00' }],
      dayOverrides: [one('2026-12-10', [{ from: '22:00', to: '06:00' }])],
    });
  });

  it('checks the neighbors of a dated date although a holiday takes their own hours', () => {
    refuse({
      workdays: WEEKDAYS,
      hours: [{ from: '22:00', to: '06:00' }],
      holidays: ['2026-12-11'],
      dayOverrides: [one('2026-12-12', [{ from: '05:00', to: '07:00' }])],
    });
  });

  it('names the operation it was called for', () => {
    expect(() => buildCalendar({ workdays: [] }, 'workingCalendar()')).toThrow(/^workingCalendar\(\): /);
  });
});

describe('dayOverrides', () => {
  it('replaces the hours of a workday', () => {
    const window = span(UTC, '2026-12-24', '2026-12-25');
    const spans = spansOf(
      {
        workdays: WEEKDAYS,
        hours: OFFICE_HOURS,
        dayOverrides: [{ date: '2026-12-24', hours: [{ from: '08:00', to: '12:00' }] }],
      },
      window,
    );
    expect(spans).toEqual([span(UTC, '2026-12-24T08:00:00', '2026-12-24T12:00:00')]);
  });

  it('makes a day off a workday', () => {
    const saturday = build({
      workdays: WEEKDAYS,
      hours: OFFICE_HOURS,
      dayOverrides: [{ date: '2026-12-12', hours: [{ from: '08:00', to: '12:00' }] }],
    });
    expect(saturday.isWorkday('2026-12-12', UTC)).toBe(true);
    expect(saturday.addWorkdays('2026-12-11', 1, UTC)).toBe(at(UTC, '2026-12-12'));
    expect(saturday.addWorkdays('2026-12-12', 1, UTC)).toBe(at(UTC, '2026-12-14'));
    expect(saturday.addWorkdays('2026-12-14', -1, UTC)).toBe(at(UTC, '2026-12-12'));
    expect(saturday.workdaysBetween('2026-12-11', '2026-12-14', UTC)).toBe(2);
    const weekend = span(UTC, '2026-12-12', '2026-12-14');
    expect(saturday.offTime().coveredSpans(weekend, UTC)).toEqual([span(UTC, '2026-12-13', '2026-12-14')]);
    expect(saturday.offHours().coveredSpans(weekend, UTC)).toEqual([
      span(UTC, '2026-12-12', '2026-12-12T08:00:00'),
      span(UTC, '2026-12-12T12:00:00', '2026-12-13'),
    ]);
  });
});

describe('holidays', () => {
  it('keeps the spill of the date before', () => {
    const calendar: CalendarOptions = {
      workdays: [1, 2],
      hours: [{ from: '22:00', to: '06:00' }],
      holidays: ['2026-12-08'],
    };
    const window = span(UTC, '2026-12-08', '2026-12-09');
    expect(spansOf(calendar, window)).toEqual([span(UTC, '2026-12-07T22:00:00', '2026-12-08T06:00:00')]);
  });

  it('leaves the spill into a day off out of the off time', () => {
    const friday = { workdays: WEEKDAYS, hours: [{ from: '22:00', to: '06:00' }] };
    const window = span(UTC, '2026-12-12', '2026-12-13');
    expect(build(friday).offTime().coveredSpans(window, UTC)).toEqual([
      span(UTC, '2026-12-12T06:00:00', '2026-12-13'),
    ]);
  });
});

describe('daylight saving time', () => {
  it('counts the real hours of an overnight span on the spring-forward night', () => {
    const window = span(CHICAGO, '2026-03-07', '2026-03-09');
    const [shift] = spansOf({ workdays: [6], hours: [{ from: '22:00', to: '06:00' }] }, window, CHICAGO);
    expect(shift).toBeDefined();
    expect(shift ? diffMs(shift.end, shift.start) : 0).toBe(7 * MS.HOUR);
  });

  it('starts a plain time the clock skips at the next real time', () => {
    const window = span(CHICAGO, '2026-03-08', '2026-03-09');
    expect(spansOf({ workdays: [7], hours: [{ from: '02:30', to: '05:00' }] }, window, CHICAGO)).toEqual([
      { start: at(CHICAGO, '2026-03-08T03:30:00'), end: at(CHICAGO, '2026-03-08T05:00:00') },
    ]);
  });

  it('holds no working time in a piece the clock change leaves without length', () => {
    const window = span(CHICAGO, '2026-03-08', '2026-03-09');
    expect(spansOf({ workdays: [7], hours: [{ from: '02:30', to: '03:00' }] }, window, CHICAGO)).toEqual([]);
  });
});

describe('the shading partition', () => {
  const clock = fc.record({ hour: fc.integer({ min: 0, max: 23 }), minute: fc.constantFrom(0, 30) });
  const plain = ({ hour, minute }: { hour: number; minute: number }) =>
    `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  it('splits every window into working time, off time and off hours with no gap and no overlap', () => {
    fc.assert(
      fc.property(
        clock,
        clock,
        fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 7 }),
        fc.integer({ min: 0, max: 20 * 24 }),
        fc.integer({ min: 1, max: 10 * 24 }),
        fc.constantFrom(UTC, CHICAGO),
        (from, to, days, startHour, lengthHours, time) => {
          fc.pre(plain(from) !== plain(to));
          let calendar;
          try {
            calendar = build({
              workdays: days as never,
              hours: [{ from: plain(from), to: plain(to) }],
            });
          } catch (error) {
            if (error instanceof InvalidWorkingCalendarError) return; // a night shift that overlaps itself
            throw error;
          }
          const start = addMs(at(time, '2026-03-01T00:00:00'), startHour * MS.HOUR);
          const window: TimeSpan = { start, end: addMs(start, lengthHours * MS.HOUR) };
          const working = (calendar.workingSpans?.(window, time) ?? []).flatMap(
            (s) => overlap(s, window) ?? [],
          );
          const parts = [
            ...working,
            ...calendar.offTime().coveredSpans(window, time),
            ...calendar.offHours().coveredSpans(window, time),
          ];
          expect(mergeSpans(parts)).toEqual([window]);
          const total = parts.reduce((sum, part) => sum + diffMs(part.end, part.start), 0);
          expect(total).toBe(diffMs(window.end, window.start));
        },
      ),
    );
  });
});
