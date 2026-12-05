// api/ — `hoverChange` and `hoveredEntryId` through a mounted Gantt. happy-dom has no layout, so
// `document.elementFromPoint` is the one stub. It stands in for what the pointer is over.

import { afterEach, describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import { definePlugin } from './define-plugin.js';
import type { HoverChange } from '../view/index.js';

const originalElementFromPoint = document.elementFromPoint.bind(document);
afterEach(() => {
  document.elementFromPoint = originalElementFromPoint;
});

const entries = [
  { id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-03' },
  { id: 'b', name: 'B', start: '2026-01-04', end: '2026-01-06' },
  { id: 'p', name: 'Parent', start: '2026-01-07', end: '2026-01-09' },
  { id: 'c', name: 'Child', parentId: 'p', start: '2026-01-07', end: '2026-01-09' },
];

function mount(options: { tree?: boolean } = {}) {
  const container = document.createElement('div');
  const dataset = new Dataset({ timeZone: 'UTC', entries });
  const gantt = new Gantt({
    container,
    dataset,
    ...(options.tree === true ? { rowSource: { source: 'entries', tree: true } } : {}),
  });
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  const changes: HoverChange[] = [];
  gantt.on('hoverChange', (change) => {
    changes.push(change);
  });
  return { container, dataset, gantt, timeline, changes };
}

/** The Gantt repaints on the next animation frame. */
const nextFrame = (): Promise<unknown> => new Promise((resolve) => requestAnimationFrame(resolve));

const barOf = (container: HTMLElement, id: string): HTMLElement =>
  container.querySelector<HTMLElement>(`.fg-bar[data-bar-id^="${id}:"]`)!;

function point(
  m: ReturnType<typeof mount>,
  over: Element | null,
  pointerType = 'mouse',
  type = 'pointermove',
): void {
  document.elementFromPoint = () => over;
  m.timeline.dispatchEvent(
    new PointerEvent(type, { clientX: 1, clientY: 5, pointerId: 1, pointerType, bubbles: true }),
  );
}

describe('Gantt hoveredEntryId and hoverChange', () => {
  it('reads the Entry under a mouse and reports each move', () => {
    const m = mount();
    expect(m.gantt.hoveredEntryId).toBeUndefined();

    point(m, barOf(m.container, 'a'));
    expect(m.gantt.hoveredEntryId).toBe('a');
    point(m, barOf(m.container, 'b'));
    point(m, null);

    expect(m.gantt.hoveredEntryId).toBeUndefined();
    expect(m.changes).toEqual([
      { from: undefined, to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: undefined },
    ]);
  });

  it('reports nothing for a touch', () => {
    const m = mount();
    point(m, barOf(m.container, 'a'), 'touch');
    expect(m.changes).toEqual([]);
    expect(m.gantt.hoveredEntryId).toBeUndefined();
  });

  it('reports a pen like a mouse, and a pointerleave as off every bar', () => {
    const m = mount();
    point(m, barOf(m.container, 'a'), 'pen');
    point(m, null, 'pen', 'pointerleave');
    expect(m.changes).toEqual([
      { from: undefined, to: 'a' },
      { from: 'a', to: undefined },
    ]);
  });

  it('a plugin hears hoverChange through ctx.events', () => {
    const container = document.createElement('div');
    const heard: HoverChange[] = [];
    const gantt = new Gantt({
      container,
      dataset: new Dataset({ timeZone: 'UTC', entries }),
      plugins: [
        definePlugin({
          id: 'demo.hover',
          view(ctx) {
            ctx.events.on('hoverChange', (change) => {
              heard.push(change);
            });
          },
        }),
      ],
    });
    const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
    document.elementFromPoint = () => container.querySelector<HTMLElement>('.fg-bar');
    timeline.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 1, clientY: 5, pointerType: 'mouse', bubbles: true }),
    );
    expect(heard).toEqual([{ from: undefined, to: 'a' }]);
    expect(gantt.hoveredEntryId).toBe('a');
  });

  it('fires to undefined when a removed Entry takes its hovered bar away', async () => {
    const m = mount();
    point(m, barOf(m.container, 'a'));
    m.dataset.entries.remove('a');
    await nextFrame();
    expect(m.changes.at(-1)).toEqual({ from: 'a', to: undefined });
    expect(m.gantt.hoveredEntryId).toBeUndefined();
  });

  it('fires to undefined when a collapse hides the hovered bar, and again when the pointer moves back', async () => {
    const m = mount({ tree: true });
    point(m, barOf(m.container, 'c'));
    m.gantt.collapsed = ['p'];
    await nextFrame();
    expect(m.changes.at(-1)).toEqual({ from: 'c', to: undefined });

    m.gantt.collapsed = [];
    await nextFrame();
    point(m, barOf(m.container, 'c'));
    expect(m.changes.at(-1)).toEqual({ from: undefined, to: 'c' });
  });
});
