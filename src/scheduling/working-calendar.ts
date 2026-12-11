// scheduling/working-calendar — which days count as workdays, and which hours of them count as work.
// A pure value: the weekday set, the holiday dates and the hours a consumer states. The library
// ships no holiday list. Nothing in core reads it.

import type { Instant, InstantInput, TimeSpan, TimeUnit } from '../model/index.js';
import { InvalidWorkingCalendarError } from '../model/index.js';
import type { ZonedTime } from '../time/index.js';
import { DAYS_PER_WEEK, dayNumberOf, modulo, plainDateOf, readDayNumber } from './civil-day.js';
import { dateSpansWhere, readCalendarHours, subtractSpans, workingSpansIn } from './working-hours.js';
import type { DayOverride, WorkingHours } from './working-hours.js';

/** ISO day of week: 1 = Monday … 7 = Sunday. */
export type Workday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** @deprecated Since 0.3.1. Use `CalendarOptions`. Removed in 0.4. */
export interface WorkingCalendarOptions {
  /** The weekdays people work. At least one. */
  workdays: readonly Workday[];
  /** Whole days off, as `'YYYY-MM-DD'` dates in the Dataset zone. A holiday on a non-workday changes nothing. */
  holidays?: readonly string[];
}

/**
 * What a working calendar states. Hours are opt-in: with no `hours` and no `dayOverrides`, every
 * workday works all day, and the calendar has no `workingSpans`.
 *
 * - Working hours belong to the date they start on. Monday's `22:00`-`06:00` is Monday's work.
 * - The plain times decide the wrap: `to` earlier than `from`, or `to` `00:00`, runs into the next date.
 * - A plain time that a DST change skips or repeats resolves as the Dataset zone resolves it.
 * - A date in `dayOverrides` works those hours. Else a workday that is not a holiday works `hours`.
 * - A date with hours of its own is a workday. So a dated Saturday is a workday.
 * - A holiday removes the hours of its own date only. Hours that start the day before stay work.
 * - Two pieces of one date that touch are one working span.
 *
 * Overlapping hours throw `InvalidWorkingCalendarError`, a night shift that runs into the next
 * date's hours included.
 */
export interface CalendarOptions {
  /** The weekdays people work. At least one. ISO numbers: 1 is Monday, 7 is Sunday. */
  workdays: readonly Workday[];
  /** Whole days off, as `'YYYY-MM-DD'` dates in the Dataset zone. A holiday on a non-workday changes nothing. */
  holidays?: readonly string[];
  /** The working hours of every workday. At least one. Omit it, and a workday works all 24 hours. */
  hours?: readonly WorkingHours[];
  /** Dates with their own hours: a part day, or work on a day that is normally off. */
  dayOverrides?: readonly DayOverride[];
  /** What one day means when the calendar has hours. `'workday'` (default): one working day, whatever
   *  its length. `{ hours: n }`: a day is n working hours. A calendar with no hours
   *  ignores it. */
  dayLength?: DayLength;
}

/** How long one day is when a calendar has hours: one working day of any length, or a count of hours
 *  above 0 and at most 24. */
export type DayLength = 'workday' | { readonly hours: number };

const HOURS_PER_DAY = 24;

/** The shape `timeShading()` reads as a `TimeCover`. `scheduling/` may not import `extensions/`,
 *  so the shape is stated here and a type test in `api/` proves the two match. */
export interface OffTimeCover {
  hideWhenCoarserThan: TimeUnit;
  coveredSpans(window: TimeSpan, time: ZonedTime): readonly TimeSpan[];
}

/** An immutable set of workdays and holidays. A new calendar is a new object. Every answer reads the
 *  day in the Dataset zone, so a 23-hour or 25-hour day still counts as one day. */
