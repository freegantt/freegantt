// scheduling/working-hours — the hours a calendar works inside a day. It parses `hours` and
// `dayOverrides`, refuses overlapping hours, and answers which spans of time are working time.
// A pure value reader: the day math lives in `working-calendar.ts`.

import type { Instant, PlainTimeInput, TimeSpan } from '../model/index.js';
import { InvalidWorkingCalendarError } from '../model/index.js';
import { complement, mergeSpans, overlap, readPlainTime } from '../time/index.js';
import type { ZonedTime } from '../time/index.js';
import { DAYS_PER_WEEK, dayNumberOf, modulo, plainDateOf, readDayNumber } from './civil-day.js';

/** One daily piece of working time, as two wall-clock times. `to` earlier than `from` runs past
 *  midnight into the next day: `{ from: '22:00', to: '06:00' }`. `to: '00:00'` ends at midnight. */
export interface WorkingHours {
  /** When work starts, `'HH:MM'` or `'HH:MM:SS'`. */
  readonly from: PlainTimeInput;
  /** When work stops. Must differ from `from`. */
  readonly to: PlainTimeInput;
}

/** The working hours of one date, in place of that weekday's hours. */
export interface DayOverride {
  /** The date, `'YYYY-MM-DD'` in the Dataset zone. */
  readonly date: string;
  /** At least one. The date works these hours, also when its weekday is not a workday. */
  readonly hours: readonly WorkingHours[];
}

