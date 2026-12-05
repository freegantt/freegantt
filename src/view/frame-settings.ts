// view/ — one Gantt's Frame settings. They are every live setting that says what the next frame
// draws, plus the one table saying what each change invalidates (#167). `GanttShell` used to hold
// these twelve fields itself. Each of its twelve setters re-derived its own rule by hand.
//
// No DOM. Every pixel arrives through the injected `readPixelProperty` port. So this file's unit
// test runs in the `pure` vitest project (`vitest.workspace.ts`), with no DOM env at all. The
// invalidation table is then a plain Node test, instead of a claim only a mounted Gantt can check.
//
// The settings speak the public config vocabulary a consumer writes (`rowSource`, `locale`), not
// `LayoutInput`'s own key names. `toLayoutInput` below is the one place the two meet.

import {
  DEFAULT_BAR_HEIGHT_PX,
  DEFAULT_CONNECTOR_ARROW,
  DEFAULT_DATE_LINE_LABEL_PLACEMENT,
  DEFAULT_MIN_BAR_WIDTH_PX,
  DEFAULT_ROW_SOURCE,
  DEFAULT_TICK_BOX_FLOOR_PX,
} from '../layout/index.js';
import type {
  BarLabels,
  ConnectorRouting,
  ConnectorArrow,
  BarRenderer,
  GridCellRenderer,
  DateLine,
  DateLineLabelPlacement,
  TickLines,
  TodayLineAt,
  ResolvedTodayHighlight,
  RowHeight,
  LaneLayout,
  LaneRule,
  HeaderTickRenderer,
  FieldCompare,
  HeaderRenderer,
  LayoutInput,
  RowSource,
  TooltipRenderer,
} from '../layout/index.js';
import type { FieldContext, Instant } from '../model/index.js';
import type { PixelPropertyPolicy } from '../render/dom/pixel-property.js';

/** CSS custom property that owns row height (plans/02 §4, level 1 of the customization ladder) —
 *  not a constructor option (#39). */
const ROW_HEIGHT_PROPERTY = '--fg-row-height';
export const DEFAULT_ROW_HEIGHT = 36;
/** A zero-height row is not a row: only a positive value is an authored row height. */
const ROW_HEIGHT_POLICY = { fallback: DEFAULT_ROW_HEIGHT, accepts: 'positive' } as const;

const LANE_HEIGHT_PROPERTY = '--fg-lane-height';
const LANE_GAP_PROPERTY = '--fg-lane-gap';
const LANE_PADDING_PROPERTY = '--fg-lane-padding';
export const DEFAULT_LANE_HEIGHT_PX = 30;
export const DEFAULT_LANE_GAP_PX = 6;
export const DEFAULT_LANE_PADDING_PX = 10;
/** A zero-height Lane is not a Lane. A zero gap or padding is a real choice. */
const LANE_HEIGHT_POLICY = { fallback: DEFAULT_LANE_HEIGHT_PX, accepts: 'positive' } as const;
const LANE_GAP_POLICY = { fallback: DEFAULT_LANE_GAP_PX, accepts: 'zeroOrMore' } as const;
const LANE_PADDING_POLICY = { fallback: DEFAULT_LANE_PADDING_PX, accepts: 'zeroOrMore' } as const;

const TICK_BOX_FLOOR_PROPERTY = '--fg-tick-box-floor';
/** A zero floor would re-open thin straddles painting at the CSS box minimum. */
const TICK_BOX_FLOOR_POLICY = { fallback: DEFAULT_TICK_BOX_FLOOR_PX, accepts: 'positive' } as const;

const MIN_BAR_WIDTH_PROPERTY = '--fg-bar-min-width';
/** Zero is authored. A consumer who wants a zero-width span to paint opted out of the floor on
 *  purpose. */
const MIN_BAR_WIDTH_POLICY = { fallback: DEFAULT_MIN_BAR_WIDTH_PX, accepts: 'zeroOrMore' } as const;

const BAR_HEIGHT_PROPERTY = '--fg-bar-height';
/** A zero-height bar is not a bar: only a positive value is an authored bar height. */
const BAR_HEIGHT_POLICY = { fallback: DEFAULT_BAR_HEIGHT_PX, accepts: 'positive' } as const;

