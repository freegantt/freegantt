// view/ — the arithmetic behind an external drag (`interaction/external-drag.ts` reads the pointer,
// this file answers what it means). It resolves the point to a row zone, the zone to a Tree place,
// the pointer to a snapped span, and paints the Placeholder bar, the Cursor line and the Drop target.
// It never writes to the Dataset: the app creates the Entry from the drop.

import type { ClientPoint } from '../model/index.js';
import { cursorLabelForX, externalDropSpan, placeholderBarBox } from '../layout/index.js';
import type {
  FrameLane,
  RowDropZone,
  RowsForDrop,
  SnapSetting,
  TimeScale,
  ViewPreset,
} from '../layout/index.js';
import type { GanttHit } from './gantt-hit.js';
import type { InteractionState } from '../render/backend.js';
import type { RowEdgeScroll } from './row-edge-scroll.js';
import type {
  ExternalDragContext,
  ExternalDragSession,
  ExternalDragSpec,
  ExternalDrop,
} from './external-drag-context.js';
import { EXTERNAL_DROP_REFUSAL_TEXT, treePlaceForExternalDrop } from './row-drop.js';
import { FrameScheduler } from './frame-scheduler.js';
import { resolveSnapUnit } from './snap-unit.js';

/** What one frame of an external drag paints. `undefined` parks it all. */
export type ExternalDragPaint = Pick<
  InteractionState,
  'placeholderBar' | 'cursorX' | 'cursorLabel' | 'rowDrop'
>;

export interface ExternalDragPipelineDeps {
  /** What lies under `at`, read from geometry alone. The dragged element sits on top of the point it
   *  lands on, so the element on top must not count. */
  hitAt(at: ClientPoint): GanttHit | undefined;
  /** Does the visible box of the timeline pane hold `at`, on both axes? */
  timelinePaneHolds(at: ClientPoint): boolean;
  contentXAtClientX(clientX: number): number;
  contentYAtClientY(clientY: number): number;
  rowDropZoneAt(contentY: number, sourceRowIndex: number, previous: RowDropZone): RowDropZone;
  rowsForDrop(): RowsForDrop;
  verticalDropOffered(): boolean;
  /** The Lanes of the row at `index`, in content coordinates. Empty for a row with none. */
  lanesOfRow(index: number): readonly FrameLane[];
  snap(): SnapSetting;
  preset(): ViewPreset;
  timeZone(): string;
  timeScale(): TimeScale;
  locale?(): Intl.LocalesArgument | undefined;
  barHeightPx(): number;
  minBarWidthPx(): number;
  rowEdgeScroll: RowEdgeScroll;
  paint(paint: ExternalDragPaint | undefined): void;
}

/** No external drag has a source row: the dragged thing is not a row of this Gantt. */
const NO_SOURCE_ROW = -1;

/** What the pointer at one point means for the drag. */
type Resolution =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly paint: ExternalDragPaint }
  | { readonly kind: 'drop'; readonly drop: ExternalDrop; readonly paint: ExternalDragPaint };

export class ExternalDragPipeline {
  readonly #deps: ExternalDragPipelineDeps;

  constructor(deps: ExternalDragPipelineDeps) {
    this.#deps = deps;
  }

  /** The seam `interaction/` drives, bound to the element that captures the pointer. */
  contextFor(parts: Pick<ExternalDragContext, 'captureTarget' | 'container'>): ExternalDragContext {
    return { ...parts, session: (spec) => this.session(spec) };
  }

