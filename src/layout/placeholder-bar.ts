import type { Duration, Instant, TimeSpan } from '../model/index.js';
import { snapPoint, stepBy } from '../time/index.js';
import type { SnapUnit, TimeScale } from '../time/index.js';
import { barPlacementIn } from './frame.js';
import { barLaneBandIn } from './lane.js';
import type { FrameLane } from './lane.js';

/** The span an external drop lands on: its start snapped, its end one `duration` later. The end steps
 *  in calendar time, so two days stay two days across a DST change. */
export function externalDropSpan(input: {
  zone: string;
  at: Instant;
  snap: SnapUnit;
  duration: Duration;
}): TimeSpan {
  const start = snapPoint(input.zone, input.at, input.snap);
  return { start, end: stepBy(input.zone, start, input.duration.unit, input.duration.value) };
}

/** Where the Placeholder bar paints, in `.fg-bars` coordinates. It sits in the same band, and takes the
 *  same width floor, as a bar of that span in that row would. */
export function placeholderBarBox(input: {
  scale: TimeScale;
  span: TimeSpan;
  rowTop: number;
  rowHeight: number;
  lanes: readonly FrameLane[];
  lane: number | undefined;
  barHeightPx: number;
  minBarWidthPx: number;
}): { x: number; y: number; width: number; height: number } {
  const x = input.scale.xForInstant(input.span.start);
  const width = Math.max(input.minBarWidthPx, input.scale.xForInstant(input.span.end) - x);
  const { y, height } = barPlacementIn(
    barLaneBandIn(input.lanes, input.lane),
    input.rowTop,
    input.rowHeight,
    input.barHeightPx,
  );
  return { x, y, width, height };
}
