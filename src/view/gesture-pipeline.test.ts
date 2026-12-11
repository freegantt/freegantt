import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ROW_DROP_REFUSAL_TEXT } from './row-drop.js';
import { GesturePipeline } from './gesture-pipeline.js';
import type { GesturePipelineDeps } from './gesture-pipeline.js';
import { EntryNotFoundError, InvertedSpanError, entryId, barId, rowId } from '../model/index.js';
import type { RowId } from '../model/index.js';
import type {
  Entry,
  EntryId,
  ErrorReportInput,
  Instant,
  ProposedEdits,
  StoredEntry,
} from '../model/index.js';
import { entryDouble, entryDoubles } from '../layout/entry-double.js';
import { PLANNED_ROW_KIND } from '../layout/rows/row-source.js';
import type { PlannedRow } from '../layout/rows/row-source.js';
import { createZonedTime, cursorLabelForX } from '../layout/index.js';
import type {
  Bar,
  DragLabelContext,
  DragLabelResolver,
  RowDropZone,
  RowsForDrop,
  SnapSetting,
  StepSnap,
  TimeScale,
  ViewPreset,
} from '../layout/index.js';
import type { EntryDragOut, EntryMove, EntryMoveDetail } from './event-bus.js';

/** `view/` may not import `time/` (I1) — a linear px<->ms fake stands in for the bound `TimeScale`;
 *  paired with `snap: () => 'none'` (the default dep below) this is exactly what
 *  `draftForMove`/`draftForResize` read (`scale.xForInstant`/`scale.instantForX`), so the real
 *  `layout/gesture-draft.ts` math still runs unmocked. */
const linearScale: TimeScale = {
  range: { start: 0 as Instant, end: 1000 as Instant },
  timeZone: 'UTC',
  pxPerMs: 1,
  xForInstant: (i) => i,
  instantForX: (x) => x as Instant,
  widthForDuration: () => 0,
  ticks: () => [],
  spanForPixels: (s) => ({ start: s.x as Instant, end: (s.x + s.width) as Instant }),
  contentWidth: 1000,
  rangeWidth: 1000,
};

/** The pipeline asks `deps.snap()` what a drag snaps to, so a fake preset carries no snap
 *  of its own. This one stands in wherever only the tick unit is unused. */
const barePreset = {} as unknown as ViewPreset;

/** A `ProposedEdit` fixture: fills the required brand/`props`/`proposedKeys` a raw envelope patch
 *  no longer carries (ADR 0011). */
function pe(patch: Record<string, unknown>): {
  __brand: 'ProposedEdit';
  props: Record<string, unknown>;
  proposedKeys: Set<string>;
} & typeof patch {
  return { __brand: 'ProposedEdit', props: {}, proposedKeys: new Set(Object.keys(patch)), ...patch };
}

function entry(id: string, start: number, end: number): Entry {
  return entryDouble({ id, start, end });
}

/** The same row as stored values. `EditRequest.entries` is the pre-transaction snapshot and is
 *  committed-only by contract (ADR 0017), so it never carries a live row. */
function storedRow(id: string, start: number, end: number): StoredEntry {
  return {
    id: entryId(id),
    name: id,
    start: start as Instant,
    end: end as Instant,
    props: {},
    siblingIndex: 0,
  };
}

function storedMap(...rows: readonly StoredEntry[]): ReadonlyMap<EntryId, StoredEntry> {
  return new Map(rows.map((row) => [row.id, row]));
}

/** The Bar an ordinary span row paints, for whatever roster a test wired: no `box`, so `barSpan`
 *  takes the span-and-floor path. Stands in for the frame the shell reads through
 *  `FrameLayout.barsForEntry`. A test about a fixed box (ADR 0022) overrides `barForEntry` itself. */
function spanBarFor(roster: ReadonlyMap<EntryId, Entry>): (id: EntryId) => Bar | undefined {
  return (id) => {
    const entry = roster.get(id);
    if (entry?.start === undefined || entry.end === undefined) return undefined;
    return { id: barId(id), entryId: id, variant: '', start: entry.start, end: entry.end };
  };
}

function makeDeps(overrides: Partial<GesturePipelineDeps> = {}): {
  deps: GesturePipelineDeps;
  emitted: [string, unknown][];
  applied: unknown[];
  appliedRowDrops: unknown[];
  reported: ErrorReportInput[];
} {
  const emitted: [string, unknown][] = [];
  const applied: unknown[] = [];
  const appliedRowDrops: unknown[] = [];
  const reported: ErrorReportInput[] = [];
  const entries = new Map<EntryId, Entry>();
  const deps: GesturePipelineDeps = {
    timeZone: () => 'UTC',
    time: () => createZonedTime('UTC'),
    timeScale: () => linearScale,
    preset: () => barePreset,
    snap: () => 'none',
    selectedEntryIds: () => [],
    entryById: (id) => entries.get(id),
    // The committed Bar the preview measures against (#436 branch review).
    barForEntry: spanBarFor(entries),
    minBarWidthPx: () => 12,
    canGesture: () => true,
    // ADR 0013: an ordinary bar writes itself. The fixtures here are childless, and a test that
    // wants a parent bar's drag overrides this with the descendants below it.
    entriesMovedBy: (entry) => [entry],
    commitEntryEdits: () => true,
    inOneTransaction: (body) => {
      body();
      return true;
    },
    // Part 3 (#273): required, not optional — a test that cares about the staleness guard overrides
    // this with a real, mutable roster (see `storedMap`/`storedRow` above); everyone else gets an
    // empty one, which measures every drafted id against `undefined` and never trips the guard.
    committedEntriesById: () => storedMap(),
    emit: (name, payload) => {
      emitted.push([name, payload]);
      return true;
    },
    applyGestureState: (preview, _pendingBarIds, _cursor, rowDrop) => {
      applied.push(preview);
      appliedRowDrops.push(rowDrop);
    },
    raiseError: (report) => reported.push(report),
    // #425: inert defaults — no row drop offered, no zone but the source row. A test that cares
    // about a vertical drag overrides these with a real roster (see `withRoster` below).
    rowDropZoneAt: () => ({ kind: 'sourceRow' }),
    rowsForDrop: () => ({
      rows: [],
      rowTop: () => 0,
      rowHeightAt: () => 0,
      entryOf: () => undefined,
      rootEntries: () => [],
    }),
    rowIndexForEntry: () => -1,
    canPlace: () => true,
    verticalDropOffered: () => false,
    rowHoverExpand: { holdOver: () => {}, stop: () => {} },
    ...overrides,
  };
  return { deps, emitted, applied, appliedRowDrops, reported };
}

/** Wires `entryById` off a fixed roster, the shape most tests below want: one grabbed
 *  entry, every capability granted, no multi-selection. */
function withRoster(entries: readonly Entry[], overrides: Partial<GesturePipelineDeps> = {}) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return makeDeps({ entryById: (id) => byId.get(id), barForEntry: spanBarFor(byId), ...overrides });
}

