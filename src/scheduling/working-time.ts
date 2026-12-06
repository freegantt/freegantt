// scheduling/working-time — the place of an instant on the line of a calendar's working time.
// A place counts units of working time: whole workdays, working hours or working minutes. The
// working-time snap and the scheduling engine read the same places, so they never disagree.

import type { Instant, TimeSpan } from '../model/index.js';
import { MS, addMs, diffMs } from '../time/index.js';
import type { ZonedTime } from '../time/index.js';
import { dayNumberOf, plainDateOf } from './civil-day.js';
import type { WorkingCalendar } from './working-calendar.js';

/** What one unit of working time is. */
export type WorkingTimeUnit = 'day' | 'hour' | 'minute';

/** Which side of an unnamed place a date takes. A start takes where work starts, an end where work stops. */
export type PlaceEdge = 'start' | 'end';

/** One unit of working time: the pieces of time it holds, in order. A workday under `'day'` holds all its
 *  working spans. An hour holds part of one span. */
interface Unit {
  readonly pieces: readonly TimeSpan[];
  /** Working milliseconds in the unit. */
  readonly length: number;
}

function millisecondsOf(unit: 'hour' | 'minute'): number {
  return unit === 'hour' ? MS.HOUR : MS.MINUTE;
}

// A place nearer than this to a whole number is that number. Float error at a large place stays far below it.
const WHOLE_PLACE_TOLERANCE = 1e-9;
// Float error in `share × length` stays below this many milliseconds.
const MILLISECOND_TOLERANCE = 1e-3;

function startOfDate(day: number, time: ZonedTime): Instant {
  return time.fromPlain({ ...plainDateOf(day), hour: 0, minute: 0, second: 0 });
}

function lengthOf(pieces: readonly TimeSpan[]): number {
  return pieces.reduce((sum, piece) => sum + diffMs(piece.end, piece.start), 0);
}

// The working spans that start on `day`. A shift that began the evening before belongs to that evening's date.
function spansStartingOn(calendar: WorkingCalendar, day: number, time: ZonedTime): readonly TimeSpan[] {
  const window = { start: startOfDate(day, time), end: startOfDate(day + 1, time) };
  if (!calendar.workingSpans) return calendar.isWorkday(window.start, time) ? [window] : [];
  return calendar
    .workingSpans(window, time)
    .filter((span) => span.start >= window.start && span.start < window.end);
}

function chunksOf(span: TimeSpan, unitMs: number): Unit[] {
  const units: Unit[] = [];
  const total = diffMs(span.end, span.start);
  for (let offset = 0; offset < total; offset += unitMs) {
    const length = Math.min(unitMs, total - offset);
    units.push({
      pieces: [{ start: addMs(span.start, offset), end: addMs(span.start, offset + length) }],
      length,
    });
  }
  return units;
}

// The units of one date. A workday that holds no working time still has one empty unit under 'day'.
function unitsOnDate(
  calendar: WorkingCalendar,
  day: number,
  unit: WorkingTimeUnit,
  time: ZonedTime,
): readonly Unit[] {
  const spans = spansStartingOn(calendar, day, time);
  if (unit !== 'day') return spans.flatMap((span) => chunksOf(span, millisecondsOf(unit)));
  if (spans.length > 0) return [{ pieces: spans, length: lengthOf(spans) }];
  const midnight = startOfDate(day, time);
  const worksToday = calendar.isWorkday(midnight, time);
  return worksToday ? [{ pieces: [{ start: midnight, end: midnight }], length: 0 }] : [];
}

function nextWorkday(calendar: WorkingCalendar, day: number, time: ZonedTime): number {
  return dayNumberOf(calendar.addWorkdays(startOfDate(day, time), 1, time), time);
}

function previousWorkday(calendar: WorkingCalendar, day: number, time: ZonedTime): number {
  return dayNumberOf(calendar.addWorkdays(startOfDate(day, time), -1, time), time);
}

// The date whose units hold `at`: the date a working span starts on, else the date of `at` itself.
function ownerDateOf(calendar: WorkingCalendar, at: Instant, time: ZonedTime): number {
  const holding = calendar.workingSpans?.({ start: at, end: addMs(at, 1) }, time)[0];
  return dayNumberOf(holding ? holding.start : at, time);
}

// Units on the workdays from `first` up to, not including, `last`. Negative when `last` comes first.
function unitsBetween(
  calendar: WorkingCalendar,
  first: number,
  last: number,
  unit: WorkingTimeUnit,
  time: ZonedTime,
): number {
  if (last < first) return -unitsBetween(calendar, last, first, unit, time);
  if (unit === 'day')
    return calendar.workdaysBetween(startOfDate(first, time), startOfDate(last, time), time);
  let count = 0;
  for (let day = first; day < last; day = nextWorkday(calendar, day, time)) {
    count += unitsOnDate(calendar, day, unit, time).length;
  }
  return count;
}

