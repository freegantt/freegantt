import { describe, expect, it, vi } from 'vitest';
import { computeFrame, placeFrame, resolveLayoutRows, barSpan, DEFAULT_MIN_BAR_WIDTH_PX } from './frame.js';
import { mergeBarLabels } from './renderer.js';
import { FrameMemory } from './frame-memory.js';
import { PrefixSumHeightIndex } from './row-height-index.js';
import { createVariantRegistry } from './bars/variants.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';
import { seededEntryInputs } from '../../fixtures/seeded-dataset.js';
import {
  addMs,
  createTimeScale,
  dayAndWeekPreset,
  dayPreset,
  hourPreset,
  instant,
  weekAndMonthPreset,
  weekPreset,
  yearPreset,
} from '../time/index.js';
import type { ViewPresetHeader } from '../time/index.js';
import type { DecorationContext, DecorationInput } from './decoration.js';
import { entryId } from '../model/index.js';
import type { Entry, Instant, TimeSpan } from '../model/index.js';
import { entryDouble, entryDoubleLike, entryDoubles, entryValuesOf } from './entry-double.js';
import { entryBar, wholeEntryBar } from './bars/bar.js';
import type { FixedBarBox, Bar } from './bars/bar.js';
import { Viewport } from './viewport/viewport.js';
import { TimeScaleModel } from './viewport/time-scale-model.js';

/** Every fixture entry this file reads is authored with both dates — this asserts what the
 *  fixture already guarantees, the same load-bearing-cast idiom `src/` itself uses (ADR 0012). */
function spanOf(entry: Entry): TimeSpan {
  return { start: entry.start as Instant, end: entry.end as Instant };
}

/** A full `Bar` for `barSpan`, built the same way `computeFrame` builds one (`wholeEntryBar`) —
 *  `barSpan` takes the whole `Bar`, box included (#295), so a test hands it a real one instead of
 *  a literal missing `box`. Pass `box` to build the fixed-box case `diamond()` ships. */
function barOf(entry: Entry, box?: FixedBarBox): Bar {
  const bar = wholeEntryBar(entry, 'bar');
  return box === undefined ? bar : { ...bar, box };
}

const scale = createTimeScale({ timeZone: 'UTC', range: spanOf(sampleEntries[0]!), pxPerMs: 1 / 1000 });
// #436: barSpan now trims an 'exact' box to its own intersection with `[0, contentWidth)`
// regardless of the viewport's own horizontal culling — `scale`'s range above is only entry[0]'s own
// span, on purpose, for the tests that read one bar's own position. A test asserting "one bar per
// entry" for the whole fixture needs a scale wide enough to actually contain every entry, or the
// same trim would (correctly) drop the ones the narrower `scale` never covered.
const wideScale = createTimeScale({
  timeZone: 'UTC',
  range: {
    start: sampleEntries.reduce<Instant>(
      (min, e) => ((e.start as Instant) < min ? (e.start as Instant) : min),
      sampleEntries[0]!.start as Instant,
    ),
    end: sampleEntries.reduce<Instant>(
      (max, e) => ((e.end as Instant) > max ? (e.end as Instant) : max),
      sampleEntries[0]!.end as Instant,
    ),
  },
  pxPerMs: 1 / 1000,
});
const preset = dayPreset;
const visible = { x: 0, y: 0, width: 0, height: 0 };
const TIGHT = { verticalRows: 0, horizontalPx: 0 };
const variantRegistry = createVariantRegistry({ fieldFor: () => undefined });