/** The four px sizes a Gantt reads off its own Container's CSS, not off a constructor option. They
 *  are not settings: nothing writes one, and `refreshPixelProperties` re-reads all four together. */
interface PixelMetrics {
  rowHeight: number;
  tickBoxFloorPx: number;
  minBarWidthPx: number;
  barHeightPx: number;
  laneHeightPx: number;
  laneGapPx: number;
  lanePaddingPx: number;
}

/** The four `--fg-*` properties this Gantt measures itself against. Each row carries the rule that
 *  decides whether an authored value is usable, and the metric it answers.
 *  `refreshPixelProperties` below is the whole reader: one loop, no per-property code. */
interface PixelPropertyRead {
  property: string;
  policy: PixelPropertyPolicy;
  metric: keyof PixelMetrics;
}

const PIXEL_PROPERTIES: readonly PixelPropertyRead[] = Object.freeze([
  { property: ROW_HEIGHT_PROPERTY, policy: ROW_HEIGHT_POLICY, metric: 'rowHeight' },
  { property: TICK_BOX_FLOOR_PROPERTY, policy: TICK_BOX_FLOOR_POLICY, metric: 'tickBoxFloorPx' },
  { property: MIN_BAR_WIDTH_PROPERTY, policy: MIN_BAR_WIDTH_POLICY, metric: 'minBarWidthPx' },
  { property: BAR_HEIGHT_PROPERTY, policy: BAR_HEIGHT_POLICY, metric: 'barHeightPx' },
  { property: LANE_HEIGHT_PROPERTY, policy: LANE_HEIGHT_POLICY, metric: 'laneHeightPx' },
  { property: LANE_GAP_PROPERTY, policy: LANE_GAP_POLICY, metric: 'laneGapPx' },
  { property: LANE_PADDING_PROPERTY, policy: LANE_PADDING_POLICY, metric: 'lanePaddingPx' },
]);

/** Default for `todayLineMarginTicks`: how many of the current preset's own ticks sit between the
 *  pane's left edge and `panToToday`'s landing (S1.13 follow-up). Two ticks are enough that the
 *  today line reads as "near the start", and does not sit flush on the edge. They leave a sliver of
 *  the timeline visible to its left. */
export const DEFAULT_TODAY_LINE_MARGIN_TICKS = 2;

/** What a changed setting invalidates. The two structural answers are supersets of the third: a
 *  `rebindFields` and an `invalidateBars` each end in the same repaint `'repaint'` asks for. No
 *  setting needs both structural answers, so one value per setting says everything. */
export type FrameInvalidation = 'none' | 'repaint' | 'rebindFields' | 'invalidateBars';

/** The Frame settings' seams back into `GanttShell`. Every name here is the shell's own port
 *  vocabulary, unchanged: `ColumnChromePorts` already says `requestFrame` and `rebindFields`, and
 *  `GanttShellPorts` already says `invalidateBars`. One word per job across all three. */
export interface FrameSettingsPorts {
  /** Paint again. What the frame draws changed; which rows exist did not. */
  requestFrame(): void;
  /** Resolve this Gantt's Fields again. A column's own text is produced at this locale. */
  rebindFields(): void;
  /** Drop the cached row plan. Which rows exist changed, so no cached Bar survives it. */
  invalidateBars(): void;
  /** Read one `--fg-*` property off the Container, in px (`render/dom/pixel-property.ts`). Injected
   *  rather than imported, so this module stays DOM-free. */
  readPixelProperty(property: string, policy: PixelPropertyPolicy): number;
  /** The Dataset's own locale (#583) — `effectiveLocale` reads it when this Gantt names none of its
   *  own. Injected rather than imported, so this module never names `api/dataset.ts` (`view/` may
   *  not import `api/`). */
  datasetLocale(): Intl.LocalesArgument | undefined;
  /** The consumer's `headerTickRenderer` threw. The frame goes on and the tick keeps the library label. */
  reportHeaderTickFailure(error: unknown): void;
}

/** Every setting, with the value it currently holds. Five of them may honestly be unset, and say so
 *  with an explicit `| undefined`. The other six always hold a value. */
