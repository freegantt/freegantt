export {
  computeFrame,
  placeFrame,
  resolveLayoutRows,
  barSpan,
  DEFAULT_TICK_BOX_FLOOR_PX,
  DEFAULT_MIN_BAR_WIDTH_PX,
  DEFAULT_BAR_HEIGHT_PX,
} from './frame.js';
export { pickDefined } from './pick-defined.js';
export { spanDuration } from './span-duration.js';
export { externalDropSpan, placeholderBarBox } from './placeholder-bar.js';
// `render/dom` never imports `model/` directly (render-boundary, plans/01 §1) — these two id
// helpers are pure id-string math with no model runtime behind them, re-exported here the same way
// `ColumnAlign` crosses this same boundary (#54).
export { barId, barIdFromDataset, rowIdFromDataset, entryIdOfBar } from '../model/index.js';
export { wholeEntryBar, fixedWidthBar, wholeSpanUnlessSegments } from './bars/bar.js';
export type { BarAnchor, FixedBarBox, Bar, BarProducer, VariantBars } from './bars/bar.js';
export { createVariantRegistry, bar, summary, diamond } from './bars/variants.js';
// #265: shipped Grid-column cell renderers. DOM-free description trees, same factory
// shape as `diamond()` — `meter()`, `image()`.
export { meter, image } from './column-renderers.js';
export type {
  DoubleVariantMatch,
  EntryVariant,
  FieldMatch,
  ReportDoubleMatch,
  ReportUnknownFieldMatch,
  ResolvedVariant,
  UnknownFieldMatch,
  RegisteredVariant,
  EntryPredicate,
  VariantRegistry,
  VariantRegistryPorts,
  EntryRule,
} from './bars/variants.js';
export { createRegistrationTable } from './registration-table.js';
export type { RegistrationTable } from './registration-table.js';
export type { FrameColumn, ResolvedColumn, FieldCompare, ColumnAlign } from './column.js';
export { gridContentWidth, totalColumnWidth } from './column.js';
export type {
  RowSource,
  EntriesRowSource,
  GroupRowSource,
  CustomRowSource,
  CustomRow,
  RowSourceCommon,
  CustomRowInput,
  RowFilter,
  RowSort,
  FilterPolicy,
  PlannedRowKind,
  ResolvedRowSource,
  ResolvedEntriesRowSource,
  ResolvedGroupRowSource,
} from './rows/row-source.js';
export { DEFAULT_ROW_SOURCE, isPlannedHeaderRow, nestsRows, resolveRowSource } from './rows/row-source.js';
export { FrameLayout } from './frame-layout.js';
export type { FrameLayoutView, RowBox, RowPlanInput, RowPlanMemoryInput } from './frame-layout.js';
export { FrameMemory } from './frame-memory.js';
export { resolveDateLines, DEFAULT_DATE_LINE_LABEL_PLACEMENT } from './date-line.js';
export { resolveTodayHighlight } from './today-highlight.js';
export type { ResolvedTodayHighlight, TodayHighlight, TodayHighlightSpec } from './today-highlight.js';
export type {
  DateLine,
  DateLineDecoration,
  DateLineLabelPlacement,
  ResolveDateLinesInput,
  TodayLineAt,
} from './date-line.js';
export type {
  GeometryFrame,
  FrameRow,
  FrameBar,
  FrameConnector,
  FrameDecoration,
  FrameHeader,
  FrameHeaderBand,
  FrameHeaderTick,
  FrameTickLine,
  TickLines,
  Overscan,
  PathCommand,
  RangeBand,
  RowStripe,
  RowSpan,
  EntrySpan,
  ResolvedDecoration,
  BarFlags,
  BarSpanKind,
  ConnectorFlags,
  LayoutInput,
} from './frame.js';
// The closed key set behind `BarFlags`/`ConnectorFlags` (#475) — a consumer writing a stylesheet
// selector or a `barRenderer` reads the same list `flagTokens` iterates, the way `ZOOM_PRESETS`
// publishes the zoom ladder.
export { BAR_FLAG_KEYS, CONNECTOR_FLAG_KEYS } from './frame.js';
export { ConnectorRouter } from './connectors/connector-router.js';
export type { ConnectorRouting } from './connectors/connector-routing.js';
export { DEFAULT_CONNECTOR_ARROW } from './connectors/connector-arrow.js';
export type { ConnectorArrow } from './connectors/connector-arrow.js';
export type { ConnectorEdge, ConnectorEnd, ConnectorInput, ConnectorProvider } from './connector-input.js';
export { DecorationRunner } from './decorations.js';
export type { RegisteredDecorationProvider, DecorationsByLayer } from './decorations.js';
export type {
  DecorationLayer,
  DecorationContext,
  DecorationProvider,
  DecorationInput,
} from './decoration.js';
// Re-exported so render/ (layout-only import per plans/01 §1) can type bar/row identity as
// BarId/RowId rather than a bare string — render already receives both via GeometryFrame (#35).
// ElementDescription joins them the same way (S5.3): render/dom/element-description.ts
// builds DOM from it and may not import model/ directly.
export type { BarId, RowId, EntryId, ClientPoint, ElementDescription, Entry } from '../model/index.js';
// `render/` may import `layout/` and nothing else (plans/01 §1), so the raise seam
// reaches `render/dom` the same way `ElementDescription` and `Entry` above already do — a backend
// that recovers from a throwing renderer must be able to report it.
export type { RaiseError, ErrorReportInput } from '../model/index.js';
// Renderer callback vocabulary — the same "layout owns the paint-facing shape,
// render/dom reaches it through this one seam" pattern ElementDescription above already set.
export type {
  RendererPoint,
  BarRenderer,
  BarRendererContext,
  GridCellRenderer,
  GridCellRendererContext,
  HeaderRenderer,
  HeaderRendererContext,
  TooltipRenderer,
  TooltipRendererContext,
  RendererFor,
  ResolvedRenderer,
  BarLabels,
  BarLabelPolicy,
  BarLabelOverflowX,
  BarLabelSpec,
  BarLabelPlacement,
  ResolvedBarLabel,
} from './renderer.js';
export { mergeBarLabels } from './renderer.js';
export { TimeScaleModel } from './viewport/time-scale-model.js';
export type {
  TimeScaleModelOptions,
  TimeScaleFit,
  ScaleBinding,
  ScaleBindingHandle,
  OutsideLabelRoom,
} from './viewport/time-scale-model.js';
export { ScrollAxis } from './viewport/scroll-axis.js';
export type {
  ScrollAxisState,
  ScrollAxes,
  ScrollAxisBinding,
  ScrollAxisBindingHandle,
} from './viewport/scroll-axis.js';
export { laneAtY, laneBandsOf, laneCountOf, laneGrowthOf, laneRowHeight } from './lane.js';
export type { FrameLane, LaneGeometry, LaneHeight, LaneLayout, LaneRule } from './lane.js';
export type { RowContext, RowHeight, RowHeightContext, RowHeightResolver } from './row-height.js';
export type { HeaderTickContext, HeaderTickPaint, HeaderTickRenderer } from './header-tick.js';
export { PrefixSumHeightIndex } from './row-height-index.js';
export type { RowHeightIndex } from './row-height-index.js';
export { rowDropZoneAt, ROW_CHANGE_THRESHOLD_PX, DROP_ZONE_HYSTERESIS_PX } from './row-drop-zone.js';
export type { RowDropHeights, RowDropSide, RowDropZone, RowDropZoneInput } from './row-drop-zone.js';
export { dropPlaceFor } from './row-drop-target.js';
export type { RowsForDrop, DropPlace, DropPlaceAnswer } from './row-drop-target.js';
export type {
  TimeScale,
  ViewPreset,
  ViewPresetHeader,
  SnapSetting,
  Tick,
  HeaderFormat,
  HeaderFormatContext,
  DateFormat,
  PresetRef,
  PresetId,
  ShippedPresetId,
  TimeUnitWidth,
} from '../time/index.js';
export { ZOOM_PRESETS, isTimeUnit } from '../time/index.js';
export { Viewport } from './viewport/viewport.js';
export type { ViewportOptions, ViewportHandle, DatasetBinding } from './viewport/viewport.js';
export {
  cursorInstantForX,
  cursorLabelAt,
  cursorLabelForX,
  draftForMove,
  draftForResize,
  previewOffsets,
  spanAfterEdit,
} from './gesture-draft.js';
export type { DraftInput, DraftTravel, BarPreview, PreviewOffsetsInput } from './gesture-draft.js';
export { dragLabelContext } from './drag-label.js';
export type { DragLabelContext, DragLabelResolver, DragLabelSubject } from './drag-label.js';
export type { SnapUnit, StepSnap, ZonedTime } from '../time/index.js';
export { createZonedTime, isStepSnap } from '../time/index.js';