describe('computeFrame', () => {
  it('emits one row and one bar per entry, positioned by time (S0 scope)', () => {
    const frame = computeFrame({
      entries: sampleEntries,
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.rows).toHaveLength(sampleEntries.length);
    expect(frame.bars).toHaveLength(sampleEntries.length);
    expect(frame.rows[0]?.top).toBe(0);
    expect(frame.rows[1]?.top).toBe(32);
  });

  it('draws an arrowhead at the arrival end of a connector unless the input says none', () => {
    const base = {
      entries: sampleEntries,
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    };

    expect(computeFrame(base).connectorArrow).toBe('end');
    expect(computeFrame({ ...base, connectorArrow: 'none' }).connectorArrow).toBe('none');
  });

  it('carries every Entry a custom row owns, not only the first (#185)', () => {
    const owned = sampleEntries.slice(0, 3);
    const frame = computeFrame({
      entries: owned,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      rows: {
        source: 'custom',
        resolve: () => [{ id: 'packed', entryIds: owned.map((entry) => String(entry.id)) }],
      },
    });

    expect(frame.rows).toHaveLength(1);
    expect(frame.rows[0]?.entryIds).toEqual(owned.map((entry) => entry.id));
  });

  it('a header row owns no Entry, so it is never selectable (D-S4-23, #185)', () => {
    const frame = computeFrame({
      entries: sampleEntries.slice(0, 4),
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      rows: { source: 'group', groupBy: () => 'all' },
    });

    const header = frame.rows.find((row) => row.kind === 'header');
    expect(header?.entryIds).toEqual([]);
  });

  it('carries the total dataset row count, not the windowed one (D-S1.10-5/7)', () => {
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 0, width: 0, height: 64 }, // windows to two rows
      overscan: { verticalRows: 0, horizontalPx: 0 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.rows.length).toBeLessThan(sampleEntries.length);
    expect(frame.rowCount).toBe(sampleEntries.length);
  });

  it("composes FrameBar.a11yLabel from the entry's name and formatted span (D-S1.10-5)", () => {
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      // No producer sets `Bar.label`; this stands in for `view/`'s default `barLabels` (#421 C5).
      barLabelFor: (entry) => entry.name,
    });
    const entry = sampleEntries[1]!; // Stakeholder interviews
    const bar = frame.bars.find((b) => b.entryId === entry.id);
    expect(bar?.a11yLabel).toBe('Stakeholder interviews, Sep 1, 2026 – Sep 3, 2026');
  });

  it('announces a one-day bar with its date once', () => {
    const oneDayEntry: Entry = entryDouble({
      id: entryId('one-day'),
      name: 'Kickoff',
      start: instant('2026-09-02T00:00:00Z'),
      end: instant('2026-09-03T00:00:00Z'),
    });
    const frame = computeFrame({
      entries: [oneDayEntry],
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: (entry) => entry.name,
    });
    const bar = frame.bars.find((b) => b.entryId === oneDayEntry.id);
    expect(bar?.a11yLabel).toBe('Kickoff, Sep 2, 2026');
  });

  it('produces deterministic Bar.id across repeated passes (I8)', () => {
    const first = computeFrame({
      entries: sampleEntries,
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const second = computeFrame({
      entries: sampleEntries,
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 1,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(first.bars.map((b) => b.id)).toEqual(second.bars.map((b) => b.id));
    expect(new Set(first.bars.map((b) => b.id)).size).toBe(sampleEntries.length);
  });

  it('labels bars with the entry name, not its id (#26)', () => {
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: (entry) => entry.name,
    });
    expect(frame.bars[0]?.label).toBe(sampleEntries[0]?.name);
    expect(frame.rows[0]?.gridCells).toEqual([]);
    expect(frame.columns).toEqual([]);
  });

  it('lays out a bar with no label the same as a labelled one (#421 C5)', () => {
    // `barLabelFor: () => ''` is `view/`'s own answer once a merged policy names `'none'` or the
    // Entry has no name — layout never treats an empty label as a special case, so geometry alone
    // proves it: same x/y/width/height as the labelled frame just built above, label empty.
    const named = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: (entry) => entry.name,
    });
    const unlabelled = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: () => '',
    });
    expect(unlabelled.bars[0]?.label).toBe('');
    expect(unlabelled.bars.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height }))).toEqual(
      named.bars.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
    );
    // No leading ", " when the label is empty (`barA11yLabel`, #421 C5) — dates announce alone.
    expect(unlabelled.bars[0]?.a11yLabel.startsWith(',')).toBe(false);
    expect(unlabelled.bars[0]?.a11yLabel).not.toContain('undefined');
  });

  it('labels bars the same way across zoom levels — day, week, year (#421 C5)', () => {
    for (const preset of [dayPreset, weekPreset, yearPreset]) {
      const frame = computeFrame({
        entries: sampleEntries,
        scale,
        preset,
        visible,
        rowHeight: 32,
        revision: 0,
        datasetRevision: 0,
        variants: variantRegistry,
        barLabelFor: (entry) => entry.name,
      });
      expect(frame.bars[0]?.label).toBe(sampleEntries[0]?.name);
      expect(frame.bars[0]?.a11yLabel).not.toContain('undefined');
    }
  });

  it('fills each cell from the Field formatValue bound on the column (S4.3 §3)', () => {
    const nameField = {
      formatValue: (value: unknown) => `name:${String(value)}`,
    };
    const idField = {
      formatValue: (value: unknown) => `id:${String(value)}`,
    };
    const frame = computeFrame({
      entries: sampleEntries.slice(0, 1),
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      columns: [
        {
          field: 'name',
          header: 'Name',
          align: 'start',
          format: (entry) => nameField.formatValue(entry.name),
        },
        {
          field: 'id',
          header: 'Id',
          align: 'start',
          format: (entry) => idField.formatValue(entry.id),
        },
      ],
    });
    expect(frame.rows[0]?.gridCells).toEqual([
      nameField.formatValue(sampleEntries[0]!.name),
      idField.formatValue(sampleEntries[0]!.id),
    ]);
  });

  it('fills cells from LayoutInput.columns in column order (D-S4-13)', () => {
    const frame = computeFrame({
      entries: sampleEntries.slice(0, 1),
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      columns: [
        { field: 'name', header: 'Name', align: 'start', format: (entry) => entry.name },
        { field: 'id', header: 'Id', align: 'start', format: (entry) => entry.id },
      ],
    });
    expect(frame.rows[0]?.gridCells).toEqual([sampleEntries[0]?.name, sampleEntries[0]?.id]);
    expect(frame.columns.map((c) => c.field)).toEqual(['name', 'id']);
  });

  it('culls rows outside the vertical window (#20), with overscan disabled', () => {
    const windowed = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 32, width: 0, height: 32 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(windowed.rows.map((r) => r.index)).toEqual([1]);
    // contentHeight still covers every row, from the height index — not just the windowed ones.
    expect(windowed.contentHeight).toBe(sampleEntries.length * 32);
  });

  it('expands the vertical window by verticalRows on both edges, in index space (default overscan)', () => {
    // Window covers row index 2 only (y=64, height=32); default verticalRows=2 buffers 2 rows each
    // side through the index, not through a fixed pixel amount.
    const windowed = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 64, width: 0, height: 32 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(windowed.rows.map((r) => r.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it('honours verticalRows through the index, not through pixels, when row heights vary', () => {
    const rowHeights = [100, 10, 10, 10, 10, 10];
    const entries = sampleEntries.slice(0, rowHeights.length);
    const input = {
      entries,
      scale,
      preset,
      visible: { x: 0, y: 110, width: 0, height: 10 },
      overscan: { verticalRows: 1, horizontalPx: 0 },
      rowHeight: 10,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    };
    const plan = resolveLayoutRows(input);
    const memory = new FrameMemory();
    memory.sync({
      plan,
      rowHeight: 10,
      entries,
      registry: variantRegistry,
      datasetRevision: 0,
      heightAt: (i) => rowHeights[i]!,
    });
    const windowed = placeFrame(input, plan, memory);
    expect(windowed.rows.map((r) => r.index)).toEqual([1, 2, 3]);
  });

  it('a zero height disables vertical culling entirely, even with a non-zero y', () => {
    const windowed = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 500, width: 0, height: 0 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(windowed.rows).toHaveLength(sampleEntries.length);
  });

  it('contentHeight/contentWidth stay the full extent regardless of the window', () => {
    const full = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const windowed = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 32, width: 10, height: 32 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(windowed.contentHeight).toBe(full.contentHeight);
    expect(windowed.contentWidth).toBe(full.contentWidth);
    expect(windowed.contentWidth).toBe(scale.contentWidth);
  });

  it('emits header ticks through the render seam, not around it (#19)', () => {
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.header.bands).toHaveLength(1);
    expect(frame.header.bands[0]?.ticks.length).toBeGreaterThan(0);
    expect(frame.header.bands[0]?.ticks[0]).toHaveProperty('x');
    expect(frame.header.bands[0]?.ticks[0]).toHaveProperty('width');
    expect(frame.header.bands[0]?.ticks[0]).toHaveProperty('label');
  });

  it('emits one band per preset.headers entry, coarsest first', () => {
    const twoHeaderPreset = {
      ...preset,
      headers: [
        { unit: 'week' as const, increment: 1, format: () => 'w' },
        { unit: 'day' as const, increment: 1, format: () => 'd' },
      ],
    };
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset: twoHeaderPreset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.header.bands).toHaveLength(2);
    expect(frame.header.bands[0]?.unit).toBe('week');
    expect(frame.header.bands[1]?.unit).toBe('day');
    expect(frame.header.bands[0]?.ticks.length).toBeGreaterThan(0);
    expect(frame.header.bands[1]?.ticks.length).toBeGreaterThan(0);
  });

  it('windows through the live height index (#47)', () => {
    const spy = vi.spyOn(PrefixSumHeightIndex.prototype, 'indexAtY');

    const windowed = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 32, width: 0, height: 32 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });

    expect(windowed.rows.map((r) => r.index)).toEqual([1]);
    expect(spy).toHaveBeenCalledWith(32);
    spy.mockRestore();
  });

  it('matches the golden snapshot for the fixture dataset', () => {
    // `wideScale`, not `scale` (#436 branch review Focus 4): `scale`'s own range is only
    // `sampleEntries[0]`'s span, so `entry-3` would be clipped and the golden record would pin a
    // clipped width instead of the fixture's real one — a reader could mistake a 4-day entry for a
    // 2-day one. `wideScale` spans every fixture entry, so this records the fixture's real paint.
    const frame = computeFrame({
      entries: sampleEntries.slice(0, 3),
      scale: wideScale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: (entry) => entry.name,
    });
    expect(frame.bars).toMatchSnapshot();
  });

  it('matches the golden snapshot for a segmented row — the child draws no row of its own (#421 F4, plans/segment-is-a-bar/README.md)', () => {
    const [parent, child] = entryDoubles([
      entryValuesOf(sampleEntries[0]!),
      entryValuesOf(sampleEntries[1]!, { parentId: String(sampleEntries[0]!.id) }),
    ]) as readonly [Entry, Entry];
    const frame = computeFrame({
      entries: [parent, child],
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      barLabelFor: (entry) => entry.name,
      rows: { source: 'entries', childrenAsSegments: true },
    });
    // One row for both — the segment child's id rides `entryIds[1]`, not a row of its own.
    expect(frame.rows).toHaveLength(1);
    expect(frame.rows[0]?.entryIds).toEqual([parent.id, child.id]);
    expect(
      frame.rows.map((row) => ({ id: row.id, depth: row.depth, entryIds: row.entryIds })),
    ).toMatchSnapshot();
    expect(frame.bars).toMatchSnapshot();
  });

  it('I8 under scroll: the id set for the overlapping region is identical before and after a window move', () => {
    const before = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 0, width: 0, height: 64 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const after = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible: { x: 0, y: 32, width: 0, height: 64 },
      overscan: TIGHT,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    // The overlap of [0, 64) and [32, 96) is [32, 64) — row index 1 only.
    const idsInOverlap = (frame: ReturnType<typeof computeFrame>): string[] =>
      frame.rows
        .filter((row) => row.top >= 32 && row.top < 64)
        .map((row) => frame.bars.find((bar) => bar.rowId === row.id)!.id);
    expect(idsInOverlap(before)).toEqual(idsInOverlap(after));
    expect(idsInOverlap(before)).toHaveLength(1);
  });

  it('I8: bar ids stay stable across a row-source switch', () => {
    const [parent, child] = entryDoubles([
      entryValuesOf(sampleEntries[0]!),
      entryValuesOf(sampleEntries[1]!, { parentId: String(sampleEntries[0]!.id) }),
    ]) as readonly [Entry, Entry];
    const entries = [parent, child, ...sampleEntries.slice(2, 5)];
    const base = {
      entries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    };
    const tree = computeFrame({ ...base, rows: { source: 'entries', tree: true } });
    const grouped = computeFrame({
      ...base,
      revision: 1,
      datasetRevision: 0,
      rows: { source: 'group', groupBy: () => 'all' },
    });
    const idsFor = (frame: ReturnType<typeof computeFrame>, id: typeof child.id) =>
      frame.bars.filter((bar) => String(bar.entryId) === String(id)).map((bar) => bar.id);
    expect(idsFor(tree, child.id)).toEqual(idsFor(grouped, child.id));
    expect(idsFor(tree, child.id)).toEqual([`${child.id}:0`]);
    expect(new Set(tree.bars.map((bar) => bar.id)).size).toBe(tree.bars.length);
    expect(new Set(grouped.bars.map((bar) => bar.id)).size).toBe(grouped.bars.length);
  });

  it("names a bar with several parts as 'part N of M' — only a plugin variant draws several now (#421, ADR 0026)", () => {
    const entry = entryDoubleLike(sampleEntries[0]!, {});
    const own = createVariantRegistry({ fieldFor: () => undefined });
    own.addPluginVariant({
      name: 'phased',
      when: () => true,
      bars: (e, variant) => [
        entryBar(e, 0, sampleEntries[0]!.start!, sampleEntries[1]!.end!, variant),
        entryBar(e, 1, sampleEntries[1]!.end!, sampleEntries[2]!.end!, variant),
      ],
    });
    const frame = computeFrame({
      entries: [entry],
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: own,
      barLabelFor: (e) => e.name,
    });
    expect(frame.bars).toHaveLength(2);
    expect(frame.bars[0]?.a11yLabel).toMatch(/, part 1 of 2, /);
    expect(frame.bars[1]?.a11yLabel).toMatch(/, part 2 of 2, /);
  });

  it('a variant naming only policy never drops the Gantt field, through a real registry and a real merge (#421 C5)', () => {
    const entry = entryDouble({
      id: 'crew-day',
      start: sampleEntries[0]!.start!,
      end: sampleEntries[0]!.end!,
      props: { hours: 6 },
    });
    const own = createVariantRegistry({ fieldFor: () => undefined });
    own.addConsumerVariant({ name: 'outside-only', when: () => true, barLabels: { policy: 'outside' } });

    // `view/bar-labels.ts` runs this same call — `registry.resolveFor(entry).barLabels` merged over
    // the Gantt's own `barLabels` — before it ever reaches `formatValue`; asserting it here proves
    // the merge a real variant produces, not a literal `BarLabels` object.
    const merged = mergeBarLabels({ field: 'hours' }, own.resolveFor(entry).barLabels);
    expect(merged).toEqual({ field: 'hours', policy: 'outside', wrap: false, overflowX: 'expand' });

    const frame = computeFrame({
      entries: [entry],
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: own,
      barLabelFor: (e) => String(e.read(merged.field)),
    });
    expect(frame.bars[0]?.label).toBe('6');
  });

  // Retired (ADR 0026, #421): 'carries the segmentId its Bar had, for a Segment bar, and none for a
  // whole-Entry bar' pinned `FrameBar.segmentId`, which no longer exists — a Bar's own id
  // (`${entryId}:${partIndex}`, `partIndexOfBar`) already answers which part it draws, so there is
  // no second id left to carry alongside it.
});

