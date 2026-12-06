// time/ — the shape of the zone-bound façade, apart from its factory, so `snap.ts` can name it without
// importing the date input and formatting code `zoned-time.ts` pulls in (a cycle).

import type { Instant, InstantInput, TimeSpan, TimeUnit } from '../model/index.js';
import type { PlainParts } from './zone.js';

/**
 * Zone-aware date math with the dataset's own zone already bound — no caller passes it, and no
 * caller can pass the wrong one. A plugin cannot import `time/` directly (the `exports`
 * map seals it), so this is the one way a plugin author reaches zone-correct day arithmetic.
 *
 * Call: `dataset.time.eachDay(span).filter((day) => dataset.time.dayOfWeek(day) >= 6)`.
 */
export interface ZonedTime {
  readonly zone: string;
  startOfDay(at: Instant): Instant;
  startOf(at: Instant, unit: TimeUnit): Instant;
  addDays(at: Instant, days: number): Instant;
  diffDays(a: Instant, b: Instant): number;
  /** 1 = Monday … 7 = Sunday (ISO). */
  dayOfWeek(at: Instant): number;
  /** Each day boundary in `[span.start, span.end)`, ascending. */
  eachDay(span: TimeSpan): readonly Instant[];
  toPlain(at: Instant): PlainParts;
  fromPlain(plain: PlainParts): Instant;
  /** `at`, stepped by `increment` (default 1) whole `unit`s — e.g. `step(at, 'hour')` for the next
   *  hour boundary's worth of time, `step(at, 'hour', -1)` for the previous. */
  step(at: Instant, unit: TimeUnit, increment?: number): Instant;
  /** Each `unit` boundary in `[span.start, span.end)`, ascending — `eachDay`'s walk, generalised to
   *  every unit `time/` supports (#404). */
  each(span: TimeSpan, unit: TimeUnit): readonly Instant[];
  /** The Instant a consumer-written `input` names, read in this zone (#404) — `time/toInstant` on
   *  the one facade a plugin author already holds, so a builder never re-derives date reading. */
  toInstant(input: InstantInput): Instant;
  /** The Instant a consumer-written `end` input names, read in this zone — `time/toEndInstant` on
   *  the facade, for the same reason as `toInstant`. */
  toEndInstant(input: InstantInput): Instant;
}
