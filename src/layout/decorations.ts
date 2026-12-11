// layout/ — runs every registered decoration provider for the current window, converts their
// time-based output into content pixels through the bound `TimeScale`, and memoizes the result so a
// static provider costs one call per window change, not one per render. A commit counts as a new
// window, because a provider may read the Entries the commit changed.

import type { EntryId, Instant, RowId, TimeSpan, TimeUnit } from '../model/index.js';
import { createZonedTime } from '../time/index.js';
import type { DecorationInput, DecorationLayer, DecorationProvider } from './decoration.js';
import type { FrameRow } from './frame-row.js';
import type { EntrySpan, RangeBand, ResolvedDecoration, RowSpan, RowStripe } from './decoration.js';

/** What `PluginContext.view.registerDecoration(layer, provider)` records — the pairing
 *  `DecorationRunner.run` needs to sort each provider's output into the right paint layer. */
export interface RegisteredDecorationProvider {
  layer: DecorationLayer;
  provider: DecorationProvider;
}

export interface DecorationsByLayer {
  underBars: readonly ResolvedDecoration[];
  overBars: readonly ResolvedDecoration[];
}

/** The vertical band one Entry's Bar takes in one Row. */
export interface EntryBand {
  readonly rowId: RowId;
  readonly top: number;
  readonly height: number;
}

/** An `entrySpan` with its x axis resolved and its band still open. A Row or Lane change can move
 *  the band with the window unchanged, so the runner places it again on every call. */
interface UnplacedEntrySpan {
  entryId: EntryId;
  x: number;
  width: number;
  class?: string;
  text?: string;
}

type TimedDecoration = ResolvedDecoration | UnplacedEntrySpan;

function isUnplaced(item: TimedDecoration): item is UnplacedEntrySpan {
  return !('kind' in item);
}

export interface RunDecorationsInput {
  providers: readonly RegisteredDecorationProvider[];
  span: TimeSpan;
  rows: readonly FrameRow[];
  timeZone: string;
  /** The step one tick column stands for — `DecorationContext.tickUnit`/`tickIncrement`. */
  tickUnit: TimeUnit;
  tickIncrement: number;
  xForInstant: (at: Instant) => number;
  /** The committed Dataset revision. A provider may read Entries, so a commit is a new window. */
  datasetRevision: number;
  /** The bands this Entry's Bar takes in the frame's rows, one per row that lists the Entry.
   *  Empty when no row in the frame holds it. */
  entryBandsOf: (id: EntryId) => readonly EntryBand[];
}

const EMPTY: DecorationsByLayer = Object.freeze({ underBars: [], overBars: [] });

// Narrows on the discriminant field itself ('rowId' in input), not a `.kind` literal comparison —
// `freegantt/no-kind-literal` bans the latter in layout/ (CLAUDE.md, plans/01 §2.5): kind-dependent
// behaviour goes through a seam, and this converter is that seam for a `DecorationInput`.
function toPixels(input: DecorationInput, xForInstant: (at: Instant) => number): TimedDecoration {
  if ('entryId' in input) {
    const x = xForInstant(input.start);
    const unplaced: UnplacedEntrySpan = {
      entryId: input.entryId,
      x,
      width: Math.max(0, xForInstant(input.end) - x),
    };
    if (input.class !== undefined) unplaced.class = input.class;
    if (input.text !== undefined) unplaced.text = input.text;
    return unplaced;
  }
  if ('rowId' in input && 'start' in input) {
    const x = xForInstant(input.start);
    const span: RowSpan = {
      kind: 'rowSpan',
      rowId: input.rowId,
      x,
      width: Math.max(0, xForInstant(input.end) - x),
    };
    if (input.class !== undefined) span.class = input.class;
    if (input.text !== undefined) span.text = input.text;
    return span;
  }
  if ('rowId' in input) {
    const stripe: RowStripe = { kind: 'rowStripe', rowId: input.rowId };
    if (input.class !== undefined) stripe.class = input.class;
    return stripe;
  }
  const x = xForInstant(input.start);
  const width = Math.max(0, xForInstant(input.end) - x);
  const band: RangeBand = { kind: 'rangeBand', x, width };
  if (input.class !== undefined) band.class = input.class;
  return band;
}

function placeInBand(unplaced: UnplacedEntrySpan, band: EntryBand): EntrySpan {
  const span: EntrySpan = {
    kind: 'entrySpan',
    entryId: unplaced.entryId,
    rowId: band.rowId,
    x: unplaced.x,
    width: unplaced.width,
    top: band.top,
    height: band.height,
  };
  if (unplaced.class !== undefined) span.class = unplaced.class;
  if (unplaced.text !== undefined) span.text = unplaced.text;
  return span;
}