export interface WorkingCalendar {
  /** Is the day that holds `day` a workday? */
  isWorkday(day: InstantInput, time: ZonedTime): boolean;
  /** `instant` moved by `count` workdays, at the same wall-clock time. A negative count moves back.
   *  From a non-workday, `1` lands on the next workday and `-1` on the previous one. */
  addWorkdays(instant: InstantInput, count: number, time: ZonedTime): Instant;
  /** Workdays in the half-open day range from the day of `a` up to the day of `b`. It is negative when `b` is earlier. */
  workdaysBetween(a: InstantInput, b: InstantInput, time: ZonedTime): number;
  /** The days off, as a cover for `timeShading()`. Hours that run past midnight from a workday stay work. */
  offTime(): OffTimeCover;
  /** The working time that overlaps `window`, as half-open spans in order. A span is whole: one that
   *  crosses a window edge is not cut. Present only on a calendar that states working hours; omit it,
   *  and every reader treats each workday as working all 24 hours. */
  workingSpans?(window: TimeSpan, time: ZonedTime): readonly TimeSpan[];
  /** What one day means to a reader that counts days in this calendar's working time. Present only on a
   *  calendar that states working hours, beside `workingSpans`. `'workday'` is the default. */
  readonly dayLength?: DayLength;
}

/** What `buildCalendar` makes: a `WorkingCalendar` and the off hours of its workdays. */
export interface BuiltCalendar extends WorkingCalendar {
  /** The off time on workdays (nights, a lunch break, the rest of a part day), as a cover for
   *  `timeShading()`. Hides above `'hour'`. A calendar with no hours covers nothing. */
  offHours(): OffTimeCover;
}

function readWorkdays(workdays: readonly Workday[], operation: string): number[] {
  const positions = new Set<number>();
  for (const workday of workdays) {
    if (!Number.isInteger(workday) || workday < 1 || workday > DAYS_PER_WEEK) {
      throw new InvalidWorkingCalendarError(
        `${String(workday)} is not an ISO weekday. Use 1 (Monday) to 7 (Sunday).`,
        operation,
      );
    }
    positions.add(workday - 1);
  }
  if (positions.size === 0)
    throw new InvalidWorkingCalendarError(
      'workdays names no weekday, so no day can be a workday.',
      operation,
    );
  return [...positions].sort((a, b) => a - b);
}

