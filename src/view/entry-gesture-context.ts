// view/ — the seam `interaction/entry-gestures.ts` drives and `GanttShell` implements.
// `interaction/` performs no arithmetic of its own: every date/pixel computation a gesture
// needs runs behind `EntryGestureSession`, built by `GanttShell`'s `GesturePipeline` (D-GH-1).
//
// The sole declaration (C5): `interaction/` may import `view/` (the legal edge, plans/01 §1), so this
// type lives here once instead of being mirrored on both sides of that edge.

import type { Entry, EntryId, BarId, RowId, ClientPoint, Instant } from '../model/index.js';
import type { GestureCapability } from './capability.js';
import type { RowEdgeScroll } from './row-edge-scroll.js';

/** What kind of data gesture is in flight — a bar drag that moves it, a bar drag that resizes one
 *  edge, or a grid row drag that reorders or re-parents the Entry and writes no date. */
export type EntryGesture = { kind: 'move' } | { kind: 'resize'; edge: 'start' | 'end' } | { kind: 'reorder' };

/** How a bar move drag reads the pointer. `'single'` (the default) holds a drag to the axis it
 *  starts on: a vertical start changes only the row, a horizontal start changes only the time.
 *  `'both'` changes the row and the time in one drag. If `reorder` refuses one moved Entry, the
 *  whole drag moves in time only. */
export type MoveAxis = 'single' | 'both';

/** Alt suspends snapping for fine placement during a gesture — `entry-gestures.ts` reads
 *  `e.altKey` off the pointer event and passes it through here; only `GanttShell` knows how a
 *  preset's own `snap` setting resolves, so `interaction/` never resolves it itself. */
export interface DraftOptions {
  suspendSnap?: boolean;
  /** Content-x under the pointer, already converted by `contentXAtPaneOffset`.
   *  `preview()` paints the Cursor line here; `commit()`/`nudge()` ignore it. */
  cursorX?: number;
  /** #425: content-y under the pointer, already converted by `contentYAtClientY`. `preview()`
   *  and `commit()` resolve the vertical drag's row drop from it; `nudge()` ignores it — a keyboard
   *  step never reparents. */
  contentY?: number;
}

/** What `hitTest` found: a bar in the timeline pane, or a row in the grid pane (#185).
 *
 *  On a bar hit, `edge` is set only for a hit on the shared resize-handle pair — sourced from the
 *  handle's own `data-edge` attribute — never for a hit on the bar body. `port` is set instead for a
 *  hit on a connector port. A port is not part of the bar: a resize, a move and a click ignore it.
 *
 *  A row hit names the row alone. Which Entries the row owns is `entriesForRow`'s answer, so
 *  `interaction/` never turns a row into an Entry by itself. */
export type EntryHit =
  | { kind: 'bar'; barId: BarId; edge?: 'start' | 'end'; port?: 'start' | 'end' }
  | { kind: 'row'; rowId: RowId };

/** One armed gesture (D-GH-1): `session()` resolves what moves once, at arm time, so
 *  `interaction/entry-gestures.ts`'s pointer machine holds this one object instead of separately
 *  tracking `armedEntries`/`grabbedId`/`grabbedEdge`. */
export interface EntryGestureSession {
  /** True when this session may drop its Entries on another row. That is a reorder session, or a
   *  move session whose every Entry may reorder. It resolves once, on first read, and holds. */
  readonly reorders: boolean;
  /** Raw-pixel preview, coalesced on the pipeline's own rAF. `entry-gestures.ts` always
   *  passes `{ suspendSnap: true }` so the grabbed spot on the bar tracks the pointer with no drift. */
  preview(dxPx: number, options?: DraftOptions): void;
  /** Snapped write: `beforeEntry{Move,Resize}` → commit → `entry{Move,Resize}`. Resolves
   *  `false` on a sync veto or a `MutationCancelledError` — both restore silently. A returned Promise
   *  from a `before*` handler resolves this one asynchronously instead: the pipeline paints
   *  `pending` and holds this gesture until it settles, a new gesture supersedes it, or something
   *  discards it (`discardHeldGesture`, #272/#273). */
  commit(dxPx: number, options?: DraftOptions): Promise<boolean>;
  /** One discrete step in `direction`, sized to one resolved snap unit and written
   *  straight through `commit`'s own veto/pending path — `interaction/keyboard-editing.ts`'s only way
   *  to move an entry, so it never resolves a pixel width or reads a `TimeScale` itself. */
  nudge(direction: 1 | -1, options?: DraftOptions): Promise<boolean>;
  /** Escape / pointer cancel — clears the preview, writes nothing. */
  cancel(): void;
  /** The drag ended outside the Gantt: clears the preview, writes nothing, and fires
   *  `entryDragOut` with the Entries this session carries. */
  dragOut(at: ClientPoint): void;
}

/** What `interaction/` asks the Selection (#230). `view/entry-selection.ts`'s `EntrySelection`
 *  answers all of it.
 *
 *  One member on `EntryGestureContext`, not five, for the reason `ContainerDomPorts` is shaped
 *  the same way: a port bag whose members answer one collaborator's questions is that collaborator,
 *  spelled out. */
export interface SelectionForGestures {
  /** The Selection itself — Entry ids (#421, ADR 0025). */
  entryIds(): readonly EntryId[];
  /** The cancelable `beforeSelectionChange` → apply → `selectionChange` sequence. */
  propose(next: readonly EntryId[]): void;
  /** The selectable entries in resolved row order — a keyboard row step and a shift-range both walk
   *  this list. */
  selectableEntriesInRowOrder(): readonly EntryId[];
  /** The Entries this hit would select (#212, ADR 0010, ADR 0025, #230) — a row names every
   *  selectable Entry it owns; a bar names its own Entry when it may be selected, else nothing.
   *  `interaction/` asks this instead of re-deriving the pane rule from `hit.kind` itself. */
  selectableEntriesOf(hit: EntryHit): readonly EntryId[];
}

