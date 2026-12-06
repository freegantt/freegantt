// view/ — Lane fit: how much taller than one label line each painted wrapping label is. The layout
// reads the answer as `laneGrowth` and grows the Lane of that label. `LaneFit` owns what the layout
// cannot know: the painted label nodes, their measured block size, and the observer that reports it.
// It exists only while the Lane rule has `height: 'fitLabels'`, so any other Gantt pays nothing.

import {
  BAR_ID_ATTRIBUTE,
  BAR_CLASS,
  BAR_LABEL_CLASS,
  LABEL_WRAP_ATTRIBUTE,
} from '../render/dom/dom-contract.js';
import { fieldRowsOf } from '../data/change-set.js';
import { laneGrowthOf } from '../layout/index.js';
import type { FrameBar } from '../layout/index.js';
import { barIdFromDataset } from '../model/ids.js';
import type { BarId, ChangeSet, EntryId, RowId } from '../model/index.js';

/** The painted label of a Bar that wraps. A Bar without the attribute paints one line. */
const WRAPPING_LABEL_SELECTOR = `.${BAR_CLASS}[${LABEL_WRAP_ATTRIBUTE}] > .${BAR_LABEL_CLASS}`;

/** A browser measures a `normal` line height as the keyword, so the label falls back to this factor. */
const NORMAL_LINE_HEIGHT_FACTOR = 1.2;

/** Layout rounding noise: a content block this far past whole lines is not a new line. */
const LINE_ROUNDING_PX = 0.01;

/** What `LaneFit` asks of the Gantt it lives in. Every member is a closure over live state. */
export interface LaneFitPorts {
  /** The timeline pane: the node whose painted labels are measured. */
  readonly pane: ParentNode;
  /** Lays out and paints a frame now, so the Lanes grow in the frame that is about to paint. */
  relayout(): void;
  /** Paints a frame in the next animation frame. */
  requestPaint(): void;
  /** Is a drag preview moving this Bar? Its node holds an inline width a relayout would overwrite. */
  isPreviewed(barId: BarId): boolean;
  /** The Lane the rule gives this Entry now, or `undefined` for an Entry the Dataset no longer holds. */
  laneOf(entryId: EntryId): number | undefined;
}

interface LabelMeasure {
  readonly entryId: EntryId;
  readonly rowId: RowId;
  lane: number;
  growthPx: number;
}

/** Where a painted Bar sits, as the last frame drew it. */
interface PaintedBar {
  readonly entryId: EntryId;
  readonly rowId: RowId;
  readonly lane: number;
}

export class LaneFit {
  readonly #ports: LaneFitPorts;
  /** The last measured growth of every Bar that painted a wrapping label. A Bar that is not painted
   *  keeps its entry, so its Row holds its last height until the Bar paints again. */
  readonly #measures = new Map<BarId, LabelMeasure>();
  readonly #barOfNode = new Map<Element, BarId>();
  readonly #painted = new Map<BarId, PaintedBar>();
  /** Nodes tracked while a report ran. Observing one inside the report would raise a loop error. */
  readonly #pendingObserve = new Set<Element>();
  /** Nodes that must report once more: a preview ended, or an Entry changed under the node. */
  readonly #remeasure = new Set<Element>();
  /** The one empty answer, so a Gantt with no fitted label hands the layout the same map every frame. */
  readonly #noGrowth: ReadonlyMap<RowId, readonly number[]> = new Map();
  /** Replaced, never changed in place: the height index compares it by identity. */
  #growth: ReadonlyMap<RowId, readonly number[]> = this.#noGrowth;
  /** Created with the first wrapping label and not before. */
  #observer: ResizeObserver | undefined;
  #delivering = false;

  /** `observerCtor` is the test seam, as in `RowDetails`. */
  constructor(
    ports: LaneFitPorts,
    private readonly observerCtor?: typeof ResizeObserver,
  ) {
    this.#ports = ports;
  }

  /** The growth of each Lane of each Row, in px past `--fg-lane-height`. */
  get growth(): ReadonlyMap<RowId, readonly number[]> {
    return this.#growth;
  }

  /** Call: `laneFit.track(frame.bars)` after the frame painted. Observes each wrapping label that
   *  mounted, stops observing each that left, and drops the measure of a Bar that stopped wrapping. */
  track(bars: readonly FrameBar[]): void {
    this.#painted.clear();
    for (const bar of bars) {
      this.#painted.set(bar.id, { entryId: bar.entryId, rowId: bar.rowId, lane: bar.lane ?? 0 });
    }
    const labels = this.#paintedLabels();
    this.#unobserveGone(labels);
    this.#observeNew(labels);
    this.#remeasureFinished();
    const changed = this.#dropUnwrappedMeasures(labels) || this.#refreshPlaces();
    if (changed) this.#publishGrowth(() => this.#ports.requestPaint());
  }

  /** Forgets what the Entries of a ChangeSet measured, and measures their painted labels again. */
  forgetEntries(changeSet: ChangeSet): void {
    const touched = new Set<EntryId>([
      ...changeSet.removed.map(({ entity }) => entity.id),
      ...fieldRowsOf(changeSet).map(({ id }) => id),
    ]);
    for (const [barId, measure] of this.#measures) {
      if (touched.has(measure.entryId)) this.#measures.delete(barId);
    }
    for (const [node, barId] of this.#barOfNode) {
      const entryId = this.#painted.get(barId)?.entryId;
      if (entryId !== undefined && touched.has(entryId)) this.#remeasure.add(node);
    }
    this.#publishGrowth();
  }

