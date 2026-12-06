// extensions/features/ — the `calendar()` built-in (ADR 0048). One object is the working calendar value and
// a Dataset plugin. Shading, the working-time snap and, later, `scheduling()` all read the same object.
// It holds no install state, so one calendar serves many Datasets and works as a plain value.

import type { DataPlugin } from '../../api/gantt.js';
import { buildCalendar } from '../../api/schedule-facade.js';
import type {
  CalendarOptions,
  OffTimeCover,
  WorkingCalendar,
  WorkingTimeUnit,
} from '../../api/schedule-facade.js';
import type { CalendarSource } from '../../api/calendar-source.js';
import type { StepSnap } from '../../api/time-facade.js';
import { InvalidSnapIncrementError, UnsupportedWorkingTimeUnitError } from '../../model/index.js';
import { workingTimeSnapOf } from './calendar-snap.js';

export type { CalendarOptions, DayLength, DayOverride, WorkingHours } from '../../api/schedule-facade.js';
export type { WorkingTimeUnit } from '../../api/schedule-facade.js';

/** The plugin id. One calendar plugin per Dataset. */
export const CALENDAR_ID = 'freegantt.calendar';

export interface WorkingTimeSnapOptions {
  /** The unit of working time a step counts. Default `'day'`. */
  readonly unit?: WorkingTimeUnit;
  /** Units of working time per step. A whole number of 1 or more. Default 1.
   *  `{ unit: 'minute', increment: 30 }` moves 30 working minutes a step. */
  readonly increment?: number;
}

/** What `calendar()` returns: a working calendar that is also a Dataset plugin. Immutable. */
export interface Calendar extends WorkingCalendar, DataPlugin {
  /** The off time on workdays (nights, a lunch break, the rest of a part day), as a cover for
   *  `timeShading()`. Hides above `'hour'`. A calendar with no hours covers nothing. */
  offHours(): OffTimeCover;
  /**
   * A snap that moves each dragged date by whole steps of this calendar's working time. A date keeps
   * its place inside its step. A start lands where work starts. An end lands where work stops. A move
   * never goes against the drag. A drop on off time lands at the next work start. One keyboard nudge
   * is one step. Alt turns it off. Opt-in: set it with `gantt.snap = cal.workingTimeSnap()`.
   * Throws `InvalidSnapIncrementError` for a bad increment and `UnsupportedWorkingTimeUnitError` for another unit.
   */
  workingTimeSnap(options?: WorkingTimeSnapOptions): StepSnap;
}

function isWorkingTimeUnit(unit: unknown): unit is WorkingTimeUnit {
  return unit === 'day' || unit === 'hour' || unit === 'minute';
}

/** Call: `const office = calendar({ workdays: [1, 2, 3, 4, 5], hours: [{ from: '08:00', to: '17:00' }] })`.
 *  Install it on the Dataset (`plugins: [office]`), shade with `office.offTime()`, snap with
 *  `gantt.snap = office.workingTimeSnap({ unit: 'hour' })`. */
export function calendar(options: CalendarOptions): Calendar {
  const rules = buildCalendar(options, 'calendar()');

  const workingTimeSnap = (snapOptions: WorkingTimeSnapOptions = {}): StepSnap => {
    const { unit = 'day', increment = 1 } = snapOptions;
    if (!isWorkingTimeUnit(unit))
      throw new UnsupportedWorkingTimeUnitError(String(unit), 'workingTimeSnap()');
    if (!Number.isInteger(increment) || increment < 1) throw new InvalidSnapIncrementError(unit, increment);
    return workingTimeSnapOf(rules, unit, increment);
  };

  // Every Entry follows this calendar. A plugin that answers per Entry declares its own source.
  const calendarSource: CalendarSource = { calendarOf: () => handle };
  const handle: Calendar = Object.freeze({ ...rules, id: CALENDAR_ID, workingTimeSnap, calendarSource });
  return handle;
}
