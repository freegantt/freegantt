// layout/ — decoration provider types. A provider is a pure function of the window and the
// committed Dataset (a commit counts as a new window), registered from the DOM side (`ctx.view.registerDecoration`) and invoked from here — the same
// shape `BarProducer` already has (ADR 0002's precedent). It never touches the DOM and never
// mutates its input.
//
// These types live in layout/, not model/ (the spec's own files table names `model/decoration.ts` —
// see s5.6's "API gaps found" note): `DecorationContext.time` is a `ZonedTime` (time/) and
// `DecorationContext.rows` is `FrameRow` (layout/'s own row geometry). `model/` may import nothing
// in `src/` (plans/01 §1), so a type built on either could never live there.

import type { EntryId, Instant, RowId, TimeSpan, TimeUnit } from '../model/index.js';
import type { ZonedTime } from '../time/index.js';
import type { FrameRow } from './frame-row.js';

/** Where a decoration paints relative to the bar layer — `underBars` below, `overBars` above. */
export type DecorationLayer = 'underBars' | 'overBars';

export interface DecorationContext {
  /** The visible time span, widened by overscan and then bounded by the content's own
   *  `[0, contentWidth]` (#436). The bound is not a narrowing a provider has to work around: a
   *  decoration placed outside the content paints past the timeline's own edge and widens the
   *  pane's native `scrollWidth` past the content sizer, the harm the content bound exists to stop. So the
   *  span a provider reads is exactly the span it is allowed to paint over.
   *
   *  Not the same number as `Gantt.visibleSpan` (issue #461): that one excludes overscan on
   *  purpose, because it answers what the reader has on screen, not what a plugin may paint into.
   *  This `span` is strictly wider under the default overscan — do not read the two as
   *  interchangeable. */
  span: TimeSpan;
  /** The rows in that window, so a provider can shade a row instead of a date range. */
  rows: readonly FrameRow[];
  /** Zone-bound date math. The provider never touches `Date` or a magic constant. */
  time: ZonedTime;
  /** What one tick column stands for — `'day'` with an increment of 1 means a reader can see
   *  individual days. A provider that only makes sense at some granularity tests these two and
   *  returns nothing at the others. Still time, not pixels (I12): the answer is a calendar step, so
   *  a shared axis (D9) resolves it the same way for every Gantt bound to it. */
  tickUnit: TimeUnit;
  /** How many `tickUnit`s one tick column covers — 1 day reads as a day, 2 days does not. */
  tickIncrement: number;
}

export type DecorationProvider = (ctx: DecorationContext) => readonly DecorationInput[];

/** What a provider states — time, not pixels. `layout/decorations.ts` converts through the bound
 *  `TimeScale` (I12); a provider that computed pixels itself would break the moment the axis is
 *  shared (D9). */
export type DecorationInput =
  | { kind: 'rangeBand'; start: Instant; end: Instant; class?: string }
  | { kind: 'rowStripe'; rowId: RowId; class?: string }
  | { kind: 'rowSpan'; rowId: RowId; start: Instant; end: Instant; class?: string; text?: string }
  /** `start` and `end` belong to the provider, not to the Entry. A box between those Instants in the band
   *  where the Entry's Bar sits: its Lane, or the centred bar band in a Row with no Lanes. Return one
   *  decoration for each Entry. The runner paints one box in every Row that lists it. */
  | { kind: 'entrySpan'; entryId: EntryId; start: Instant; end: Instant; class?: string; text?: string };

/** A `DecorationInput.rangeBand`, resolved to content pixels through the bound `TimeScale`. `class`
 *  lands on the decoration node beside `.fg-range-band`, so two providers' bands are tellable apart
 *  in CSS (level 2 of the customization ladder) — the library never invents one. */
export interface RangeBand {
  kind: 'rangeBand';
  x: number;
  width: number;
  class?: string;
}

/** A `DecorationInput.rowStripe`, unchanged: a row id needs no pixel conversion, `render/dom`
 *  resolves it against the row it already painted. */
export interface RowStripe {
  kind: 'rowStripe';
  rowId: RowId;
  class?: string;
}

/** A `DecorationInput.rowSpan`, resolved to content pixels through the bound `TimeScale`. It paints
 *  inside the row `rowId` names: `x` and `width` run along the time axis, and `render/dom` supplies
 *  the row's own top and height. `class` lands beside `.fg-row-span`. `text` is a plain string the
 *  node paints at the span's end. */
export interface RowSpan {
  kind: 'rowSpan';
  rowId: RowId;
  x: number;
  width: number;
  class?: string;
  text?: string;
}

/** A `DecorationInput.entrySpan`, placed in content pixels. `x` and `width` come through the bound
 *  `TimeScale`. `top` and `height` are the band the Entry's Bar takes in row `rowId`. `class` lands
 *  beside `.fg-entry-span`. `text` is a plain string the node paints at the span's end. */
export interface EntrySpan {
  kind: 'entrySpan';
  entryId: EntryId;
  rowId: RowId;
  x: number;
  width: number;
  top: number;
  height: number;
  class?: string;
  text?: string;
}

/** Any decoration after `layout/` resolved it — what `GeometryFrame.underBars` and `.overBars` carry. */
export type ResolvedDecoration = RangeBand | RowStripe | RowSpan | EntrySpan;
