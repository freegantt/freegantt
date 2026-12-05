import type { Duration, Instant } from '../model/index.js';
import { diffDays, diffMs, startOf } from '../time/index.js';

/** The dates an Entry may hold. Both are absent on an Entry that does not span (ADR 0012). */
interface MaybeSpan {
  readonly start?: Instant | undefined;
  readonly end?: Instant | undefined;
}

/** How long an Entry's span is, in the unit a drag back in needs: calendar days when both dates sit
 *  at a day start in `zone`, else elapsed milliseconds. An Entry with fewer than two dates is a
 *  milestone, so it lasts zero days. Counting days keeps "2 days" at 2 across a DST change. */
export function spanDuration(zone: string, span: MaybeSpan): Duration {
  const { start, end } = span;
  if (start === undefined || end === undefined) return { value: 0, unit: 'day' };
  if (startOf(zone, start, 'day') === start && startOf(zone, end, 'day') === end) {
    return { value: diffDays(zone, start, end), unit: 'day' };
  }
  return { value: diffMs(end, start), unit: 'millisecond' };
}
