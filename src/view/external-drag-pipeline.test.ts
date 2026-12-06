import { describe, expect, it, vi } from 'vitest';
import { ExternalDragPipeline } from './external-drag-pipeline.js';
import type { ExternalDragPaint, ExternalDragPipelineDeps } from './external-drag-pipeline.js';
import type { GanttHit } from './gantt-hit.js';
import type { RowsForDrop } from '../layout/row-drop-target.js';
import type { RowDropZone } from '../layout/row-drop-zone.js';
import type { FrameLane, SnapSetting, StepSnap, TimeScale, ViewPreset } from '../layout/index.js';
import type { ExternalDragSpec } from './external-drag-context.js';
import { PLANNED_ROW_KIND } from '../layout/rows/row-source.js';
import type { PlannedRow } from '../layout/rows/row-source.js';
import { entryDoubles } from '../layout/entry-double.js';
import { rowId } from '../model/index.js';
import type { ClientPoint, Entry, Instant } from '../model/index.js';

const ROW_HEIGHT = 32;
// P1{a}, seg (a childrenAsSegments row), H (a group header). Root order: P1, seg.
const [P1, a, seg] = entryDoubles([
  { id: 'P1', props: { siblingIndex: 0 } },
  { id: 'a', parentId: 'P1', props: { siblingIndex: 0 } },
  { id: 'seg', props: { siblingIndex: 1 } },
]) as [Entry, Entry, Entry];

function entryRow(entry: Entry, index: number, depth: number, extra: Partial<PlannedRow> = {}): PlannedRow {
  return {
    id: rowId(entry.id),
    kind: PLANNED_ROW_KIND.entry,
    index,
    depth,
    entryIds: [entry.id],
    expandable: entry.hasChildren,
    expanded: entry.hasChildren,
    ...extra,
  };
}

const HEADER: PlannedRow = {
  id: rowId('header'),
  kind: PLANNED_ROW_KIND.header,
  index: 3,
  depth: 0,
  entryIds: [],
  expandable: false,
  expanded: false,
  headerLabel: 'Group',
};
const ROWS = [
  entryRow(P1, 0, 0),
  entryRow(a, 1, 1),
  entryRow(seg, 2, 0, { childrenAsSegments: true }),
  HEADER,
];

const rowsForDrop: RowsForDrop = {
  rows: ROWS,
  rowTop: (index) => index * ROW_HEIGHT,
  rowHeightAt: () => ROW_HEIGHT,
  entryOf: (id) => [P1, a, seg].find((entry) => entry.id === id),
  rootEntries: () => [P1, seg],
};

const scale = {
  timeZone: 'UTC',
  pxPerMs: 1,
  xForInstant: (instant: Instant) => instant as number,
  instantForX: (x: number) => x as Instant,
} as unknown as TimeScale;

const PANE = { left: 100, right: 500, top: 50, bottom: 350 };
const at = (x: number, y: number): ClientPoint => ({ x, y });
const holds = (point: ClientPoint): boolean =>
  point.x >= PANE.left && point.x <= PANE.right && point.y >= PANE.top && point.y <= PANE.bottom;

/** Content y is client y minus the pane top. The header band is not modelled: rows start at 0. */
const contentY = (clientY: number): number => clientY - PANE.top;

