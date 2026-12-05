import { describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import type { EntryDragOut, EntryMove } from '../view/index.js';

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function mount(allowDragOut?: boolean): {
  container: HTMLDivElement;
  gantt: Gantt;
  moves: EntryMove[];
  dragOuts: EntryDragOut[];
} {
  const container = document.createElement('div');
  container.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 }) as DOMRect;
  const dataset = new Dataset({
    timeZone: 'UTC',
    entries: [
      { id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-03' },
      { id: 'b', name: 'B', start: '2026-01-05', end: '2026-01-07' },
    ],
  });
  const gantt = new Gantt({
    container,
    dataset,
    ...(allowDragOut === undefined ? {} : { allowDragOut }),
  });
  const moves: EntryMove[] = [];
  const dragOuts: EntryDragOut[] = [];
  gantt.on('entryMove', (move) => {
    moves.push(move);
  });
  gantt.on('entryDragOut', (out) => {
    dragOuts.push(out);
  });
  return { container, gantt, moves, dragOuts };
}

/** Drags the bar of `a` from (5,5) and releases at `(x, y)`. */
async function dragBarAndRelease(container: HTMLElement, x: number, y: number): Promise<void> {
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  timeline.setPointerCapture = () => undefined;
  timeline.releasePointerCapture = () => undefined;
  const bar = container.querySelector<HTMLElement>('.fg-bar[data-bar-id^="a"]')!;
  const original = document.elementFromPoint.bind(document);
  document.elementFromPoint = (px: number, py: number) => (px === 5 && py === 5 ? bar : original(px, py));
  timeline.dispatchEvent(new PointerEvent('pointerdown', { clientX: 5, clientY: 5, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 5, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1 }));
  await frame();
  timeline.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 1 }));
  await frame();
  document.elementFromPoint = original;
}

describe('allowDragOut', () => {
  it('is live and defaults to false', () => {
    const { gantt } = mount();
    expect(gantt.allowDragOut).toBe(false);
    gantt.allowDragOut = true;
    expect(gantt.allowDragOut).toBe(true);
    expect(mount(true).gantt.allowDragOut).toBe(true);
  });

  it('fires entryDragOut and writes nothing for a bar released outside the Gantt', async () => {
    const { container, gantt, moves, dragOuts } = mount(true);
    const before = gantt.dataset.entries.get('a')!.start;

    await dragBarAndRelease(container, 400, 5);

    expect(moves).toEqual([]);
    expect(dragOuts).toHaveLength(1);
    expect(dragOuts[0]!.entry.id).toBe('a');
    expect(dragOuts[0]!.entries.map((entry) => entry.id)).toEqual(['a']);
    expect(dragOuts[0]!.at).toEqual({ x: 400, y: 5 });
    expect(dragOuts[0]!.duration).toEqual({ value: 3, unit: 'day' });
    expect(gantt.dataset.entries.get('a')!.start).toEqual(before);
  });

  it('moves the bar as before when the release lands inside the Gantt', async () => {
    const { container, moves, dragOuts } = mount(true);

    await dragBarAndRelease(container, 60, 5);

    expect(dragOuts).toEqual([]);
    expect(moves).toHaveLength(1);
  });

  it('moves the bar as before when drag out is off', async () => {
    const { container, moves, dragOuts } = mount();

    await dragBarAndRelease(container, 400, 5);

    expect(dragOuts).toEqual([]);
    expect(moves).toHaveLength(1);
  });

  it('reads a value assigned after mount at the next drag', async () => {
    const { container, gantt, moves, dragOuts } = mount();
    gantt.allowDragOut = true;

    await dragBarAndRelease(container, 400, 5);

    expect(moves).toEqual([]);
    expect(dragOuts).toHaveLength(1);
  });
});