// An Entry can change Row or Lane with the window unchanged, so the band is read on every call.
function placeEntrySpans(
  items: readonly TimedDecoration[],
  entryBandsOf: (id: EntryId) => readonly EntryBand[],
): ResolvedDecoration[] {
  return items.flatMap<ResolvedDecoration>((item) =>
    isUnplaced(item) ? entryBandsOf(item.entryId).map((band) => placeInBand(item, band)) : [item],
  );
}

function memoKey(input: RunDecorationsInput, providerIds: ReadonlyMap<DecorationProvider, number>): string {
  const rowIds = input.rows.map((row) => row.id).join(',');
  const providers = input.providers
    .map(({ layer, provider }) => `${layer}:${providerIds.get(provider)}`)
    .join(',');
  // Two calls into the bound `TimeScale` stand in for its revision: a container resize under
  // `range: 'fitDataset'` keeps `span.start`/`span.end` unchanged but moves every pixel, so the key
  // must sample the scale itself, not just the dates it maps.
  const scaleSample = `${input.xForInstant(input.span.start)}|${input.xForInstant(input.span.end)}`;
  // The tick step is part of the window a provider reads: one that only paints at day granularity
  // must run again when the preset changes, and switching `dayAndWeek` → `weekAndMonth` can leave
  // span, rows and scale sample all unchanged.
  const tick = `${input.tickUnit}/${input.tickIncrement}`;
  return `${input.datasetRevision}|${input.timeZone}|${input.span.start}|${input.span.end}|${scaleSample}|${tick}|${providers}|${rowIds}`;
}

/** One instance per Gantt (I2), held alongside its `FrameLayout` — never shared. `run()` recomputes
 *  only when the window (span, visible rows, provider list, Dataset revision) actually changed since the last call;
 *  otherwise it returns the previous frame's result. That is the same object only when the timed result
 *  holds no `entrySpan`; with one, the band is placed again, because a Row or Lane change moves it. */
export class DecorationRunner {
  #lastKey: string | undefined;
  #lastProviders: readonly RegisteredDecorationProvider[] | undefined;
  #lastResult: DecorationsByLayer = EMPTY;
  #timed: { underBars: TimedDecoration[]; overBars: TimedDecoration[] } | undefined;
  #nextProviderId = 0;
  #providerIds = new WeakMap<DecorationProvider, number>();

  /** A stable id per provider function, not its array position — two same-length provider lists
   *  with different providers (or the same providers reordered) must not collide on one memo key. */
  #idOf(provider: DecorationProvider): number {
    let id = this.#providerIds.get(provider);
    if (id === undefined) {
      id = this.#nextProviderId++;
      this.#providerIds.set(provider, id);
    }
    return id;
  }

  run(input: RunDecorationsInput): DecorationsByLayer {
    if (input.providers.length === 0) {
      this.#lastKey = undefined;
      this.#lastProviders = undefined;
      this.#lastResult = EMPTY;
      this.#timed = undefined;
      return EMPTY;
    }

    const providerIds = new Map(input.providers.map(({ provider }) => [provider, this.#idOf(provider)]));
    const key = memoKey(input, providerIds);
    // A new list object means the registrations changed or a plugin asked for a refresh. Its
    // providers may read state the key cannot see, so they answer again.
    if (key === this.#lastKey && input.providers === this.#lastProviders) return this.#again(input);

    const time = createZonedTime(input.timeZone);
    const ctx = {
      span: input.span,
      rows: input.rows,
      time,
      tickUnit: input.tickUnit,
      tickIncrement: input.tickIncrement,
    };
    const underBars: TimedDecoration[] = [];
    const overBars: TimedDecoration[] = [];
    for (const { layer, provider } of input.providers) {
      const target = layer === 'underBars' ? underBars : overBars;
      for (const item of provider(ctx)) target.push(toPixels(item, input.xForInstant));
    }

    this.#lastKey = key;
    this.#lastProviders = input.providers;
    const timed = { underBars, overBars };
    this.#timed = [...underBars, ...overBars].some(isUnplaced) ? timed : undefined;
    this.#lastResult = this.#placed(timed, input);
    return this.#lastResult;
  }

  /** A memo hit keeps the same result object unless an `entrySpan` needs a fresh band. */
  #again(input: RunDecorationsInput): DecorationsByLayer {
    if (this.#timed === undefined) return this.#lastResult;
    this.#lastResult = this.#placed(this.#timed, input);
    return this.#lastResult;
  }

  #placed(
    timed: { underBars: TimedDecoration[]; overBars: TimedDecoration[] },
    input: RunDecorationsInput,
  ): DecorationsByLayer {
    return {
      underBars: placeEntrySpans(timed.underBars, input.entryBandsOf),
      overBars: placeEntrySpans(timed.overBars, input.entryBandsOf),
    };
  }
}
