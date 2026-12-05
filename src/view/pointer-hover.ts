// view/ — two questions: which bar and which row does the hover ring paint, and which Entry
// did the app last hear about? The two differ on touch and after a bar stops being drawn.
//
// The shell used to hold this state in its own fields. It moved here so the shell keeps only the
// wiring, the same split `EntrySelection` made for the Selection.

import { entryIdOfBar } from '../model/index.js';
import type { BarId, EntryId, RowId } from '../model/index.js';

/** What `PointerHover` asks the shell. */
export interface PointerHoverPorts {
  /** Which row currently shows this Entry. */
  rowIdForEntry(id: EntryId): RowId | undefined;
  /** Repaints the hover ring and the gesture affordances that follow it. */
  repaint(): void;
  /** Tells the app the hovered Entry moved. */
  announce(from: EntryId | undefined, to: EntryId | undefined): void;
}

/** What the pointer is over. One instance per Gantt. */
export class PointerHover {
  #ports: PointerHoverPorts;
  #barId: BarId | undefined;
  #rowId: RowId | undefined;
  /** The bar the app was told about. It differs from `#barId` when a touch moved the paint, and
   *  when the frame stopped drawing the bar. */
  #reportedBarId: BarId | undefined;

  constructor(ports: PointerHoverPorts) {
    this.#ports = ports;
  }

  /** The bar under the pointer, which the hover ring paints. */
  get paintedBarId(): BarId | undefined {
    return this.#barId;
  }

  /** The grid row under the pointer. Over the timeline pane only a bar is under the pointer, so
   *  the row falls back to the hovered bar's own row. Asked once per repaint, never per move. */
  get rowId(): RowId | undefined {
    if (this.#rowId !== undefined) return this.#rowId;
    if (this.#barId === undefined) return undefined;
    return this.#ports.rowIdForEntry(entryIdOfBar(this.#barId));
  }

  /** The Entry the app was told the pointer is over. */
  get reportedEntryId(): EntryId | undefined {
    return this.#reportedBarId === undefined ? undefined : entryIdOfBar(this.#reportedBarId);
  }

  /** `pointerType` is the pointer event's own. A touch paints hover but never reports it. */
  setBar(next: BarId | undefined, pointerType: string): void {
    if (this.#barId !== next) {
      this.#barId = next;
      this.#ports.repaint();
    }
    // A touch has no hover; a tap selects, and selectionChange tells the app.
    this.#report(pointerType === 'touch' ? undefined : next);
  }

  /** Clears the reported hover once a frame no longer draws its bar. The paint stays: the next
   *  pointer move owns it. */
  forgetUndrawnBar(isDrawn: (id: BarId) => boolean): void {
    if (this.#reportedBarId === undefined || isDrawn(this.#reportedBarId)) return;
    this.#report(undefined);
  }

  setRow(next: RowId | undefined): void {
    if (this.#rowId === next) return;
    this.#rowId = next;
    this.#ports.repaint();
  }

  /** Announces only when the bar changed, so the Entry ids are built on a change alone. */
  #report(next: BarId | undefined): void {
    if (this.#reportedBarId === next) return;
    const from = this.reportedEntryId;
    this.#reportedBarId = next;
    const to = this.reportedEntryId;
    if (from !== to) this.#ports.announce(from, to);
  }
}