/** #434: what a click activates, independent of Selection (I14) — the same shape `SelectionForGestures`
 *  takes for `select`, one collaborator answering one hit's worth of questions. */
export interface ActivationForGestures {
  /** Fires `entryActivate` with cause `'click'`, gated by both the pointer trigger
   *  (`GanttShellOptions.pointerActivation`) and `detail`, the click's own click count. Under
   *  `pointerActivation: 'click'` (default) this fires only for a click's first physical press —
   *  `detail >= 2` is a no-op, so one physical double-click still activates once, not twice. Under
   *  `'dblclick'` this never fires at all; that mode's only pointer trigger is `GanttShell`'s own
   *  native `dblclick` listener. No veto: activation mutates nothing. */
  activateFromClick(entry: Entry, detail: number, target: 'bar' | 'row'): void;
  /** A clean click on the timeline pane: no drag, no travel, primary button, no Shift, Ctrl or Meta.
   *  The shell decides whether the point is empty timeline and whether `pointerActivation` asks for
   *  this cause. */
  activateTimeline(at: ClientPoint, event: MouseEvent, cause: 'click' | 'dblclick'): void;
}

/** Grown from S3.1/S3.2's `EntrySelectionContext` into the full gesture context: the
 *  selection half (`hitTest`/`selectableEntriesInRowOrder`/`selection`/`setHovered`) is unchanged; `entryFor`/`can`
 *  replace `entryIdFor`/`canSelect` (one capability resolution serves both selection and gesture
 *  checks, I14); `session` replaces `entriesForGesture`/`draftFor`/`commit`/`preview`. */
export interface EntryGestureContext {
  /** Read at each bar grab. A drag keeps the value it started with. */
  moveAxis(): MoveAxis;
  /** True only while `allowDragOut` is on and `at` lies outside the Gantt's container. */
  dragsOut(at: ClientPoint): boolean;
  /** Content-surface hit test — `RenderBackend.hitTest`, already client-relative (S1 D-D). */
  hitTest(at: ClientPoint): EntryHit | undefined;
  /** The entry under a bar id, or undefined once a stale bar id outlives its frame. */
  entryFor(barId: BarId): Entry | undefined;
  /** One resolution (I14) — `view/capability.ts`'s answer for `entry` on `capability`.
   *  `edge` narrows a `'resize'` question to one handle (#142); every other capability ignores it. */
  can(capability: GestureCapability, entry: Entry, edge?: 'start' | 'end'): boolean;
  /** What is selected, and what a hit would select — one collaborator, one member (#230). */
  selection: SelectionForGestures;
  /** What a hit would activate, and the door to fire it (#434). */
  activation: ActivationForGestures;
  /** The Entry a hit stands for — a bar names its own Entry; a row names its subject, the row's
   *  first Entry (the same subject a `DomTarget` reads for a row). `undefined` when the row owns
   *  none, or the bar's Entry is gone. Names *which* Entry only; the caller still asks
   *  `can(capability, entry)` before acting on it (I14). Two jobs read this now: activation (#434)
   *  and a row-reorder grab (#602), so it sits at the top level rather than under one job's own
   *  `activation` member. */
  subjectEntryOf(hit: EntryHit): Entry | undefined;
  /** The bar id under the pointer, or undefined on pointerleave. `pointerType` is the event's own:
   *  a touch paints hover but never reports it. */
  setHovered(barId: BarId | undefined, pointerType: string): void;
  /** The grid row under the pointer, or undefined once it leaves the grid pane. The timeline pane
   *  reports no row of its own: over there a bar names the row, and the shell reads it off the frame
   *  rather than asking the pointer twice. */
  setHoveredRow(rowId: RowId | undefined): void;
  /** S3.8: pane-local `offsetX` (`clientX - pane left`) plus this Gantt's clamped x scroll position —
   *  content x for the Cursor line. `interaction/` never reads element scroll (I12). */
  contentXAtPaneOffset(offsetX: number): number;
  /** Content-y under a pointer at `clientY`, plus this Gantt's clamped y scroll position. Both panes
   *  share one row geometry, so it needs no pane. */
  contentYAtClientY(clientY: number): number;
  /** The instant at `contentX` on the current time scale. */
  instantAtContentX(contentX: number): Instant;
  /** The content x of `at` on the current time scale. A zoom moves it. */
  contentXAtInstant(at: Instant): number;
  /** Calls `listener` each time the timeline pans, by wheel, scrollbar or API. A drag listens so the
   *  bar stays under a still pointer. Returns the function that stops the listening. */
  onTimelinePanned(listener: () => void): () => void;
  /** Scrolls the rows while a row drag rests near the top or bottom edge of the rows viewport
   *  (#603). Only a row-axis drag feeds it. */
  rowEdgeScroll: RowEdgeScroll;
  /** Arms a gesture on the grabbed entry (+ capable co-selected entries). Returns
   *  `undefined` when nothing capable is grabbed — replaces the length check `start()` in
   *  `entry-gestures.ts` used to make by hand against `entriesForGesture()`'s result. */
  session(grabbed: EntryId, gesture: EntryGesture): EntryGestureSession | undefined;
  /** Ends a currently-held gesture without writing anything: clears the hold, flushes the preview,
   *  and reports it dropped. `false` when nothing was held. Escape reaches for this when there is no
   *  live drag left to cancel (#272, #273) — a held gesture's Promise is still out with a `before*`
   *  handler, so there is nothing `cancel()` on an `EntryGestureSession` could act on any more. */
  discardHeldGesture(): boolean;
}
