// layout/ owns TimeScaleModel — the standalone, shareable viewport object a Gantt binds to
// (plans/01 §8.2, D9). It lives here rather than in time/ itself: it's the only DOM-free layer both
// permitted to import time/ (layout -> time is an allowed edge) and reachable from view/ and api/
// through allowed edges (view -> layout, api -> view) per the boundary lint (I1). Passing the same
// instance to two Gantt instances syncs their x-axis by construction — no event plumbing, no link manager.
//
// The constructor takes options, not resolved geometry (plans/02 §5). Zone, span and pixel density
// are resolved from the Gantt instances bound to the model, which is what lets one scale span a
// delivery-schedule Gantt and a workforce Gantt: neither caller has to compute a cross-dataset span
// by hand.

import {
  addMs,
  createTimeScale,
  dayPreset,
  diffMs,
  instant,
  minPxPerMsForPreset,
  pxPerMsForPreset,
  pxPerMsForUnitWidth,
  resolvePreset,
} from '../../time/index.js';
import type { PresetRef, TimeScale, TimeScaleOptions, TimeUnitWidth, ViewPreset } from '../../time/index.js';
import type { Entry, Instant, TimeSpan } from '../../model/index.js';
import { BoundValue } from './bound-value.js';

/** The density mode — what `pxPerMs` resolves to (renamed from `TimeScaleZoom`,
 *  issue #84 — "zoom" was one word for this mode, the `zoomTo` density knob, and the `zoomBy`
 *  gesture). `'pane'` (default) fits the measured pane width; `'preset'` ignores it and uses the
 *  preset's own density; a `TimeUnitWidth` states one unit's width in pixels ("a day is 14px"); an
 *  explicit `number` is pixels per millisecond, what `Viewport.zoomTo`/`zoomBy` write.
 *
 *  The `number` form is the expert one, and `TimeUnitWidth` is the shorthand an app author reaches
 *  for. Both land on the same `pxPerMs`, but only one of them can be written by hand without
 *  asserting that a day is always 24 hours (#15) — see `TimeUnitWidth`.
 *
 *  `'pane'` fills the pane down to the preset's `minTickWidthPx` floor. A range wider than that
 *  scrolls, on purpose (issue #477): to see more, choose a coarser preset — the library
 *  never picks one for you. */
export type TimeScaleFit = 'pane' | 'preset' | number | TimeUnitWidth;

/** What a caller states about how time should be displayed, to construct a TimeScaleModel
 *  (plans/02 §5; renamed from `TimeScaleIntent`, issue #84 — a caller states options, not
 *  "intent"). Everything else — the dataset's zone (D6), the span — is derived at bind time. */
export interface TimeScaleModelOptions {
  /** Governs header ticks and, with no viewport to fit, the resolved density. Defaults to `dayPreset`. */
  preset?: PresetRef;
  /** `'fitDataset'` (the default) spans the entries of every bound dataset; a `TimeSpan` pins the axis. */
  range?: 'fitDataset' | TimeSpan;
  /** Default `'pane'`. */
  fit?: TimeScaleFit;
  /** Pixels of empty axis before the first bar and after the last bar, when `range` is `'fitDataset'`.
   *  The default is `DEFAULT_FIT_DATASET_PADDING_PX`. `0` removes the margin. A pinned `TimeSpan` has none. */
  fitDatasetPaddingPx?: number;
}

/** Wide enough for a 12 px connector stub and its arrowhead, so a hook into the first bar stays in view. */
export const DEFAULT_FIT_DATASET_PADDING_PX = 24;

/** One bar label that paints outside its bar under `overflowX: 'expand'`, and the room it takes past
 *  the bar's end. The scale makes the axis end no earlier than the label's own right edge.
 *  Pixels, not time: a label's width does not change with the density, so the scale can solve for
 *  the density in one pass, and a new density can never ask for a new room. */
export interface OutsideLabelRoom {
  /** The bar's start. Only read with `insideWidthPx`. */
  readonly start?: Instant;
  /** The bar's end: where the label starts. */
  readonly end: Instant;
  /** The gap plus the text width: how far past `end` the label paints. */
  readonly widthPx: number;
  /** `'fitBar'` only: the label paints inside a bar at least this wide, and then takes no room. */
  readonly insideWidthPx?: number;
}