interface PlainClock {
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

/** One piece of working time after parsing. A piece belongs to the date it starts on. */
interface HoursPiece {
  readonly from: PlainClock;
  readonly to: PlainClock;
  /** `to` falls on the next date. */
  readonly wraps: boolean;
  readonly fromSecond: number;
  /** Where the piece stops on its own date: the end of the date when it wraps. */
  readonly ownEndSecond: number;
  /** How far the piece runs into the next date. Zero when it does not. */
  readonly spillSecond: number;
}

type HoursOfDate = readonly HoursPiece[];

/** The hours of a calendar that states hours. */
export interface CalendarHours {
  /** The hours of the date with this day number: its override, else its weekday's hours, else none. */
  hoursOf(day: number): HoursOfDate;
  /** Day numbers named in `dayOverrides`, ascending. */
  readonly overriddenDays: readonly number[];
}

export interface CalendarHoursInput {
  readonly hours: readonly WorkingHours[] | undefined;
  readonly dayOverrides: readonly DayOverride[] | undefined;
  /** Weekdays of the pattern, zero-based: 0 is Monday. */
  readonly workdayPositions: readonly number[];
  /** Day numbers of every holiday, also those on a non-workday. */
  readonly holidayDays: ReadonlySet<number>;
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const MIDNIGHT: PlainClock = Object.freeze({ hour: 0, minute: 0, second: 0 });
const NO_HOURS: HoursOfDate = Object.freeze([]);

// A workday with no stated hours works the whole date.
const WHOLE_DATE: HoursOfDate = Object.freeze([
  Object.freeze({
    from: MIDNIGHT,
    to: MIDNIGHT,
    wraps: true,
    fromSecond: 0,
    ownEndSecond: SECONDS_PER_DAY,
    spillSecond: 0,
  }),
]);

function secondOfDay(clock: PlainClock): number {
  return clock.hour * SECONDS_PER_HOUR + clock.minute * SECONDS_PER_MINUTE + clock.second;
}

function readPiece(hours: WorkingHours, operation: string): HoursPiece {
  const from = readPlainTime(hours.from, operation);
  const to = readPlainTime(hours.to, operation);
  const fromSecond = secondOfDay(from);
  const toSecond = secondOfDay(to);
  if (fromSecond === toSecond) {
    throw new InvalidWorkingCalendarError(
      `hours from "${hours.from}" to "${hours.to}" start and stop together, so they hold no time.`,
      operation,
    );
  }
  const wraps = toSecond < fromSecond;
  return {
    from,
    to,
    wraps,
    fromSecond,
    ownEndSecond: wraps ? SECONDS_PER_DAY : toSecond,
    spillSecond: wraps ? toSecond : 0,
  };
}

function readPieces(list: readonly WorkingHours[], where: string, operation: string): HoursOfDate {
  if (list.length === 0) {
    throw new InvalidWorkingCalendarError(
      `${where} names no working time. Use holidays for a whole day off.`,
      operation,
    );
  }
  const pieces = list.map((hours) => readPiece(hours, operation)).sort((a, b) => a.fromSecond - b.fromSecond);
  pieces.forEach((piece, index) => {
    const before = pieces[index - 1];
    if (before && piece.fromSecond < before.ownEndSecond) {
      throw new InvalidWorkingCalendarError(
        `${where} overlap: two pieces share time on one date.`,
        operation,
      );
    }
  });
  return pieces;
}

function spillOf(pieces: HoursOfDate): number {
  return Math.max(0, ...pieces.map((piece) => piece.spillSecond));
}

// A night shift's spill into the next date may not share time with that date's own hours.
function refuseSpillOverlap(day: HoursOfDate, nextDay: HoursOfDate, where: string, operation: string): void {
  const first = nextDay[0];
  if (first && spillOf(day) > first.fromSecond) {
    throw new InvalidWorkingCalendarError(
      `${where} overlap: a shift that runs past midnight shares time with the hours of the next date.`,
      operation,
    );
  }
}

interface DatedHours {
  /** How an error names this date. */
  readonly where: string;
  readonly pieces: HoursOfDate;
}

function readOverrides(
  overrides: readonly DayOverride[],
  holidayDays: ReadonlySet<number>,
  operation: string,
): Map<number, DatedHours> {
  const byDay = new Map<number, DatedHours>();
  for (const override of overrides) {
    const day = readDayNumber(override.date, operation);
    if (byDay.has(day)) {
      throw new InvalidWorkingCalendarError(`dayOverrides names ${override.date} twice.`, operation);
    }
    if (holidayDays.has(day)) {
      throw new InvalidWorkingCalendarError(
        `${override.date} is in holidays and in dayOverrides. A date is one or the other.`,
        operation,
      );
    }
    const where = `dayOverrides ${override.date}`;
    byDay.set(day, { where, pieces: readPieces(override.hours, where, operation) });
  }
  return byDay;
}

/**
 * Reads and checks the hours of a calendar. Returns `undefined` when the calendar states no hours and
 * no `dayOverrides`: such a calendar works whole days and has no working spans. A mistake throws here,
 * at the call that writes it.
 */
export function readCalendarHours(input: CalendarHoursInput, operation: string): CalendarHours | undefined {
  const { hours, dayOverrides, workdayPositions, holidayDays } = input;
  const statesOverrides = dayOverrides !== undefined && dayOverrides.length > 0;
  if (hours === undefined && !statesOverrides) return undefined;

  const pattern = hours === undefined ? WHOLE_DATE : readPieces(hours, 'hours', operation);
  const patternDays = new Set(workdayPositions);
  const dated = readOverrides(dayOverrides ?? [], holidayDays, operation);

  const hoursOf = (day: number): HoursOfDate => {
    const own = dated.get(day);
    if (own) return own.pieces;
    return patternDays.has(modulo(day, DAYS_PER_WEEK)) && !holidayDays.has(day) ? pattern : NO_HOURS;
  };
  // Holidays are ignored here: a holiday date may still carry the spill of the date before it.
  const hoursIgnoringHolidays = (day: number): HoursOfDate =>
    dated.get(day)?.pieces ?? (patternDays.has(modulo(day, DAYS_PER_WEEK)) ? pattern : NO_HOURS);

  if (workdayPositions.some((position) => patternDays.has((position + 1) % DAYS_PER_WEEK))) {
    refuseSpillOverlap(pattern, pattern, 'hours', operation);
  }
  for (const [day, { where, pieces }] of dated) {
    refuseSpillOverlap(hoursIgnoringHolidays(day - 1), pieces, where, operation);
    refuseSpillOverlap(pieces, hoursIgnoringHolidays(day + 1), where, operation);
  }

  return { hoursOf, overriddenDays: [...dated.keys()].sort((a, b) => a - b) };
}

function startOfDate(day: number, time: ZonedTime): Instant {
  return time.fromPlain({ ...plainDateOf(day), ...MIDNIGHT });
}

function resolvePiece(piece: HoursPiece, day: number, time: ZonedTime): TimeSpan {
  const start = time.fromPlain({ ...plainDateOf(day), ...piece.from });
  const endDay = piece.wraps ? day + 1 : day;
  return { start, end: time.fromPlain({ ...plainDateOf(endDay), ...piece.to }) };
}

/**
 * The working time that overlaps `window`, as half-open spans in order. A span is whole: one that
 * crosses a window edge is not cut. The scan starts the date before the window, so a shift that
 * began the evening before still shows. A piece that a DST change leaves with no length holds no time.
 */
export function workingSpansIn(window: TimeSpan, hours: CalendarHours, time: ZonedTime): TimeSpan[] {
  const spans: TimeSpan[] = [];
  if (window.start >= window.end) return spans;
  for (let day = dayNumberOf(window.start, time) - 1; startOfDate(day, time) < window.end; day += 1) {
    const pieces = hours
      .hoursOf(day)
      .map((piece) => resolvePiece(piece, day, time))
      .filter((span) => span.start < span.end);
    for (const span of mergeSpans(pieces)) {
      if (span.end > window.start && span.start < window.end) spans.push(span);
    }
  }
  return spans;
}

/** The whole dates inside `window` that `keep` accepts, each clipped to the window. */
export function dateSpansWhere(
  window: TimeSpan,
  time: ZonedTime,
  keep: (day: number) => boolean,
): TimeSpan[] {
  const spans: TimeSpan[] = [];
  for (const dayStart of time.eachDay({ start: time.startOfDay(window.start), end: window.end })) {
    if (!keep(dayNumberOf(dayStart, time))) continue;
    const clipped = overlap({ start: dayStart, end: time.addDays(dayStart, 1) }, window);
    if (clipped) spans.push(clipped);
  }
  return spans;
}

/** `spans` with every `cut` taken out of them. */
export function subtractSpans(spans: readonly TimeSpan[], cuts: readonly TimeSpan[]): TimeSpan[] {
  return spans.flatMap((span) => {
    const inside = cuts.flatMap((cut) => overlap(cut, span) ?? []);
    return complement(span, mergeSpans(inside));
  });
}
