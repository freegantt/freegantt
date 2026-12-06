// extensions/features/ — the step snap of a working calendar. It counts steps in the calendar's working
// time and lands dates through `placeOf` and `instantAt`, so a drag, the schedule and the shading read
// one idea of working time (ADR 0047, ADR 0048).

import { instantAt, placeOf } from '../../api/schedule-facade.js';
import type { PlaceEdge, WorkingCalendar, WorkingTimeUnit } from '../../api/schedule-facade.js';
import type { Instant } from '../../model/index.js';
import { addMs, diffMs } from '../../api/time-facade.js';
import type { SnapEdge, SnapSpan, StepSnap, ZonedTime } from '../../api/time-facade.js';

// A drag lands on the nearest whole step. Half a step counts as the further step, so a drag always
// has a way to leave its starting step.
function roundHalfAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/**
 * The snap that moves dates by whole steps of `increment` units of `calendar`'s working time.
 * The caller has already checked `unit` and `increment`: a drag never sees a bad one.
 */
export function workingTimeSnapOf(
  calendar: WorkingCalendar,
  unit: WorkingTimeUnit,
  increment: number,
): StepSnap {
  // A place counts from the date that moves, so each date reads its own units and a distant date costs nothing.
  const placeFrom = (anchor: Instant, at: Instant, time: ZonedTime) =>
    placeOf(calendar, anchor, at, unit, time);
  const landAt = (anchor: Instant, place: number, edge: PlaceEdge, time: ZonedTime) =>
    instantAt(calendar, anchor, place, edge, unit, time);

  const shift = (date: SnapEdge, steps: number, time: ZonedTime): Instant => {
    if (steps === 0) return date.at;
    return landAt(date.at, placeFrom(date.at, date.at, time) + steps * increment, date.edge, time);
  };

  return {
    stepsTo(grabbed, to, time) {
      const travel = placeFrom(grabbed.at, to, time) - placeFrom(grabbed.at, grabbed.at, time);
      return roundHalfAwayFromZero(travel / increment) + 0;
    },

    shift,

    // A bar that holds no working time moves as one piece. Its two dates share one place, so moving
    // them apart would turn it inside out.
    follow(span: SnapSpan, steps, time) {
      const holdsWorkingTime =
        placeFrom(span.start, span.end, time) !== placeFrom(span.start, span.start, time);
      const start = shift({ entryId: span.entryId, edge: 'start', at: span.start }, steps, time);
      if (!holdsWorkingTime) return { start, end: addMs(start, diffMs(span.end, span.start)) };
      return { start, end: shift({ entryId: span.entryId, edge: 'end', at: span.end }, steps, time) };
    },

    // A point on off time lands where work starts. A point on working time stays where it is.
    land(at, time) {
      return landAt(at, placeFrom(at, at, time), 'start', time);
    },
  };
}