/** One Gantt's contribution to resolution, supplied when it binds. `readonly`, and the model copies
 * it at bind time (S1.5, #6/#22 follow-up) — a caller holding a reference cannot change the model's
 * inputs behind its back; re-measurement goes through the returned handle's `setPaneWidth` instead.
 *
 * A snapshot, not a `Dataset` (OQ4, plans/s2-data-core): `layout/` takes `entries.all` and has
 * no interest in a store — a bound `Dataset` would be a second path to the same value once S2.4's
 * live binding pushes `entries.all` on every change. */
export interface ScaleBinding {
  readonly timeZone: string;
  readonly entries: readonly Entry[];
  /** Measured width (px) of the pane the Gantt renders its timeline into; `0` when unmeasured
   * (detached container, `display:none`, pre-paint). Unmeasured is not degenerate — see `pxPerMsForPreset`. */
  readonly paneWidth: number;
  /** The labels that need room past their bar. Empty or absent: the range ends on its own end. */
  readonly outsideLabels?: readonly OutsideLabelRoom[];
}

/** Two fits that resolve alike. A `TimeUnitWidth` arrives as a fresh literal on every assignment, so
 * an identity check alone would invalidate the scale on a write that changed nothing — every config
 * key is live, and `gantt.fit = { unit: 'day', widthPx: 14 }` in a render loop must stay free. */
function sameFit(a: TimeScaleFit, b: TimeScaleFit): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  return a.unit === b.unit && (a.increment ?? 1) === (b.increment ?? 1) && a.widthPx === b.widthPx;
}

/** Zone used before any Gantt has bound, so `scale` is readable on a fresh model. */
const UNBOUND_ZONE = 'UTC';

/** Content wider than this stops being addressable by browser scroll geometry.
 *  Chromium clamps around 33.5M px; this leaves headroom for the narrowest reported limit. Mechanical,
 *  not semantic — about the DOM, not about legibility — so it is one constant here, not a per-preset
 *  knob. */
const MAX_CONTENT_PX = 16_000_000;

/** Returned by `bindTimeScale` (#6). `unbind` leaves the shared axis; `setPaneWidth` lets a bound
 *  Gantt push a re-measured width (e.g. from a `ResizeObserver`) without unbind+rebind churn. */
export interface ScaleBindingHandle {
  unbind(): void;
  setPaneWidth(width: number): void;
  /** Pushes a re-read `entries.all` snapshot — the live half of `'fitDataset'`:
   *  an edit inside the bound Dataset's own span is a no-op here (the equality check), an
   *  edit outside it re-fits the range. */
  setEntries(entries: readonly Entry[]): void;
  /** Pushes the labels that need room past their bar. A new array re-resolves the scale. */
  setOutsideLabels(labels: readonly OutsideLabelRoom[]): void;
}

/** The model's own mutable copy of a binding — what `setPaneWidth` writes and what `#resolve` reads. */
interface MutableScaleBinding {
  timeZone: string;
  entries: readonly Entry[];
  paneWidth: number;
  outsideLabels: readonly OutsideLabelRoom[];
}

/** What `#scaleOptions` resolves and notifies on. `options` is exactly what `createTimeScale` takes;
 * `preset` rides alongside it purely so a preset switch is visible to the equality check —
 * `TimeScale` itself stays preset-agnostic (`ticks` takes an explicit step), but a
 * bound Gantt's render depends on the preset's headers too (`GanttShell.render` reads `viewport.preset`
 * alongside `viewport.timeScale`), and `pxPerMs` alone does not always change when the preset does —
 * `'pane'` with a measured pane resolves the same density from any preset. Without `preset`
 * here, that combination would invalidate the memoized `TimeScale` (identity-based, unconditional)
 * but never notify a bound Gantt to re-render it. */
interface ResolvedScale {
  options: TimeScaleOptions;
  preset: ViewPreset;
}