  /** The Lane rule changed. Each measure moves to the Lane the new rule gives its Entry. */
  regroup(): void {
    for (const measure of this.#measures.values()) {
      measure.lane = this.#ports.laneOf(measure.entryId) ?? measure.lane;
    }
    this.#publishGrowth();
  }

  destroy(): void {
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#measures.clear();
    this.#barOfNode.clear();
    this.#painted.clear();
    this.#pendingObserve.clear();
    this.#remeasure.clear();
    this.#growth = this.#noGrowth;
  }

  /** Each wrapping label the pane paints, with the Bar the last frame drew it for. */
  #paintedLabels(): Map<Element, BarId> {
    const labels = new Map<Element, BarId>();
    for (const label of Array.from(this.#ports.pane.querySelectorAll(WRAPPING_LABEL_SELECTOR))) {
      const id = barIdFromDataset(label.parentElement?.getAttribute(BAR_ID_ATTRIBUTE) ?? undefined);
      if (id !== undefined && this.#painted.has(id)) labels.set(label, id);
    }
    return labels;
  }

  #unobserveGone(labels: ReadonlyMap<Element, BarId>): void {
    for (const node of [...this.#barOfNode.keys()]) {
      if (labels.has(node)) continue;
      this.#observer?.unobserve(node);
      this.#barOfNode.delete(node);
      this.#pendingObserve.delete(node);
      this.#remeasure.delete(node);
    }
  }

  #observeNew(labels: ReadonlyMap<Element, BarId>): void {
    for (const [node, barId] of labels) {
      if (this.#barOfNode.has(node)) continue;
      this.#barOfNode.set(node, barId);
      this.#pendingObserve.add(node);
    }
    if (this.#delivering) {
      if (this.#pendingObserve.size > 0) this.#ports.requestPaint();
      return;
    }
    for (const node of this.#pendingObserve) this.#observerOf().observe(node);
    this.#pendingObserve.clear();
  }

  /** A node that waited for the end of a drag preview reports again, so the committed width is read. */
  #remeasureFinished(): void {
    if (this.#delivering) return;
    for (const node of [...this.#remeasure]) {
      const barId = this.#barOfNode.get(node);
      if (barId === undefined) {
        this.#remeasure.delete(node);
      } else if (!this.#ports.isPreviewed(barId)) {
        this.#remeasure.delete(node);
        this.#observerOf().unobserve(node);
        this.#observerOf().observe(node);
      }
    }
  }

  /** A painted Bar with no wrapping label has no growth: the label stopped wrapping or left the Bar. */
  #dropUnwrappedMeasures(labels: ReadonlyMap<Element, BarId>): boolean {
    const wrapping = new Set(labels.values());
    let dropped = false;
    for (const barId of this.#painted.keys()) {
      if (!wrapping.has(barId) && this.#measures.delete(barId)) dropped = true;
    }
    return dropped;
  }

  /** The frame is the truth for where a painted Bar sits. */
  #refreshPlaces(): boolean {
    let moved = false;
    for (const [barId, measure] of this.#measures) {
      const place = this.#painted.get(barId);
      if (place === undefined) continue;
      if (place.lane !== measure.lane || place.rowId !== measure.rowId) {
        this.#measures.set(barId, { ...measure, lane: place.lane, rowId: place.rowId });
        moved = true;
      }
    }
    return moved;
  }

  #observerOf(): ResizeObserver {
    this.#observer ??= new (this.observerCtor ?? ResizeObserver)((observed) => this.#onResize(observed));
    return this.#observer;
  }

  #onResize(observed: readonly ResizeObserverEntry[]): void {
    this.#delivering = true;
    try {
      for (const entry of observed) this.#measure(entry);
      this.#publishGrowth(() => this.#ports.relayout());
    } finally {
      this.#delivering = false;
    }
  }

  #measure(entry: ResizeObserverEntry): void {
    const barId = this.#barOfNode.get(entry.target);
    const place = barId === undefined ? undefined : this.#painted.get(barId);
    if (barId === undefined || place === undefined) return;
    const border = entry.borderBoxSize[0];
    if (border !== undefined && border.blockSize === 0 && border.inlineSize === 0) return;
    if (this.#ports.isPreviewed(barId)) {
      this.#remeasure.add(entry.target);
      return;
    }
    const contentBlock = entry.contentBoxSize[0]?.blockSize ?? entry.contentRect.height;
    const growthPx = Math.max(0, Math.ceil(contentBlock - lineHeightOf(entry.target) - LINE_ROUNDING_PX));
    this.#measures.set(barId, { ...place, growthPx });
  }

  /** Rebuilds the growth map. Runs `onChange` only when a Lane's growth differs from the last map. */
  #publishGrowth(onChange?: () => void): void {
    const next = laneGrowthOf(this.#measures.values());
    if (!growthDiffers(this.#growth, next)) return;
    this.#growth = next.size === 0 ? this.#noGrowth : next;
    onChange?.();
  }
}

/** One label line, in px, from the label's own style so its Variant, theme and consumer CSS count. */
function lineHeightOf(label: Element): number {
  const style = getComputedStyle(label);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (Number.isFinite(lineHeight)) return lineHeight;
  const fontSize = Number.parseFloat(style.fontSize);
  return Number.isFinite(fontSize) ? fontSize * NORMAL_LINE_HEIGHT_FACTOR : 0;
}

function growthDiffers(
  a: ReadonlyMap<RowId, readonly number[]>,
  b: ReadonlyMap<RowId, readonly number[]>,
): boolean {
  if (a.size !== b.size) return true;
  for (const [rowId, growth] of b) {
    const held = a.get(rowId);
    if (held === undefined || held.length !== growth.length || held.some((px, lane) => px !== growth[lane])) {
      return true;
    }
  }
  return false;
}
