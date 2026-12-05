import { describe, expect, it, vi } from 'vitest';
import { PointerHover } from './pointer-hover.js';
import type { PointerHoverPorts } from './pointer-hover.js';
import { barId, entryId, rowId } from '../model/index.js';
import type { EntryId, RowId } from '../model/index.js';

// `PointerHover` is DOM-free: these tests drive its ports with literal fakes and never touch the
// shell.

function setup(rows: ReadonlyMap<EntryId, RowId> = new Map()) {
  const calls: string[] = [];
  const repaint = vi.fn(() => calls.push('repaint'));
  const announced: { from: EntryId | undefined; to: EntryId | undefined }[] = [];
  const ports: PointerHoverPorts = {
    rowIdForEntry: (id) => rows.get(id),
    repaint,
    announce: (from, to) => {
      calls.push('announce');
      announced.push({ from, to });
    },
  };
  return { hover: new PointerHover(ports), repaint, announced, calls };
}

const a = barId(entryId('a'), 0);
const b = barId(entryId('b'), 0);

describe('PointerHover', () => {
  it('repaints once per new bar and skips a repeated report', () => {
    const { hover, repaint } = setup();
    hover.setBar(a, 'mouse');
    hover.setBar(a, 'mouse');
    hover.setBar(b, 'mouse');
    expect(repaint).toHaveBeenCalledTimes(2);
    expect(hover.paintedBarId).toBe(b);
  });

  it("answers the grid row first, then the hovered bar's own row", () => {
    const { hover } = setup(new Map([[entryId('a'), rowId('row-a')]]));
    hover.setBar(a, 'mouse');
    expect(hover.rowId).toBe(rowId('row-a'));
    hover.setRow(rowId('row-grid'));
    expect(hover.rowId).toBe(rowId('row-grid'));
  });

  it('clears the row on setRow(undefined) and falls back to the bar row', () => {
    const { hover, repaint } = setup(new Map([[entryId('a'), rowId('row-a')]]));
    hover.setBar(a, 'mouse');
    hover.setRow(rowId('row-grid'));
    hover.setRow(undefined);
    expect(hover.rowId).toBe(rowId('row-a'));
    expect(repaint).toHaveBeenCalledTimes(3);
    hover.setBar(undefined, 'mouse');
    expect(hover.rowId).toBeUndefined();
  });

  it('announces the new Entry when a mouse moves onto a bar', () => {
    const { hover, announced } = setup();
    hover.setBar(a, 'mouse');
    hover.setBar(b, 'pen');
    expect(announced).toEqual([
      { from: undefined, to: entryId('a') },
      { from: entryId('a'), to: entryId('b') },
    ]);
    expect(hover.reportedEntryId).toBe(entryId('b'));
  });

  it('announces undefined when the pointer leaves every bar', () => {
    const { hover, announced } = setup();
    hover.setBar(a, 'mouse');
    hover.setBar(undefined, 'mouse');
    expect(announced[1]).toEqual({ from: entryId('a'), to: undefined });
    expect(hover.reportedEntryId).toBeUndefined();
  });

  it('stays silent when a touch moves over a bar, and still repaints', () => {
    const { hover, announced, repaint } = setup();
    hover.setBar(a, 'touch');
    expect(announced).toEqual([]);
    expect(repaint).toHaveBeenCalledTimes(1);
    expect(hover.paintedBarId).toBe(a);
    expect(hover.reportedEntryId).toBeUndefined();
  });

  it('stays silent when the pointer moves between two bars of one Entry', () => {
    const { hover, announced } = setup();
    hover.setBar(barId(entryId('a'), 0), 'mouse');
    hover.setBar(barId(entryId('a'), 1), 'mouse');
    expect(announced).toHaveLength(1);
  });

  it('stays silent on a repeated report of the same bar', () => {
    const { hover, announced } = setup();
    hover.setBar(a, 'mouse');
    hover.setBar(a, 'mouse');
    expect(announced).toHaveLength(1);
  });

  it('derives no Entry id while the hovered bar stays the same', () => {
    const { hover } = setup();
    hover.setBar(a, 'mouse');
    const entryOf = vi.spyOn(hover, 'reportedEntryId', 'get');
    hover.setBar(a, 'mouse');
    expect(entryOf).not.toHaveBeenCalled();
  });

  it('announces undefined when the frame stops drawing the hovered bar, and keeps the paint', () => {
    const { hover, announced, repaint } = setup();
    hover.setBar(a, 'mouse');
    repaint.mockClear();
    hover.forgetUndrawnBar((id) => id !== a);
    expect(announced[1]).toEqual({ from: entryId('a'), to: undefined });
    expect(hover.paintedBarId).toBe(a);
    expect(repaint).not.toHaveBeenCalled();
  });

  it('keeps the hover while the frame still draws the bar', () => {
    const { hover, announced } = setup();
    hover.setBar(a, 'mouse');
    hover.forgetUndrawnBar(() => true);
    expect(announced).toHaveLength(1);
  });

  it('announces a redrawn bar again on the next report, though the paint is unchanged', () => {
    const { hover, announced } = setup();
    hover.setBar(a, 'mouse');
    hover.forgetUndrawnBar(() => false);
    hover.setBar(a, 'mouse');
    expect(announced.at(-1)).toEqual({ from: undefined, to: entryId('a') });
  });

  it('repaints before it announces', () => {
    const { hover, calls } = setup();
    hover.setBar(a, 'mouse');
    expect(calls).toEqual(['repaint', 'announce']);
  });
});