describe('computeFrame — horizontal culling', () => {
  // A trivial scale (range starts at instant 0, 1px/ms) so entry start/end can double as x pixels.
  const smallScale = createTimeScale({
    timeZone: 'UTC',
    range: { start: instant(0), end: instant(1000) },
    pxPerMs: 1,
  });

  function entryAt(id: string, x: number, width: number): Entry {
    return entryDouble({ id, start: x, end: x + width });
  }

  const entries: Entry[] = [
    entryAt('outside-left', 0, 100), // [0, 100) — fully left of the window, even buffered
    entryAt('touches-left', 150, 50), // [150, 200) — touches the tight window's left edge
    entryAt('inside', 250, 10), // [250, 260) — fully inside
    entryAt('touches-right', 300, 50), // [300, 350) — touches the tight window's right edge
    entryAt('outside-right', 310, 90), // [310, 400) — right of the tight window, inside the buffered one
  ];

  it('emits only bars intersecting the window, plus horizontalPx, and every row regardless (D-B)', () => {
    const frame = computeFrame({
      entries,
      scale: smallScale,
      preset,
      visible: { x: 200, y: 0, width: 100, height: 0 }, // height 0: rows are never horizontally culled
      overscan: { verticalRows: 0, horizontalPx: 0 },
      rowHeight: 10,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.rows).toHaveLength(entries.length);
    expect(frame.bars.map((b) => b.entryId)).toEqual([
      entryId('touches-left'),
      entryId('inside'),
      entryId('touches-right'),
    ]);
  });

  it('the horizontalPx buffer widens which bars intersect', () => {
    const frame = computeFrame({
      entries,
      scale: smallScale,
      preset,
      visible: { x: 200, y: 0, width: 100, height: 0 },
      overscan: { verticalRows: 0, horizontalPx: 110 },
      rowHeight: 10,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.bars).toHaveLength(entries.length);
  });

  it('a zero width disables horizontal culling entirely', () => {
    const frame = computeFrame({
      entries,
      scale: smallScale,
      preset,
      visible: { x: 200, y: 0, width: 0, height: 0 },
      overscan: { verticalRows: 0, horizontalPx: 0 },
      rowHeight: 10,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.bars).toHaveLength(entries.length);
  });
});

describe('computeFrame — Date lines (S1.13)', () => {
  it('carries a DateLine decoration with className when dateLines supplies one', () => {
    const placeAt = instant('2026-09-02T00:00:00Z'); // inside sampleEntries[0]'s range
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      todayLine: false,
      dateLines: [{ placeAt, label: 'Ship', className: 'fg-deadline-line' }],
    });
    expect(frame.decorations).toEqual([
      { kind: 'dateLine', x: scale.xForInstant(placeAt), label: 'Ship', className: 'fg-deadline-line' },
    ]);
  });

  it('emits nothing for a pinned todayLine Instant outside scale.range, same as the boolean form', () => {
    const outside = instant('2020-01-01T00:00:00Z'); // well before sampleEntries[0]'s range
    const frame = computeFrame({
      entries: sampleEntries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      todayLine: outside,
    });
    expect(frame.decorations).toEqual([]);
  });
});

describe('computeFrame — timeline grid lines (J2)', () => {
  // 2026-08-24 is a Monday; the window runs three ISO weeks to 2026-09-14 (also a Monday), so it
  // carries three week starts to check `major` against.
  const gridScale = createTimeScale({
    timeZone: 'UTC',
    range: { start: instant('2026-08-24T00:00:00Z'), end: instant('2026-09-14T00:00:00Z') },
    pxPerMs: 1 / (60 * 60 * 1000),
  });
  const gridEntries: readonly Entry[] = [
    entryDoubleLike(sampleEntries[0]!, {
      id: 'grid-1',
      start: instant('2026-08-24T00:00:00Z'),
      end: instant('2026-08-25T00:00:00Z'),
    }),
  ];
  const dayAndWeekHeaders = {
    ...preset,
    headers: [
      { unit: 'week' as const, increment: 1, format: () => 'w' },
      { unit: 'day' as const, increment: 1, format: () => 'd' },
    ],
  };

  const inputWith = (extra: Partial<Parameters<typeof computeFrame>[0]>) => ({
    entries: gridEntries,
    scale: gridScale,
    preset: dayAndWeekHeaders,
    visible,
    rowHeight: 32,
    revision: 0,
    datasetRevision: 0,
    variants: variantRegistry,
    ...extra,
  });

  it("draws one line per week start for tickLines { unit: 'week' }", () => {
    const frame = computeFrame(inputWith({ tickLines: { unit: 'week' } }));
    const weekStartXs = frame.header.bands[0]!.ticks.map((tick) => tick.x);
    expect(frame.tickLines.map((line) => line.x)).toEqual(weekStartXs);
  });

  it("draws no body line for tickLines 'none'", () => {
    expect(computeFrame(inputWith({ tickLines: 'none' })).tickLines).toEqual([]);
  });

  it('gives a row its Lanes and the height that holds them, and a row with none no lanes', () => {
    const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
    const none = computeFrame(inputWith({}));
    expect(none.rows.every((row) => row.lanes === undefined)).toBe(true);
    const frame = computeFrame(
      inputWith({ lanes: { rule: { laneCount: () => 2, laneOf: () => 0 }, geometry } }),
    );
    const row = frame.rows[0]!;
    expect(row.height).toBe(86);
    expect(row.lanes).toEqual([
      { top: row.top + 10, height: 30 },
      { top: row.top + 46, height: 30 },
    ]);
  });

  it('lets a rule give a header row Lanes, and hands the rule the row’s kind and depth', () => {
    const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
    const asked: string[] = [];
    const frame = computeFrame(
      inputWith({
        entries: sampleEntries.slice(0, 4),
        rows: { source: 'group', groupBy: () => 'all' },
        lanes: {
          rule: {
            laneCount: ({ kind, depth }) => {
              asked.push(`${kind}:${depth}`);
              return kind === 'header' ? 2 : 0;
            },
            laneOf: () => 0,
          },
          geometry,
        },
      }),
    );
    const header = frame.rows.find((row) => row.kind === 'header')!;
    expect(header.lanes).toHaveLength(2);
    expect(header.height).toBe(86);
    expect(asked).toContain('header:0');
    expect(frame.rows.filter((row) => row.kind !== 'header').every((row) => row.lanes === undefined)).toBe(
      true,
    );
  });

  it('puts a bar in the lane its Entry names, at that lane’s top and height', () => {
    const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
    const laneOf = (entry: { id: string }) => (entry.id === gridEntries[0]!.id ? 1 : 0);
    const frame = computeFrame(
      inputWith({ lanes: { rule: { laneCount: () => 2, laneOf: (entry) => laneOf(entry) }, geometry } }),
    );
    const row = frame.rows[0]!;
    const bar = frame.bars.find((candidate) => candidate.rowId === row.id)!;
    expect(bar.lane).toBe(1);
    expect(bar.y).toBe(row.lanes![1]!.top);
    expect(bar.height).toBe(30);
  });

  it('a Bar in a grown Lane takes the Lane’s band', () => {
    const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
    const first = computeFrame(
      inputWith({ lanes: { rule: { laneCount: () => 2, laneOf: () => 1, height: 'fitLabels' }, geometry } }),
    ).rows[0]!;
    const frame = computeFrame(
      inputWith({
        lanes: { rule: { laneCount: () => 2, laneOf: () => 1, height: 'fitLabels' }, geometry },
        laneGrowth: new Map([[first.id, [0, 14]]]),
      }),
    );
    const row = frame.rows[0]!;
    expect(row.height).toBe(100);
    expect(row.lanes).toEqual([
      { top: row.top + 10, height: 30 },
      { top: row.top + 46, height: 44 },
    ]);
    const bar = frame.bars.find((candidate) => candidate.rowId === row.id)!;
    expect(bar.y).toBe(row.top + 46);
    expect(bar.height).toBe(44);
  });

  it('puts a bar whose lane the row does not hold in the last lane, and centres a bar in a row with none', () => {
    const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
    const frame = computeFrame(
      inputWith({ lanes: { rule: { laneCount: () => 2, laneOf: () => 7 }, geometry } }),
    );
    expect(frame.bars.every((bar) => bar.lane === 1)).toBe(true);
    const plain = computeFrame(inputWith({}));
    expect(plain.bars.every((bar) => bar.lane === undefined)).toBe(true);
  });

  it('flags only the finest-band tick that holds today, and no tick when todayLine is off', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const frame = computeFrame(inputWith({ todayLine: today }));
    expect(frame.header.bands[0]!.ticks.flatMap((tick) => tick.flags)).toEqual([]);
    const flagged = frame.header.bands[1]!.ticks.filter((tick) => tick.flags.includes('today'));
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.x).toBeLessThanOrEqual(gridScale.xForInstant(today));
    const off = computeFrame(inputWith({ todayLine: false }));
    expect(off.header.bands[1]!.ticks.flatMap((tick) => tick.flags)).toEqual([]);
  });

  it('puts the consumer headerTickRenderer’s flags and content on the tick, after today', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const headerTickRenderer = vi.fn((ctx: { band: number }) =>
      ctx.band === 1 ? { flags: ['off'], content: { text: 'x' } } : undefined,
    );
    const frame = computeFrame(inputWith({ todayLine: today, headerTickRenderer }));
    const dayTicks = frame.header.bands[1]!.ticks;
    expect(dayTicks.every((tick) => tick.content?.text === 'x')).toBe(true);
    expect(dayTicks.find((tick) => tick.flags.includes('today'))!.flags).toEqual(['today', 'off']);
    expect(frame.header.bands[0]!.ticks.every((tick) => tick.content === undefined)).toBe(true);
  });

  it('drops an empty flag, a flag with whitespace and a repeated flag from a tick', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const headerTickRenderer = (ctx: { band: number }) =>
      ctx.band === 1 ? { flags: ['off', '', 'two words', ' ', 'off', 'tab\there'] } : undefined;
    const frame = computeFrame(inputWith({ todayLine: today, headerTickRenderer }));
    const dayTicks = frame.header.bands[1]!.ticks;
    expect(dayTicks.find((tick) => tick.flags.includes('today'))!.flags).toEqual(['today', 'off']);
    expect(dayTicks.find((tick) => !tick.flags.includes('today'))!.flags).toEqual(['off']);
  });

  it('asks the headerTickRenderer once per tick, however many frames repeat', () => {
    const headerTickRenderer = vi.fn(() => undefined);
    const memory = new FrameMemory();
    const input = inputWith({ headerTickRenderer });
    computeFrame(input, memory);
    const asked = headerTickRenderer.mock.calls.length;
    expect(asked).toBeGreaterThan(0);
    computeFrame({ ...input, revision: 1 }, memory);
    expect(headerTickRenderer.mock.calls.length).toBe(asked);
  });

  it('gives the renderer the axis start, so a label can show a year only when it changes', () => {
    const seen: number[] = [];
    computeFrame(
      inputWith({
        headerTickRenderer: (ctx) => {
          seen.push(ctx.rangeStart);
          return undefined;
        },
      }),
    );
    expect(new Set(seen)).toEqual(new Set([gridScale.range.start]));
  });

  it('carries a header band’s own heightPx into the frame', () => {
    const tall = {
      ...dayAndWeekHeaders,
      headers: dayAndWeekHeaders.headers.map((header, i) => (i === 1 ? { ...header, heightPx: 36 } : header)),
    };
    const frame = computeFrame(inputWith({ preset: tall }));
    expect(frame.header.bands.map((band) => band.heightPx)).toEqual([undefined, 36]);
  });

  it('paints a today highlight over the finest tick that holds today, and not by default', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const off = computeFrame(inputWith({ todayLine: today }));
    expect(
      off.underBars.some((band) => band.kind === 'rangeBand' && band.class === 'fg-today-highlight'),
    ).toBe(false);
    const on = computeFrame(inputWith({ todayLine: today, todayHighlight: { layer: 'underBars' } }));
    const highlight = on.underBars.find(
      (band) => band.kind === 'rangeBand' && band.class === 'fg-today-highlight',
    );
    const dayTicks = on.header.bands[1]!.ticks;
    const holder = dayTicks.find(
      (tick) => tick.x <= gridScale.xForInstant(today) && gridScale.xForInstant(today) < tick.x + tick.width,
    );
    expect(highlight).toMatchObject({ x: holder!.x, width: holder!.width });
  });

  it('paints the today highlight after the bands a decoration provider adds, so shading never covers it', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const shading = {
      kind: 'rangeBand' as const,
      start: instant('2026-08-22T00:00:00Z'),
      end: instant('2026-08-24T00:00:00Z'),
      class: 'fg-time-shading',
    };
    const frame = computeFrame(
      inputWith({
        todayLine: today,
        todayHighlight: { layer: 'underBars' },
        decorationProviders: [{ layer: 'underBars', provider: () => [shading] }],
      }),
    );
    expect(frame.underBars.map((band) => band.kind === 'rangeBand' && band.class)).toEqual([
      'fg-time-shading',
      'fg-today-highlight',
    ]);
  });

  it('paints the today highlight over the bars when its layer is overBars', () => {
    const today = instant('2026-08-27T10:00:00Z');
    const frame = computeFrame(inputWith({ todayLine: today, todayHighlight: { layer: 'overBars' } }));
    const isHighlight = (band: { kind: string; class?: string }): boolean =>
      band.kind === 'rangeBand' && band.class === 'fg-today-highlight';
    expect(frame.overBars.filter(isHighlight)).toHaveLength(1);
    expect(frame.underBars.filter(isHighlight)).toHaveLength(0);
  });

  it('marks the day tick a week also starts at, and nothing else, major', () => {
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: dayAndWeekHeaders,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const weekStartXs = new Set(frame.header.bands[0]!.ticks.map((tick) => tick.x));
    expect(frame.tickLines.length).toBe(frame.header.bands[1]!.ticks.length);
    for (const line of frame.tickLines) {
      expect(line.major).toBe(weekStartXs.has(line.x));
    }
    expect(frame.tickLines.some((line) => line.major)).toBe(true);
    expect(frame.tickLines.some((line) => !line.major)).toBe(true);
  });

  it('marks the week that holds the 1st major, when the month starts mid-week', () => {
    // 2026-09-01 is a Tuesday, so no week starts on it: an equality test between a week tick and a
    // month tick finds nothing here, and the grid stays flat (#265). The week of 2026-08-31 holds
    // the 1st, so that week's line carries September.
    const weekAndMonthHeaders = {
      ...preset,
      headers: [
        { unit: 'month' as const, increment: 1, format: () => 'M' },
        { unit: 'week' as const, increment: 1, format: () => 'w' },
      ],
    };
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: weekAndMonthHeaders,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const majors = frame.tickLines.filter((line) => line.major);
    expect(majors.length).toBe(1);
    expect(majors[0]!.x).toBe(gridScale.xForInstant(instant('2026-08-31T00:00:00Z')));
  });

  it('marks no line major when the range stays inside one coarser cell', () => {
    // monthAndYear over months of one calendar year: the coarser band is the year, and no year
    // starts inside this range. Zero strong lines is the honest answer at the coarsest preset.
    const monthAndYearHeaders = {
      ...preset,
      headers: [
        { unit: 'year' as const, increment: 1, format: () => 'y' },
        { unit: 'month' as const, increment: 1, format: () => 'M' },
      ],
    };
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: monthAndYearHeaders,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.tickLines.length).toBeGreaterThan(0);
    expect(frame.tickLines.every((line) => !line.major)).toBe(true);
  });

  it('emits no line outside the content, so the overscan buffer cannot widen the pane', () => {
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: dayAndWeekHeaders,
      // Parked at the right edge, where the overscan buffer reaches past the content extent.
      visible: { x: gridScale.contentWidth - 200, y: 0, width: 200, height: 400 },
      overscan: { verticalRows: 0, horizontalPx: 300 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.tickLines.length).toBeGreaterThan(0);
    for (const line of frame.tickLines) {
      expect(line.x).toBeGreaterThanOrEqual(0);
      expect(line.x).toBeLessThan(gridScale.contentWidth);
    }
  });

  it('clips a band cell straddling the content edge, so the overscan buffer cannot widen the pane (#436, D-S1.8-1)', () => {
    // Parked at the right edge, same as the tick-line case above — the finest band's own cell can
    // straddle `contentWidth` here too, and a header *cell* is a box, not a point: it must be
    // trimmed to the content edge, not dropped, or the left half of a real leading/trailing cell
    // vanishes along with the overflow.
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: dayAndWeekHeaders,
      visible: { x: gridScale.contentWidth - 200, y: 0, width: 200, height: 400 },
      overscan: { verticalRows: 0, horizontalPx: 300 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    for (const band of frame.header.bands) {
      expect(band.ticks.length).toBeGreaterThan(0);
      for (const cell of band.ticks) {
        expect(cell.x).toBeGreaterThanOrEqual(0);
        expect(cell.x + cell.width).toBeLessThanOrEqual(gridScale.contentWidth);
      }
    }
  });

  it('clips every band cell to the content even when the pane itself is wider than the content (#436, fit: "preset")', () => {
    // A `fit: 'preset'` Gantt keeps the preset's own zoom regardless of pane size (plans/01 §5), so
    // a short dataset in a wide pane makes `visible.width` exceed `contentWidth` outright — the
    // whole content is "visible" before the overscan buffer even runs. That buffer then pushes the
    // cull window far past both content edges, the severe case #436 reports (up to 100% overflow).
    const wideVisible = {
      x: 0,
      y: 0,
      width: gridScale.contentWidth * 2,
      height: 400,
    };
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: dayAndWeekHeaders,
      visible: wideVisible,
      overscan: { verticalRows: 0, horizontalPx: 128 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    for (const band of frame.header.bands) {
      expect(band.ticks.length).toBeGreaterThan(0);
      for (const cell of band.ticks) {
        expect(cell.x).toBeGreaterThanOrEqual(0);
        expect(cell.x + cell.width).toBeLessThanOrEqual(gridScale.contentWidth);
      }
    }
  });

  it('marks no line major on a single-band preset — no coarser band to align to', () => {
    const frame = computeFrame({
      entries: gridEntries,
      scale: gridScale,
      preset: { ...preset, headers: [{ unit: 'day', increment: 1, format: () => 'd' }] },
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.tickLines.length).toBeGreaterThan(0);
    expect(frame.tickLines.every((line) => !line.major)).toBe(true);
  });
});

describe('computeFrame — the tick step a decoration provider reads', () => {
  function tickStepSeenBy(headers: ViewPresetHeader[]): { unit: string; increment: number } {
    let seen: DecorationContext | undefined;
    computeFrame({
      entries: sampleEntries,
      scale,
      preset: { ...preset, headers },
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      decorationProviders: [
        {
          layer: 'underBars',
          provider: (ctx) => {
            seen = ctx;
            return [];
          },
        },
      ],
    });
    return { unit: seen!.tickUnit, increment: seen!.tickIncrement };
  }

  it('states the finest (last) header band, not the coarsest', () => {
    expect(tickStepSeenBy([...weekAndMonthPreset.headers])).toEqual({ unit: 'week', increment: 1 });
    expect(tickStepSeenBy([...dayAndWeekPreset.headers])).toEqual({ unit: 'day', increment: 1 });
  });

  it("falls back to the preset's own tick step when it carries no header band", () => {
    expect(tickStepSeenBy([])).toEqual({ unit: preset.tickUnit, increment: preset.tickIncrement });
  });
});

describe('computeFrame — sticky label clamp (finding 3, header readability follow-up)', () => {
  // range.start is instant(0) (the UTC epoch, itself an hour boundary) with pxPerMs = 1/60000 (one
  // px per minute), so every hour tick is exactly 60px wide and a tick's x is just its instant in
  // minutes-since-epoch — easy to hand-verify against the clamp math in frame.ts.
  const hourMs = 60 * 60 * 1000;
  const minuteMs = 60 * 1000;
  const hourScale = createTimeScale({
    timeZone: 'UTC',
    range: { start: instant(0), end: instant(24 * hourMs) },
    pxPerMs: 1 / minuteMs,
  });
  // visible.x = 130 puts the clamp line (labelLeftClamp = max(visible.x, 0)) at x=130. With
  // horizontalPx: 200 buffering the tick scan, the ticks at x=0,60 are pulled in by overscan but
  // sit fully left of 130 (fully behind) — the scan itself never reaches further left than x=0
  // (#436: content starts at 0, so the query span clamps there too). The tick at x=120
  // (width 60) straddles 130 — its cell spans the clamp line, so it alone gets stuck to the
  // visible edge.
  const visible = { x: 130, y: 0, width: 200, height: 0 };
  const overscan = { verticalRows: 0, horizontalPx: 200 };

  it('sticks only the straddling tick to the visible edge, leaving ticks fully behind it unclamped', () => {
    const frame = computeFrame({
      entries: [],
      scale: hourScale,
      preset: hourPreset,
      visible,
      overscan,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const ticks = frame.header.bands[0]!.ticks;

    // Fully behind the clamp line (tick.x + tick.width <= 130): true x untouched.
    const farBehind = ticks.find((t) => t.x === 0);
    const behind = ticks.find((t) => t.x === 60);
    expect(farBehind).toMatchObject({ x: 0, width: 60 });
    expect(behind).toMatchObject({ x: 60, width: 60 });

    // Straddles the clamp line (tick.x=120 < 130 < tick.x+width=180): x clamped to 130, width
    // reduced by the same 10px shift — never the original tick.x=120.
    const straddling = ticks.find((t) => t.width === 50);
    expect(straddling).toMatchObject({ x: 130, width: 50 });
    expect(ticks.some((t) => t.x === 120)).toBe(false);

    // width never goes negative even where a tick's cell is clamped away almost entirely.
    for (const tick of ticks) expect(tick.width).toBeGreaterThanOrEqual(0);
  });

  it('does not stick a straddle thinner than the Tick box floor', () => {
    const frame = computeFrame({
      entries: [],
      scale: hourScale,
      preset: hourPreset,
      visible: { x: 172, y: 0, width: 200, height: 0 },
      overscan,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const ticks = frame.header.bands[0]!.ticks;
    // Tick at 120 has remainder 8 (< shipped floor 9) — keeps true x.
    expect(ticks.find((t) => t.x === 120)).toMatchObject({ x: 120, width: 60 });
    expect(ticks.some((t) => t.x === 172)).toBe(false);
  });

  it('sticks a straddle that meets the Tick box floor', () => {
    const frame = computeFrame({
      entries: [],
      scale: hourScale,
      preset: hourPreset,
      visible: { x: 171, y: 0, width: 200, height: 0 },
      overscan,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    const ticks = frame.header.bands[0]!.ticks;
    expect(ticks.find((t) => t.width === 9)).toMatchObject({ x: 171, width: 9 });
    expect(ticks.some((t) => t.x === 120)).toBe(false);
  });

  it('takes tickBoxFloorPx from the caller instead of restating the stylesheet', () => {
    const input = {
      entries: [],
      scale: hourScale,
      preset: hourPreset,
      visible,
      overscan,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    };
    const atDefault = computeFrame(input);
    expect(atDefault.header.bands[0]!.ticks.find((t) => t.width === 50)).toMatchObject({ x: 130, width: 50 });

    const aboveRemainder = computeFrame({ ...input, tickBoxFloorPx: 51 });
    expect(aboveRemainder.header.bands[0]!.ticks.find((t) => t.x === 120)).toMatchObject({
      x: 120,
      width: 60,
    });
  });
});

describe(
  'computeFrame — 10,000 entries (supporting test for [S1-A1], not the acceptance proof itself:' +
    ' the box says "in the DOM", proven by e2e/large-dataset.spec.ts)',
  () => {
    const large: readonly Entry[] = entryDoubles(
      seededEntryInputs({ count: 10_000 }).map((input) => ({
        id: input.id,
        ...(input.name !== undefined ? { name: input.name } : {}),
        start: instant(input.start as Date),
        end: instant(input.end as Date),
      })),
    );
    const largeScale = createTimeScale({ timeZone: 'UTC', range: spanOf(large[0]!), pxPerMs: 1 / 100_000 });

    it('emits only windowed rows while contentHeight stays the full extent', () => {
      const frame = computeFrame({
        entries: large,
        scale: largeScale,
        preset,
        visible: { x: 0, y: 0, width: 800, height: 600 },
        overscan: { verticalRows: 2, horizontalPx: 128 },
        rowHeight: 32,
        revision: 0,
        datasetRevision: 0,
        variants: variantRegistry,
      });
      expect(frame.rows.length).toBeLessThan(large.length);
      expect(frame.rowCount).toBe(large.length);
      expect(frame.contentHeight).toBe(large.length * 32);
    });
  },
);

describe('computeFrame row sources (S4.6)', () => {
  it('rowCount counts resolved rows, not entries, and collapse shrinks the plan', () => {
    const [parent, child] = entryDoubles([
      entryValuesOf(sampleEntries[0]!),
      entryValuesOf(sampleEntries[1]!, { parentId: String(sampleEntries[0]!.id) }),
    ]) as readonly [Entry, Entry];
    const rest = sampleEntries.slice(2);
    const entries = [parent, child, ...rest];
    const tree = computeFrame({
      entries,
      scale,
      preset,
      visible: { x: 0, y: 0, width: 0, height: 64 },
      overscan: { verticalRows: 0, horizontalPx: 0 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      rows: { source: 'entries', tree: true },
    });
    expect(tree.rowCount).toBe(entries.length);
    expect(tree.rows.length).toBeLessThan(tree.rowCount);
    expect(tree.rows[0]?.depth).toBe(0);
    expect(tree.rows[0]?.expandable).toBe(true);

    const collapsed = computeFrame({
      entries,
      scale,
      preset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      rows: { source: 'entries', tree: true },
      collapsed: [parent.id],
    });
    expect(collapsed.rowCount).toBe(entries.length - 1);
    expect(collapsed.rows.some((r) => String(r.id) === String(child.id))).toBe(false);
  });
});

// `scale`'s own range is exactly `sampleEntries[0]`'s span, so that entry's start sits at the
// content's own left edge (x === 0). A midpoint-centring test run on it there would be testing the
// content-edge clamp (below), not the centring rule. `paddedScale` gives the same entry 50px of
// content on each side, so the plain midpoint tests read the interior, unclamped case.
const paddedScale = createTimeScale({
  timeZone: 'UTC',
  range: { start: scale.instantForX(-50), end: scale.instantForX(scale.contentWidth + 50) },
  pxPerMs: 1 / 1000,
});

describe('barSpan — a minimum painted bar width (#212 follow-up: a zero-width bar is unclickable)', () => {
  it('floors a zero-width span at minBarWidthPx and stamps span: minimum', () => {
    const zeroWidthSpan = entryDoubleLike(sampleEntries[0]!, { end: sampleEntries[0]!.start! });
    const { x, width, span } = barSpan(barOf(zeroWidthSpan), paddedScale);
    expect(width).toBe(DEFAULT_MIN_BAR_WIDTH_PX);
    expect(span).toBe('minimum');
    expect(x + width / 2).toBe(paddedScale.xForInstant(zeroWidthSpan.start as Instant));
  });

  it('honours a custom minBarWidthPx', () => {
    const zeroWidthSpan = entryDoubleLike(sampleEntries[0]!, { end: sampleEntries[0]!.start! });
    const { width } = barSpan(barOf(zeroWidthSpan), paddedScale, 40);
    expect(width).toBe(40);
  });

  it('centres a floored, non-zero-width bar on its own midpoint, not on its start', () => {
    // 5px wide at this scale: narrow enough to floor, wide enough that a start-centred box would
    // slide the bar 2.5px left of where it belongs.
    const startX = paddedScale.xForInstant(sampleEntries[0]!.start as Instant);
    const narrowSpan = entryDoubleLike(sampleEntries[0]!, { end: paddedScale.instantForX(startX + 5) });
    const { x, width, span } = barSpan(barOf(narrowSpan), paddedScale);
    expect(width).toBe(DEFAULT_MIN_BAR_WIDTH_PX);
    expect(span).toBe('minimum');
    expect(x + width / 2).toBe(startX + 2.5);
  });

  it('shifts a floored box inward instead of centring it past the content edge (#436)', () => {
    // sampleEntries[0] spans the whole of `scale`'s content, so its own start sits at x === 0 and
    // its own end at x === contentWidth — a zero-width span at either instant is a bar pinned to
    // the content's own edge, the case #436 lost.
    const atStart = entryDoubleLike(sampleEntries[0]!, { end: sampleEntries[0]!.start! });
    const startResult = barSpan(barOf(atStart), scale);
    expect(startResult.x).toBe(0);
    expect(startResult.width).toBe(DEFAULT_MIN_BAR_WIDTH_PX);

    const atEnd = entryDoubleLike(sampleEntries[0]!, { start: sampleEntries[0]!.end! });
    const endResult = barSpan(barOf(atEnd), scale);
    expect(endResult.x + endResult.width).toBe(scale.contentWidth);
    expect(endResult.width).toBe(DEFAULT_MIN_BAR_WIDTH_PX);
  });

  it('ends a bar at the range end on the range, never in the label room after it', () => {
    const roomy = createTimeScale({
      timeZone: 'UTC',
      range: spanOf(sampleEntries[0]!),
      pxPerMs: 1 / 1000,
      endRoomPx: 80,
    });
    expect(roomy.contentWidth).toBe(roomy.rangeWidth + 80);
    const atEnd = entryDoubleLike(sampleEntries[0]!, { start: sampleEntries[0]!.end! });
    const floored = barSpan(barOf(atEnd), roomy);
    expect(floored.x + floored.width).toBe(roomy.rangeWidth);
    const wide = barSpan(barOf(sampleEntries[0]!), roomy);
    expect(wide.x + wide.width).toBe(roomy.rangeWidth);
  });

  it('leaves an ordinary bar wide enough already unfloored, with span: exact', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x, width, span } = barSpan(barOf(wideSpan), scale);
    expect(width).toBe(
      scale.xForInstant(wideSpan.end as Instant) - scale.xForInstant(wideSpan.start as Instant),
    );
    expect(width).toBeGreaterThan(DEFAULT_MIN_BAR_WIDTH_PX);
    expect(x).toBe(scale.xForInstant(wideSpan.start as Instant));
    expect(span).toBe('exact');
  });
});

describe('barSpan — a fixed painted box the time scale does not size (ADR 0022)', () => {
  it('keeps its own width regardless of the entry span, and stamps span: fixed', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { width, span } = barSpan(barOf(wideSpan, { widthPx: 13, anchor: 'center' }), scale);
    expect(width).toBe(13);
    expect(span).toBe('fixed');
  });

  it('keeps its width when the scale changes zoom', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const zoomedOut = createTimeScale({
      timeZone: 'UTC',
      range: spanOf(sampleEntries[0]!),
      pxPerMs: 1 / 5000,
    });
    const atDefaultZoom = barSpan(barOf(wideSpan, { widthPx: 13, anchor: 'center' }), scale);
    const atOtherZoom = barSpan(barOf(wideSpan, { widthPx: 13, anchor: 'center' }), zoomedOut);
    expect(atDefaultZoom.width).toBe(13);
    expect(atOtherZoom.width).toBe(13);
  });

  it('centres on the span’s own midpoint for anchor: center — the same midpoint a floored bar centres on', () => {
    const zeroWidthSpan = entryDoubleLike(sampleEntries[0]!, { end: sampleEntries[0]!.start! });
    const { x, width } = barSpan(barOf(zeroWidthSpan, { widthPx: 13, anchor: 'center' }), paddedScale);
    expect(x + width / 2).toBe(paddedScale.xForInstant(zeroWidthSpan.start as Instant));
  });

  it('shifts a fixed centered box inward instead of past the content edge, the same as a floored bar (#436)', () => {
    const atStart = entryDoubleLike(sampleEntries[0]!, { end: sampleEntries[0]!.start! });
    const { x, width } = barSpan(barOf(atStart, { widthPx: 13, anchor: 'center' }), scale);
    expect(x).toBe(0);
    expect(width).toBe(13);
  });

  it('aligns its left edge to the span’s start for anchor: start', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x } = barSpan(barOf(wideSpan, { widthPx: 13, anchor: 'start' }), scale);
    expect(x).toBe(scale.xForInstant(wideSpan.start as Instant));
  });

  it('aligns its right edge to the span’s end for anchor: end', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x, width } = barSpan(barOf(wideSpan, { widthPx: 13, anchor: 'end' }), scale);
    expect(x + width).toBe(scale.xForInstant(wideSpan.end as Instant));
  });

  it('clamps a negative widthPx to 0, so a fixed box never paints a negative width (#212 follow-up, F6)', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x, width, span } = barSpan(barOf(wideSpan, { widthPx: -4, anchor: 'center' }), scale);
    expect(width).toBe(0);
    expect(span).toBe('fixed');
    // The clamped width, not the raw -4, positions the box — a collapsed box sits where a 0px box
    // would, not displaced by half the negative width it never paints (#296).
    const end = scale.xForInstant(wideSpan.end as Instant);
    const startX = scale.xForInstant(wideSpan.start as Instant);
    expect(x).toBe((startX + end) / 2);
  });

  it('clamps a negative widthPx before positioning for anchor: end, not after (#296)', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x, width } = barSpan(barOf(wideSpan, { widthPx: -4, anchor: 'end' }), scale);
    expect(width).toBe(0);
    expect(x).toBe(scale.xForInstant(wideSpan.end as Instant));
  });

  it('clamps a negative widthPx before positioning for anchor: start, not after (#296)', () => {
    const wideSpan: Entry = sampleEntries[0]!;
    const { x, width } = barSpan(barOf(wideSpan, { widthPx: -4, anchor: 'start' }), scale);
    expect(width).toBe(0);
    expect(x).toBe(scale.xForInstant(wideSpan.start as Instant));
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'clamps a non-finite widthPx (%s) to 0 rather than propagating it (#297)',
    (widthPx) => {
      const wideSpan: Entry = sampleEntries[0]!;
      const { x, width, span } = barSpan(barOf(wideSpan, { widthPx, anchor: 'center' }), scale);
      expect(width).toBe(0);
      expect(span).toBe('fixed');
      const end = scale.xForInstant(wideSpan.end as Instant);
      const startX = scale.xForInstant(wideSpan.start as Instant);
      expect(x).toBe((startX + end) / 2);
    },
  );
});