// How many units of `units` have passed at `at`, with the share of the unit `at` is in.
function unitsWorkedBefore(units: readonly Unit[], at: Instant): number {
  let count = 0;
  for (const unit of units) {
    const worked = unit.pieces.reduce(
      (sum, piece) => sum + Math.max(0, Math.min(diffMs(at, piece.start), diffMs(piece.end, piece.start))),
      0,
    );
    if (worked === 0) break;
    if (worked >= unit.length) count += 1;
    else return count + worked / unit.length;
  }
  return count;
}

/**
 * The place of `at`, counted from `from`: how many units of working time lie between the start of the
 * date that holds `from` and `at`. The part of a unit already worked counts as a share. Off time has the
 * place of the next work start. A calendar with no working spans works whole workdays, midnight to midnight.
 */
export function placeOf(
  calendar: WorkingCalendar,
  from: Instant,
  at: Instant,
  unit: WorkingTimeUnit,
  time: ZonedTime,
): number {
  const origin = ownerDateOf(calendar, from, time);
  const target = ownerDateOf(calendar, at, time);
  const before = unitsBetween(calendar, origin, target, unit, time);
  return before + unitsWorkedBefore(unitsOnDate(calendar, target, unit, time), at);
}

// The unit with this index, counted from the first unit of the date `origin`. Negative indexes go back.
function unitAt(
  calendar: WorkingCalendar,
  origin: number,
  index: number,
  unit: WorkingTimeUnit,
  time: ZonedTime,
): Unit {
  if (unit === 'day') {
    const originStart = startOfDate(origin, time);
    const firstWorkday = calendar.isWorkday(originStart, time) ? origin : nextWorkday(calendar, origin, time);
    const day = dayNumberOf(calendar.addWorkdays(startOfDate(firstWorkday, time), index, time), time);
    return unitsOnDate(calendar, day, unit, time)[0] as Unit;
  }
  if (index >= 0) {
    let passed = 0;
    for (let day = origin; ; day = nextWorkday(calendar, day, time)) {
      const units = unitsOnDate(calendar, day, unit, time);
      const found = units[index - passed];
      if (found) return found;
      passed += units.length;
    }
  }
  let passed = 0;
  for (let day = previousWorkday(calendar, origin, time); ; day = previousWorkday(calendar, day, time)) {
    const units = unitsOnDate(calendar, day, unit, time);
    const remaining = -index - passed;
    const found = remaining <= units.length ? units[units.length - remaining] : undefined;
    if (found) return found;
    passed += units.length;
  }
}

// The instant `share` of the way through `unit`. A start rounds down and an end rounds up, so a move never
// shrinks a bar. Where two pieces of the unit meet, a start takes the later piece and an end the earlier.
function instantInUnit(unit: Unit, share: number, edge: PlaceEdge): Instant {
  const worked = share * unit.length;
  const target =
    edge === 'start'
      ? Math.min(unit.length, Math.floor(worked + MILLISECOND_TOLERANCE))
      : Math.max(0, Math.ceil(worked - MILLISECOND_TOLERANCE));
  let passed = 0;
  for (const piece of unit.pieces) {
    const length = diffMs(piece.end, piece.start);
    const inside = edge === 'start' ? target < passed + length : target <= passed + length;
    if (inside) return addMs(piece.start, target - passed);
    passed += length;
  }
  const last = unit.pieces[unit.pieces.length - 1] as TimeSpan;
  return last.end;
}

/**
 * The instant of `place`, counted from `from` as `placeOf` counts. A place inside off time names many
 * instants: a start takes the latest one, where work starts. An end takes the earliest, where work stops.
 */
export function instantAt(
  calendar: WorkingCalendar,
  from: Instant,
  place: number,
  edge: PlaceEdge,
  unit: WorkingTimeUnit,
  time: ZonedTime,
): Instant {
  const origin = ownerDateOf(calendar, from, time);
  const nearest = Math.round(place);
  const isWhole = Math.abs(place - nearest) < WHOLE_PLACE_TOLERANCE;
  if (isWhole) {
    if (edge === 'start') {
      const first = unitAt(calendar, origin, nearest, unit, time);
      return (first.pieces[0] as TimeSpan).start;
    }
    const previous = unitAt(calendar, origin, nearest - 1, unit, time);
    return (previous.pieces[previous.pieces.length - 1] as TimeSpan).end;
  }
  const index = Math.floor(place);
  return instantInUnit(unitAt(calendar, origin, index, unit, time), place - index, edge);
}
