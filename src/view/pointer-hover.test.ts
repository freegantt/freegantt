import { describe, expect, it, vi } from 'vitest';
import { PointerHover } from './pointer-hover.js';
import type { PointerHoverPorts } from './pointer-hover.js';
import { barId, entryId, rowId } from '../model/index.js';
import type { EntryId, RowId } from '../model/index.js';

// `PointerHover` is DOM-free: these tests drive its ports with literal fakes and never touch the
// shell.

function setup(rows: ReadonlyMap<EntryId, RowId> = new Map()) {
  const repaint = vi.fn();
  const ports: PointerHoverPorts = {
    rowIdForEntry: (id) => rows.get(id),
    repaint,
  };
  return { hover: new PointerHover(ports), repaint };
}

const a = barId(entryId('a'), 0);
const b = barId(entryId('b'), 0);

describe('PointerHover', () => {
  it('repaints once per new bar and skips a repeated report', () => {
    const { hover, repaint } = setup();
    hover.setBar(a);
    hover.setBar(a);
    hover.setBar(b);
    expect(repaint).toHaveBeenCalledTimes(2);
    expect(hover.paintedBarId).toBe(b);
  });

  it("answers the grid row first, then the hovered bar's own row", () => {
    const { hover } = setup(new Map([[entryId('a'), rowId('row-a')]]));
    hover.setBar(a);
    expect(hover.rowId).toBe(rowId('row-a'));
    hover.setRow(rowId('row-grid'));
    expect(hover.rowId).toBe(rowId('row-grid'));
  });

  it('clears the row on setRow(undefined) and falls back to the bar row', () => {
    const { hover, repaint } = setup(new Map([[entryId('a'), rowId('row-a')]]));
    hover.setBar(a);
    hover.setRow(rowId('row-grid'));
    hover.setRow(undefined);
    expect(hover.rowId).toBe(rowId('row-a'));
    expect(repaint).toHaveBeenCalledTimes(3);
    hover.setBar(undefined);
    expect(hover.rowId).toBeUndefined();
  });
});