/** Whether a resolve actually changed anything. Compared on exactly the fields `scale`
 * (and the preset a render also depends on) are built from, so the comparison can never drift from
 * what a bound Gantt would see. Presets are frozen singletons (shipped or a caller's own object
 * passed straight through by `resolvePreset`), so reference equality is exact, not an approximation. */
function sameResolvedScale(a: ResolvedScale, b: ResolvedScale): boolean {
  return (
    a.preset === b.preset &&
    a.options.timeZone === b.options.timeZone &&
    a.options.range.start === b.options.range.start &&
    a.options.range.end === b.options.range.end &&
    a.options.pxPerMs === b.options.pxPerMs &&
    (a.options.endRoomPx ?? 0) === (b.options.endRoomPx ?? 0)
  );
}

function sameRange(a: 'fitDataset' | TimeSpan, b: 'fitDataset' | TimeSpan): boolean {
  if (a === 'fitDataset' || b === 'fitDataset') return a === b;
  return a.start === b.start && a.end === b.end;
}

/** Widens `span` to cover `at` — `undefined` in, a one-instant span out; a span already covering
 *  `at` comes back unchanged. `'fitDataset'` (ADR 0012) folds `start` and `end` in independently,
 *  one instant at a time, so a one-date Entry still moves the window. */
function includeInstant(span: TimeSpan | undefined, at: Instant): TimeSpan {
  if (span === undefined) return { start: at, end: at };
  return { start: at < span.start ? at : span.start, end: at > span.end ? at : span.end };
}

/** Per-instance state `bindTimeScale` needs but which is not on the published type (issue #84,
 *  ADR 0007): `bind`/`unbind` are not class methods, so there is nothing for a caller holding a
 *  `TimeScaleModel` reference to call. `view/` is the only importer of `bindTimeScale`.
 *  I2-ok: keyed by TimeScaleModel instance; one instance's entry never reaches another's. */
const internals = new WeakMap<
  TimeScaleModel,
  { scaleOptions: BoundValue<MutableScaleBinding, ResolvedScale> }
>();

export class TimeScaleModel {
  #preset: ViewPreset;
  #range: 'fitDataset' | TimeSpan;
  #fit: TimeScaleFit;
  #fitDatasetPaddingPx: number;
  /** The bindings, the options resolved from them, and the notification contract — one
   * object, shared with `ScrollAxis` in implementation and with nothing else (`bound-value.ts`).
   * This model supplies only what is its own: how to resolve, and what counts as a change. */
  #scaleOptions = new BoundValue<MutableScaleBinding, ResolvedScale>({
    resolve: (bindings) => ({ options: this.#resolve(bindings), preset: this.#preset }),
    equals: sameResolvedScale,
  });
  /** Memoized on the identity of the options it was built from — `BoundValue` hands back the same
   * object until something invalidates it, so identity is the whole invalidation signal here. */
  #scale: TimeScale | undefined;
  #scaleBuiltFrom: TimeScaleOptions | undefined;