// #436 (coordinator correction): a widened or fixed box's own shift (`clampBoxToContent`) pulls its
// left edge back onto the content unconditionally — run it on an entry that never belonged on
// screen at all and it silently paints that record at a visible edge, a worse defect than the
// overflow it replaces (a misplacement is invisible; an overflow is not). `scale`'s own range is
// exactly `sampleEntries[0]`'s span, so `scale.contentWidth` is that entry's own duration in px —
// `scale.instantForX(scale.contentWidth + 1)` names an instant one px past the content's own edge,
// the shape the overscan buffer alone (never the culled visible window) pulls into `placeFrame`'s
// scan (`DEFAULT_OVERSCAN.horizontalPx`, `plans/01` §7 is not this — this is the pure layout seam).
describe('barSpan — membership decided before any floor, fixed width, or shift (#436)', () => {
  it('drops a zero-length entry parked past contentWidth, rather than shifting it onto the edge', () => {
    const pastEdge = scale.instantForX(scale.contentWidth + 1);
    const outside = entryDoubleLike(sampleEntries[0]!, { start: pastEdge, end: pastEdge });
    const { width } = barSpan(barOf(outside), scale);
    expect(width).toBe(0);
  });

  it('drops a zero-length entry parked before content start, rather than shifting it onto the edge', () => {
    const beforeStart = scale.instantForX(-1);
    const outside = entryDoubleLike(sampleEntries[0]!, { start: beforeStart, end: beforeStart });
    const { width } = barSpan(barOf(outside), scale);
    expect(width).toBe(0);
  });

  it('drops a fixed-box (diamond) entry parked past contentWidth, rather than shifting it onto the edge', () => {
    const pastEdge = scale.instantForX(scale.contentWidth + 1);
    const outside = entryDoubleLike(sampleEntries[0]!, { start: pastEdge, end: pastEdge });
    const { width } = barSpan(barOf(outside, { widthPx: 13, anchor: 'center' }), scale);
    expect(width).toBe(0);
  });

  it('drops a fixed-box (end anchor) entry whose span straddles contentWidth but whose anchor instant is past it', () => {
    // The residual case the span test alone missed: `x` sits inside the content, so the old
    // span-based `inContent` said "kept" — but this box is drawn at `end` (anchor: 'end'), and
    // `end` is 500px past `contentWidth`. `fixedBoxX` would place it there, and the shift would
    // then paint the diamond shifted onto the content's own right edge instead of dropping it.
    const straddling = entryDoubleLike(sampleEntries[0]!, {
      start: scale.instantForX(1),
      end: scale.instantForX(scale.contentWidth + 500),
    });
    const { width } = barSpan(barOf(straddling, { widthPx: 12, anchor: 'end' }), scale);
    expect(width).toBe(0);
  });

  it('drops a fixed-box (start anchor) entry whose span starts past contentWidth', () => {
    const pastStart = entryDoubleLike(sampleEntries[0]!, {
      start: scale.instantForX(scale.contentWidth + 10),
      end: scale.instantForX(scale.contentWidth + 30),
    });
    const { width } = barSpan(barOf(pastStart, { widthPx: 12, anchor: 'start' }), scale);
    expect(width).toBe(0);
  });

  it('caps a floored width at contentWidth, so a narrow pane never paints past its own edge (#436 branch review F1)', () => {
    // `clampBoxToContent` only ever moves `x` — a `minBarWidthPx` wider than `contentWidth` still
    // pinned `x` to `0` and painted the uncapped width straight past the far edge before this fix.
    const insideContent = entryDoubleLike(sampleEntries[0]!, { start: sampleEntries[0]!.start! });
    const { x, width } = barSpan(barOf(insideContent), scale, scale.contentWidth + 1000);
    expect(width).toBe(scale.contentWidth);
    expect(x + width).toBe(scale.contentWidth);
  });

  it('caps a fixed box width at contentWidth, so a narrow pane never paints past its own edge (#436 branch review F1)', () => {
    const insideContent = entryDoubleLike(sampleEntries[0]!, { start: sampleEntries[0]!.start! });
    const { x, width } = barSpan(
      barOf(insideContent, { widthPx: scale.contentWidth + 1000, anchor: 'center' }),
      scale,
    );
    expect(width).toBe(scale.contentWidth);
    expect(x + width).toBe(scale.contentWidth);
  });

  it('keeps a fixed box (start anchor) whose anchor sits just left of the origin, when its body still overlaps the content (#436 branch review F5)', () => {
    // The anchor-instant-only test (this branch's first attempt) dropped this case, even
    // though the floored-bar path for the same entry keeps and clamps it. A box-extent test alone
    // would instead have kept a zero-length entry parked past `contentWidth` — the case #436 is
    // about — so both tests run, ANDed: the entry's own span (`inContent`) and the box's own body.
    const nearLeft = entryDoubleLike(sampleEntries[0]!, {
      start: scale.instantForX(-2),
      end: scale.instantForX(11),
    });
    const { x, width, span } = barSpan(barOf(nearLeft, { widthPx: 13, anchor: 'start' }), scale);
    expect(span).toBe('fixed');
    expect(width).toBe(13);
    expect(x).toBe(0);
  });

  it('keeps a zero-length entry exactly on the last instant — one bar, right edge at contentWidth, not past it', () => {
    const atEnd = entryDoubleLike(sampleEntries[0]!, { start: sampleEntries[0]!.end! });
    const { x, width } = barSpan(barOf(atEnd), scale);
    expect(x + width).toBe(scale.contentWidth);
    expect(width).toBe(DEFAULT_MIN_BAR_WIDTH_PX);
  });

  it('trims a real-duration entry straddling contentWidth, x unchanged, right edge at contentWidth', () => {
    const straddling = entryDoubleLike(sampleEntries[0]!, {
      start: scale.instantForX(scale.contentWidth - 20),
      end: scale.instantForX(scale.contentWidth + 20),
    });
    const { x, width, span } = barSpan(barOf(straddling), scale);
    expect(x).toBe(scale.contentWidth - 20);
    expect(x + width).toBe(scale.contentWidth);
    // #436 branch review: a trim changes the geometry, so it is reported as `'clipped'`, not
    // `'exact'` — `'exact'` promises the entry's own untouched start/end.
    expect(span).toBe('clipped');
  });

  it('drops a real-duration entry entirely past contentWidth, pulled in only by overscan', () => {
    const outside = entryDoubleLike(sampleEntries[0]!, {
      start: scale.instantForX(scale.contentWidth + 10),
      end: scale.instantForX(scale.contentWidth + 30),
    });
    const { width } = barSpan(barOf(outside), scale);
    expect(width).toBe(0);
  });

  it('never paints an out-of-content bar as a FrameBar, end to end through computeFrame', () => {
    const pastEdge = scale.instantForX(scale.contentWidth + 10);
    const outside = entryDoubleLike(sampleEntries[0]!, { id: 'outside-436', start: pastEdge, end: pastEdge });
    const frame = computeFrame({
      entries: [sampleEntries[0]!, outside],
      scale,
      preset,
      // A wide-open viewport plus the shipped default overscan is exactly the shape that pulls
      // `outside` into the culled window without a `contentWidth` bound of its own (#436).
      visible: { x: 0, y: 0, width: scale.contentWidth, height: 64 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    });
    expect(frame.bars.some((bar) => bar.entryId === outside.id)).toBe(false);
  });
});

describe('Viewport.visibleSpan vs DecorationContext.span (issue #461)', () => {
  it('is strictly narrower on both edges than the same frame’s overscan-widened decoration span', () => {
    const viewport = new Viewport({
      scale: new TimeScaleModel({ range: 'fitDataset', fit: 'preset', preset: 'day' }),
    });
    const handle = viewport.bind({ entries: sampleEntries, timeZone: 'UTC' }, () => {});
    handle.setPaneSize({ width: 400, height: 100 });
    handle.setContentSize({ width: viewport.timeScale.contentWidth, height: 5000 });
    // Away from both content edges, so the default overscan buffer is never clamped away — the
    // one condition under which the two spans could coincide.
    viewport.scroll.x.panTo(viewport.scroll.x.state.max / 2);

    let seenSpan: TimeSpan | undefined;
    computeFrame({
      entries: sampleEntries,
      scale: viewport.timeScale,
      preset,
      visible: viewport.visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      decorationProviders: [
        {
          layer: 'underBars',
          provider: (ctx) => {
            seenSpan = ctx.span;
            return [];
          },
        },
      ],
    });

    expect(seenSpan).toBeDefined();
    expect(viewport.visibleSpan.start).toBeGreaterThan(seenSpan!.start);
    expect(viewport.visibleSpan.end).toBeLessThan(seenSpan!.end);
  });
});

describe('placeFrame reuses one entryById Map across frames that share entries (#414)', () => {
  it('two scroll frames over the same entries array share one Map (FrameMemory.entryById identity)', () => {
    const entries = sampleEntries.slice(0, 3);
    const memory = new FrameMemory();
    const input = {
      entries,
      scale: wideScale,
      preset,
      visible: { x: 0, y: 0, width: 800, height: 32 },
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
    };

    computeFrame(input, memory);
    const firstMap = memory.entryById;
    // A scroll changes only `visible` and `revision` — the same entries array reaches this frame,
    // so the cached Map is the one thing that must not be rebuilt (I5).
    computeFrame({ ...input, visible: { x: 0, y: 32, width: 800, height: 32 }, revision: 1 }, memory);

    expect(memory.entryById).toBe(firstMap);
  });

  it('a frame after a commit — a new entries array — paints the moved Entry, not the cached one', () => {
    const one = sampleEntries[0]!;
    const memory = new FrameMemory();
    const baseInput = {
      scale: wideScale,
      preset,
      visible: { x: 0, y: 0, width: 800, height: 32 },
      rowHeight: 32,
      datasetRevision: 0,
      variants: variantRegistry,
    };

    const first = computeFrame({ ...baseInput, entries: [one], revision: 0 }, memory);
    const firstX = first.bars.find((bar) => bar.entryId === one.id)?.x;
    expect(firstX).toBeDefined();

    const moved = entryDoubleLike(one, {
      start: addMs(one.start!, 1000),
      end: addMs(one.end!, 1000),
    });
    const second = computeFrame({ ...baseInput, entries: [moved], revision: 1, datasetRevision: 1 }, memory);
    const secondX = second.bars.find((bar) => bar.entryId === one.id)?.x;
    // wideScale's pxPerMs (1/1000) makes the 1000ms move exactly 1px — small enough not to touch
    // any other assertion in this file, large enough that a stale cached Entry would fail this one.
    expect(secondX).toBe(firstX! + 1);
  });
});

describe('computeFrame — entrySpan decorations', () => {
  const spanScale = createTimeScale({
    timeZone: 'UTC',
    range: { start: instant('2026-08-24T00:00:00Z'), end: instant('2026-09-14T00:00:00Z') },
    pxPerMs: 1 / (60 * 60 * 1000),
  });
  const geometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
  const day = (n: number): Instant => instant(`2026-08-${String(24 + n)}T00:00:00Z`);
  const entryOn = (id: string, extra: Parameters<typeof entryDoubleLike>[1] = {}): Entry =>
    entryDoubleLike(sampleEntries[0]!, { id, start: day(0), end: day(1), ...extra });
  const spanFor = (target: Entry) => ({
    layer: 'underBars' as const,
    provider: (): readonly DecorationInput[] => [
      { kind: 'entrySpan', entryId: target.id, start: day(2), end: day(4), class: 'was' },
    ],
  });
  const frameOf = (entries: readonly Entry[], extra: Partial<Parameters<typeof computeFrame>[0]> = {}) =>
    computeFrame({
      entries,
      scale: spanScale,
      preset: dayPreset,
      visible,
      rowHeight: 32,
      revision: 0,
      datasetRevision: 0,
      variants: variantRegistry,
      ...extra,
    });

  it("puts an entrySpan in the Lane its Entry's Bar sits in", () => {
    const entry = entryOn('lane-1');
    const frame = frameOf([entry], {
      lanes: { rule: { laneCount: () => 2, laneOf: () => 1 }, geometry },
      decorationProviders: [spanFor(entry)],
    });
    const row = frame.rows[0]!;
    expect(frame.underBars).toEqual([
      {
        kind: 'entrySpan',
        entryId: entry.id,
        rowId: row.id,
        x: spanScale.xForInstant(day(2)),
        width: spanScale.xForInstant(day(4)) - spanScale.xForInstant(day(2)),
        top: row.lanes![1]!.top,
        height: 30,
        class: 'was',
      },
    ]);
  });

  it('puts an entrySpan in the centred bar band in a Row with no Lanes', () => {
    const entry = entryOn('plain-1');
    const frame = frameOf([entry], { decorationProviders: [spanFor(entry)] });
    const bar = frame.bars[0]!;
    expect(frame.underBars[0]).toMatchObject({ kind: 'entrySpan', top: bar.y, height: bar.height });
  });

  it("puts a segment child's entrySpan in that child's Lane on the parent's row", () => {
    const [parent, child] = entryDoubles([
      entryValuesOf(entryOn('seg-parent')),
      entryValuesOf(entryOn('seg-child'), { parentId: 'seg-parent' }),
    ]) as readonly [Entry, Entry];
    const frame = frameOf([parent, child], {
      rows: { source: 'entries', childrenAsSegments: true },
      lanes: {
        rule: { laneCount: () => 2, laneOf: (entry) => (entry.id === child.id ? 1 : 0) },
        geometry,
      },
      decorationProviders: [spanFor(child)],
    });
    const row = frame.rows[0]!;
    expect(frame.underBars).toHaveLength(1);
    expect(frame.underBars[0]).toMatchObject({ rowId: row.id, top: row.lanes![1]!.top, height: 30 });
  });

  it('clamps an entrySpan to the last Lane, the same as its Bar', () => {
    const entry = entryOn('clamp-1');
    const frame = frameOf([entry], {
      lanes: { rule: { laneCount: () => 2, laneOf: () => 7 }, geometry },
      decorationProviders: [spanFor(entry)],
    });
    expect(frame.underBars[0]).toMatchObject({ top: frame.bars[0]!.y, height: frame.bars[0]!.height });
    expect(frame.bars[0]!.lane).toBe(1);
  });

  it('paints an entrySpan for an Entry with no dates, in the band its Bar would take', () => {
    const entry = entryDouble({ id: 'undated-1' });
    const frame = frameOf([entry], { decorationProviders: [spanFor(entry)] });
    expect(frame.bars).toHaveLength(0);
    expect(frame.underBars).toHaveLength(1);
    expect(frame.underBars[0]).toMatchObject({ top: 7, height: 18 });
  });

  it('paints nothing for an Entry a collapsed parent hides', () => {
    const [parent, child] = entryDoubles([
      entryValuesOf(entryOn('hide-parent')),
      entryValuesOf(entryOn('hide-child'), { parentId: 'hide-parent' }),
    ]) as readonly [Entry, Entry];
    const frame = frameOf([parent, child], {
      rows: { source: 'entries', tree: true },
      collapsed: [parent.id],
      decorationProviders: [spanFor(child)],
    });
    expect(frame.underBars).toEqual([]);
  });

  it('follows a grown Lane, the same as the Bar', () => {
    const entry = entryOn('grown-1');
    const lanes = { rule: { laneCount: () => 2, laneOf: () => 1, height: 'fitLabels' as const }, geometry };
    const first = frameOf([entry], { lanes }).rows[0]!;
    const frame = frameOf([entry], {
      lanes,
      laneGrowth: new Map([[first.id, [0, 14]]]),
      decorationProviders: [spanFor(entry)],
    });
    expect(frame.underBars[0]).toMatchObject({ top: frame.bars[0]!.y, height: 44 });
  });

  it('paints one box per Row that lists the Entry', () => {
    const entry = entryOn('twice-1');
    const frame = frameOf([entry], {
      rows: {
        source: 'custom',
        resolve: () => [
          { id: 'first', entryIds: [String(entry.id)] },
          { id: 'second', entryIds: [String(entry.id)] },
        ],
      },
      decorationProviders: [spanFor(entry)],
    });
    expect(frame.underBars.map((box) => (box.kind === 'entrySpan' ? box.rowId : undefined))).toEqual([
      'first',
      'second',
    ]);
  });

  it('paints nothing for an Entry id the Dataset does not hold', () => {
    const entry = entryOn('known-1');
    const ghost = entryOn('ghost-1');
    const frame = frameOf([entry], {
      rows: {
        source: 'custom',
        resolve: () => [{ id: 'mixed', entryIds: [String(entry.id), String(ghost.id)] }],
      },
      decorationProviders: [spanFor(ghost)],
    });
    expect(frame.underBars).toEqual([]);
  });
});
