// view/ — what lies under one client point. The backend hit names the drawn Bar or Connector, and the
// row index and the time scale name the Row, the Lane and the Instant. One seam, so `Gantt.hitTest`
// and `timelineActivate` can never disagree about empty space.

import { entryIdOfBar } from '../model/index.js';
import type { ClientPoint, EntryId, Instant, RowId } from '../model/index.js';
import type { HitResult } from '../render/backend.js';
import type { PaneName } from './pane-layout.js';

/** What lies under one client point of a Gantt — `Gantt.hitTest`'s answer. */
export interface GanttHit {
  /** The pane that holds the point. */
  readonly pane: PaneName;
  /** The Row whose band holds the point. Absent over a header, past the last Row, and over a Row
   *  detail. Both panes share one row geometry, so the grid pane answers it too. */
  readonly rowId?: RowId;
  /** The exact Instant under the point, with no snap. The timeline pane only, the header band too. */
  readonly instant?: Instant;
  /** The zero-based Lane of `rowId` nearest the point. Absent when the Row holds no Lanes. */
  readonly lane?: number;
  /** The Entry whose Bar the point lands on: its body, a resize handle or a connector port.
   *  Absent in the grid pane. */
  readonly entryId?: EntryId;
  /** The provider id of the Connector the point lands on. Absent off a Connector. */
  readonly connectorId?: string;
}

/** What `hitAt` reads from the shell. Each member is one question, so a test answers them with fakes. */
export interface GanttHitPorts {
  /** The pane that holds the element on top at the point. A popup, an overlay or a full-width row
   *  layer on top answers `undefined`, because that content is no pane content. */
  paneUnder(at: ClientPoint): PaneName | undefined;
  /** Does the visible box of this pane hold the point? A scrollbar lies outside that box. */
  paneBoxHolds(pane: PaneName, at: ClientPoint): boolean;
  contentXAtClientX(clientX: number): number;
  contentYAtClientY(clientY: number): number;
  rowAtY(contentY: number): { readonly rowId: RowId; readonly lane?: number } | undefined;
  instantForX(contentX: number): Instant;
  backendHit(at: ClientPoint): HitResult | null;
}

export interface GanttHitOptions {
  /** Read the pane from geometry alone, and ignore the element on top. A drop needs this: the
   *  dragged element sits on top of the point it lands on. The Bar and Connector parts still read
   *  the element on top. */
  readonly skipTopElementCheck?: boolean;
}

function paneAt(at: ClientPoint, ports: GanttHitPorts, options: GanttHitOptions): PaneName | undefined {
  const pane =
    options.skipTopElementCheck === true
      ? (['timeline', 'grid'] as const).find((candidate) => ports.paneBoxHolds(candidate, at))
      : ports.paneUnder(at);
  return pane !== undefined && ports.paneBoxHolds(pane, at) ? pane : undefined;
}

/** Call: `hitAt({ x: event.clientX, y: event.clientY }, ports)`. `undefined` outside both panes. */
export function hitAt(
  at: ClientPoint,
  ports: GanttHitPorts,
  options: GanttHitOptions = {},
): GanttHit | undefined {
  const pane = paneAt(at, ports, options);
  if (pane === undefined) return undefined;

  const contentY = ports.contentYAtClientY(at.y);
  const row = ports.rowAtY(contentY);
  const backend = pane === 'timeline' ? ports.backendHit(at) : null;
  return {
    pane,
    ...(row === undefined ? {} : { rowId: row.rowId }),
    ...(pane === 'timeline' ? { instant: ports.instantForX(ports.contentXAtClientX(at.x)) } : {}),
    ...(row?.lane === undefined ? {} : { lane: row.lane }),
    ...(backend?.kind === 'bar' ? { entryId: entryIdOfBar(backend.barId) } : {}),
    ...(backend?.kind === 'connector' ? { connectorId: backend.connectorId } : {}),
  };
}

/** Tells whether a hit is an empty timeline cell: a Row in the timeline pane with no Bar, handle,
 *  port or Connector. A click there fires `timelineActivate`. */
export function isEmptyTimeline(
  hit: GanttHit | undefined,
): hit is GanttHit & { readonly rowId: RowId; readonly instant: Instant } {
  return (
    hit?.pane === 'timeline' &&
    hit.rowId !== undefined &&
    hit.instant !== undefined &&
    hit.entryId === undefined &&
    hit.connectorId === undefined
  );
}
