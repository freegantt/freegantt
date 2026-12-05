import { describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import type { EntryMove } from '../view/index.js';

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function mount(options: { moveAxis?: 'single' | 'both'; reorder?: boolean } = {}): {
  container: HTMLDivElement;
  dataset: Dataset;
  gantt: Gantt;
  moves: EntryMove[];
} {
  const container = document.createElement('div');
  const dataset = new Dataset({
    timeZone: 'UTC',
    entries: [
      { id: 'p1', name: 'P1', start: '2026-01-01', end: '2026-01-20' },
      { id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-03', parentId: 'p1' },
      { id: 'p2', name: 'P2', start: '2026-01-01', end: '2026-01-20' },
      { id: 'b', name: 'B', start: '2026-01-05', end: '2026-01-07', parentId: 'p2' },
    ],
  });
  const gantt = new Gantt({
    container,
    dataset,
    ...(options.moveAxis === undefined ? {} : { moveAxis: options.moveAxis }),
    ...(options.reorder === undefined ? {} : { capabilities: { reorder: options.reorder } }),
  });
  const moves: EntryMove[] = [];
  gantt.on('entryMove', (move) => {
    moves.push(move);
  });
  return { container, dataset, gantt, moves };
}

const barOf = (container: HTMLElement, id: string): HTMLElement =>
  container.querySelector<HTMLElement>(`.fg-bar[data-bar-id^="${id}"]`)!;

/** Drags the bar of `a` from (5,5) to `(x, y)`. The pointer lands on the middle of the target row. */
async function dragBarTo(container: HTMLElement, x: number, y: number, release = true): Promise<void> {
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  timeline.setPointerCapture = () => undefined;
  timeline.releasePointerCapture = () => undefined;
  const bar = barOf(container, 'a');
  const original = document.elementFromPoint.bind(document);
  document.elementFromPoint = (px: number, py: number) => (px === 5 && py === 5 ? bar : original(px, py));
  timeline.dispatchEvent(new PointerEvent('pointerdown', { clientX: 5, clientY: 5, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: 8, clientY: 20, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1 }));
  await frame();
  if (release)
    timeline.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 1 }));
  await frame();
  document.elementFromPoint = original;
}

describe('moveAxis', () => {
  it("defaults to 'single', and reads back a constructor value and an assignment", () => {
    const first = mount();
    expect(first.gantt.moveAxis).toBe('single');
    const second = mount({ moveAxis: 'both' });
    expect(second.gantt.moveAxis).toBe('both');
    second.gantt.moveAxis = 'single';
    expect(second.gantt.moveAxis).toBe('single');
    first.gantt.destroy();
    second.gantt.destroy();
  });

  it('moves the bar to another row and another time in one undo step', async () => {
    const { container, dataset, gantt, moves } = mount({ moveAxis: 'both' });
    const before = dataset.entries.get('a')!.read('start');

    await dragBarTo(container, 120, 90);

    const move = moves.at(-1)!;
    expect(move.shiftsTime).toBe(true);
    expect(move.place).toBeDefined();
    expect(dataset.entries.get('a')!.read('parentId')).toBe('p2');
    expect(dataset.entries.get('a')!.read('start')).not.toBe(before);

    dataset.undo();
    expect(dataset.entries.get('a')!.read('parentId')).toBe('p1');
    expect(dataset.entries.get('a')!.read('start')).toBe(before);
    gantt.destroy();
  });

  it('leaves a drag dates-only after a rowSource switch and a reorder rule in the same tick', async () => {
    const { container, dataset, gantt, moves } = mount({ moveAxis: 'both' });
    const before = dataset.entries.get('a')!.read('start');
    gantt.rowSource = { source: 'entries', tree: true, sort: { field: 'name' } };
    gantt.setCapabilityRule('reorder', false);

    await dragBarTo(container, 120, 90);

    const move = moves.at(-1)!;
    expect(move.shiftsTime).toBe(true);
    expect(move.place).toBeUndefined();
    expect(move.entries.every((entry) => entry.place === undefined)).toBe(true);
    expect(dataset.entries.get('a')!.read('parentId')).toBe('p1');
    expect(dataset.entries.get('a')!.read('start')).not.toBe(before);
    gantt.destroy();
  });

  it('previews no other row while reorder is off', async () => {
    const { container, gantt } = mount({ moveAxis: 'both', reorder: false });

    await dragBarTo(container, 120, 80, false);

    expect(container.hasAttribute('data-drop')).toBe(false);
    expect(container.querySelector<HTMLElement>('.fg-drop-note')!.hidden).toBe(true);
    gantt.destroy();
  });

  it('follows clearCapabilityRule at the next drag with no re-mount', async () => {
    const { container, dataset, gantt, moves } = mount({ moveAxis: 'both' });
    gantt.setCapabilityRule('reorder', false);
    gantt.clearCapabilityRule('reorder');

    await dragBarTo(container, 120, 90);

    expect(moves.at(-1)?.place).toBeDefined();
    expect(dataset.entries.get('a')!.read('parentId')).toBe('p2');
    gantt.destroy();
  });

  it('follows an assigned capabilities object at the next drag with no re-mount', async () => {
    const { container, dataset, gantt, moves } = mount({ moveAxis: 'both' });
    const before = dataset.entries.get('a')!.read('start');
    gantt.capabilities = { reorder: false };

    await dragBarTo(container, 120, 90);

    expect(moves.at(-1)?.shiftsTime).toBe(true);
    expect(dataset.entries.get('a')!.read('start')).not.toBe(before);
    expect(moves.at(-1)?.place).toBeUndefined();
    expect(dataset.entries.get('a')!.read('parentId')).toBe('p1');
    gantt.destroy();
  });

  it("brings the axis lock back at the next drag after moveAxis = 'single'", async () => {
    const { container, gantt, moves } = mount({ moveAxis: 'both' });
    gantt.moveAxis = 'single';

    await dragBarTo(container, 8, 80);

    const move = moves.at(-1)!;
    expect(move.place).toBeDefined();
    expect(move.shiftsTime).toBe(false);
    gantt.destroy();
  });
});