interface FrameSettingsValues {
  locale: Intl.LocalesArgument | undefined;
  todayLine: boolean | Instant;
  todayLineAt: TodayLineAt;
  todayHighlight: ResolvedTodayHighlight;
  tickLines: TickLines;
  headerTickRenderer: HeaderTickRenderer | undefined;
  rowHeight: RowHeight | undefined;
  lanes: LaneRule | undefined;
  dateLines: readonly DateLine[];
  dateLineLabelPlacement: DateLineLabelPlacement;
  todayLineMarginTicks: number;
  rowSource: RowSource;
  barLabels: BarLabels;
  connectorRouting: ConnectorRouting;
  connectorArrow: ConnectorArrow;
  barRenderer: BarRenderer | undefined;
  gridCellRenderer: GridCellRenderer | undefined;
  headerRenderer: HeaderRenderer | undefined;
  tooltipRenderer: TooltipRenderer | undefined;
  /** Written by the Field bind itself (`GanttShell`'s `#bindColumns`), never by a consumer. */
  fieldCompares: readonly FieldCompare[];
  /** Written by the Field bind, same as `fieldCompares`. */
  fieldContext: FieldContext | undefined;
}

/** What `set` takes: any subset of the settings. Derived, so a new setting is one line above and
 *  nothing else. `exactOptionalPropertyTypes` then keeps the two kinds of key honest. A setting that
 *  may be unset accepts `undefined` and clears; one that may not, does not compile.
 *  So `set` walks the patch's own keys and never tests a value against `undefined`. */
export type FrameSettingsPatch = Partial<FrameSettingsValues>;

/** One name for every setting, so a loop over a patch's keys is typed. */
type FrameSettingKey = keyof FrameSettingsValues;

/** The library's own answer for every setting, before a consumer says anything. A function, not a
 *  constant: each Gantt takes its own copy, and no two Gantts share one object (I2). */
function defaultSettings(): FrameSettingsValues {
  return {
    locale: undefined,
    todayLine: true,
    todayLineAt: 'now',
    todayHighlight: false,
    tickLines: 'tick',
    headerTickRenderer: undefined,
    rowHeight: undefined,
    lanes: undefined,
    dateLines: [],
    dateLineLabelPlacement: DEFAULT_DATE_LINE_LABEL_PLACEMENT,
    todayLineMarginTicks: DEFAULT_TODAY_LINE_MARGIN_TICKS,
    rowSource: DEFAULT_ROW_SOURCE,
    barLabels: 'fitBar',
    connectorRouting: {},
    connectorArrow: DEFAULT_CONNECTOR_ARROW,
    barRenderer: undefined,
    gridCellRenderer: undefined,
    headerRenderer: undefined,
    tooltipRenderer: undefined,
    fieldCompares: [],
    fieldContext: undefined,
  };
}

/** The one invalidation table (#167). One row per setting, and the row is the whole rule: nothing
 *  outside this object decides what a changed setting costs.
 *
 *  `todayLineMarginTicks` invalidates nothing on purpose. The next `panToToday()` call reads it, and
 *  it moves no scroll position by itself. The two Field-bind outputs invalidate nothing for the
 *  opposite reason. The bind that writes them already owns the frame it asked for. A repaint here
 *  would make every rebind paint twice. */
const INVALIDATION: { readonly [K in FrameSettingKey]: FrameInvalidation } = Object.freeze({
  locale: 'rebindFields',
  todayLine: 'repaint',
  todayLineAt: 'repaint',
  todayHighlight: 'repaint',
  tickLines: 'repaint',
  headerTickRenderer: 'repaint',
  rowHeight: 'repaint',
  lanes: 'repaint',
  dateLines: 'repaint',
  dateLineLabelPlacement: 'repaint',
  todayLineMarginTicks: 'none',
  rowSource: 'invalidateBars',
  barLabels: 'repaint',
  connectorRouting: 'repaint',
  connectorArrow: 'repaint',
  barRenderer: 'repaint',
  gridCellRenderer: 'repaint',
  headerRenderer: 'repaint',
  tooltipRenderer: 'repaint',
  fieldCompares: 'none',
  fieldContext: 'none',
});