  constructor(options: TimeScaleModelOptions = {}) {
    this.#preset = options.preset ? resolvePreset(options.preset, 'preset') : dayPreset;
    this.#range = options.range ?? 'fitDataset';
    this.#fit = options.fit ?? 'pane';
    this.#fitDatasetPaddingPx = options.fitDatasetPaddingPx ?? DEFAULT_FIT_DATASET_PADDING_PX;
    internals.set(this, { scaleOptions: this.#scaleOptions });
  }

  get preset(): ViewPreset {
    return this.#preset;
  }

  /** Live — every config key is live-reconfigurable (plans/02 §1.1). Resolved through
   *  `resolvePreset` (throws `UnknownPresetError` for an unknown id); no-op, no invalidation, when
   *  the resolved preset is unchanged.
   *
   *  Shipped-only — this model has no `zoomPresets` ladder of its own to search (it can be shared
   *  by more than one `Gantt`, each with a different ladder, so it has none), so a custom id here
   *  is always `UnknownPresetError`, unlike `gantt.preset` (#489 owner ruling). */
  set preset(ref: PresetRef) {
    const resolved = resolvePreset(ref, 'preset');
    if (resolved === this.#preset) return;
    this.#preset = resolved;
    this.#scaleOptions.invalidate();
  }

  get range(): 'fitDataset' | TimeSpan {
    return this.#range;
  }

  /** Live. `'fitDataset'` spans every bound dataset's entries; a `TimeSpan` pins the axis. Anchored
   *  zoom (`Viewport.zoomTo`/`zoomBy`) never writes this (D-F′) — only a caller does. */
  set range(r: 'fitDataset' | TimeSpan) {
    if (sameRange(this.#range, r)) return;
    this.#range = r;
    this.#scaleOptions.invalidate();
  }

  get fit(): TimeScaleFit {
    return this.#fit;
  }

  /** Live. `'pane'` (default) fits the measured pane width; `'preset'` ignores it; a
   *  `TimeUnitWidth` states one unit's width in pixels; an explicit `number` is `pxPerMs`.
   *  Every mode floors at the preset's `minTickWidthPx` — a range wider than the
   *  floor allows scrolls; pick a coarser preset to fit more (#477). */
  set fit(f: TimeScaleFit) {
    if (sameFit(this.#fit, f)) return;
    this.#fit = f;
    this.#scaleOptions.invalidate();
  }

  get fitDatasetPaddingPx(): number {
    return this.#fitDatasetPaddingPx;
  }

  /** Live. Pixels of empty axis on each side of the dataset under `range: 'fitDataset'`. */
  set fitDatasetPaddingPx(px: number) {
    if (this.#fitDatasetPaddingPx === px) return;
    this.#fitDatasetPaddingPx = px;
    this.#scaleOptions.invalidate();
  }

  get scale(): TimeScale {
    const { options } = this.#scaleOptions.resolved;
    if (!this.#scale || this.#scaleBuiltFrom !== options) {
      this.#scale = createTimeScale(options);
      this.#scaleBuiltFrom = options;
    }
    return this.#scale;
  }

  /** Several writes, at most one notification, delivered iff the resolved scale actually changed.
   * Re-entrant; flushes at the outermost exit, in a `finally` so a throwing `run` cannot
   * wedge the model (conventions §5). */
  batch(run: () => void): void {
    this.#scaleOptions.batch(run);
  }

  #resolve(bindings: Iterable<MutableScaleBinding>): TimeScaleOptions {
    // Single pass over the bound Gantt instances: zone (D6, first binding decides), the narrowest
    // measured pane (so the span fits every bound Gantt, not just the widest), and — for
    // `range: 'fitDataset'` (plans/02 §5) — the min start / max end across every bound dataset's
    // entries, all accumulated together rather than three separate walks of the same binding set.
    let timeZone: string | undefined;
    let width = 0;
    let span: TimeSpan | undefined;
    const labels: OutsideLabelRoom[] = [];
    for (const binding of bindings) {
      timeZone ??= binding.timeZone;
      labels.push(...binding.outsideLabels);
      if (binding.paneWidth > 0 && (width === 0 || binding.paneWidth < width)) {
        width = binding.paneWidth;
      }
      if (this.#range !== 'fitDataset') continue;
      for (const entry of binding.entries) {
        // A one-date Entry still widens `'fitDataset'` (ADR 0012): `start` and `end` fold in
        // independently, one instant at a time, rather than requiring the pair `entry.start <
        // span.start` used to assume.
        if (entry.start !== undefined) span = includeInstant(span, entry.start);
        if (entry.end !== undefined) span = includeInstant(span, entry.end);
      }
    }
    timeZone ??= UNBOUND_ZONE;
    // With nothing bound — or nothing scheduled — this collapses to a zero span at the epoch, which
    // resolves to the preset's own density rather than a divide-by-zero.
    const datasetSpan =
      this.#range === 'fitDataset' ? (span ?? { start: instant(0), end: instant(0) }) : this.#range;
    // The margin takes pixels from the pane, so the dataset plus its margin fills the pane exactly.
    const paddingPx = this.#range === 'fitDataset' && span !== undefined ? this.#fitDatasetPaddingPx : 0;
    const spanMs = diffMs(datasetSpan.end, datasetSpan.start);
    const inRange = labels.filter((label) => label.end >= datasetSpan.start && label.end <= datasetSpan.end);
    const pxPerMs = this.#pxPerMsWithLabels(timeZone, datasetSpan, width, paddingPx, spanMs, inRange);
    // The margin is fixed in pixels, so its length in time follows the final density.
    const paddingMs = Math.ceil(paddingPx / pxPerMs);
    const range =
      paddingMs > 0
        ? { start: addMs(datasetSpan.start, -paddingMs), end: addMs(datasetSpan.end, paddingMs) }
        : datasetSpan;
    // The label room is axis, not time: a pinned range still ends its bars on its own end.
    const endRoomPx = this.#fitRoomToPane(
      labelRoomPx(datasetSpan, pxPerMs, paddingPx, inRange),
      spanMs * pxPerMs + 2 * paddingPx,
      width,
    );
    return { timeZone, range, pxPerMs, ...(endRoomPx > 0 ? { endRoomPx } : {}) };
  }

  /** Under `fit: 'pane'`, a room that the lowered density already fit into the pane fills the pane
   *  exactly. Floating point can leave it a fraction of a pixel over, and the browser rounds that up
   *  into a scrollbar. */
  #fitRoomToPane(roomPx: number, axisPx: number, width: number): number {
    if (roomPx <= 0) return 0;
    if (this.#fit !== 'pane' || width <= 0 || axisPx + roomPx > width + 1) return roomPx;
    return Math.max(0, width - axisPx);
  }

  /** The density, lowered under `fit: 'pane'` until each label in `labels` ends inside the pane.
   *  A `'fitBar'` label takes room only once its bar is too narrow to hold it. A lower density makes
   *  bars narrower, so the set of labels that take room can only grow. The loop stops when it stops
   *  growing, at most once per label. */
  #pxPerMsWithLabels(
    timeZone: string,
    span: TimeSpan,
    width: number,
    paddingPx: number,
    spanMs: number,
    labels: readonly OutsideLabelRoom[],
  ): number {
    const fitWidth = width > 0 ? Math.max(width - 2 * paddingPx, 0) : 0;
    let pxPerMs = this.#resolvePxPerMs(timeZone, span.start, fitWidth, spanMs);
    if (this.#fit !== 'pane' || width <= 0 || labels.length === 0) return pxPerMs;
    let taking = -1;
    for (let pass = 0; pass <= labels.length; pass++) {
      const active = labels.filter((label) => takesRoom(label, pxPerMs));
      if (active.length === taking) break;
      taking = active.length;
      const capped = active.reduce((cap, label) => {
        const fromStartMs = diffMs(label.end, span.start);
        const roomPx = width - paddingPx - label.widthPx;
        // A label wider than the pane cannot fit at any density: the axis grows for it instead.
        return fromStartMs > 0 && roomPx > 0 ? Math.min(cap, roomPx / fromStartMs) : cap;
      }, Infinity);
      pxPerMs = this.#resolvePxPerMs(timeZone, span.start, fitWidth, spanMs, capped);
    }
    return pxPerMs;
  }

  /** The three `TimeScaleFit` modes, floored by the preset's `minTickWidthPx` and
   *  ceilinged by `MAX_CONTENT_PX` — applied to all three modes so an
   *  explicit `number` (what `zoomTo`/`zoomBy` write) can never walk back into the squish the floor
   *  exists to prevent. `'pane'` is otherwise the pre-S1.9 formula, unchanged — a refinement of the
   *  preset's own density when there is a pane to fit, not a precondition for having one. */
  #resolvePxPerMs(
    timeZone: string,
    rangeStart: Instant,
    width: number,
    spanMs: number,
    cap = Infinity,
  ): number {
    const requested = Math.min(this.#requestedPxPerMs(timeZone, rangeStart, width, spanMs), cap);
    const floor = minPxPerMsForPreset(timeZone, this.#preset, rangeStart);
    const ceiling = spanMs > 0 ? MAX_CONTENT_PX / spanMs : Infinity;
    return Math.min(Math.max(requested, floor), ceiling);
  }

  /** What the caller asked for, before the floor and the ceiling. `'pane'` falls back to the preset
   *  when there is nothing measurable to fit — an unmeasured container is not degenerate. */
  #requestedPxPerMs(timeZone: string, rangeStart: Instant, width: number, spanMs: number): number {
    const fit = this.#fit;
    if (typeof fit === 'number') return fit;
    if (typeof fit === 'object') return pxPerMsForUnitWidth(timeZone, fit, rangeStart);
    if (fit === 'preset') return pxPerMsForPreset(timeZone, this.#preset, rangeStart);
    if (width > 0 && spanMs > 0) return width / spanMs;
    return pxPerMsForPreset(timeZone, this.#preset, rangeStart);
  }
}

/** Does this label paint outside its bar at this density? A `'fitBar'` label paints inside a bar
 *  wide enough to hold it. Every other label in the list paints outside. */
function takesRoom(label: OutsideLabelRoom, pxPerMs: number): boolean {
  if (label.insideWidthPx === undefined || label.start === undefined) return true;
  return diffMs(label.end, label.start) * pxPerMs < label.insideWidthPx;
}

/** How far past the end margin (`range.end` and its padding) the axis must reach so that every label
 *  ends on it. `0` when the end margin already holds them all. */
function labelRoomPx(
  span: TimeSpan,
  pxPerMs: number,
  paddingPx: number,
  labels: readonly OutsideLabelRoom[],
): number {
  const axisEndPx = diffMs(span.end, span.start) * pxPerMs + paddingPx;
  let room = 0;
  for (const label of labels) {
    if (!takesRoom(label, pxPerMs)) continue;
    const labelEndPx = diffMs(label.end, span.start) * pxPerMs + label.widthPx;
    room = Math.max(room, labelEndPx - axisEndPx);
  }
  return room;
}

/** Gantt instances bind at construction (after mounting their render target — see `GanttShell`,
 * #22) and call the returned handle's `unbind` on destroy. One rule, no exceptions:
 * bind always notifies the newcomer — including this one — so a fresh binding gets its first
 * render even when nothing measurably changed; every other notification (another binding's
 * bind/unbind, a `setPaneWidth`) fires iff the resolved scale actually changed. It does not run
 * on a binding's own `unbind()`: the caller is tearing itself down and has no reason to react to
 * its own departure; remaining bindings still get notified.
 *
 * Not a method on `TimeScaleModel` (issue #84, ADR 0007) — a free function reaching the model's
 * internal `BoundValue` through a module-private `WeakMap`, so the published type has nothing a
 * consumer holding a `TimeScaleModel` could call. `view/` is the only importer. */
export function bindTimeScale(
  model: TimeScaleModel,
  binding: ScaleBinding,
  onChange: () => void,
): ScaleBindingHandle {
  const state = internals.get(model);
  if (!state) {
    throw new Error('bindTimeScale: model was not constructed through the TimeScaleModel constructor');
  }
  // Copy-at-bind (S1.5, #6/#22 follow-up): a caller holding a reference to its own binding object
  // cannot change this model's inputs behind its back; re-measurement goes through the handle.
  const copy: MutableScaleBinding = {
    timeZone: binding.timeZone,
    entries: binding.entries,
    paneWidth: binding.paneWidth,
    outsideLabels: binding.outsideLabels ?? [],
  };
  const bound = state.scaleOptions.bind(copy, onChange);
  return {
    unbind: () => bound.unbind(),
    setPaneWidth: (width) => {
      if (copy.paneWidth === width) return;
      copy.paneWidth = width;
      state.scaleOptions.invalidate();
    },
    setEntries: (entries) => {
      if (copy.entries === entries) return;
      copy.entries = entries;
      state.scaleOptions.invalidate();
    },
    setOutsideLabels: (labels) => {
      if (copy.outsideLabels === labels) return;
      copy.outsideLabels = labels;
      state.scaleOptions.invalidate();
    },
  };
}
