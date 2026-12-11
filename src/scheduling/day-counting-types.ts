// scheduling/ — the shapes every way of counting days shares. `day-counting.ts` picks one for an Entry.
// Both live apart so a counting can name the shape without importing the file that picks it.
import type { Duration, Instant } from '../model/index.js';
import type { ScheduleField } from './schedule-entry.js';

/** The two dates of one Entry. */
export interface Span {
  readonly start: Instant;
  readonly end: Instant;
}

/** How one Entry counts days. The engine asks it and never reads a calendar directly. */
export interface DayCounting {
  /** Can the engine count this lag? A calendar counts hours and whole days. A month, a year or a week has no length in workdays. */
  supports(lag: Duration): boolean;
  /**
   * The date a lag lands on, counted from `anchor`. `field` names the date of this Entry that lands:
   * a start waits for the next workday, an end counts back to its last worked day.
   * Answers `undefined` for a lag this counting does not support.
   */
  lagLanding(anchor: Instant, lag: Duration, field: ScheduleField): Instant | undefined;
  /** The date in the form `lagLanding` answers, so two dates that mean the same working time compare equal. */
  settle(field: ScheduleField, date: Instant): Instant;
  /** How many days from `from` to `to`: workdays with a calendar, 24-hour days without one. Negative when `to` is earlier. */
  daysBetween(from: Instant, to: Instant): number;
  /** The span after its `anchor` date lands on `to`. The span keeps its length: in workdays with a calendar, in time without one. */
  follow(span: Span, anchor: ScheduleField, to: Instant): Span;
}
