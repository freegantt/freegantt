// view/ — the seam `interaction/external-drag.ts` drives and `GanttShell` implements. `interaction/`
// reads the pointer and never does arithmetic: every date, row and pixel answer for an external drag
// runs behind `ExternalDragSession`. The public types live here once, for the same reason
// `EntryGestureContext` does: `interaction/` may import `view/`, so one declaration serves both sides.

import type { ClientPoint, Duration, Instant, TreePlace } from '../model/index.js';

/** What `Gantt.beginExternalDrag` takes. */
export interface ExternalDragOptions {
  /** The app's own `pointerdown`, still dispatching. A non-primary button starts nothing. */
  readonly event: PointerEvent;
  /** The span of the Entry the app will create. `{ value: 0, unit: 'day' }` is a milestone. */
  readonly duration: Duration;
  /** Text the Placeholder bar shows. Default: none. */
  readonly label?: string;
  /** Does the drop follow `gantt.snap`? Default `true`. `false` lands the drop where the pointer is.
   *  Alt holds snapping off either way. The drag reads `gantt.snap` once, when it starts. */
  readonly snap?: boolean;
}

/** Where an external drag lands: a Tree place and a snapped span. */
export interface ExternalDrop {
  /** Where the new Entry goes in the tree, the same `TreePlace` an `entryMove` reports. Spread it into
   *  `entries.add`. Over a row that draws its children as segments, the place is a child of that
   *  row's Entry. */
  readonly place: TreePlace;
  /** Snapped to `gantt.snap`. Alt and `snap: false` hold snapping off. */
  readonly start: Instant;
  /** `start` plus the drag's `duration`, in calendar time. */
  readonly end: Instant;
  /** The zero-based Lane under the pointer. Present only when the drop lands inside a row that draws
   *  its children as segments and holds Lanes. */
  readonly lane?: number;
}

/** One external drag in flight. */
export interface ExternalDrag {
  /** Settles once. It holds the drop when the pointer is released over the timeline pane where a drop
   *  is possible. It holds `undefined` when the drag ends any other way: a release elsewhere, Escape,
   *  `cancel()`, a touch the browser took, a press that never armed, or a press that ended first. */
  readonly dropped: Promise<ExternalDrop | undefined>;
  /** Ends the drag now. Writes nothing, and `dropped` settles with `undefined`. Safe to call twice. */
  cancel(): void;
}

/** What one external drag asks the shell to paint. */
export interface ExternalDragSpec {
  readonly duration: Duration;
  readonly label?: string;
  readonly snap?: boolean;
}

/** One armed external drag. */
export interface ExternalDragSession {
  /** Paints the Placeholder bar, the Cursor line and the Drop target for the pointer at `at`, and
   *  scrolls the rows while the pointer rests at their edge. Coalesced on the shell's own rAF. */
  preview(at: ClientPoint, options?: { suspendSnap?: boolean }): void;
  /** Parks every paint and answers where a release at `at` lands. `undefined` where no drop is possible. */
  commit(at: ClientPoint, options?: { suspendSnap?: boolean }): ExternalDrop | undefined;
  /** Parks every paint and stops the row edge scroll. */
  cancel(): void;
}

/** What `interaction/external-drag.ts` asks this shell. */
export interface ExternalDragContext {
  /** Arms one external drag. */
  session(spec: ExternalDragSpec): ExternalDragSession;
  /** The element that captures the pointer: library-owned, so a re-render of the app's list cannot
   *  lose the capture. */
  readonly captureTarget: HTMLElement;
  /** The Gantt's root element. The press belongs to the app's own element, so a move or a release that
   *  lands inside it never reaches the Gantt's own click and selection handling. */
  readonly container: HTMLElement;
}