function setup(overrides: Partial<ExternalDragPipelineDeps> = {}, spec: Partial<ExternalDragSpec> = {}) {
  const paints: (ExternalDragPaint | undefined)[] = [];
  const follows: number[] = [];
  const stop = vi.fn();
  const zonesSeen: { previous: RowDropZone; sourceRowIndex: number }[] = [];
  let lanes: readonly FrameLane[] = [];
  const deps: ExternalDragPipelineDeps = {
    hitAt: (point) => {
      if (!holds(point)) return undefined;
      const row = ROWS[Math.floor(contentY(point.y) / ROW_HEIGHT)];
      return {
        pane: 'timeline',
        instant: (point.x - PANE.left) as Instant,
        ...(row === undefined ? {} : { rowId: row.id }),
        ...(row?.childrenAsSegments === true ? { lane: 1 } : {}),
      } satisfies GanttHit;
    },
    timelinePaneHolds: holds,
    contentXAtClientX: (clientX) => clientX - PANE.left,
    contentYAtClientY: contentY,
    rowDropZoneAt: (y, sourceRowIndex, previous) => {
      zonesSeen.push({ previous, sourceRowIndex });
      const rowIndex = Math.floor(y / ROW_HEIGHT);
      if (rowIndex >= ROWS.length) return { kind: 'belowLastRow' };
      const offset = y - rowIndex * ROW_HEIGHT;
      const side = offset < ROW_HEIGHT / 4 ? 'before' : offset > (ROW_HEIGHT * 3) / 4 ? 'after' : 'into';
      return { kind: 'row', rowIndex, side: ROWS[rowIndex]?.childrenAsSegments === true ? 'into' : side };
    },
    rowsForDrop: () => rowsForDrop,
    verticalDropOffered: () => true,
    lanesOfRow: () => lanes,
    snap: () => ({ unit: 'millisecond', increment: 10 }),
    preset: () => ({}) as ViewPreset,
    timeZone: () => 'UTC',
    timeScale: () => scale,
    barHeightPx: () => 20,
    minBarWidthPx: () => 12,
    rowEdgeScroll: { follow: (y) => follows.push(y), stop },
    paint: (paint) => paints.push(paint),
    ...overrides,
  };
  const session = new ExternalDragPipeline(deps).session({
    duration: { value: 30, unit: 'millisecond' },
    label: 'Job',
    ...spec,
  });
  return {
    session,
    paints,
    follows,
    zonesSeen,
    stop,
    setLanes: (next: readonly FrameLane[]) => {
      lanes = next;
    },
  };
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

describe('ExternalDragPipeline', () => {
  it('answers no drop and paints nothing over the grid pane', async () => {
    const { session, paints } = setup({ hitAt: () => ({ pane: 'grid', rowId: ROWS[0]!.id }) });
    session.preview(at(10, 60));
    await frame();
    expect(paints.at(-1)).toBeUndefined();
    expect(session.commit(at(10, 60))).toBeUndefined();
  });

  it('answers no drop outside both panes', () => {
    const { session } = setup();
    expect(session.commit(at(5, 5))).toBeUndefined();
  });

  it('never reads the first zone over row 0 as the source row', () => {
    const { session, zonesSeen } = setup();
    session.preview(at(150, 52));
    expect(zonesSeen[0]).toEqual({ previous: { kind: 'belowLastRow' }, sourceRowIndex: -1 });
  });

  it('snaps the drop to the Gantt snap, and Alt holds it off', () => {
    const { session } = setup({
      hitAt: () => ({ pane: 'timeline', instant: 16 as Instant, rowId: ROWS[0]!.id }),
    });
    // 16 ms in: a ten-ms snap rounds to 20, and Alt keeps 16.
    const point = at(PANE.left + 10, 60);
    expect(Number(session.commit(point)!.start)).toBe(20);
    expect(Number(session.commit(point, { suspendSnap: true })!.start)).toBe(16);
  });

  it('ends the drop one duration after its start', () => {
    const { session } = setup({
      hitAt: () => ({ pane: 'timeline', instant: 10 as Instant, rowId: ROWS[0]!.id }),
    });
    const drop = session.commit(at(PANE.left + 10, 60))!;
    expect(Number(drop.end) - Number(drop.start)).toBe(30);
  });

  it('paints the Placeholder bar on the hovered row with the label, and the Cursor line', async () => {
    const { session, paints } = setup();
    session.preview(at(PANE.left + 40, PANE.top + ROW_HEIGHT + 16));
    await frame();
    const paint = paints.at(-1)!;
    expect(paint.placeholderBar).toMatchObject({ y: 38, height: 20, label: 'Job' });
    expect(paint.cursorX).toBe(40);
    expect(typeof paint.cursorLabel).toBe('string');
  });

  it("answers an into drop on a plain row as that row's last child", () => {
    const { session } = setup();
    const drop = session.commit(at(PANE.left + 10, PANE.top + 16))!;
    expect(drop.place).toEqual({ parentId: P1.id, siblingIndex: 1 });
  });

  it("answers a drop on a row's top quarter as its sibling at its rank", () => {
    const { session } = setup();
    const drop = session.commit(at(PANE.left + 10, PANE.top + ROW_HEIGHT + 2))!;
    expect(drop.place).toEqual({ parentId: P1.id, siblingIndex: 0 });
  });

  it('sets the lane only inside a segments row that holds Lanes', () => {
    const { session, setLanes } = setup();
    setLanes([
      { top: 66, height: 12 },
      { top: 80, height: 12 },
    ]);
    const inSegments = session.commit(at(PANE.left + 10, PANE.top + 2 * ROW_HEIGHT + 16))!;
    expect(inSegments.place).toEqual({ parentId: seg.id, siblingIndex: 0 });
    expect(inSegments.lane).toBe(1);
    const inPlainRow = session.commit(at(PANE.left + 10, PANE.top + 16))!;
    expect(inPlainRow).not.toHaveProperty('lane');
  });

  it('paints the Placeholder bar in the Lane band of a segments row', async () => {
    const { session, paints, setLanes } = setup();
    setLanes([
      { top: 66, height: 12 },
      { top: 80, height: 12 },
    ]);
    session.preview(at(PANE.left + 10, PANE.top + 2 * ROW_HEIGHT + 16));
    await frame();
    expect(paints.at(-1)!.placeholderBar).toMatchObject({ y: 80, height: 12 });
  });

  it('refuses over a group header: no drop, no bar, the note on the header row', async () => {
    const { session, paints } = setup();
    const point = at(PANE.left + 10, PANE.top + 3 * ROW_HEIGHT + 16);
    session.preview(point);
    await frame();
    const paint = paints.at(-1)!;
    expect(paint.placeholderBar).toBeUndefined();
    expect(paint.rowDrop).toMatchObject({ refusedRowId: HEADER.id });
    expect(session.commit(point)).toBeUndefined();
  });

  it('answers a drop below the last row as the end of the root list', () => {
    const { session } = setup();
    const drop = session.commit(at(PANE.left + 10, PANE.top + 4 * ROW_HEIGHT + 10))!;
    expect(drop.place).toEqual({ parentId: undefined, siblingIndex: 2 });
  });

  it('answers no drop over the header band above the rows', () => {
    const { session } = setup({ contentYAtClientY: () => -10 });
    expect(session.commit(at(PANE.left + 10, PANE.top + 4))).toBeUndefined();
  });

  describe('row edge scroll', () => {
    it('follows a pointer at the rows edge inside the pane', () => {
      const { session, follows } = setup();
      session.preview(at(200, PANE.bottom - 4));
      expect(follows).toEqual([PANE.bottom - 4]);
    });

    it('does not scroll the rows for a drag held below the Gantt with x over the timeline', () => {
      const { session, follows, stop } = setup();
      session.preview(at(200, PANE.bottom + 60));
      expect(follows).toEqual([]);
      expect(stop).toHaveBeenCalled();
    });

    it('does not scroll the rows for a drag held right of the Gantt with y over the rows', () => {
      const { session, follows } = setup();
      session.preview(at(PANE.right + 80, PANE.bottom - 4));
      expect(follows).toEqual([]);
    });
  });

  it('parks the Placeholder bar, the Cursor line and the Drop target on commit and cancel', async () => {
    const { session, paints, stop } = setup();
    session.preview(at(PANE.left + 40, 60));
    session.commit(at(PANE.left + 40, 60));
    expect(paints.at(-1)).toBeUndefined();
    expect(stop).toHaveBeenCalled();
    session.preview(at(PANE.left + 40, 60));
    session.cancel();
    await frame();
    expect(paints.at(-1)).toBeUndefined();
  });
});

describe('ExternalDragPipeline snap', () => {
  const TIMELINE_LEFT = PANE.left;
  const pointer = (offset: number): ClientPoint => at(TIMELINE_LEFT + offset, 60);
  const stepSnapThatLands = (land?: StepSnap['land']): StepSnap => ({
    stepsTo: () => 0,
    shift: (date) => date.at,
    ...(land === undefined ? {} : { land }),
  });
  /** The first work start at or after `at`, on a toy calendar whose work starts every 100 ms. */
  const nextWorkStart: StepSnap['land'] = (point) => (Math.ceil(Number(point) / 100) * 100) as Instant;

  it('an external drop on a day off lands at the next work start', () => {
    const { session } = setup({ snap: () => stepSnapThatLands(nextWorkStart) });
    expect(session.commit(pointer(23))).toMatchObject({ start: 100, end: 130 });
  });

  it('a step snap with no land leaves the drop at the pointer', () => {
    const { session } = setup({ snap: () => stepSnapThatLands() });
    expect(session.commit(pointer(23))).toMatchObject({ start: 23, end: 53 });
  });

  it('an external drag with snap false lands at the pointer', () => {
    const { session } = setup({ snap: () => stepSnapThatLands(nextWorkStart) }, { snap: false });
    expect(session.commit(pointer(23))).toMatchObject({ start: 23, end: 53 });
  });

  it('Alt holds a step snap off for one drop', () => {
    const { session } = setup({ snap: () => stepSnapThatLands(nextWorkStart) });
    expect(session.commit(pointer(23), { suspendSnap: true })).toMatchObject({ start: 23 });
  });

  it('an external drag keeps the snap it started with', () => {
    let snap: SnapSetting = { unit: 'millisecond', increment: 10 };
    const { session } = setup({ snap: () => snap });
    snap = stepSnapThatLands(nextWorkStart);
    expect(session.commit(pointer(23))).toMatchObject({ start: 20 });
  });
});
