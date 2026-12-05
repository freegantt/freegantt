import { afterEach, describe, expect, it } from 'vitest';
import { Dataset, Gantt, entryId } from './index.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';

// The test project has no layout: every client box is zero. These tests give both panes a box, and
// they stub `elementFromPoint`. Real geometry is proved in the browser (`e2e/timeline-activate.spec.ts`).
describe('Gantt.hitTest', () => {
  const original = document.elementFromPoint.bind(document);
  afterEach(() => {
    document.elementFromPoint = original;
  });

  function mount() {
    const container = document.createElement('div');
    const dataset = new Dataset({ entries: sampleEntries, timeZone: 'UTC' });
    const gantt = new Gantt({ container, dataset });
    const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
    const grid = container.querySelector<HTMLElement>('.fg-grid-pane')!;
    for (const pane of [timeline, grid]) {
      Object.defineProperty(pane, 'clientWidth', { value: 400 });
      Object.defineProperty(pane, 'clientHeight', { value: 300 });
    }
    const stubElementAt = (element: Element | null) => {
      document.elementFromPoint = () => element;
    };
    return { container, gantt, timeline, grid, stubElementAt };
  }

  it('names the entry under the point on a bar', () => {
    const { container, gantt, stubElementAt } = mount();
    stubElementAt(container.querySelector('.fg-bar'));

    const hit = gantt.hitTest(5, 5);

    expect(hit?.pane).toBe('timeline');
    expect(hit?.entryId).toBe(entryId(sampleEntries[0]!.id));
    expect(hit?.instant).toBeDefined();
    gantt.destroy();
  });

  it('answers undefined on a scrollbar, outside the visible box of the pane', () => {
    const { timeline, gantt, stubElementAt } = mount();
    stubElementAt(timeline);

    expect(gantt.hitTest(5, 5)).toBeDefined();
    expect(gantt.hitTest(399, 299)).toBeDefined();
    expect(gantt.hitTest(401, 5)).toBeUndefined();
    expect(gantt.hitTest(5, 301)).toBeUndefined();
    gantt.destroy();
  });

  it('answers undefined on a grid scrollbar, outside the visible box of the grid pane', () => {
    const { grid, gantt, stubElementAt } = mount();
    stubElementAt(grid);

    expect(gantt.hitTest(5, 5)?.pane).toBe('grid');
    expect(gantt.hitTest(399, 299)?.pane).toBe('grid');
    expect(gantt.hitTest(401, 5)).toBeUndefined();
    expect(gantt.hitTest(5, 301)).toBeUndefined();
    gantt.destroy();
  });

  it('answers undefined over an element outside both panes', () => {
    const { container, gantt, stubElementAt } = mount();
    stubElementAt(container.querySelector('.fg-splitter'));

    expect(gantt.hitTest(5, 5)).toBeUndefined();
    gantt.destroy();
  });

  it('answers undefined after destroy', () => {
    const { timeline, gantt, stubElementAt } = mount();
    stubElementAt(timeline);
    gantt.destroy();

    expect(gantt.hitTest(5, 5)).toBeUndefined();
  });
});
