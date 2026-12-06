// api/ — the narrow slice of `scheduling/`'s public surface `extensions/features/scheduling.ts` needs
// directly (extensions/ may reach api/ and model/ only). Not `api/index.ts`'s own barrel: that
// file re-exports `scheduling` itself, so a feature file importing the barrel back would close a
// cycle (no-circular) — the same reason `time-facade.ts` exists.
export {
  schedule,
  workingCalendar,
  buildCalendar,
  calculateFloat,
  findDrivingPath,
  placeOf,
  instantAt,
} from '../scheduling/index.js';
export type { WorkingTimeUnit, PlaceEdge } from '../scheduling/index.js';
export type {
  BuiltCalendar,
  CalendarOptions,
  DayLength,
  DayOverride,
  OffTimeCover,
  WorkingCalendar,
  WorkingHours,
} from '../scheduling/index.js';
export type {
  ScheduleConstraint,
  ScheduleDiagnostic,
  ScheduleEntry,
  ScheduleCalendar,
  ScheduleRequest,
  ScheduleResult,
  SuccessorMoves,
} from '../scheduling/index.js';
export type { FloatRequest, FloatResult, EntryFloat } from '../scheduling/index.js';