// How many of the ascending `days` come before `day`. A binary search.
function countBefore(days: readonly number[], day: number): number {
  let low = 0;
  let high = days.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((days[middle] as number) < day) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The first day for which `reached` holds. `reached` is false before it and true from it on;
// `guess` only starts the search.
function firstDayReaching(guess: number, reached: (day: number) => boolean): number {
  let low = guess - DAYS_PER_WEEK;
  for (let step = DAYS_PER_WEEK; reached(low); step *= 2) low -= step;
  let high = guess + DAYS_PER_WEEK;
  for (let step = DAYS_PER_WEEK; !reached(high); step *= 2) high += step;
  while (high - low > 1) {
    const middle = low + Math.floor((high - low) / 2);
    if (reached(middle)) high = middle;
    else low = middle;
  }
  return high;
}

function checkDayLength(dayLength: DayLength | undefined, operation: string): void {
  if (dayLength === undefined || dayLength === 'workday') return;
  const { hours } = dayLength;
  if (!(hours > 0 && hours <= HOURS_PER_DAY))
    throw new InvalidWorkingCalendarError(
      `dayLength.hours is ${String(hours)}. Use a number above 0 and at most ${HOURS_PER_DAY}.`,
      operation,
    );
}

// A copy, so a caller who changes the option later does not change the calendar.
function readDayLength(dayLength: DayLength | undefined): DayLength {
  return dayLength === undefined || dayLength === 'workday'
    ? 'workday'
    : Object.freeze({ hours: dayLength.hours });
}

/**
 * Builds one calendar from its rules. `operation` names the factory, so a refusal reads
 * `calendar(): …` or `workingCalendar(): …`.
 */
export function buildCalendar(options: CalendarOptions, operation: string): BuiltCalendar {
  const positions = readWorkdays(options.workdays, operation);
  checkDayLength(options.dayLength, operation);
  const perWeek = positions.length;
  const isPatternDay = (day: number) => positions.includes(modulo(day, DAYS_PER_WEEK));

  const holidayDays = new Set((options.holidays ?? []).map((text) => readDayNumber(text, operation)));
  const hours = readCalendarHours(
    { hours: options.hours, dayOverrides: options.dayOverrides, workdayPositions: positions, holidayDays },
    operation,
  );

  // Only a holiday on a pattern weekday removes a workday. Sorted, so a binary search counts them.
  const holidays = [...holidayDays].filter(isPatternDay).sort((a, b) => a - b);
  // A date with its own hours on a non-workday weekday adds a workday.
  const extraDays = (hours?.overriddenDays ?? []).filter((day) => !isPatternDay(day));
  const isExtraDay = new Set(extraDays);

  // Pattern workdays before `day`, with holidays and extra days ignored.
  const patternBefore = (day: number): number => {
    const week = Math.floor(day / DAYS_PER_WEEK);
    const weekday = modulo(day, DAYS_PER_WEEK);
    return week * perWeek + positions.filter((position) => position < weekday).length;
  };
  // The pattern workday with this zero-based index.
  const patternDayAt = (index: number): number =>
    Math.floor(index / perWeek) * DAYS_PER_WEEK + (positions[modulo(index, perWeek)] as number);

  const workdaysBefore = (day: number): number =>
    patternBefore(day) - countBefore(holidays, day) + countBefore(extraDays, day);
  const isWorkdayNumber = (day: number): boolean =>
    isExtraDay.has(day) || (isPatternDay(day) && !holidayDays.has(day));
  // The workday with this zero-based index.
  const workdayAt = (index: number): number =>
    firstDayReaching(patternDayAt(index), (day) => workdaysBefore(day + 1) > index);

  const workingSpans = (window: TimeSpan, time: ZonedTime): readonly TimeSpan[] =>
    hours ? workingSpansIn(window, hours, time) : [];

  const calendar: BuiltCalendar = {
    isWorkday(day, time) {
      return isWorkdayNumber(dayNumberOf(time.toInstant(day), time));
    },

    addWorkdays(from, count, time) {
      const start = time.toInstant(from);
      if (count === 0) return start;
      const origin = dayNumberOf(start, time);
      const index = count > 0 ? workdaysBefore(origin + 1) + count - 1 : workdaysBefore(origin) + count;
      return time.fromPlain({ ...time.toPlain(start), ...plainDateOf(workdayAt(index)) });
    },

    workdaysBetween(a, b, time) {
      return (
        workdaysBefore(dayNumberOf(time.toInstant(b), time)) -
        workdaysBefore(dayNumberOf(time.toInstant(a), time))
      );
    },

    offTime() {
      return {
        hideWhenCoarserThan: 'day',
        coveredSpans(window, time) {
          const daysOff = dateSpansWhere(window, time, (day) => !isWorkdayNumber(day));
          return hours ? subtractSpans(daysOff, workingSpansIn(window, hours, time)) : daysOff;
        },
      };
    },

    offHours() {
      return {
        hideWhenCoarserThan: 'hour',
        coveredSpans(window, time) {
          if (!hours) return [];
          const workdays = dateSpansWhere(window, time, isWorkdayNumber);
          return subtractSpans(workdays, workingSpansIn(window, hours, time));
        },
      };
    },
  };
  const dayLength = readDayLength(options.dayLength);
  return Object.freeze(hours ? { ...calendar, workingSpans, dayLength } : calendar);
}

/** @deprecated Since 0.3.1. Use `calendar()`: the same options, and it also installs as a plugin. Removed in 0.4.
 *
 * Call: `workingCalendar({ workdays: [1, 2, 3, 4, 5], holidays: ['2026-12-25'] })`. Pass the result
 *  to `timeShading([{ covers: calendar.offTime() }])`, or ask it the three workday questions. */
export function workingCalendar(options: WorkingCalendarOptions): WorkingCalendar {
  const { workdays, holidays } = options;
  const calendar = buildCalendar(
    holidays === undefined ? { workdays } : { workdays, holidays },
    'workingCalendar()',
  );
  const fourMembers: WorkingCalendar = {
    isWorkday: (day, time) => calendar.isWorkday(day, time),
    addWorkdays: (from, count, time) => calendar.addWorkdays(from, count, time),
    workdaysBetween: (a, b, time) => calendar.workdaysBetween(a, b, time),
    offTime: () => calendar.offTime(),
  };
  return Object.freeze(fourMembers);
}