describe('GesturePipeline.session (D-GH-1/D-GH-2)', () => {
  it('returns undefined when the grabbed entry is not capable', () => {
    const { deps } = withRoster([entry('a', 0, 100)], { canGesture: () => false });
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(entryId('a'), { kind: 'move' })).toBeUndefined();
  });

  it('returns undefined when the grabbed entry has no dataset row', () => {
    const { deps } = withRoster([], {});
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(entryId('missing'), { kind: 'move' })).toBeUndefined();
  });

  it("asks canGesture with 'move' for a move gesture and 'resize' with the grabbed edge for a resize gesture (#142)", () => {
    const canGesture = vi.fn(() => true);
    const { deps } = withRoster([entry('a', 0, 100)], { canGesture });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' });
    expect(canGesture).toHaveBeenCalledWith('move', entryId('a'), undefined);

    pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' });
    expect(canGesture).toHaveBeenCalledWith('resize', entryId('a'), 'end');
  });

  it('arms every capable entry of a multi-selection, grabbed first, and skips an incapable one', () => {
    const a = entry('a', 0, 100);
    const b = entry('b', 100, 200);
    const c = entry('c', 200, 300);
    const checked: EntryId[] = [];
    const { deps } = withRoster([a, b, c], {
      selectedEntryIds: () => [b.id, a.id, c.id],
      canGesture: (_capability, id) => {
        checked.push(id);
        return id !== c.id;
      },
    });
    const pipeline = new GesturePipeline(deps);

    // session() resolves the armed entry set synchronously: a first, then the
    // selection in order — b (capable), a (already seen, skipped without a second capability check),
    // c (checked and refused).
    expect(pipeline.session(a.id, { kind: 'move' })).toBeDefined();
    expect(checked).toEqual([a.id, b.id, c.id]);
  });

  it('a multi-select resize checks every co-selected entry against the grabbed edge only, and skips a closed one (#142)', () => {
    const a = entry('a', 0, 100);
    const b = entry('b', 100, 200);
    const c = entry('c', 200, 300);
    const checked: Array<{ id: EntryId; edge: 'start' | 'end' | undefined }> = [];
    const { deps } = withRoster([a, b, c], {
      selectedEntryIds: () => [b.id, a.id, c.id],
      // c's own 'end' Field is closed; a and b stay open. A grab on a's 'end' handle should
      // arm a and b and leave c out, without ever asking about 'start'.
      canGesture: (_capability, id, edge) => {
        checked.push({ id, edge });
        return id !== c.id;
      },
    });
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(a.id, { kind: 'resize', edge: 'end' })).toBeDefined();
    expect(checked).toEqual([
      { id: a.id, edge: 'end' },
      { id: b.id, edge: 'end' },
      { id: c.id, edge: 'end' },
    ]);
  });

  it('preview() and commit() move every armed entry of a multi-selection by the same delta', async () => {
    const a = entry('a', 0, 100);
    const b = entry('b', 200, 300);
    const { deps, applied, emitted } = withRoster([a, b], { selectedEntryIds: () => [a.id, b.id] });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(a.id, { kind: 'move' })!;

    session.preview(40);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const preview = applied.at(-1) as readonly { barId: string; dx: number }[];
    expect(preview).toHaveLength(2);
    expect(preview.map((p) => p.dx)).toEqual([40, 40]);

    const committed = await session.commit(40);
    expect(committed).toBe(true);
    const payload = emitted[0]![1] as { entries: readonly unknown[] };
    expect(payload.entries).toHaveLength(2);
  });

  it('preview() on the end edge grows width and leaves dx at 0', async () => {
    const a = entry('a', 100, 200);
    const { deps, applied } = withRoster([a]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(a.id, { kind: 'resize', edge: 'end' })!;

    session.preview(50);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const preview = applied.at(-1) as readonly { dx: number; dWidth: number }[];
    expect(preview[0]?.dx).toBe(0);
    expect(preview[0]?.dWidth).toBe(50);
  });

  // The four tests this comment replaces pinned a segmented Entry's own gesture behaviour: moving
  // every bar with no pick, moving only a selected bar while the envelope widened around it, a
  // multi-Entry drag resolving pick per Entry, and a resize touching only one Segment's edge.
  // ADR 0026 retired `Segment`: a Bar is one child Entry by default now, so none of those scenarios
  // exists at this layer any more. Each one maps onto coverage that already exists elsewhere:
  //   - "moves every bar ... with no pick" is `entriesMovedBy` writing every descendant of a grabbed
  //     parent bar — pinned by `'writes the descendants, leaves the parent unwritten, and names the
  //     parent in the event'` below (ADR 0013).
  //   - "moves only the selected bar, envelope follows" is now just grabbing that child Entry
  //     directly — an ordinary single-entry move (`'preview() moves a single entry by raw px delta
  //     when snap is none'` below). The envelope no longer "follows": `start`/`end` are ordinary
  //     rolling-up Fields the Rollup recomputes from children on commit (ADR 0013, decision 5),
  //     pinned in `data/rollup.test.ts`, not here — the gesture pipeline never computed an envelope.
  //   - "multi-Entry drag, pick per Entry" is the existing multi-selection test (`'preview() and
  //     commit() move every armed entry of a multi-selection by the same delta'` above) composed
  //     with `entriesMovedBy`: each selected Entry resolves its own write independently, whether it
  //     is an ordinary bar or itself a parent.
  //   - "resize on a selected Segment" is now grabbing that child Entry directly and resizing it —
  //     an ordinary resize gesture (`'resizes the start edge, clamped so it never crosses the end'`
  //     below). There is no sibling Segment left to leave untouched.

  it('a milestone grab is refused through canGesture, not a kind check in the pipeline', () => {
    const milestone: Entry = entry('m', 50, 50);
    const { deps } = withRoster([milestone], { canGesture: () => false });
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(milestone.id, { kind: 'move' })).toBeUndefined();
  });

  it('preview() moves a single entry by raw px delta when snap is none', async () => {
    const { deps, applied } = withRoster([entry('a', 100, 200)]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(50);
    expect(applied).toEqual([]); // rAF-coalesced, not applied synchronously

    await new Promise((resolve) => requestAnimationFrame(resolve));
    const preview = applied.at(-1) as readonly { barId: string; dx: number; dWidth: number }[];
    expect(preview).toHaveLength(1);
    expect(preview[0]?.dx).toBe(50);
    expect(preview[0]?.dWidth).toBe(0);
  });

  it('resizes the start edge, clamped so it never crosses the end', async () => {
    const a = entry('a', 100, 200);
    const { deps, applied } = withRoster([a]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(a.id, { kind: 'resize', edge: 'start' })!;

    session.preview(150); // would push start past end — clamped in layout/gesture-draft.ts
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const preview = applied.at(-1) as readonly { dx: number; dWidth: number }[];
    // Clamped to the fixed end (200): start moves to meet it, so the drafted span is zero-length.
    // `previewOffsets` reads that through `barSpan` (#436 branch review), which paints a
    // zero-length span as a centred, floored box (12px, `DEFAULT_MIN_BAR_WIDTH_PX`) rather than a
    // literal 0px point — so the reported delta is the painted one (94, -88), not the raw one
    // (100, -100) a bare start/end diff would give.
    expect(preview[0]?.dx).toBe(94);
    expect(preview[0]?.dWidth).toBe(-88);
  });

  it('passes suspendSnap through to the resolved preset snap', async () => {
    const preset = vi.fn(() => ({ tickUnit: 'hour', tickIncrement: 1 }) as ViewPreset);
    const { deps, applied } = withRoster([entry('a', 0, 100)], { preset });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    // suspendSnap: true always falls back to raw px, bypassing the tick preset entirely.
    session.preview(37, { suspendSnap: true });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const preview = applied.at(-1) as readonly { dx: number }[];
    expect(preview[0]?.dx).toBe(37);
  });

  it('coalesces several preview() calls into one applyGestureState call, with only the last draft', async () => {
    const { deps, applied } = withRoster([entry('a', 0, 100)]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(10);
    session.preview(20);
    expect(applied).toEqual([]);

    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(applied).toHaveLength(1);
    const preview = applied[0] as readonly { dx: number }[];
    expect(preview[0]?.dx).toBe(20);
  });

  it('commit() on a move gesture fires beforeEntryMove, writes, then entryMove', async () => {
    const { deps, emitted } = withRoster([entry('a', 100, 200)]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    const committed = await session.commit(50);

    expect(committed).toBe(true);
    expect(emitted.map(([name]) => name)).toEqual(['beforeEntryMove', 'entryMove']);
    // #210/T1-2: `Refusable` belongs to the `before*` payload alone (event-bus.ts's map types
    // `entryMove` without it) — the after-payload must not carry a stray `refuse`.
    expect(emitted[0]![1]).toHaveProperty('refuse');
    expect(emitted[1]![1]).not.toHaveProperty('refuse');
  });

  it('commit() on a resize gesture fires beforeEntryResize/entryResize, carrying the grabbed edge', async () => {
    const { deps, emitted } = withRoster([entry('a', 100, 200)]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' })!;

    await session.commit(50);

    expect(emitted.map(([name]) => name)).toEqual(['beforeEntryResize', 'entryResize']);
    expect((emitted[0]![1] as { edge: string }).edge).toBe('end');
    // T1-2: `edge` stays on both resize payloads; only the before-payload carries `refuse`.
    expect((emitted[1]![1] as { edge: string }).edge).toBe('end');
    expect(emitted[0]![1]).toHaveProperty('refuse');
    expect(emitted[1]![1]).not.toHaveProperty('refuse');
  });

  it('a sync veto (beforeEntryMove returning false) skips the write and resolves commit() false', async () => {
    const { deps, emitted } = withRoster([entry('a', 100, 200)], {
      emit: ((name: string, payload: unknown) => {
        emitted.push([name, payload]);
        return name === 'beforeEntryMove' ? false : undefined;
      }) as GesturePipelineDeps['emit'],
    });
    const commitEntryEdits = vi.fn(() => true);
    const pipeline = new GesturePipeline({ ...deps, commitEntryEdits });
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    const committed = await session.commit(50);

    expect(committed).toBe(false);
    expect(commitEntryEdits).not.toHaveBeenCalled();
    expect(emitted.map(([name]) => name)).toEqual(['beforeEntryMove']);
  });

  it('a vetoed drag draws nothing, throws nothing, and raises one Error report', async () => {
    const { deps, reported, applied } = withRoster([entry('a', 100, 200)], {
      emit: ((name: string) =>
        name === 'beforeEntryMove' ? false : undefined) as GesturePipelineDeps['emit'],
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    const committed = await session.commit(50);

    expect(committed).toBe(false);
    expect(applied).toEqual([]); // nothing painted: the preview clears on the next frame, not now
    expect(reported).toEqual([
      {
        code: 'entry-move-cancelled',
        message: 'Nothing was saved. A beforeEntryMove handler refused this move.',
        severity: 'info',
        by: 'consumer',
        entryId: entryId('a'),
      },
    ]);
  });

  it('a vetoed drag reports the words the handler refused with (#210)', async () => {
    const { deps, reported } = withRoster([entry('a', 100, 200)], {
      emit: ((name: string, payload: { refuse(reason: string): false }) =>
        name === 'beforeEntryMove'
          ? payload.refuse('The drop is before mobilization.')
          : undefined) as unknown as GesturePipelineDeps['emit'],
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    await session.commit(50);

    expect(reported[0]?.reason).toBe('The drop is before mobilization.');
    expect(reported[0]?.message).toBe(
      'Nothing was saved. A beforeEntryMove handler refused this move and said: "The drop is before mobilization.".',
    );
  });

  it('a vetoed resize names the resize event and its own code', async () => {
    const { deps, reported } = withRoster([entry('a', 100, 200)], {
      emit: ((name: string) =>
        name === 'beforeEntryResize' ? false : undefined) as GesturePipelineDeps['emit'],
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' })!;

    await session.commit(50);

    expect(reported.map((report) => report.code)).toEqual(['entry-resize-cancelled']);
    expect(reported[0]?.message).toBe('Nothing was saved. A beforeEntryResize handler refused this resize.');
  });

  it('a refused commit reports nothing here — data/transaction.ts already raised it', async () => {
    const { deps, reported } = withRoster([entry('a', 100, 200)], { commitEntryEdits: () => false });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    await session.commit(50);

    expect(reported).toEqual([]);
  });

  it('commitEntryEdits resolving false (async veto already folded by the caller) skips the after-event', async () => {
    const { deps, emitted } = withRoster([entry('a', 100, 200)], { commitEntryEdits: () => false });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    const committed = await session.commit(50);

    expect(committed).toBe(false);
    expect(emitted.map(([name]) => name)).toEqual(['beforeEntryMove']);
  });

  it('cancel() clears the preview and never commits', async () => {
    const { deps, applied } = withRoster([entry('a', 100, 200)]);
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(50);
    session.cancel();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(applied.at(-1)).toBeUndefined();
  });

  it('dragOut() fires entryDragOut with the grabbed Entry first, clears the preview and writes nothing', async () => {
    const { deps, emitted, applied } = withRoster([entry('a', 100, 200), entry('b', 300, 400)], {
      selectedEntryIds: () => [entryId('b'), entryId('a')],
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(50);
    session.dragOut({ x: 9, y: 4 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const [name, payload] = emitted.at(-1) as [string, EntryDragOut];
    expect(name).toBe('entryDragOut');
    expect(payload.entry.id).toBe('a');
    expect(payload.entries.map((moved) => moved.id)).toEqual(['a', 'b']);
    expect(payload.at).toEqual({ x: 9, y: 4 });
    expect(payload.duration).toEqual({ value: 100, unit: 'millisecond' });
    expect(emitted.map(([event]) => event)).toEqual(['entryDragOut']);
    expect(applied.at(-1)).toBeUndefined();
  });

  describe('nudge()', () => {
    /** `tickPreset`/`tickScale` pair a 5-minute tick with a fixed 5-minute px width, so a `direction:
     *  1` nudge is unambiguously "one tick forward" — `linearScale`/`barePreset` above stub
     *  `widthForDuration` to 0, which would make every nudge a no-op. 300_000 (not one of I10's
     *  banned literals: 60_000/3_600_000/86_400_000/604_800_000) is 5 real minutes in ms — this file
     *  is `view/`, which may not import `time/` (view-boundary), so the expected deltas below have to
     *  be spelled out as a literal rather than computed via a `time/` helper. */
    const FIVE_MIN_MS = 300_000;
    const tickPreset = { tickUnit: 'minute', tickIncrement: 5 } as unknown as ViewPreset;
    const tickScale: TimeScale = { ...linearScale, widthForDuration: () => FIVE_MIN_MS };

    it('moves the anchor entry forward one tick on direction: 1', async () => {
      const { deps, emitted } = withRoster([entry('a', 600_000, 900_000)], {
        preset: () => tickPreset,
        snap: () => 'tick',
        timeScale: () => tickScale,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await session.nudge(1);

      const payload = emitted[0]![1] as { start: number; end: number };
      expect(payload.start).toBe(600_000 + FIVE_MIN_MS);
      expect(emitted.map(([name]) => name)).toEqual(['beforeEntryMove', 'entryMove']);
    });

    it('moves the anchor entry backward one tick on direction: -1', async () => {
      const { deps, emitted } = withRoster([entry('a', 1_200_000, 1_500_000)], {
        preset: () => tickPreset,
        snap: () => 'tick',
        timeScale: () => tickScale,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await session.nudge(-1);

      const payload = emitted[0]![1] as { start: number };
      expect(payload.start).toBe(1_200_000 - FIVE_MIN_MS);
    });

    it('resizes the grabbed edge one tick for a resize gesture', async () => {
      const { deps, emitted } = withRoster([entry('a', 600_000, 900_000)], {
        preset: () => tickPreset,
        snap: () => 'tick',
        timeScale: () => tickScale,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' })!;

      await session.nudge(1);

      const payload = emitted[0]![1] as { end: number };
      expect(payload.end).toBe(900_000 + FIVE_MIN_MS);
      expect(emitted.map(([name]) => name)).toEqual(['beforeEntryResize', 'entryResize']);
    });

    it('suspendSnap still sizes the step off the preset tick, just skips grid alignment', async () => {
      // 150_000 is not a multiple of FIVE_MIN_MS — a plain (snapped) nudge would round it onto the
      // grid; suspendSnap must not.
      const { deps, emitted } = withRoster([entry('a', 150_000, 450_000)], {
        preset: () => tickPreset,
        snap: () => 'tick',
        timeScale: () => tickScale,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await session.nudge(1, { suspendSnap: true });

      const payload = emitted[0]![1] as { start: number };
      expect(payload.start).toBe(150_000 + FIVE_MIN_MS);
    });
  });

  describe('async veto and pending', () => {
    it('an unsettled before* Promise paints pending ids and the commit-draft preview, then clears both', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const paints: { preview: unknown; pending: unknown }[] = [];
      const { deps } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        applyGestureState: (preview, pendingBarIds) => {
          paints.push({ preview, pending: pendingBarIds });
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      expect(paints).toHaveLength(1);
      expect(paints[0]?.pending).toEqual([barId(entryId('a'))]);
      const preview = paints[0]?.preview as readonly { dx: number }[];
      expect(preview[0]?.dx).toBe(50);

      resolveVeto(true);
      const committed = await commitPromise;

      expect(committed).toBe(true);
      expect(paints.at(-1)).toEqual({ preview: undefined, pending: undefined });
    });

    // Rewritten for #272/#273: this test used to assert the bug. A hung `beforeEntryMove` on entry
    // "a" arm-locked `session()` for *every* bar in the Gantt — grabbing an unrelated entry "b" while
    // "a"'s veto was still out returned `undefined`, refusing a gesture that had nothing to do with
    // the hang. There is no arm lock any more: a new gesture — on the same bar or a different one —
    // supersedes the held one instead of being refused. This is T1 (research §7): a hung veto now
    // locks only its own bar.
    it('a hung veto on one bar does not lock a gesture on another bar (#272, #273)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const commitEntryEdits = vi.fn(() => true);
      const { deps, reported } = withRoster([entry('a', 100, 200), entry('b', 300, 400)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        commitEntryEdits,
      });
      const pipeline = new GesturePipeline(deps);
      const aSession = pipeline.session(entryId('a'), { kind: 'move' })!;
      void aSession.commit(50);

      // "b" is a different bar and arms normally — the hung "a" veto never reaches it.
      const bSession = pipeline.session(entryId('b'), { kind: 'move' });
      expect(bSession).toBeDefined();

      // "a"'s own settle, once it finally resolves, does nothing: no commit, no second report beyond
      // the one `session()` already raised when it superseded the hold.
      resolveVeto(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(commitEntryEdits).not.toHaveBeenCalled();
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-move-dropped',
        by: 'core',
        droppedReason: 'superseded',
      });
      expect(reported[0]?.message).toContain('dropped');
    });

    it('session() re-arming the same bar supersedes its own held gesture instead of refusing (#272, #273)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const commitEntryEdits = vi.fn(() => true);
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        commitEntryEdits,
      });
      const pipeline = new GesturePipeline(deps);
      const firstSession = pipeline.session(entryId('a'), { kind: 'move' })!;
      void firstSession.commit(50);

      // Re-grabbing "a" while its own veto is still out is now a valid new gesture, not a refusal.
      const secondSession = pipeline.session(entryId('a'), { kind: 'move' });
      expect(secondSession).toBeDefined();
      expect(reported).toHaveLength(1); // the superseded first gesture reported once, right away
      expect(reported[0]).toMatchObject({ code: 'entry-move-dropped', droppedReason: 'superseded' });
      expect(reported[0]?.message).toContain('dropped');

      resolveVeto(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      // The stale settle from the superseded first gesture never commits.
      expect(commitEntryEdits).not.toHaveBeenCalled();
    });

    // #377: the two dropped codes must pick move vs resize the same way the two cancelled codes
    // already do, and `droppedReason` must ride onto the report itself, not just the message.
    it('[#377] discarding a held resize reports entry-resize-dropped with droppedReason: discarded', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryResize' ? veto : true)) as GesturePipelineDeps['emit'],
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' })!;
      void session.commit(50);

      expect(pipeline.discardHeldGesture()).toBe(true);
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-resize-dropped',
        by: 'core',
        droppedReason: 'discarded',
        severity: 'info',
      });

      resolveVeto(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    it('an async veto resolving false commits nothing', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const commitEntryEdits = vi.fn(() => true);
      const { deps } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        commitEntryEdits,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      resolveVeto(false);
      const committed = await commitPromise;

      expect(committed).toBe(false);
      expect(commitEntryEdits).not.toHaveBeenCalled();
    });

    it('an async veto resolving false raises one Error report, the same as a sync one', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      resolveVeto(false);
      await commitPromise;

      expect(reported.map((report) => report.code)).toEqual(['entry-move-cancelled']);
    });

    // #273: a `finish()` that throws must not brick the pipeline for every bar that follows.
    it('an EntryNotFoundError from finish() resolves false and does not brick the pipeline (#273)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        commitEntryEdits: () => {
          throw new EntryNotFoundError(entryId('a'), 'entries.update');
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      resolveVeto(true);

      await expect(commitPromise).resolves.toBe(false);
      expect(pipeline.session(entryId('a'), { kind: 'move' })).toBeDefined();
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-move-dropped',
        by: 'core',
        droppedReason: 'entry-gone',
      });
    });

    // The sibling of the test above, and #341 reversed what it pins. #273 let a plain fault reach
    // the caller on purpose ("it is not swallowed") and only guarded the `finally`. But the caller
    // is `interaction/entry-gestures.ts`'s `void session.commit(...)`, inside a native `pointerup`
    // listener — nothing there can catch it, so "reaches the caller" meant an unhandled rejection
    // and no report at all. The fault is now reported, and the hold still clears.
    it('a plain Error from finish() resolves false, reports the fault, and still clears the hold (#341)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const boom = new Error('boom');
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => (name === 'beforeEntryMove' ? veto : true)) as GesturePipelineDeps['emit'],
        commitEntryEdits: () => {
          throw boom;
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      resolveVeto(true);

      await expect(commitPromise).resolves.toBe(false);
      expect(pipeline.session(entryId('a'), { kind: 'move' })).toBeDefined();
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'gesture-commit-failed',
        severity: 'error',
        by: 'plugin',
        entryId: entryId('a'),
        cause: boom,
      });
    });

    // #273: the draft is a snapshot, but the row it was measured from is not — a commit landing
    // during the hold must not let pointerup-era instants overwrite it silently.
    it('a row replaced during the hold refuses the settle instead of overwriting it (#273)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const roster = new Map([[entryId('a'), storedRow('a', 100, 200)]]);
      const commitEntryEdits = vi.fn(() => true);
      const afterEmitted: string[] = [];
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => {
          if (name === 'beforeEntryMove') return veto;
          afterEmitted.push(name);
          return true;
        }) as GesturePipelineDeps['emit'],
        committedEntriesById: () => roster,
        commitEntryEdits,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      // The store replaces the whole row object on every committed write (ADR 0017) — a new object
      // is what a real commit hands back, so the fixture mints one instead of mutating the old row.
      roster.set(entryId('a'), storedRow('a', 500, 600));
      resolveVeto(true);

      await expect(commitPromise).resolves.toBe(false);
      expect(commitEntryEdits).not.toHaveBeenCalled();
      expect(afterEmitted).toEqual([]);
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-move-dropped',
        severity: 'warning',
        entryId: entryId('a'),
        droppedReason: 'data-changed',
      });
    });

    // The negative case: this is what proves the guard names its own rows, not the whole Dataset —
    // a `datasetRevision` compare would refuse this commit too, and that is the design this test
    // rules out.
    it('an unrelated row replaced during the hold does not refuse the settle (#273)', async () => {
      let resolveVeto!: (value: boolean) => void;
      const veto = new Promise<boolean>((resolve) => {
        resolveVeto = resolve;
      });
      const roster = new Map([
        [entryId('a'), storedRow('a', 100, 200)],
        [entryId('z'), storedRow('z', 300, 400)],
      ]);
      const commitEntryEdits = vi.fn(() => true);
      const afterEmitted: string[] = [];
      const { deps } = withRoster([entry('a', 100, 200)], {
        emit: ((name: string) => {
          if (name === 'beforeEntryMove') return veto;
          afterEmitted.push(name);
          return true;
        }) as GesturePipelineDeps['emit'],
        committedEntriesById: () => roster,
        commitEntryEdits,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const commitPromise = session.commit(50);
      roster.set(entryId('z'), storedRow('z', 700, 800));
      resolveVeto(true);

      await expect(commitPromise).resolves.toBe(true);
      expect(commitEntryEdits).toHaveBeenCalledTimes(1);
      expect(afterEmitted).toEqual(['entryMove']);
    });

    it('[S3-A4] session().preview() calls the injected extraEditsFor and previews its extra as a ghost', async () => {
      const a = entry('a', 100, 200);
      const x = entry('x', 300, 400);
      const requests: unknown[] = [];
      const extraEditsFor: GesturePipelineDeps['extraEditsFor'] = (request) => {
        requests.push(request);
        return new Map([[x.id, pe({ start: 350, end: 450 })]]);
      };
      const { deps, applied } = withRoster([a, x], {
        extraEditsFor,
        committedEntriesById: () => storedMap(storedRow('a', 100, 200), storedRow('x', 300, 400)),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(a.id, { kind: 'move' })!;

      session.preview(50);
      await new Promise((resolve) => requestAnimationFrame(resolve));

      expect(requests).toHaveLength(1);
      const preview = applied.at(-1) as readonly { barId: string; dx: number; extra: boolean }[];
      expect(preview).toHaveLength(2);
      const dragging = preview.find((p) => p.barId === barId(a.id))!;
      const ghost = preview.find((p) => p.barId === barId(x.id))!;
      expect(dragging.extra).toBe(false);
      expect(ghost.extra).toBe(true);
      expect(ghost.dx).toBe(50); // x0 300 -> x1 350
    });

    // [S3-A4] used to pin a several-Segment envelope-only cascade refusal. ADR 0026
    // retired that scenario along with `Segment` itself: a Bar is one child Entry by default now, so
    // there is no several-Segment Entry left to refuse, and `'write-refused'` no longer exists on
    // `GestureDroppedReason` (`model/error-report.ts`) — an extender cascade on a rolling-up parent
    // meets the Rollup's silent overwrite-and-report instead (ADR 0013, decision 5; pinned for `data/`
    // itself in `data/rollup.test.ts`, not here — `gesture-pipeline.ts` never sees a throw for it, so
    // it has nothing left to pin). No replacement test lands here: there is no longer a scenario at
    // this layer for a gesture commit to refuse this way.

    // #332: an extender bug (not a typed refusal `isEnvelopeRefusal` names) still runs inside the
    // pipeline's own rAF callback with nothing to catch it. `#extraFor` must recover the same way
    // `render/dom`'s `callRenderer` recovers a bad renderer — this frame paints with no cascade
    // ghost, and the failure is reported instead of lost.
    it('[#332] an extender that throws reports the fault and previews with no ghost, not a crashed frame', async () => {
      const a = entry('a', 100, 200);
      const x = entry('x', 300, 400);
      const extraEditsFor: GesturePipelineDeps['extraEditsFor'] = () => {
        throw new Error('boom');
      };
      const { deps, applied, reported } = withRoster([a, x], {
        extraEditsFor,
        committedEntriesById: () => storedMap(storedRow('a', 100, 200), storedRow('x', 300, 400)),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(a.id, { kind: 'move' })!;

      session.preview(50);
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const preview = applied.at(-1) as readonly { barId: string; extra: boolean }[];
      expect(preview.some((p) => p.extra)).toBe(false); // no ghost painted for the fault
      expect(preview.some((p) => p.barId === barId(a.id))).toBe(true); // the drag itself still paints

      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'extender-preview-failed',
        severity: 'warning',
        by: 'plugin',
      });
      expect(reported[0]?.cause).toBeInstanceOf(Error);
    });

    it('[S3-A4] no extraEditsFor (identity, P1 default) previews only the caller’s own draft, no ghost', async () => {
      const a = entry('a', 100, 200);
      const { deps, applied } = withRoster([a]);
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(a.id, { kind: 'move' })!;

      session.preview(50);
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const preview = applied.at(-1) as readonly { extra: boolean }[];
      expect(preview).toHaveLength(1);
      expect(preview[0]?.extra).toBe(false);
    });

    it('[S3-A4] cancel() clears the ghost along with the caller’s own preview', async () => {
      const a = entry('a', 100, 200);
      const x = entry('x', 300, 400);
      const extraEditsFor: GesturePipelineDeps['extraEditsFor'] = () =>
        new Map([[x.id, pe({ start: 350, end: 450 })]]);
      const { deps, applied } = withRoster([a, x], {
        extraEditsFor,
        committedEntriesById: () => storedMap(storedRow('a', 100, 200), storedRow('x', 300, 400)),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(a.id, { kind: 'move' })!;

      session.preview(50);
      session.cancel();
      await new Promise((resolve) => requestAnimationFrame(resolve));

      expect(applied.at(-1)).toBeUndefined();
    });

    it('a sync true result commits without painting pending', async () => {
      const paints: unknown[] = [];
      const { deps } = withRoster([entry('a', 100, 200)], {
        applyGestureState: (_preview, pendingBarIds) => paints.push(pendingBarIds),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      const committed = await session.commit(50);

      expect(committed).toBe(true);
      expect(paints.filter((pending) => pending !== undefined)).toEqual([]);
    });

    // #341: the ordinary mouseup — a sync `true` from `beforeEntryMove`, no hold, no async veto.
    // `finish()` threw straight out of `session.commit()` into the native `pointerup` listener,
    // which discards the Promise, so nobody could catch it and nothing reported it. Worse, the
    // `#preview(undefined)` that follows never ran, so the drag ghost stayed painted over stored
    // data the unwound transaction never changed.
    it('[#341] a fault on the sync commit resolves false, reports it, and un-paints the drag', async () => {
      const boom = new Error('boom');
      const { deps, applied, reported } = withRoster([entry('a', 100, 200)], {
        commitEntryEdits: () => {
          throw boom;
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      session.preview(50);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(applied.at(-1)).toBeDefined(); // the drag is on screen

      await expect(session.commit(50)).resolves.toBe(false);
      await new Promise((resolve) => requestAnimationFrame(resolve));

      expect(applied.at(-1)).toBeUndefined(); // and it is off it again
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'gesture-commit-failed',
        severity: 'error',
        by: 'plugin',
        entryId: entryId('a'),
        cause: boom,
      });
      expect(reported[0]?.message).toContain('move');
    });

    // #341: the same fold the async branch has had since #273, now on the sync branch too — a
    // `beforeEntryMove` handler that removes the entry and then returns `true` reaches it. A
    // removed entry is not a bug, so it reports as a dropped gesture and never as a fault.
    it('[#341] an EntryNotFoundError on the sync commit reports the entry as gone, not as a fault', async () => {
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        commitEntryEdits: () => {
          throw new EntryNotFoundError(entryId('a'), 'entries.update');
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await expect(session.commit(50)).resolves.toBe(false);

      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-move-dropped',
        by: 'core',
        droppedReason: 'entry-gone',
      });
      expect(reported[0]?.message).toContain('was removed before the write');
    });

    // Branch review. An extender that cascades an end before its start proposed something core
    // defines as impossible, and core declines it (#143). That is a refusal, not a fault: the
    // gesture drops, the entry keeps its stored dates, and nothing broke. So it reports at
    // `'warning'` beside `'data-changed'`, never at `'error'` beside a plugin falling over.
    //
    // `by` still names the plugin, because the plugin is who asked. Two fields, two questions —
    // `severity` says what it cost, `by` says whose proposal it was.
    it('an InvertedSpanError from an extender cascade drops the gesture, and does not fault', async () => {
      const refused = new InvertedSpanError(
        entryId('a'),
        { start: 200 as Instant, end: 100 as Instant },
        'extender',
      );
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        commitEntryEdits: () => {
          throw refused;
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await expect(session.commit(50)).resolves.toBe(false);

      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({
        code: 'entry-move-dropped',
        severity: 'warning',
        by: 'plugin',
        droppedReason: 'inverted-span',
        entryId: entryId('a'),
        cause: refused,
      });
      expect(reported[0]?.message).toContain('an end before its start');
    });

    // The other half of that line, and the reason this pair sits together: an extender that
    // *throws* is a bug nobody proposed, and it keeps the fault code and `'error'`. Loosening the
    // branch above to catch every error would delete this distinction, and #258 and #332 both
    // ruled that calling a plugin's bug a refusal is a misreport.
    it('a bare Error from the same hook is still a fault, not a refusal', async () => {
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        commitEntryEdits: () => {
          throw new Error('the extender itself fell over');
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      await expect(session.commit(50)).resolves.toBe(false);

      expect(reported[0]).toMatchObject({ code: 'gesture-commit-failed', severity: 'error' });
      expect(reported[0]?.droppedReason).toBeUndefined();
    });

    // #341: a resize reads as a resize. The noun comes from the event, through the one table
    // `data/error-reporting.ts` already keeps for every refusal sentence.
    it('[#341] a fault on a resize commit names the resize', async () => {
      const { deps, reported } = withRoster([entry('a', 100, 200)], {
        commitEntryEdits: () => {
          throw new Error('boom');
        },
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'resize', edge: 'end' })!;

      await expect(session.commit(50)).resolves.toBe(false);

      expect(reported[0]?.code).toBe('gesture-commit-failed');
      expect(reported[0]?.message).toContain('resize');
    });

    it('preview with cursorX paints a Cursor line and cancel parks it', async () => {
      const cursors: ({ x: number; label: string } | undefined)[] = [];
      const { deps } = withRoster([entry('a', 100, 200)], {
        applyGestureState: (_preview, _pending, cursor) => cursors.push(cursor),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      session.preview(50, { suspendSnap: true, cursorX: 120 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const painted = cursors.at(-1);
      expect(painted?.x).toBe(120);
      expect(painted?.label?.length).toBeGreaterThan(0);

      session.cancel();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(cursors.at(-1)).toBeUndefined();
    });
  });
});

describe('GesturePipeline hot path (review finding 9, I5)', () => {
  it('reads the Selection once per gesture, not once per preview', async () => {
    // The Selection cannot change mid-drag (the arming grab is its last write before commit/cancel
    // ends the gesture), so `session()` must read it exactly once — never once per `preview()`, which
    // a rAF-coalesced drag calls on every pointermove.
    const selectedEntryIds = vi.fn(() => []);
    const { deps } = withRoster([entry('a', 0, 100)], { selectedEntryIds });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(10);
    session.preview(20);
    session.preview(30);
    await session.commit(40);

    expect(selectedEntryIds).toHaveBeenCalledTimes(1);
  });

  it('never copies the dataset on a preview frame when no extension hook is installed', async () => {
    // The default `identityExtender` writes nothing, so a frame has nothing to reconcile and must
    // read no entry at all. Copying the roster to build "effective" entries first made every frame
    // cost the whole dataset — invisible on a 3-row fixture, O(dataset) on D2's 10k target.
    const roster = new Map([[entryId('a'), storedRow('a', 0, 100)]]);
    let walks = 0;
    const walk = roster[Symbol.iterator].bind(roster);
    roster[Symbol.iterator] = () => {
      walks += 1;
      return walk();
    };

    const { deps } = withRoster([entry('a', 0, 100)], { committedEntriesById: () => roster });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(10);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    session.preview(20);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(walks).toBe(0);
  });

  it('never copies the dataset on a preview frame just because an extension hook is wired', async () => {
    // #466 narrowed `extraEditsFor` to `(draft) => ProposedEdits` — request-building (and the
    // `entryAfterEdits` one-lookup cost) moved to `data/edit-request.ts`'s
    // `createEditRequest`, pinned there in `edit-request.test.ts`. This file's own concern is the
    // half that stays here: wiring a hook at all must not force a roster copy (`never copies the
    // dataset on a preview frame when no extension hook is installed`, above, is the other half).
    const roster = new Map([[entryId('a'), storedRow('a', 0, 100)]]);
    let walks = 0;
    const walk = roster[Symbol.iterator].bind(roster);
    roster[Symbol.iterator] = () => {
      walks += 1;
      return walk();
    };

    const extraEditsFor: GesturePipelineDeps['extraEditsFor'] = () => new Map();

    const { deps } = withRoster([entry('a', 0, 100)], { extraEditsFor, committedEntriesById: () => roster });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(10);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(walks).toBe(0);
  });

  it('previews from the same map it writes when no bar paints without writing (#425 finding 16)', async () => {
    // An ordinary move never has a paintedOnly id (that set is ADR 0013's parent-bar case alone),
    // so `writes` and `paints` are one and the same map — no per-frame copy. `extraEditsFor` is the
    // one public hook the map itself reaches: mutating what it receives here, in place, must show up
    // in the preview built from `paints`, or the two are two different maps after all.
    const a = entry('a', 100, 200);
    const bystander = entry('bystander', 500, 600);
    const extraEditsFor: GesturePipelineDeps['extraEditsFor'] = (draft) => {
      (draft as unknown as Map<EntryId, ReturnType<typeof pe>>).set(
        bystander.id,
        pe({ start: 550, end: 650 }),
      );
      return new Map(); // no ghost of its own — the bystander must arrive through `draft` alone.
    };
    const { deps, applied } = withRoster([a, bystander], {
      extraEditsFor,
      committedEntriesById: () => storedMap(storedRow('a', 100, 200), storedRow('bystander', 500, 600)),
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(a.id, { kind: 'move' })!;

    session.preview(50);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied.at(-1) as readonly { barId: string; dx: number }[];
    const smuggled = preview.find((p) => p.barId === barId(bystander.id));
    expect(smuggled?.dx).toBe(50); // 500 -> 550, read off the map extraEditsFor mutated in place
  });
});

describe('a parent bar drag translates its descendants (ADR 0013)', () => {
  /** A row that holds one date, no span (ADR 0012): it shows in the grid and draws no bar. */
  function startOnly(id: string, start: number): Entry {
    return entryDouble({ id, start });
  }

  /** One phase bar over two children — the shape a real roll-up parent is always in. `entriesMovedBy`
   *  answers the way `view/capability.ts` does: the parent writes the rows below it, never itself. */
  function withParent(children: readonly Entry[]) {
    const parent = entry('phase', 100, 400);
    return withRoster([parent, ...children], {
      entriesMovedBy: (grabbed) => (grabbed.id === parent.id ? children : [grabbed]),
    });
  }

  it('writes the descendants, leaves the parent unwritten, and names the parent in the event', async () => {
    const child = entry('child', 100, 200);
    const { deps, emitted } = withParent([child]);
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('phase'), { kind: 'move' })!.commit(50);

    expect(committed).toBe(true);
    // One transaction, one undo: `commitEntryEdits` is called once, with the descendants alone.
    expect(written).toHaveLength(1);
    expect([...written[0]!.keys()]).toEqual([entryId('child')]);
    const move = emitted[1]![1] as EntryMove;
    expect(emitted.map(([name]) => name)).toEqual(['beforeEntryMove', 'entryMove']);
    // `event.entry` is the parent you grabbed, and its span is the envelope it lands on.
    expect(move.entry).toBe(entryId('phase'));
    expect(move.start).toBe(150);
    expect(move.end).toBe(450);
    expect(move.entries).toEqual([{ entry: entryId('child'), start: 150, end: 250, shiftsTime: true }]);
  });

  it('moves a child that holds only a start, and proposes no end for it', async () => {
    const child = startOnly('child', 100);
    const { deps, emitted } = withParent([child]);
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    await pipeline.session(entryId('phase'), { kind: 'move' })!.commit(50);

    const edit = written[0]!.get(entryId('child'))!;
    expect(edit.start).toBe(150);
    expect(edit.end).toBeUndefined();
    expect([...edit.proposedKeys]).toEqual(['start']);
    const move = emitted[1]![1] as EntryMove;
    expect(move.entries).toEqual([{ entry: entryId('child'), start: 150, shiftsTime: true }]);
  });

  it('previews the parent bar following the pointer, though it writes nothing', async () => {
    const child = entry('child', 100, 200);
    const { deps, applied } = withParent([child]);
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('phase'), { kind: 'move' })!.preview(50);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied[0] as readonly { barId: string; dx: number; extra: boolean }[];
    // The parent's own bar is the caller's gesture, not an extender's ghost, so `extra` stays false.
    expect(preview.map((bar) => [bar.barId, bar.dx, bar.extra])).toEqual([
      [barId(entryId('phase')), 50, false],
      [barId(entryId('child')), 50, false],
    ]);
  });
});

// #470: a parent that owns its dates (`rollUp: 'none'`) answers `entriesMovedBy` with itself
// included — `view/capability.ts`'s job. This pipeline reads that list, never a parent's structure,
// so an owning parent needs no branch here: it is written the same way an ordinary bar is (D-GH-1).
describe('an owning parent bar drag (#470) — the preview and the commit agree', () => {
  function withOwningParent(children: readonly Entry[]) {
    const parent = entry('phase', 100, 400);
    return withRoster([parent, ...children], {
      // The parent owns its dates: `entriesMovedBy` names it alongside the descendants, the shape
      // `view/capability.ts` answers when every rolling-up Field on this Dataset opted out.
      entriesMovedBy: (grabbed) => (grabbed.id === parent.id ? [parent, ...children] : [grabbed]),
    });
  }

  it('writes the parent and the descendant, and both carry the same move in the event', async () => {
    const child = entry('child', 100, 200);
    const { deps, emitted } = withOwningParent([child]);
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('phase'), { kind: 'move' })!.commit(50);

    expect(committed).toBe(true);
    expect(written).toHaveLength(1);
    expect([...written[0]!.keys()].sort()).toEqual([entryId('child'), entryId('phase')].sort());
    const move = emitted[1]![1] as EntryMove;
    expect(move.entry).toBe(entryId('phase'));
    expect(move.start).toBe(150);
    expect(move.end).toBe(450);
    expect(move.entries).toEqual(
      expect.arrayContaining([
        { entry: entryId('phase'), start: 150, end: 450, shiftsTime: true },
        { entry: entryId('child'), start: 150, end: 250, shiftsTime: true },
      ]),
    );
  });

  it('the preview paints the parent and the child by the same delta the commit writes', async () => {
    const child = entry('child', 100, 200);
    const { deps, applied } = withOwningParent([child]);
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('phase'), { kind: 'move' })!.preview(50);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied[0] as readonly { barId: string; dx: number; extra: boolean }[];
    expect(preview.map((bar) => [bar.barId, bar.dx, bar.extra])).toEqual([
      [barId(entryId('phase')), 50, false],
      [barId(entryId('child')), 50, false],
    ]);
  });
});

// #425: a vertical drag reparents the grabbed bar. `p1{a, b}` and `p2{c}` — root order `p1, p2`.
describe('a vertical drag moves a bar to another row (#425)', () => {
  function plannedRow(row: Entry, depth: number, index: number): PlannedRow {
    return {
      id: rowId(row.id),
      kind: PLANNED_ROW_KIND.entry,
      index,
      depth,
      entryIds: [row.id],
      expandable: row.hasChildren,
      expanded: row.hasChildren,
    };
  }

  function withTree(overrides: Partial<GesturePipelineDeps> = {}) {
    const [p1, a, b, p2, c] = entryDoubles([
      { id: 'p1', props: { siblingIndex: 0 } },
      { id: 'a', parentId: 'p1', start: 0, end: 100, props: { siblingIndex: 0 } },
      { id: 'b', parentId: 'p1', start: 100, end: 200, props: { siblingIndex: 1 } },
      { id: 'p2', props: { siblingIndex: 1 } },
      { id: 'c', parentId: 'p2', start: 0, end: 100, props: { siblingIndex: 0 } },
    ]) as [Entry, Entry, Entry, Entry, Entry];
    const rows: readonly PlannedRow[] = [
      plannedRow(p1, 0, 0),
      plannedRow(a, 1, 1),
      plannedRow(b, 1, 2),
      plannedRow(p2, 0, 3),
      plannedRow(c, 1, 4),
    ];
    const rowIndexOf = new Map([
      [p1.id, 0],
      [a.id, 1],
      [b.id, 2],
      [p2.id, 3],
      [c.id, 4],
    ]);
    const rowsForDrop: RowsForDrop = {
      rows,
      rowTop: (index) => index * 32,
      rowHeightAt: () => 32,
      entryOf: (id) => [p1, a, b, p2, c].find((row) => row.id === id),
      rootEntries: () => [p1, p2],
    };
    const { deps, emitted, applied, appliedRowDrops, reported } = withRoster([p1, a, b, p2, c], {
      rowsForDrop: () => rowsForDrop,
      rowIndexForEntry: (id) => rowIndexOf.get(id) ?? -1,
      verticalDropOffered: () => true,
      canPlace: () => true,
      ...overrides,
    });
    return { p1, a, b, p2, c, deps, emitted, applied, appliedRowDrops, reported };
  }

  /** Every drag in this suite grabs `a` and lets the pointer settle over `p2`'s own row, `into`. */
  function intoP2(): RowDropZone {
    return { kind: 'row', rowIndex: 3, side: 'into' };
  }

  it("a drag whose pointer sits inside p2's row commits a reparent and names the target in the event", async () => {
    const { p1, p2, deps, emitted } = withTree({
      rowDropZoneAt: () => intoP2(),
    });
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('a'), { kind: 'move' })!.commit(0, { contentY: 200 });

    expect(committed).toBe(true);
    expect(written).toHaveLength(1);
    const edit = written[0]!.get(entryId('a'))!;
    expect(edit.parentId).toBe(p2.id);
    expect([...edit.proposedKeys]).toEqual(expect.arrayContaining(['parentId', 'siblingIndex']));

    const move = emitted[1]![1] as EntryMove;
    expect(move.place?.parentId).toBe(p2.id);
    expect(move.currentPlace).toEqual({ parentId: p1.id, siblingIndex: 0 });
    expect(edit.siblingIndex).toBe(move.place?.siblingIndex);
    expect(move.shiftsTime).toBe(false);
    const span = move.entries.find((detail) => detail.entry === entryId('a'))!;
    expect(span.place).toEqual(move.place);
    expect(span.shiftsTime).toBe(false);
  });

  it('a diagonal drag both reparents and shifts time — both report true/present', async () => {
    // Exercises `#writesWithPlace`'s merge: a move session that gets both `dxPx` and `contentY`.
    const { p2, deps, emitted } = withTree({
      rowDropZoneAt: () => intoP2(),
    });
    const pipeline = new GesturePipeline(deps);

    await pipeline.session(entryId('a'), { kind: 'move' })!.commit(50, { contentY: 200 });

    const move = emitted[1]![1] as EntryMove;
    expect(move.place?.parentId).toBe(p2.id);
    expect(move.shiftsTime).toBe(true);
    expect(move.start).toBe(50);
  });

  it('dragLabel carries the tree place of a move that drops on another row', async () => {
    const seen: DragLabelContext[] = [];
    const { p2, deps } = withTree({
      rowDropZoneAt: () => intoP2(),
      dragLabel: () => (context) => {
        seen.push(context);
        return 'x';
      },
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(50, { cursorX: 50, contentY: 200 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(seen.at(-1)?.place?.parentId).toBe(p2.id);
    expect(seen.at(-1)).toMatchObject({ kind: 'move', start: 50, end: 150 });
  });

  it('dragLabel carries the tree place of a reorder and the anchor own dates', async () => {
    const seen: DragLabelContext[] = [];
    const { p2, deps } = withTree({
      rowDropZoneAt: () => intoP2(),
      dragLabel: () => (context) => {
        seen.push(context);
        return 'x';
      },
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!;

    session.preview(0, { cursorX: 50, contentY: 200 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(seen.at(-1)?.place?.parentId).toBe(p2.id);
    expect(seen.at(-1)).toMatchObject({ kind: 'reorder', start: 0, end: 100 });
  });

  describe('a move session and the reorder capability', () => {
    it('a move session whose grabbed Entry may not reorder resolves time-only: no place, no row paint', async () => {
      const { deps, emitted, appliedRowDrops } = withTree({
        rowDropZoneAt: () => intoP2(),
        canGesture: (capability) => capability !== 'reorder',
      });
      const written: ProposedEdits[] = [];
      const pipeline = new GesturePipeline({
        ...deps,
        commitEntryEdits: (edits) => {
          written.push(edits);
          return true;
        },
      });
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      session.preview(50, { contentY: 200 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(appliedRowDrops).not.toHaveLength(0);
      expect(appliedRowDrops.every((drop) => drop === undefined)).toBe(true);
      await session.commit(50, { contentY: 200 });

      const move = emitted[1]![1] as EntryMove;
      expect(move.shiftsTime).toBe(true);
      expect(move.place).toBeUndefined();
      const edit = written[0]!.get(entryId('a'))!;
      expect(edit.parentId).toBeUndefined();
      expect(edit.siblingIndex).toBeUndefined();
    });

    it('a move session asks reorder once and keeps the answer, so a rule change waits for the next session', async () => {
      let reorderAllowed = false;
      const { deps, emitted } = withTree({
        rowDropZoneAt: () => intoP2(),
        canGesture: (capability) => capability !== 'reorder' || reorderAllowed,
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;
      expect(session.reorders).toBe(false);
      reorderAllowed = true;

      await session.commit(50, { contentY: 200 });

      expect((emitted[1]![1] as EntryMove).place).toBeUndefined();
    });

    it('a move session of several Entries drops on rows only when every moved Entry may reorder', async () => {
      const { deps, emitted, appliedRowDrops } = withTree({
        rowDropZoneAt: () => intoP2(),
        selectedEntryIds: () => [entryId('a'), entryId('b')],
        canGesture: (capability, id) => capability !== 'reorder' || id !== entryId('b'),
      });
      const pipeline = new GesturePipeline(deps);
      const session = pipeline.session(entryId('a'), { kind: 'move' })!;

      expect(session.reorders).toBe(false);
      session.preview(50, { contentY: 200 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(appliedRowDrops).not.toHaveLength(0);
      expect(appliedRowDrops.every((drop) => drop === undefined)).toBe(true);
      await session.commit(50, { contentY: 200 });

      const move = emitted[1]![1] as EntryMove;
      expect(move.place).toBeUndefined();
      expect(move.shiftsTime).toBe(true);
      expect(move.entries.every((detail) => detail.place === undefined)).toBe(true);
    });

    it('session.reorders is true for a reorder, false for a resize, and follows the grabbed Entry for a move', () => {
      const allowed = withTree({ rowDropZoneAt: () => intoP2() });
      const refused = withTree({ canGesture: (capability) => capability !== 'reorder' });

      expect(new GesturePipeline(allowed.deps).session(entryId('a'), { kind: 'reorder' })!.reorders).toBe(
        true,
      );
      expect(
        new GesturePipeline(allowed.deps).session(entryId('a'), { kind: 'resize', edge: 'end' })!.reorders,
      ).toBe(false);
      expect(new GesturePipeline(allowed.deps).session(entryId('a'), { kind: 'move' })!.reorders).toBe(true);
      expect(new GesturePipeline(refused.deps).session(entryId('a'), { kind: 'move' })!.reorders).toBe(false);
    });
  });

  it("a time drag's payload narrows on shiftsTime before start/end read as Instant", async () => {
    const { deps, emitted } = withTree({
      rowDropZoneAt: () => ({ kind: 'sourceRow' }),
    });
    const pipeline = new GesturePipeline(deps);

    await pipeline.session(entryId('a'), { kind: 'move' })!.commit(50, { contentY: 10 });

    const move = emitted[1]![1] as EntryMove;
    // Before narrowing, `start`/`end` read as possibly absent — a handler cannot assume a time
    // move without asking `shiftsTime` first.
    expectTypeOf(move.start).toEqualTypeOf<Instant | undefined>();
    if (move.shiftsTime) {
      expectTypeOf(move.start).toEqualTypeOf<Instant>();
      expectTypeOf(move.end).toEqualTypeOf<Instant>();
      expect(move.start).toBe(50);
    } else {
      throw new Error('expected this drag to shift time');
    }
  });

  it('a drag whose pointer stays over the source row writes time only, no place in the event', async () => {
    const { deps, emitted } = withTree({
      rowDropZoneAt: () => ({ kind: 'sourceRow' }),
    });
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('a'), { kind: 'move' })!.commit(50, { contentY: 10 });

    expect(committed).toBe(true);
    const edit = written[0]!.get(entryId('a'))!;
    expect(edit.parentId).toBeUndefined();
    const move = emitted[1]![1] as EntryMove;
    expect('place' in move).toBe(false);
    expect('currentPlace' in move).toBe(false);
    expect(move.shiftsTime).toBe(true);
    expect(move.start).toBe(50);
    expect(move.end).toBe(150);
  });

  it('a refused target commits nothing — no write, no event (#425 axis lock)', async () => {
    // #425 axis lock: a real refused drop is always row-axis (`entry-gestures.ts` never sends
    // `contentY` on a time-axis drag), so `dxPx` is always 0 by the time this runs. Before the
    // axis lock, a refused drop still wrote a `dxPx`-based time shift; ruling 5 closed that gap —
    // a refusal now commits nothing at all, the same silence any other vetoed gesture keeps.
    const { a, p2, deps, emitted } = withTree({
      rowDropZoneAt: () => intoP2(),
      canPlace: (entry, parentId) => entry.id !== a.id || parentId !== p2.id,
    });
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('a'), { kind: 'move' })!.commit(0, { contentY: 200 });

    expect(committed).toBe(false);
    expect(written).toHaveLength(0);
    expect(emitted).toHaveLength(0);
  });

  it('a refused drop clears its preview paint on release, not left for a later gesture', async () => {
    const { a, p2, deps, applied } = withTree({
      rowDropZoneAt: () => intoP2(),
      canPlace: (entry, parentId) => entry.id !== a.id || parentId !== p2.id,
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    session.preview(0, { contentY: 200 });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(applied[applied.length - 1]).not.toBeUndefined();

    const committed = await session.commit(0, { contentY: 200 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(committed).toBe(false);
    expect(applied[applied.length - 1]).toBeUndefined();
  });

  it('a held veto whose target reparents during the hold drops as data-changed, and never commits', async () => {
    let resolveVeto!: (value: boolean) => void;
    const veto = new Promise<boolean>((resolve) => {
      resolveVeto = resolve;
    });
    const roster = new Map([
      [entryId('a'), storedRow('a', 0, 100)],
      [entryId('p2'), storedRow('p2', 0, 0)],
      [entryId('c'), storedRow('c', 0, 100)],
    ]);
    const commitEntryEdits = vi.fn(() => true);
    const afterEmitted: string[] = [];
    const { deps, reported } = withTree({
      rowDropZoneAt: () => intoP2(),
      emit: ((name: string) => {
        if (name === 'beforeEntryMove') return veto;
        afterEmitted.push(name);
        return true;
      }) as GesturePipelineDeps['emit'],
      committedEntriesById: () => roster,
      commitEntryEdits,
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'move' })!;

    const commitPromise = session.commit(0, { contentY: 200 });
    // The target's own group changed while the veto was held — the same "row replaced" guard
    // (#273) now also watches the drop's own parent and siblings (this file's own doc on
    // `#measuredFrom`).
    roster.set(entryId('c'), storedRow('c', 500, 600));
    resolveVeto(true);

    await expect(commitPromise).resolves.toBe(false);
    expect(commitEntryEdits).not.toHaveBeenCalled();
    expect(afterEmitted).toEqual([]);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({
      code: 'entry-move-dropped',
      severity: 'warning',
      entryId: entryId('a'),
      droppedReason: 'data-changed',
    });
  });

  it("a multi-select drag writes the target group in the moves' own order", async () => {
    const { a, b, deps, emitted } = withTree({
      rowDropZoneAt: () => intoP2(),
      selectedEntryIds: () => [entryId('a'), entryId('b')],
    });
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    await pipeline.session(entryId('a'), { kind: 'move' })!.commit(0, { contentY: 200 });

    expect([...written[0]!.keys()]).toEqual([a.id, b.id]);
    const move = emitted[1]![1] as EntryMove;
    expect(move.entries.map((detail: EntryMoveDetail) => detail.entry)).toEqual([a.id, b.id]);
  });

  it("an into drop offsets the preview by the target row's own centre, and paints the row drop", async () => {
    const { p2, deps, applied, appliedRowDrops } = withTree({
      rowDropZoneAt: () => intoP2(),
    });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' })!.preview(0, { contentY: 112 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    // a's row index 1, top 32, height 32, mid 48; p2's row index 3, top 96, height 32, mid 112.
    const preview = applied.at(-1) as readonly { barId: string; dy: number }[];
    expect(preview.map((bar) => bar.dy)).toEqual([64]);
    expect(appliedRowDrops.at(-1)).toEqual({
      rowId: p2.id,
      side: 'into',
      depth: 1,
      lineY: undefined,
    });
  });

  it('[#425 ruling 5] an into-leaf preview paints a ghost offset for the target, in place, not by the dragged block’s own dy', async () => {
    const requests: ProposedEdits[] = [];
    const { c, deps, applied } = withTree({
      // `c` (row index 4, p2's own child) is a leaf: no drop yet lands on it here, so this drop
      // still names it a target the same way an empty leaf would be — the Rollup ghost this pipeline
      // asks for cares only that the drop is `into`, not whether the target already has children.
      rowDropZoneAt: () => ({ kind: 'row', rowIndex: 4, side: 'into' }),
      rolledUpEditsFor: (draft) => {
        requests.push(draft);
        return new Map([[c.id, pe({ start: 200, end: 400 })]]);
      },
    });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' })!.preview(0, { contentY: 144 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(requests).toHaveLength(1);
    const preview = applied.at(-1) as readonly {
      barId: string;
      dx: number;
      dy: number;
      dWidth: number;
      extra: boolean;
    }[];
    // a's row mid 48; c's row index 4, top 128, mid 144.
    const dragging = preview.find((bar) => bar.barId === barId(entryId('a')))!;
    const ghost = preview.find((bar) => bar.barId === barId(c.id))!;
    expect(dragging.extra).toBe(false);
    expect(dragging.dy).toBe(96);
    expect(ghost.extra).toBe(true);
    expect(ghost.dy).toBe(0); // the target's own bar stays put — only its span changes
    expect(ghost.dx).not.toBe(0);
    expect(ghost.dWidth).not.toBe(0);
  });

  it('a throwing aggregator reports the fault and previews with no Rollup ghost, not a crashed frame', async () => {
    const { deps, applied, reported } = withTree({
      rowDropZoneAt: () => ({ kind: 'row', rowIndex: 4, side: 'into' }),
      rolledUpEditsFor: () => {
        throw new Error('boom');
      },
    });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' })!.preview(0, { contentY: 144 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied.at(-1) as readonly { barId: string; extra: boolean }[];
    expect(preview.some((bar) => bar.extra)).toBe(false); // no Rollup ghost painted for the fault
    expect(preview.some((bar) => bar.barId === barId(entryId('a')))).toBe(true); // the drag itself still paints

    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({ code: 'rollup-preview-failed', severity: 'warning', by: 'plugin' });
    expect(reported[0]?.cause).toBeInstanceOf(Error);
  });

  it('a refused drop paints dy: 0 and the refused row, never the target place', async () => {
    const { a, p2, deps, applied, appliedRowDrops } = withTree({
      rowDropZoneAt: () => intoP2(),
      canPlace: (entry, parentId) => entry.id !== a.id || parentId !== p2.id,
    });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' })!.preview(0, { contentY: 112 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied.at(-1) as readonly { barId: string; dy: number }[];
    expect(preview.map((bar) => bar.dy)).toEqual([0]);
    expect(appliedRowDrops.at(-1)).toEqual({ refusedRowId: p2.id, note: ROW_DROP_REFUSAL_TEXT.parentLocked });
  });

  it('a drag over the source row paints dy: 0 and no row drop', async () => {
    const { deps, applied, appliedRowDrops } = withTree({
      rowDropZoneAt: () => ({ kind: 'sourceRow' }),
    });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'move' })!.preview(0, { contentY: 40 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const preview = applied.at(-1) as readonly { barId: string; dy: number }[];
    expect(preview.map((bar) => bar.dy)).toEqual([0]);
    expect(appliedRowDrops.at(-1)).toBeUndefined();
  });

  describe('hover expand (#604)', () => {
    function withHoverSpy(overrides: Partial<GesturePipelineDeps> = {}) {
      const held: (RowId | undefined)[] = [];
      let stops = 0;
      let onExpanded: (() => void) | undefined;
      const tree = withTree({
        rowHoverExpand: {
          holdOver: (id, callback) => {
            held.push(id);
            onExpanded = callback;
          },
          stop: () => {
            stops += 1;
          },
        },
        ...overrides,
      });
      return { ...tree, held, stops: () => stops, expanded: () => onExpanded!() };
    }

    it('aims the hover expand at the row an into drop lands on', () => {
      const { deps, held } = withHoverSpy({ rowDropZoneAt: () => intoP2() });
      new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!.preview(0, { contentY: 100 });
      expect(held).toEqual([rowId('p2')]);
    });

    it('aims at no row for a before drop and for the source row', () => {
      const zones: RowDropZone[] = [{ kind: 'row', rowIndex: 3, side: 'before' }, { kind: 'sourceRow' }];
      const { deps, held } = withHoverSpy({ rowDropZoneAt: () => zones.shift()! });
      const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!;
      session.preview(0, { contentY: 100 });
      session.preview(0, { contentY: 40 });
      expect(held).toEqual([undefined, undefined]);
    });

    it('aims at no row for a drop the place rule refuses', () => {
      const { deps, held } = withHoverSpy({ rowDropZoneAt: () => intoP2(), canPlace: () => false });
      new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!.preview(0, { contentY: 100 });
      expect(held).toEqual([undefined]);
    });

    it('aims at no row when the drop lands inside the grabbed subtree', () => {
      const { deps, held } = withHoverSpy({
        rowDropZoneAt: () => ({ kind: 'row', rowIndex: 1, side: 'into' }),
      });
      new GesturePipeline(deps).session(entryId('p1'), { kind: 'reorder' })!.preview(0, { contentY: 40 });
      expect(held).toEqual([undefined]);
    });

    it('previews again at the last pointer when the parent expands', async () => {
      const { deps, held, expanded, appliedRowDrops } = withHoverSpy({ rowDropZoneAt: () => intoP2() });
      new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!.preview(0, { contentY: 100 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const paintsBefore = appliedRowDrops.length;
      expanded();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(appliedRowDrops.length).toBe(paintsBefore + 1);
      expect(held).toEqual([rowId('p2'), rowId('p2')]);
    });

    it('reads the grabbed row index again when the parent expands, since the rows below moved', () => {
      let grabbedRowIndex = 1;
      const seenSourceRows: number[] = [];
      const { deps, expanded } = withHoverSpy({
        rowIndexForEntry: () => grabbedRowIndex,
        rowDropZoneAt: (_contentY, sourceRowIndex) => {
          seenSourceRows.push(sourceRowIndex);
          return intoP2();
        },
      });
      new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!.preview(0, { contentY: 100 });
      grabbedRowIndex = 4;
      expanded();
      expect(seenSourceRows).toEqual([1, 4]);
    });

    it('stops the hover expand on cancel, commit, and a new session', async () => {
      const { deps, stops } = withHoverSpy({ rowDropZoneAt: () => intoP2() });
      const pipeline = new GesturePipeline(deps);
      const armed = stops();
      pipeline.session(entryId('a'), { kind: 'reorder' })!.cancel();
      expect(stops()).toBe(armed + 2); // one for the new session, one for the cancel
      await pipeline.session(entryId('a'), { kind: 'reorder' })!.commit(0, { contentY: 100 });
      expect(stops()).toBe(armed + 4);
    });
  });
});

// #602: a grid row drag reorders or re-parents the grabbed row, writing no date. Same tree as the
// vertical-drag suite above: `p1{a, b}` and `p2{c}`, root order `p1, p2`.
describe('a grid row drag reorders or re-parents its Entry (#602)', () => {
  function plannedRow(row: Entry, depth: number, index: number): PlannedRow {
    return {
      id: rowId(row.id),
      kind: PLANNED_ROW_KIND.entry,
      index,
      depth,
      entryIds: [row.id],
      expandable: row.hasChildren,
      expanded: row.hasChildren,
    };
  }

  function withReorderTree(overrides: Partial<GesturePipelineDeps> = {}) {
    const [p1, a, b, p2, c] = entryDoubles([
      { id: 'p1', props: { siblingIndex: 0 } },
      { id: 'a', parentId: 'p1', start: 0, end: 100, props: { siblingIndex: 0 } },
      { id: 'b', parentId: 'p1', start: 100, end: 200, props: { siblingIndex: 1 } },
      { id: 'p2', props: { siblingIndex: 1 } },
      { id: 'c', parentId: 'p2', start: 0, end: 100, props: { siblingIndex: 0 } },
    ]) as [Entry, Entry, Entry, Entry, Entry];
    const rows: readonly PlannedRow[] = [
      plannedRow(p1, 0, 0),
      plannedRow(a, 1, 1),
      plannedRow(b, 1, 2),
      plannedRow(p2, 0, 3),
      plannedRow(c, 1, 4),
    ];
    const rowIndexOf = new Map([
      [p1.id, 0],
      [a.id, 1],
      [b.id, 2],
      [p2.id, 3],
      [c.id, 4],
    ]);
    const rowsForDrop: RowsForDrop = {
      rows,
      rowTop: (index) => index * 32,
      rowHeightAt: () => 32,
      entryOf: (id) => [p1, a, b, p2, c].find((row) => row.id === id),
      rootEntries: () => [p1, p2],
    };
    const { deps, emitted, applied, appliedRowDrops, reported } = withRoster([p1, a, b, p2, c], {
      rowsForDrop: () => rowsForDrop,
      rowIndexForEntry: (id) => rowIndexOf.get(id) ?? -1,
      verticalDropOffered: () => true,
      canPlace: () => true,
      ...overrides,
    });
    return { p1, a, b, p2, c, deps, emitted, applied, appliedRowDrops, reported };
  }

  /** Every drag in this suite grabs `a` and lets the pointer settle over `p2`'s own row, `into`. */
  function intoP2(): RowDropZone {
    return { kind: 'row', rowIndex: 3, side: 'into' };
  }

  it("arms on the 'reorder' capability alone — move: false never blocks it", () => {
    const { deps } = withReorderTree({ canGesture: (capability) => capability === 'reorder' });
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(entryId('a'), { kind: 'move' })).toBeUndefined();
    expect(pipeline.session(entryId('a'), { kind: 'reorder' })).toBeDefined();
  });

  it('a reorder refused through canGesture arms nothing', () => {
    const { deps } = withReorderTree({ canGesture: () => false });
    const pipeline = new GesturePipeline(deps);

    expect(pipeline.session(entryId('a'), { kind: 'reorder' })).toBeUndefined();
  });

  it("a preview over p2's row proposes an into drop and rides no bar", async () => {
    const { p2, deps, applied, appliedRowDrops } = withReorderTree({ rowDropZoneAt: () => intoP2() });
    const pipeline = new GesturePipeline(deps);

    pipeline.session(entryId('a'), { kind: 'reorder' })!.preview(0, { contentY: 200 });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(appliedRowDrops.at(-1)).toEqual({ rowId: p2.id, side: 'into', depth: 1, lineY: undefined });
    // A reorder drafts no dates (D2), so `previewOffsets` finds no edit to move a bar by — the
    // paint is the Insertion line and the target row alone, never a translated bar.
    expect(applied.at(-1)).toEqual([]);
  });

  it('a commit into p2 writes only the tree place and reports shiftsTime: false', async () => {
    const { p1, p2, deps, emitted } = withReorderTree({ rowDropZoneAt: () => intoP2() });
    const written: ProposedEdits[] = [];
    const pipeline = new GesturePipeline({
      ...deps,
      commitEntryEdits: (edits) => {
        written.push(edits);
        return true;
      },
    });

    const committed = await pipeline.session(entryId('a'), { kind: 'reorder' })!.commit(0, { contentY: 200 });

    expect(committed).toBe(true);
    expect(written).toHaveLength(1);
    const edit = written[0]!.get(entryId('a'))!;
    expect(edit.parentId).toBe(p2.id);
    expect([...edit.proposedKeys]).toEqual(expect.arrayContaining(['parentId', 'siblingIndex']));
    expect('start' in edit).toBe(false);
    expect('end' in edit).toBe(false);

    const move = emitted[1]![1] as EntryMove;
    expect(move.place?.parentId).toBe(p2.id);
    expect(move.currentPlace).toEqual({ parentId: p1.id, siblingIndex: 0 });
    expect(move.shiftsTime).toBe(false);
  });

  it('an undated grabbed Entry reorders — the payload names no start/end at all', async () => {
    const [p1, a, p2] = entryDoubles([
      { id: 'p1', props: { siblingIndex: 0 } },
      { id: 'a', parentId: 'p1', props: { siblingIndex: 0 } }, // no start/end: a new, undated task
      { id: 'p2', props: { siblingIndex: 1 } },
    ]) as [Entry, Entry, Entry];
    const rows: readonly PlannedRow[] = [plannedRow(p1, 0, 0), plannedRow(a, 1, 1), plannedRow(p2, 0, 2)];
    const rowIndexOf = new Map([
      [p1.id, 0],
      [a.id, 1],
      [p2.id, 2],
    ]);
    const rowsForDrop: RowsForDrop = {
      rows,
      rowTop: (index) => index * 32,
      rowHeightAt: () => 32,
      entryOf: (id) => [p1, a, p2].find((row) => row.id === id),
      rootEntries: () => [p1, p2],
    };
    const { deps, emitted } = withRoster([p1, a, p2], {
      rowsForDrop: () => rowsForDrop,
      rowIndexForEntry: (id) => rowIndexOf.get(id) ?? -1,
      verticalDropOffered: () => true,
      canPlace: () => true,
      rowDropZoneAt: () => ({ kind: 'row', rowIndex: 2, side: 'into' }),
    });
    const pipeline = new GesturePipeline(deps);

    const committed = await pipeline.session(entryId('a'), { kind: 'reorder' })!.commit(0, { contentY: 64 });

    expect(committed).toBe(true);
    const move = emitted[1]![1] as EntryMove;
    expect(move.place?.parentId).toBe(p2.id);
    expect(move.shiftsTime).toBe(false);
    expect('start' in move).toBe(false);
    expect('end' in move).toBe(false);
  });

  it('a parent whose dated descendant entriesMovedBy refuses still reorders — a reorder drafts no dates to refuse', async () => {
    const { p2, deps, emitted } = withReorderTree({
      rowDropZoneAt: () => intoP2(),
      // A move of `p1` would refuse here (an ordinary move drafts `entriesMovedBy`'s own answer,
      // and an empty list writes nothing) — a reorder never asks this question at all.
      entriesMovedBy: () => [],
    });
    const pipeline = new GesturePipeline(deps);

    const committed = await pipeline
      .session(entryId('p1'), { kind: 'reorder' })!
      .commit(0, { contentY: 200 });

    expect(committed).toBe(true);
    const move = emitted[1]![1] as EntryMove;
    expect(move.place?.parentId).toBe(p2.id);
  });

  it('a pointer over the source row paints nothing and commits nothing', async () => {
    const { deps, applied, appliedRowDrops } = withReorderTree({
      rowDropZoneAt: () => ({ kind: 'sourceRow' }),
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'reorder' })!;

    // A reorder drafts no dates, so a drop that names no tree place writes nothing to paint —
    // unlike a move, which still previews the bar's own pixel offset over the source row.
    session.preview(0, { contentY: 40 });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(applied.at(-1)).toBeUndefined();
    expect(appliedRowDrops.at(-1)).toBeUndefined();

    const committed = await session.commit(0, { contentY: 40 });

    expect(committed).toBe(false);
  });

  it('nudge() on a reorder session resolves false and writes nothing — a keyboard step has no time to move', async () => {
    const { deps } = withReorderTree();
    const commitEntryEdits = vi.fn(() => true);
    const pipeline = new GesturePipeline({ ...deps, commitEntryEdits });
    const session = pipeline.session(entryId('a'), { kind: 'reorder' })!;

    const result = await session.nudge(1);

    expect(result).toBe(false);
    expect(commitEntryEdits).not.toHaveBeenCalled();
  });

  it('a held veto on a reorder whose target reparents during the hold drops as data-changed, never commits', async () => {
    let resolveVeto!: (value: boolean) => void;
    const veto = new Promise<boolean>((resolve) => {
      resolveVeto = resolve;
    });
    const roster = new Map([
      [entryId('a'), storedRow('a', 0, 100)],
      [entryId('p2'), storedRow('p2', 0, 0)],
      [entryId('c'), storedRow('c', 0, 100)],
    ]);
    const commitEntryEdits = vi.fn(() => true);
    const afterEmitted: string[] = [];
    const { deps, reported } = withReorderTree({
      rowDropZoneAt: () => intoP2(),
      emit: ((name: string) => {
        if (name === 'beforeEntryMove') return veto;
        afterEmitted.push(name);
        return true;
      }) as GesturePipelineDeps['emit'],
      committedEntriesById: () => roster,
      commitEntryEdits,
    });
    const pipeline = new GesturePipeline(deps);
    const session = pipeline.session(entryId('a'), { kind: 'reorder' })!;

    const commitPromise = session.commit(0, { contentY: 200 });
    // The target's own group changed while the veto was held (#273's own guard, reused for a
    // reorder's tree-only write the same way a diagonal drag's date write already trips it).
    roster.set(entryId('c'), storedRow('c', 500, 600));
    resolveVeto(true);

    await expect(commitPromise).resolves.toBe(false);
    expect(commitEntryEdits).not.toHaveBeenCalled();
    expect(afterEmitted).toEqual([]);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({
      code: 'entry-move-dropped',
      severity: 'warning',
      entryId: entryId('a'),
      droppedReason: 'data-changed',
    });
  });
});

describe('GesturePipeline dragLabel', () => {
  /** A custom snap rule that rounds to tens, so a raw pointer travel snaps visibly on the linear scale. */
  const snapToTens = (_zone: string, at: Instant): Instant => (Math.round(Number(at) / 10) * 10) as Instant;

  function withLabel(
    entries: readonly Entry[],
    dragLabel: DragLabelResolver | undefined,
    overrides: Partial<GesturePipelineDeps> = {},
  ) {
    const cursors: ({ x: number; label: string } | undefined)[] = [];
    const wired = withRoster(entries, {
      snap: () => snapToTens,
      dragLabel: () => dragLabel,
      applyGestureState: (_preview, _pending, cursor) => cursors.push(cursor),
      ...overrides,
    });
    return { ...wired, cursors };
  }

  const nextFrame = (): Promise<unknown> => new Promise((resolve) => requestAnimationFrame(resolve));

  it('with no dragLabel the label equals cursorLabelForX at the pointer', async () => {
    const { deps, cursors } = withLabel([entry('a', 100, 200)], undefined);
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(50, { suspendSnap: true, cursorX: 120 });
    await nextFrame();

    expect(cursors.at(-1)?.label).toBe(cursorLabelForX(120, linearScale, snapToTens));
  });

  it('a resize label reads the snapped proposed end and the edge', async () => {
    const seen: DragLabelContext[] = [];
    const { deps } = withLabel([entry('a', 100, 200)], (context) => {
      seen.push(context);
      return 'x';
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'resize', edge: 'end' })!;

    session.preview(33, { suspendSnap: true, cursorX: 233 });
    await nextFrame();

    expect(seen.at(-1)).toMatchObject({ kind: 'resize', edge: 'end', start: 100, end: 230, instant: 230 });
    expect(seen.at(-1)?.entry.id).toBe(entryId('a'));
  });

  it('a move label reads both dates shifted by the snapped step', async () => {
    const seen: DragLabelContext[] = [];
    const { deps } = withLabel([entry('a', 100, 200)], (context) => {
      seen.push(context);
      return 'x';
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(33, { suspendSnap: true, cursorX: 133 });
    await nextFrame();

    expect(seen.at(-1)).toMatchObject({ kind: 'move', start: 130, end: 230 });
    expect(seen.at(-1)).not.toHaveProperty('edge');
  });

  it('paints the text the resolver returns', async () => {
    const { deps, cursors } = withLabel([entry('a', 100, 200)], (context) => `ends ${context.end}`);
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(33, { suspendSnap: true, cursorX: 133 });
    await nextFrame();

    expect(cursors.at(-1)).toEqual({ x: 133, label: 'ends 230' });
  });

  it('undefined from dragLabel keeps the library text', async () => {
    const { deps, cursors } = withLabel([entry('a', 100, 200)], () => undefined);
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(33, { suspendSnap: true, cursorX: 133 });
    await nextFrame();

    expect(cursors.at(-1)?.label).toBe(cursorLabelForX(133, linearScale, snapToTens));
  });

  it("'' from dragLabel paints an empty label", async () => {
    const { deps, cursors } = withLabel([entry('a', 100, 200)], () => '');
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(33, { suspendSnap: true, cursorX: 133 });
    await nextFrame();

    expect(cursors.at(-1)).toEqual({ x: 133, label: '' });
  });

  it('a label shows the committed dates of a multi-selection move', async () => {
    const a = entry('a', 100, 200);
    const b = entry('b', 300, 400);
    const seen: DragLabelContext[] = [];
    const { deps, emitted } = withLabel(
      [a, b],
      (context) => {
        seen.push(context);
        return 'x';
      },
      { selectedEntryIds: () => [a.id, b.id] },
    );
    const session = new GesturePipeline(deps).session(a.id, { kind: 'move' })!;

    session.preview(37, { suspendSnap: true, cursorX: 137 });
    await nextFrame();
    await session.commit(37);

    const move = emitted.find(([name]) => name === 'entryMove')![1] as EntryMove;
    expect([seen.at(-1)?.start, seen.at(-1)?.end]).toEqual([move.start, move.end]);
  });

  it('a label shows the committed dates of a parent bar move', async () => {
    const parent = entry('phase', 100, 400);
    const child = entry('child', 100, 200);
    const seen: DragLabelContext[] = [];
    const { deps, emitted } = withLabel(
      [parent, child],
      (context) => {
        seen.push(context);
        return 'x';
      },
      { entriesMovedBy: (grabbed) => (grabbed.id === parent.id ? [parent, child] : [grabbed]) },
    );
    const session = new GesturePipeline(deps).session(parent.id, { kind: 'move' })!;

    session.preview(37, { suspendSnap: true, cursorX: 137 });
    await nextFrame();
    await session.commit(37);

    const move = emitted.find(([name]) => name === 'entryMove')![1] as EntryMove;
    expect([seen.at(-1)?.start, seen.at(-1)?.end]).toEqual([move.start, move.end]);
  });

  it('a reorder label carries the anchor own dates', async () => {
    const seen: DragLabelContext[] = [];
    const { deps } = withLabel([entry('a', 100, 200)], (context) => {
      seen.push(context);
      return 'x';
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'reorder' })!;

    session.preview(0, { suspendSnap: true, cursorX: 150 });
    await nextFrame();

    expect(seen.at(-1)).toMatchObject({ kind: 'reorder', start: 100, end: 200 });
  });

  it('a throwing dragLabel paints the library text and reports renderer-failed once per drag', async () => {
    const { deps, cursors, reported } = withLabel([entry('a', 100, 200)], () => {
      throw new Error('boom');
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(33, { suspendSnap: true, cursorX: 133 });
    await nextFrame();
    session.preview(43, { suspendSnap: true, cursorX: 143 });
    await nextFrame();

    expect(cursors.at(-1)?.label).toBe(cursorLabelForX(143, linearScale, snapToTens));
    expect(reported.filter((report) => report.code === 'renderer-failed')).toHaveLength(1);
    expect(reported[0]).toMatchObject({ severity: 'warning', by: 'core' });
  });

  it('runs the resolver once per painted frame, not once per preview call', async () => {
    const resolver = vi.fn(() => 'x');
    const { deps } = withLabel([entry('a', 100, 200)], resolver);
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(10, { suspendSnap: true, cursorX: 110 });
    session.preview(20, { suspendSnap: true, cursorX: 120 });
    session.preview(30, { suspendSnap: true, cursorX: 130 });
    await nextFrame();

    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it('stops asking once the drag cancels', async () => {
    const resolver = vi.fn(() => 'x');
    const { deps, cursors } = withLabel([entry('a', 100, 200)], resolver);
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(10, { suspendSnap: true, cursorX: 110 });
    await nextFrame();
    session.cancel();
    await nextFrame();

    expect(resolver).toHaveBeenCalledTimes(1);
    expect(cursors.at(-1)).toBeUndefined();
  });
});

describe('GesturePipeline step snap and the snap a drag keeps', () => {
  const STEP_MS = 1000;
  /** A toy step snap: one step is one second, counted toward the pointer. */
  const secondSnap: StepSnap = {
    stepsTo: (grabbed, to) => Math.trunc((Number(to) - Number(grabbed.at)) / STEP_MS),
    shift: (date, steps) => (Number(date.at) + steps * STEP_MS) as Instant,
  };
  const DAY_MS = 24 * 60 * 60 * 1000;
  const tickPreset = (minutes: number) =>
    ({ tickUnit: 'minute', tickIncrement: minutes }) as unknown as ViewPreset;
  const startOf = (emitted: [string, unknown][]): number => (emitted[0]![1] as { start: number }).start;

  it('one keyboard nudge with a step snap is one step at any clock time', async () => {
    const { deps, emitted } = withRoster([entry('a', 1234, 5678)], { snap: () => secondSnap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    await session.nudge(1);

    expect(startOf(emitted)).toBe(1234 + STEP_MS);
  });

  it('a keyboard nudge back is one step the other way', async () => {
    const { deps, emitted } = withRoster([entry('a', 5000, 9000)], { snap: () => secondSnap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    await session.nudge(-1);

    expect(startOf(emitted)).toBe(5000 - STEP_MS);
  });

  it('Alt suspends a step snap for a drag', async () => {
    const { deps, emitted } = withRoster([entry('a', 0, 9000)], { snap: () => secondSnap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    await session.commit(2500, { suspendSnap: true });

    expect(startOf(emitted)).toBe(2500);
  });

  it('a step snap snaps a drag to whole steps', async () => {
    const { deps, emitted } = withRoster([entry('a', 0, 9000)], { snap: () => secondSnap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    await session.commit(2500);

    expect(startOf(emitted)).toBe(2000);
  });

  it('a non-integer stepsTo answer raises one error report for the whole drag', async () => {
    const faulty: StepSnap = { ...secondSnap, stepsTo: () => 0.5 };
    const { deps, emitted, reported } = withRoster([entry('a', 0, 9000)], { snap: () => faulty });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    session.preview(1000);
    session.preview(2000);
    await session.commit(3000);

    expect(reported.map((report) => report.code)).toEqual(['step-snap-failed']);
    expect(startOf(emitted)).toBe(0);
  });

  it('a drag keeps the snap it started with when gantt.snap changes before the drop', async () => {
    let snap: SnapSetting = { unit: 'day', increment: 1 };
    const { deps, emitted } = withRoster([entry('a', 0, DAY_MS)], { snap: () => snap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    snap = secondSnap;
    await session.commit(DAY_MS + 5000);

    expect(startOf(emitted) % DAY_MS).toBe(0);
    expect(startOf(emitted)).toBe(DAY_MS);
  });

  it("a drag that starts with a step snap keeps it when gantt.snap becomes 'none' mid-drag", async () => {
    let snap: SnapSetting = secondSnap;
    const { deps, emitted } = withRoster([entry('a', 0, 9000)], { snap: () => snap });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    snap = 'none';
    await session.commit(2500);

    expect(startOf(emitted)).toBe(2000);
  });

  it('the next drag reads the snap set during the previous drag', async () => {
    let snap: SnapSetting = 'none';
    const { deps, emitted } = withRoster([entry('a', 0, 9000)], { snap: () => snap });
    const pipeline = new GesturePipeline(deps);
    const first = pipeline.session(entryId('a'), { kind: 'move' })!;

    snap = secondSnap;
    const second = pipeline.session(entryId('a'), { kind: 'move' })!;
    await second.commit(2500);
    void first;

    expect(startOf(emitted)).toBe(2000);
  });

  it("a 'tick' snap kept by a drag resolves against the preset showing at the drop", async () => {
    let preset = tickPreset(5);
    const FIVE_MIN_MS = 300_000;
    const { deps, emitted } = withRoster([entry('a', 0, 12 * FIVE_MIN_MS)], {
      snap: () => 'tick',
      preset: () => preset,
    });
    const session = new GesturePipeline(deps).session(entryId('a'), { kind: 'move' })!;

    preset = tickPreset(10);
    await session.commit(420_000);

    expect(startOf(emitted)).toBe(2 * FIVE_MIN_MS);
  });
});
