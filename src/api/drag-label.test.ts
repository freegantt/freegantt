import { describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import type { DragLabelContext, DragLabelResolver } from './index.js';

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function mount(dragLabel?: DragLabelResolver): { container: HTMLDivElement; gantt: Gantt } {
  const container = document.createElement('div');
  const dataset = new Dataset({
    timeZone: 'UTC',
    entries: [{ id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-03' }],
  });
  const gantt = new Gantt({ container, dataset, ...(dragLabel === undefined ? {} : { dragLabel }) });
  return { container, gantt };
}

/** Grabs the bar of `a` and drags it to `x`, and leaves the pointer down. */
async function dragBarTo(container: HTMLElement, x: number): Promise<void> {
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  timeline.setPointerCapture = () => undefined;
  timeline.releasePointerCapture = () => undefined;
  const bar = container.querySelector<HTMLElement>('.fg-bar[data-bar-id^="a"]')!;
  const original = document.elementFromPoint.bind(document);
  document.elementFromPoint = (px: number, py: number) => (px === 5 && py === 5 ? bar : original(px, py));
  timeline.dispatchEvent(new PointerEvent('pointerdown', { clientX: 5, clientY: 5, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: 8, clientY: 5, pointerId: 1 }));
  timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 5, pointerId: 1 }));
  await frame();
  await frame();
  document.elementFromPoint = original;
}

describe('dragLabel', () => {
  it('is undefined by default', () => {
    expect(mount().gantt.dragLabel).toBeUndefined();
  });

  it('reads back the option and an assignment', () => {
    const resolver: DragLabelResolver = () => 'x';
    const { gantt } = mount(resolver);
    expect(gantt.dragLabel).toBe(resolver);

    gantt.dragLabel = undefined;
    expect(gantt.dragLabel).toBeUndefined();
  });

  it('paints the app text in the Cursor line label during a drag', async () => {
    const seen: DragLabelContext[] = [];
    const { container } = mount((context) => {
      seen.push(context);
      return `moves ${context.entry.id}`;
    });

    await dragBarTo(container, 60);

    expect(container.querySelector('.fg-cursor-line-label')?.textContent).toBe('moves a');
    expect(seen.at(-1)?.kind).toBe('move');
  });

  it('a later assignment replaces the text of the next frame', async () => {
    const { container, gantt } = mount(() => 'first');
    gantt.dragLabel = () => 'second';

    await dragBarTo(container, 60);

    expect(container.querySelector('.fg-cursor-line-label')?.textContent).toBe('second');
  });
});

describe('DragLabelContext types', () => {
  it('edge is optional and a resolver cannot return a number', () => {
    const fine: DragLabelResolver = (context) => context.edge ?? 'none';
    // @ts-expect-error a number is not text
    const bad: DragLabelResolver = () => 1;
    expect([typeof fine, typeof bad]).toEqual(['function', 'function']);
  });
});
