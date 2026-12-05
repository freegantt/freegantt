import { afterEach, describe, expect, it } from 'vitest';
import { Dataset, Gantt, definePlugin } from './index.js';
import type { GanttEventMap, GanttOptions } from './index.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';

// The test project has no layout: every client box is zero. These tests give both panes a box, and
// they stub `elementFromPoint`. Real geometry is proved in the browser (`e2e/timeline-activate.spec.ts`).
describe('timelineActivate', () => {
  const original = document.elementFromPoint.bind(document);
  const mounted: Gantt[] = [];
  afterEach(() => {
    document.elementFromPoint = original;
    for (const gantt of mounted.splice(0)) gantt.destroy();
    document.body.replaceChildren();
  });

  function mount(options: Partial<GanttOptions> = {}) {
    const container = document.createElement('div');
    document.body.append(container);
    const dataset = new Dataset({ entries: sampleEntries, timeZone: 'UTC' });
    const gantt = new Gantt({ container, dataset, ...options });
    mounted.push(gantt);
    const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
    for (const pane of [timeline, container.querySelector<HTMLElement>('.fg-grid-pane')!]) {
      Object.defineProperty(pane, 'clientWidth', { value: 400 });
      Object.defineProperty(pane, 'clientHeight', { value: 10_000 });
    }
    const fired: GanttEventMap['timelineActivate'][] = [];
    gantt.on('timelineActivate', (payload) => {
      fired.push(payload);
    });
    const elementAt = (element: Element | null) => {
      document.elementFromPoint = () => element;
    };
    elementAt(timeline);
    const clickAt = (x: number, y: number, detail = 1) => {
      const pointer = { clientX: x, clientY: y, pointerId: 1, bubbles: true };
      timeline.dispatchEvent(new PointerEvent('pointerdown', pointer));
      timeline.dispatchEvent(new PointerEvent('pointerup', pointer));
      timeline.dispatchEvent(
        new MouseEvent('click', { clientX: x, clientY: y, detail, bubbles: true, cancelable: true }),
      );
    };
    return { container, dataset, gantt, timeline, fired, elementAt, clickAt };
  }

  it('fires with the row and the exact instant on a click on empty timeline', () => {
    const { gantt, fired, clickAt } = mount();
    const expected = gantt.hitTest(40, 5);

    clickAt(40, 5);

    expect(fired).toEqual([{ rowId: expected!.rowId, instant: expected!.instant, cause: 'click' }]);
  });

  it('does not fire on a bar', () => {
    const { container, fired, elementAt, clickAt } = mount();
    elementAt(container.querySelector('.fg-bar'));

    clickAt(40, 5);

    expect(fired).toEqual([]);
  });

  it('does not fire past the last row', () => {
    const { fired, clickAt } = mount();

    clickAt(40, 9_000);

    expect(fired).toEqual([]);
  });

  it('does not fire outside the timeline pane', () => {
    const { container, fired, elementAt, clickAt } = mount();
    elementAt(container.querySelector('.fg-splitter'));

    clickAt(40, 5);

    expect(fired).toEqual([]);
  });

  it('does not fire on a connector line', () => {
    const { container, fired, elementAt, clickAt } = mount();
    const line = document.createElement('div');
    line.className = 'fg-connector';
    line.dataset['connectorId'] = 'link-1';
    container.querySelector('.fg-timeline-pane')!.append(line);
    elementAt(line);

    clickAt(40, 5);

    expect(fired).toEqual([]);
  });

  it('does not fire in the header band', () => {
    const { container, fired, clickAt } = mount();
    Object.defineProperty(container.querySelector('.fg-grid-spacer')!, 'offsetHeight', { value: 40 });

    clickAt(40, 5);

    expect(fired).toEqual([]);
  });

  it('does not fire on a connect port of a bar', () => {
    const connecting = definePlugin({
      id: 'test.connect',
      view(ctx) {
        ctx.view.onConnect(() => undefined);
      },
    });
    const { container, timeline, fired, elementAt, clickAt } = mount({ plugins: [connecting] });
    elementAt(container.querySelector('.fg-bar'));
    timeline.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 5, bubbles: true }));
    const port = Array.from(container.querySelectorAll<HTMLElement>('.fg-connector-port')).find(
      (candidate) => !candidate.hidden,
    );
    expect(port).toBeDefined();
    elementAt(port ?? null);

    clickAt(40, 5);

    expect(fired).toEqual([]);
  });

  it('names the lane under the click when the row has Lanes', () => {
    const { fired, clickAt } = mount({ lanes: { laneCount: () => 2, laneOf: () => 0 } });

    clickAt(40, 5);
    clickAt(40, 60);

    expect(fired.map((payload) => payload.lane)).toEqual([0, 1]);
    expect(fired[1]?.rowId).toBe(fired[0]?.rowId);
  });

  it('fires once for a double-click in click mode', () => {
    const { fired, clickAt, timeline } = mount();

    clickAt(40, 5, 1);
    clickAt(40, 5, 2);
    timeline.dispatchEvent(new MouseEvent('dblclick', { clientX: 40, clientY: 5, detail: 2, bubbles: true }));

    expect(fired.map((payload) => payload.cause)).toEqual(['click']);
  });

  it('fires only on dblclick in dblclick mode', () => {
    const { fired, clickAt, timeline } = mount({ pointerActivation: 'dblclick' });

    clickAt(40, 5, 1);
    clickAt(40, 5, 2);
    timeline.dispatchEvent(new MouseEvent('dblclick', { clientX: 40, clientY: 5, detail: 2, bubbles: true }));

    expect(fired.map((payload) => payload.cause)).toEqual(['dblclick']);
  });

  it('clears the selection before it fires', () => {
    const { gantt, clickAt } = mount();
    gantt.selectedEntryIds = [sampleEntries[0]!.id];
    let selectionWhenFired: readonly unknown[] | undefined;
    gantt.on('timelineActivate', () => {
      selectionWhenFired = gantt.selectedEntryIds;
    });

    clickAt(40, 5);

    expect(selectionWhenFired).toEqual([]);
  });

  it('fires after a document click listener ran', () => {
    const { fired, clickAt } = mount();
    const seen: number[] = [];
    document.addEventListener('click', () => seen.push(fired.length), { once: true });

    clickAt(40, 5);

    expect(seen).toEqual([0]);
    expect(fired).toHaveLength(1);
  });

  it('with no handler, an empty click only clears the selection', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const gantt = new Gantt({ container, dataset: new Dataset({ entries: sampleEntries, timeZone: 'UTC' }) });
    mounted.push(gantt);
    gantt.selectedEntryIds = [sampleEntries[0]!.id];
    const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
    document.elementFromPoint = () => timeline;
    const pointer = { clientX: 5, clientY: 5, pointerId: 1, bubbles: true };

    timeline.dispatchEvent(new PointerEvent('pointerdown', pointer));
    timeline.dispatchEvent(new PointerEvent('pointerup', pointer));
    timeline.dispatchEvent(new MouseEvent('click', { clientX: 5, clientY: 5, detail: 1, bubbles: true }));

    expect(gantt.selectedEntryIds).toEqual([]);
  });
});
