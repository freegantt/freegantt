// view/ — Gantt shell, grid pane, timeline pane, viewport binding (plans/01 §8.2-8.3). Touches the DOM.
// Full grid/timeline/viewport split lands in S1. No view code reads/writes scroll except through the
// bound ScrollAxis instances (I12).
export { GanttShell } from './gantt-shell.js';
export type {
  GanttShellOptions,
  GanttShellWiring,
  Theme,
  Detachable,
  PointerActivation,
} from './gantt-shell.js';
export type { GridWidth } from './grid-pane-width.js';
export type { CollapseState } from './collapse-state.js';
export type {
  GanttEventMap,
  GanttEventHandler,
  GanttEvents,
  AsyncCancelableEvent,
  GridWidthChange,
  GridColumnsChange,
  NavigationChange,
  SelectionChange,
  HoverChange,
  CollapseChange,
  ThemeChange,
  ProposedDates,
  ProposedSpan,
  EntryGestureEvent,
  EntryMove,
  EntryMoveDetail,
  TreePlaceChange,
  EntryResize,
  EntryFieldEdit,
  EntryActivate,
  TimelineActivate,
  EntryDragOut,
  ConnectEnds,
} from './event-bus.js';
export type { ConnectHandler } from './connect-proposal.js';
export type { ConnectGestureContext, ConnectDraft } from './connect-context.js';
export type { ResolvedTheme } from './theme.js';
export type {
  CapabilityRule,
  GestureCapability,
  Capabilities,
  ResolvedCapabilities,
  WriteRefusalReason,
  WriteRule,
  WriteVerdict,
} from './capability.js';
export type { MountLayer } from './mount-layer.js';
export type { GanttDom, DomTarget } from './gantt-dom.js';
// #177: `GanttDom.paneOf` answers with it, and `pane-layout.ts` is where the panes themselves live.
export type { PaneName } from './pane-layout.js';
export type { GanttHit } from './gantt-hit.js';
export { isEmptyTimeline } from './gantt-hit.js';
export type { DomEventHandler, DomEventOptions, PluginContextParts } from './plugin-ports.js';
export type { ViewportGestures, ViewportGestureFlags } from './viewport-gestures.js';
export type { ConvenienceChords } from './convenience-chords.js';
export type { RowEdgeScroll } from './row-edge-scroll.js';
export type {
  DraftOptions,
  EntryGesture,
  EntryGestureContext,
  EntryGestureSession,
  EntryHit,
  MoveAxis,
  SelectionForGestures,
  ActivationForGestures,
} from './entry-gesture-context.js';
export type {
  ExternalDrag,
  ExternalDragContext,
  ExternalDragOptions,
  ExternalDragSession,
  ExternalDragSpec,
  ExternalDrop,
} from './external-drag-context.js';
export { ExternalDragPipeline } from './external-drag-pipeline.js';
export type { ExternalDragPaint, ExternalDragPipelineDeps } from './external-drag-pipeline.js';
export type {
  ColumnGestureContext,
  ColumnGestureCommit,
  ColumnReorderPreview,
} from './column-gesture-context.js';
