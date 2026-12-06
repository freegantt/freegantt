// time/ — the zone-bound façade a plugin author reaches through `Dataset.time`. The zone
// is bound once, at construction; every method forwards straight to `zone.ts`. No method adds date
// arithmetic of its own — I10 stays true: all the math still lives in `zone.ts`.

import {
  addDays,
  dayOfWeek,
  diffDays,
  eachDay,
  eachUnit,
  fromPlain,
  startOf,
  startOfDay,
  stepBy,
  toPlain,
} from './zone.js';
import type { ZonedTime } from './zoned-time-type.js';
import { toEndInstant, toInstant } from './input.js';

export type { ZonedTime } from './zoned-time-type.js';

/** Call: `createZonedTime(dataset.timeZone)`. Binds `zone` once; every method below forwards to the
 * matching `zone.ts` function with that same string. */
export function createZonedTime(zone: string): ZonedTime {
  return {
    zone,
    startOfDay: (at) => startOfDay(zone, at),
    startOf: (at, unit) => startOf(zone, at, unit),
    addDays: (at, days) => addDays(zone, at, days),
    diffDays: (a, b) => diffDays(zone, a, b),
    dayOfWeek: (at) => dayOfWeek(zone, at),
    eachDay: (span) => eachDay(zone, span),
    toPlain: (at) => toPlain(zone, at),
    fromPlain: (plain) => fromPlain(zone, plain),
    step: (at, unit, increment = 1) => stepBy(zone, at, unit, increment),
    each: (span, unit) => eachUnit(zone, span, unit),
    toInstant: (input) => toInstant(zone, input, 'dataset.time.toInstant'),
    toEndInstant: (input) => toEndInstant(zone, input, 'dataset.time.toEndInstant'),
  };
}
