// scheduling/ — how the engine counts for a calendar that states working hours. A date has a place on
// the line of the calendar's working time (`working-time.ts`). A lag, a moved span and a float all
// become sums of places, so the engine and the working-time snap never disagree.
import type { Duration, Instant } from '../model/index.js';
import { addMs, diffMs } from '../time/index.js';
import type { ZonedTime } from '../time/index.js';
import { applyLag } from './apply-lag.js';
import type { DayCounting } from './day-counting-types.js';
import type { ScheduleField } from './schedule-entry.js';
import type { Span } from './day-counting-types.js';
import type { WorkingCalendar } from './working-calendar.js';
import { instantAt, placeOf } from './working-time.js';
import type { WorkingTimeUnit } from './working-time.js';

/** What one day is, in the unit the places count. */
export interface WorkingTimeScale {
  /** The unit a place counts: whole workdays, working hours or working minutes. */
  readonly unit: WorkingTimeUnit;
  /** How many `unit` make one day. Default 1, so a place under `'day'` is already a day count. */
  readonly unitsPerDay?: number;
}

/**
 * The counting of a calendar that states working hours. A start in off time moves to the next work
 * start. An end in off time moves back to the last work stop. A day lag, a span's length and a day
 * count all go through places on the working-time line.
 * So a part of a day counts as its share.
 */
export function workingTimeCounting(
  calendar: WorkingCalendar,
  time: ZonedTime,
  scale: WorkingTimeScale,
): DayCounting {
  const { unit } = scale;
  const unitsPerDay = scale.unitsPerDay ?? 1;
  const placeFrom = (from: Instant, at: Instant): number => placeOf(calendar, from, at, unit, time);
  const landAt = (from: Instant, place: number, edge: ScheduleField): Instant =>
    instantAt(calendar, from, place, edge, unit, time);

  const settle = (field: ScheduleField, date: Instant): Instant => landAt(date, placeFrom(date, date), field);

  const lengthOf = (span: Span): number =>
    placeFrom(span.start, span.end) - placeFrom(span.start, span.start);

  return Object.freeze<DayCounting>({
    supports: (lag) =>
      lag.unit === 'day'
        ? Number.isInteger(lag.value)
        : applyLag(0 as Instant, lag) !== undefined && lag.unit !== 'week',

    lagLanding(anchor: Instant, lag: Duration, field: ScheduleField) {
      if (lag.unit !== 'day') return lag.unit === 'week' ? undefined : applyLag(anchor, lag);
      if (!Number.isInteger(lag.value)) return undefined;
      const from = settle(field, anchor);
      return landAt(from, placeFrom(from, from) + lag.value * unitsPerDay, field);
    },

    settle,

    daysBetween: (from, to) => (placeFrom(from, to) - placeFrom(from, from)) / unitsPerDay,

    follow(span, anchor, to) {
      const length = lengthOf(span);
      if (length <= 0) {
        const shift = diffMs(to, span[anchor]);
        return { start: addMs(span.start, shift), end: addMs(span.end, shift) };
      }
      const place = placeFrom(to, to);
      if (anchor === 'start') return { start: to, end: landAt(to, place + length, 'end') };
      return { start: landAt(to, place - length, 'start'), end: to };
    },
  });
}
