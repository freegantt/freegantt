// view/ — one question: which bar and which row is the pointer over?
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
}

/** What the pointer is over. One instance per Gantt (I2). */
export class PointerHover {
  #ports: PointerHoverPorts;
  #barId: BarId | undefined;
  #rowId: RowId | undefined;

  constructor(ports: PointerHoverPorts) {
    this.#ports = ports;
  }

  /** The bar under the pointer, which the hover ring paints. */
  get paintedBarId(): BarId | undefined {
    return this.#barId;
  }

  /** The grid row under the pointer. Over the timeline pane only a bar is under the pointer, so
   *  the row falls back to the hovered bar's own row. Asked once per repaint, never per move (I5). */
  get rowId(): RowId | undefined {
    if (this.#rowId !== undefined) return this.#rowId;
    if (this.#barId === undefined) return undefined;
    return this.#ports.rowIdForEntry(entryIdOfBar(this.#barId));
  }

  setBar(next: BarId | undefined): void {
    if (this.#barId === next) return;
    this.#barId = next;
    this.#ports.repaint();
  }

  setRow(next: RowId | undefined): void {
    if (this.#rowId === next) return;
    this.#rowId = next;
    this.#ports.repaint();
  }
}