/** The `LayoutInput` keys the Frame settings answer for. Every other key arrives fresh per frame.
 *  Spelled in `LayoutInput`'s own words, which is why `rows` appears here and `rowSource` does not. */
type SettingLayoutInputKey =
  | 'rowHeight'
  | 'lanes'
  | 'connectorRouting'
  | 'connectorArrow'
  | 'tickBoxFloorPx'
  | 'minBarWidthPx'
  | 'barHeightPx'
  | 'locale'
  | 'todayLine'
  | 'todayLineAt'
  | 'todayHighlight'
  | 'tickLines'
  | 'headerTickRenderer'
  | 'dateLines'
  | 'rows'
  | 'fieldCompares'
  | 'fieldContext';

/** The other half of a `LayoutInput`: what the viewport, the dataset and the registries contribute,
 *  fresh on every frame. Derived from `LayoutInput`, so a new key there lands here with no edit. A
 *  key these settings start to own is one line above. */
export type PerFrameLayoutInput = Omit<LayoutInput, SettingLayoutInputKey>;

export class FrameSettings {
  #ports: FrameSettingsPorts;
  #values: FrameSettingsValues = defaultSettings();
  #guardedTick: { source: HeaderTickRenderer; guarded: HeaderTickRenderer } | undefined;

  #metrics: PixelMetrics = {
    rowHeight: DEFAULT_ROW_HEIGHT,
    tickBoxFloorPx: DEFAULT_TICK_BOX_FLOOR_PX,
    minBarWidthPx: DEFAULT_MIN_BAR_WIDTH_PX,
    barHeightPx: DEFAULT_BAR_HEIGHT_PX,
    laneHeightPx: DEFAULT_LANE_HEIGHT_PX,
    laneGapPx: DEFAULT_LANE_GAP_PX,
    lanePaddingPx: DEFAULT_LANE_PADDING_PX,
  };
  #laneLayout: LaneLayout | undefined;

  /** `initial` is written straight into the values, with no port call. A Gantt under construction
   *  has no columns to rebind and no frame to request yet, and it paints once at the end anyway. */
  constructor(ports: FrameSettingsPorts, initial: FrameSettingsPatch = {}) {
    this.#ports = ports;
    this.#write(initial);
  }

  get locale(): Intl.LocalesArgument | undefined {
    return this.#values.locale;
  }

  /** This Gantt's own `locale` first, then the Dataset's (#583). The one place either fallback
   *  resolves — `toLayoutInput` below, `GanttShell#columnBind` and the gesture pipeline all read
   *  through here. A Grid cell, a bar label, a header band and `gantt.formatFieldValue` never
   *  disagree because of it. `undefined` here reads as the runtime's own locale, downstream, the
   *  same as an unset `Intl.LocalesArgument` everywhere else. */
  get effectiveLocale(): Intl.LocalesArgument | undefined {
    return this.#values.locale ?? this.#ports.datasetLocale();
  }

  get todayLine(): boolean | Instant {
    return this.#values.todayLine;
  }

  get todayLineAt(): TodayLineAt {
    return this.#values.todayLineAt;
  }

  get todayHighlight(): ResolvedTodayHighlight {
    return this.#values.todayHighlight;
  }

  get tickLines(): TickLines {
    return this.#values.tickLines;
  }

  get headerTickRenderer(): HeaderTickRenderer | undefined {
    return this.#values.headerTickRenderer;
  }

  get dateLines(): readonly DateLine[] {
    return this.#values.dateLines;
  }

  get dateLineLabelPlacement(): DateLineLabelPlacement {
    return this.#values.dateLineLabelPlacement;
  }

  get todayLineMarginTicks(): number {
    return this.#values.todayLineMarginTicks;
  }

  get rowSource(): RowSource {
    return this.#values.rowSource;
  }

  get connectorRouting(): ConnectorRouting {
    return this.#values.connectorRouting;
  }

  get connectorArrow(): ConnectorArrow {
    return this.#values.connectorArrow;
  }

  get barLabels(): BarLabels {
    return this.#values.barLabels;
  }

  get barRenderer(): BarRenderer | undefined {
    return this.#values.barRenderer;
  }

  get gridCellRenderer(): GridCellRenderer | undefined {
    return this.#values.gridCellRenderer;
  }

  get headerRenderer(): HeaderRenderer | undefined {
    return this.#values.headerRenderer;
  }

  get tooltipRenderer(): TooltipRenderer | undefined {
    return this.#values.tooltipRenderer;
  }

  /** The default Row height in px: the number the consumer gave, else `--fg-row-height`. A number that
   *  is not positive gives the token too, as the function path does. Keyboard row paging reads it. */
  get rowHeight(): number {
    const given = this.#values.rowHeight;
    return typeof given === 'number' && Number.isFinite(given) && given > 0 ? given : this.#metrics.rowHeight;
  }

  /** The consumer's height function and Lane rule as `LayoutInput` spells them. Each is absent when
   *  the consumer gave none. */
  rowHeightFunction(): Pick<LayoutInput, 'rowHeightOf' | 'lanes'> {
    const given = this.#values.rowHeight;
    const lanes = this.#lanesLayout();
    return {
      ...(typeof given === 'function' ? { rowHeightOf: given } : {}),
      ...(lanes !== undefined ? { lanes } : {}),
    };
  }

  /** The Lane rule with the current geometry. The same object comes back until the rule or a
   *  `--fg-lane-*` token changes, so the height index rebuilds only then. */
  #lanesLayout(): LaneLayout | undefined {
    const rule = this.#values.lanes;
    if (rule === undefined) return undefined;
    const { laneHeightPx: heightPx, laneGapPx: gapPx, lanePaddingPx: paddingPx } = this.#metrics;
    const held = this.#laneLayout;
    if (
      held?.rule === rule &&
      held.geometry.heightPx === heightPx &&
      held.geometry.gapPx === gapPx &&
      held.geometry.paddingPx === paddingPx
    ) {
      return held;
    }
    this.#laneLayout = { rule, geometry: { heightPx, gapPx, paddingPx } };
    return this.#laneLayout;
  }

  /** What the consumer gave for `lanes`. */
  get lanes(): LaneRule | undefined {
    return this.#values.lanes;
  }

  /** What the consumer gave for `rowHeight`, or the default Row height when they gave nothing. */
  get rowHeightRule(): RowHeight {
    return this.#values.rowHeight ?? this.#metrics.rowHeight;
  }

  /** The settings half of `RowPlanInput` (#424) — `rows`/`fieldCompares`/`fieldContext`, spelled in
   *  `LayoutInput`'s own words. `toLayoutInput` below and `GanttShell#rowPlanInput` both need
   *  exactly this trio. So this is the one place that translates the public `rowSource` setting into
   *  `LayoutInput`'s `rows` (this file's own header: "the one place the two meet"). Reading it twice
   *  costs nothing — plain field reads. A caller who read it once and mutated the settings in
   *  between would be wrong to reuse it. So this is a method, not a cached getter. */
  rowPlanSettings(): Pick<LayoutInput, 'rows' | 'fieldCompares' | 'fieldContext'> {
    return {
      rows: this.#values.rowSource,
      fieldCompares: this.#values.fieldCompares,
      ...(this.#values.fieldContext !== undefined ? { fieldContext: this.#values.fieldContext } : {}),
    };
  }

  /** Bar height in px, from `--fg-bar-height` — the band a bar takes inside its row or Lane. */
  get barHeightPx(): number {
    return this.#metrics.barHeightPx;
  }

  /** Minimum painted bar width in px, from `--fg-bar-min-width` — every bar's painted-span floor. */
  get minBarWidthPx(): number {
    return this.#metrics.minBarWidthPx;
  }

  /** Live reconfiguration, for one setting or several. A value identical to the one already held
   *  invalidates nothing, so assigning what is already set never costs a frame. Every other key runs
   *  its own row of `INVALIDATION`, and the strongest answer among them wins.
   *
   *  Identity is the whole test, and object-valued settings get no exemption (#187). A caller who
   *  mutates the object they already gave, and assigns that same object again, gets no frame. A
   *  config value is a value: `plans/02` §2 states that rule and names the copy that asks for the
   *  repaint. An exemption would put a second rule beside the table above, per setting. */
  set(patch: FrameSettingsPatch): void {
    this.#invalidate(this.#write(patch));
  }

  /** Re-read the four `--fg-*` pixel properties (#8, #49). The caller re-measures because the pane
   *  changed size, and that same change already brings a frame with it. So this asks for none. */
  refreshPixelProperties(): void {
    for (const { property, policy, metric } of PIXEL_PROPERTIES) {
      this.#metrics[metric] = this.#ports.readPixelProperty(property, policy);
    }
  }

  /** One `LayoutInput` from these settings plus what this frame contributes. The two settings that
   *  may honestly be unset are spread in, because `exactOptionalPropertyTypes` refuses to read an
   *  assigned `undefined` back as "absent". */
  toLayoutInput(perFrame: PerFrameLayoutInput): LayoutInput {
    return {
      ...perFrame,
      rowHeight: this.rowHeight,
      ...this.rowHeightFunction(),
      tickBoxFloorPx: this.#metrics.tickBoxFloorPx,
      minBarWidthPx: this.#metrics.minBarWidthPx,
      barHeightPx: this.#metrics.barHeightPx,
      todayLine: this.#values.todayLine,
      todayLineAt: this.#values.todayLineAt,
      todayHighlight: this.#values.todayHighlight,
      tickLines: this.#values.tickLines,
      ...(this.#values.headerTickRenderer !== undefined
        ? { headerTickRenderer: this.#guardedHeaderTickRenderer(this.#values.headerTickRenderer) }
        : {}),
      dateLines: this.#values.dateLines,
      connectorRouting: this.#values.connectorRouting,
      connectorArrow: this.#values.connectorArrow,
      ...this.rowPlanSettings(),
      ...(this.effectiveLocale !== undefined ? { locale: this.effectiveLocale } : {}),
    };
  }

  /** The consumer's tick renderer, wrapped so one throw reports and leaves that tick with the library
   *  label. The same wrapper comes back until the renderer changes, because the tick paint cache
   *  keeps its answers per renderer. */
  #guardedHeaderTickRenderer(renderer: HeaderTickRenderer): HeaderTickRenderer {
    if (this.#guardedTick?.source === renderer) return this.#guardedTick.guarded;
    const guarded: HeaderTickRenderer = (context) => {
      try {
        return renderer(context);
      } catch (error) {
        this.#ports.reportHeaderTickFailure(error);
        return undefined;
      }
    };
    this.#guardedTick = { source: renderer, guarded };
    return guarded;
  }

  /** Writes each key the patch carries and answers which ones actually changed value. A key the
   *  patch omits is untouched; a key it carries as `undefined` clears that setting.
   *
   *  The write goes through an index signature. TypeScript cannot correlate `patch[key]` with
   *  `#values[key]` while `key` is the whole union. One cast here is cheaper than eleven
   *  hand-written branches a reader would have to check the invalidation table against. Every read
   *  of `#values` is typed, and the patch type is derived from it. So the two sides cannot drift
   *  apart. */
  #write(patch: FrameSettingsPatch): readonly FrameSettingKey[] {
    const changed: FrameSettingKey[] = [];
    const values = this.#values as Record<FrameSettingKey, unknown>;
    for (const key of Object.keys(patch) as FrameSettingKey[]) {
      const next = patch[key];
      if (Object.is(values[key], next)) continue;
      values[key] = next;
      changed.push(key);
    }
    return changed;
  }

  /** Runs the table for the keys that changed. `rebindFields` and `invalidateBars` each finish with
   *  the repaint a plain `'repaint'` asks for, and each runs at most once per `set`. */
  #invalidate(changed: readonly FrameSettingKey[]): void {
    let repaint = false;
    let rebindFields = false;
    let invalidateBars = false;
    for (const key of changed) {
      const effect = INVALIDATION[key];
      if (effect === 'none') continue;
      if (effect === 'rebindFields') rebindFields = true;
      if (effect === 'invalidateBars') invalidateBars = true;
      repaint = true;
    }
    if (rebindFields) this.#ports.rebindFields();
    if (invalidateBars) this.#ports.invalidateBars();
    if (repaint) this.#ports.requestFrame();
  }
}