  /** Where the Placeholder bar sits for a zone: in the zone's row, or in the line below the last row.
   *  A drop `into` a row of segments aims at the Lane under the pointer. */
  #placeholderBox(
    zone: RowDropZone,
    rows: RowsForDrop,
    side: string | undefined,
    hit: GanttHit,
    span: ReturnType<typeof externalDropSpan>,
  ): { readonly box: ReturnType<typeof placeholderBarBox>; readonly lane: number | undefined } {
    const deps = this.#deps;
    const rowIndex = zone.kind === 'row' ? zone.rowIndex : rows.rows.length;
    const row = rows.rows[rowIndex];
    const lane =
      side === 'into' && row?.childrenAsSegments === true && hit.rowId === row.id ? hit.lane : undefined;
    const lastRowIndex = rows.rows.length - 1;
    const fallbackRowIndex = lastRowIndex >= 0 ? lastRowIndex : undefined;
    const rowHeightIndex = row !== undefined ? rowIndex : fallbackRowIndex;
    const box = placeholderBarBox({
      scale: deps.timeScale(),
      span,
      rowTop: rows.rowTop(rowIndex),
      rowHeight: rowHeightIndex === undefined ? deps.barHeightPx() : rows.rowHeightAt(rowHeightIndex),
      lanes: row === undefined ? [] : deps.lanesOfRow(rowIndex),
      lane,
      barHeightPx: deps.barHeightPx(),
      minBarWidthPx: deps.minBarWidthPx(),
    });
    return { box, lane };
  }

  session(spec: ExternalDragSpec): ExternalDragSession {
    const deps = this.#deps;
    // A drag keeps the snap it started with. A later write to `gantt.snap` waits for the next drag.
    // `snap: false` lands the drop at the pointer.
    const snapAtGrab = spec.snap === false ? 'none' : deps.snap();
    // The first zone is `belowLastRow`, never `sourceRow`: a first `sourceRow` would hold the top of
    // row 0 as a dead zone for a drag that has no source row.
    let zone: RowDropZone = { kind: 'belowLastRow' };
    let scheduled: ExternalDragPaint | undefined;
    const frame = new FrameScheduler(() => deps.paint(scheduled));
    let lastAt: ClientPoint | undefined;
    let lastSuspendSnap = false;

    const resolve = (at: ClientPoint, suspendSnap: boolean): Resolution => {
      const hit = deps.hitAt(at);
      const contentY = deps.contentYAtClientY(at.y);
      // Over the header band no row lies under the pointer, so no drop is possible.
      if (hit?.pane !== 'timeline' || hit.instant === undefined || contentY < 0) return { kind: 'none' };
      zone = deps.rowDropZoneAt(contentY, NO_SOURCE_ROW, zone);
      const rows = deps.rowsForDrop();
      const answer = treePlaceForExternalDrop({
        zone,
        rows,
        verticalDropOffered: deps.verticalDropOffered(),
      });
      if ('refused' in answer) {
        const note = EXTERNAL_DROP_REFUSAL_TEXT[answer.refused];
        return { kind: 'refused', paint: { rowDrop: { refusedRowId: answer.rowId, note } } };
      }
      const snap = resolveSnapUnit(snapAtGrab, deps.preset(), suspendSnap);
      const span = externalDropSpan({
        zone: deps.timeZone(),
        at: hit.instant,
        snap,
        duration: spec.duration,
      });
      const { box, lane } = this.#placeholderBox(zone, rows, answer.drop?.side, hit, span);
      const cursorX = deps.contentXAtClientX(at.x);
      const drop: ExternalDrop = {
        place: answer.place,
        start: span.start,
        end: span.end,
        ...(lane === undefined ? {} : { lane }),
      };
      return {
        kind: 'drop',
        drop,
        paint: {
          placeholderBar: { ...box, label: spec.label ?? '' },
          cursorX,
          cursorLabel: cursorLabelForX(cursorX, deps.timeScale(), snap, deps.locale?.()),
          ...(answer.drop === undefined
            ? {}
            : {
                rowDrop: {
                  rowId: answer.drop.rowId,
                  side: answer.drop.side,
                  depth: answer.drop.depth,
                  lineY: answer.drop.lineY,
                },
              }),
        },
      };
    };

    const park = (): void => {
      frame.cancel();
      scheduled = undefined;
      deps.rowEdgeScroll.stop();
      deps.paint(undefined);
    };

    const preview = (at: ClientPoint, suspendSnap: boolean): void => {
      lastAt = at;
      lastSuspendSnap = suspendSnap;
      const resolution = resolve(at, suspendSnap);
      scheduled = resolution.kind === 'none' ? undefined : resolution.paint;
      frame.request();
    };

    // A step of the row scroll moves the rows under a resting pointer, so the same point previews again.
    const previewAgain = (): void => {
      if (lastAt !== undefined) preview(lastAt, lastSuspendSnap);
    };

    return {
      preview: (at, options) => {
        preview(at, options?.suspendSnap === true);
        // The rows follow the pointer only while it is inside the pane. A pointer in the page beside
        // the Gantt shares a y with the rows and must not scroll them.
        if (deps.timelinePaneHolds(at)) deps.rowEdgeScroll.follow(at.y, previewAgain);
        else deps.rowEdgeScroll.stop();
      },
      commit: (at, options) => {
        const resolution = resolve(at, options?.suspendSnap === true);
        park();
        return resolution.kind === 'drop' ? resolution.drop : undefined;
      },
      cancel: park,
    };
  }
}
