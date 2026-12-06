// layout/ — a Lane is a band inside one Row. A Row with n Lanes stacks n guides, and the Row grows to
// hold them (ADR 0043). The `--fg-lane-*` tokens set the floor. `LaneRule.height: 'fitLabels'` adds the measured label growth.

import type { Entry, RowId } from '../model/index.js';
import type { RowContext } from './row-height.js';

/** How tall each Lane is. `'fitLabels'`: each Lane grows to hold its tallest wrapping Bar label. */
export type LaneHeight = 'fitLabels';

/** Which Lanes does a Row hold? A consumer states it per Row, and per Entry for the Bar's Lane. */
export interface LaneRule {
  /** Lanes the Row of this Entry holds. An empty Lane still counts. `0` or less: the Row has none. */
  laneCount(row: RowContext): number;
  /** The zero-based Lane a Bar of this Entry sits in. */
  laneOf(entry: Entry): number;
  /** Absent: every Lane is `--fg-lane-height`. `'fitLabels'`: a Lane grows by the height its tallest
   *  wrapping label takes past one label line. A Lane is never shorter than `--fg-lane-height`. */
  height?: LaneHeight;
}

/** The three `--fg-lane-*` tokens, read as px. */
export interface LaneGeometry {
  readonly heightPx: number;
  readonly gapPx: number;
  readonly paddingPx: number;
}

/** A rule with the geometry it draws at. One object, so a change of either rebuilds the heights. */
export interface LaneLayout {
  readonly rule: LaneRule;
  readonly geometry: LaneGeometry;
}

/** One drawn Lane, in frame coordinates. */
export interface FrameLane {
  readonly top: number;
  readonly height: number;
}

/** Lanes a Row holds, as a whole number. A rule that answers nothing usable gives `0`. */
export function laneCountOf(layout: LaneLayout, row: RowContext): number {
  const count = Math.floor(layout.rule.laneCount(row));
  return Number.isFinite(count) && count > 0 ? count : 0;
}

/** The Lanes of one Row, measured from the top of the stack. A stack answers for any Lane of the
 *  Row, so a caller never learns whether the Lanes share one height. */
export interface LaneStack {
  readonly count: number;
  /** The height of one Lane. */
  heightOf(lane: number): number;
  /** The distance from the top of the stack to the top of one Lane. */
  offsetOf(lane: number): number;
  /** The height of the whole stack, gaps included and padding excluded. */
  readonly height: number;
}

/** The stack of `count` Lanes that all take the `--fg-lane-height` token. */
export function uniformLaneStack(count: number, geometry: LaneGeometry): LaneStack {
  const step = geometry.heightPx + geometry.gapPx;
  return {
    count,
    heightOf: () => geometry.heightPx,
    offsetOf: (lane) => lane * step,
    height: count * geometry.heightPx + (count - 1) * geometry.gapPx,
  };
}

/** The stack of `count` Lanes where each Lane takes the `--fg-lane-height` token plus its own growth.
 *  A Lane with no growth entry keeps the token. A Lane past `count` counts for the last Lane,
 *  because a Bar of that Lane sits in the last Lane. */
export function fittedLaneStack(
  count: number,
  geometry: LaneGeometry,
  growth: readonly number[] | undefined,
): LaneStack {
  const heights = Array.from({ length: count }, () => geometry.heightPx);
  growth?.forEach((px, lane) => {
    const held = Math.min(lane, count - 1);
    if (held >= 0 && px > 0) heights[held] = Math.max(heights[held]!, geometry.heightPx + px);
  });
  const offsets: number[] = [];
  let offset = 0;
  for (const height of heights) {
    offsets.push(offset);
    offset += height + geometry.gapPx;
  }
  return {
    count,
    heightOf: (lane) => heights[lane]!,
    offsetOf: (lane) => offsets[lane]!,
    height: Math.max(0, offset - geometry.gapPx),
  };
}

/** What one painted label tells about its Lane: the px it needs past one label line. */
export interface LabelGrowth {
  readonly rowId: RowId;
  readonly lane: number;
  readonly growthPx: number;
}

/** The px each Lane of each Row grows by. A Lane holds the tallest growth of its labels. A Lane that
 *  is no number reads as Lane 0, as the Bar does. */
export function laneGrowthOf(labels: Iterable<LabelGrowth>): ReadonlyMap<RowId, readonly number[]> {
  const growthByRow = new Map<RowId, number[]>();
  for (const { rowId, lane, growthPx } of labels) {
    if (!(growthPx > 0)) continue;
    const held = Number.isFinite(lane) ? Math.max(0, Math.floor(lane)) : 0;
    const growth = growthByRow.get(rowId) ?? [];
    while (growth.length <= held) growth.push(0);
    growth[held] = Math.max(growth[held]!, growthPx);
    growthByRow.set(rowId, growth);
  }
  return growthByRow;
}

/** The Row height that holds the stack with the padding above and below. */
export function laneRowHeight(stack: LaneStack, geometry: LaneGeometry): number {
  return 2 * geometry.paddingPx + stack.height;
}

/** The Lanes of a Row at `rowTop`. A Row taller than its stack centres the stack. */
export function laneBandsOf(rowTop: number, rowHeight: number, stack: LaneStack): readonly FrameLane[] {
  const first = rowTop + Math.max(0, (rowHeight - stack.height) / 2);
  return Array.from({ length: stack.count }, (_, lane) => ({
    top: first + stack.offsetOf(lane),
    height: stack.heightOf(lane),
  }));
}

/** The Lane a Bar sits in, with the band that Lane draws. */
export interface BarLaneBand extends FrameLane {
  readonly lane: number;
}

/** The band a Bar of Lane `lane` takes in a Row. The last Lane takes a Bar whose Lane the Row does not
 *  hold. `undefined` for a Row with no Lanes or a Lane that is no number, so the Bar centres. */
export function barLaneBandIn(
  rowLanes: readonly FrameLane[],
  lane: number | undefined,
): BarLaneBand | undefined {
  if (rowLanes.length === 0 || lane === undefined || !Number.isFinite(lane)) return undefined;
  const held = Math.min(Math.max(lane, 0), rowLanes.length - 1);
  return { lane: held, ...rowLanes[held]! };
}

/** The Lane nearest content `y` — a Row with Lanes splits its whole height between them. A tie in a
 *  gap picks the upper Lane. `undefined` for a Row with no Lanes. */
export function laneAtY(lanes: readonly FrameLane[], y: number): number | undefined {
  let nearest: number | undefined;
  let nearestDistance = Infinity;
  lanes.forEach((lane, index) => {
    const distance = Math.max(lane.top - y, y - (lane.top + lane.height), 0);
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  });
  return nearest;
}
