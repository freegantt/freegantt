import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dataset, Gantt } from './index.js';
import type { GanttOptions } from './index.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';

// happy-dom does no layout. A recording observer stands in, and a test reports the label size itself.
class RecordingResizeObserver {
  static all: RecordingResizeObserver[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {
    RecordingResizeObserver.all.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  reportLabel(label: Element, blockSize: number): void {
    const entry = {
      target: label,
      contentBoxSize: [{ blockSize, inlineSize: 50 }],
      borderBoxSize: [{ blockSize, inlineSize: 50 }],
    } as unknown as ResizeObserverEntry;
    this.callback([entry], this);
  }
}

const LINE = 10;

/** happy-dom has no stylesheet cascade, so a label answers the line height the wrap rule sets. */
function giveLabelsALineHeight(): void {
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    element.classList.contains('fg-bar-label')
      ? ({ lineHeight: `${LINE}px` } as CSSStyleDeclaration)
      : original(element, pseudo),
  );
}

describe('Lane fit in a Gantt', () => {
  const mounted: Gantt[] = [];
  beforeEach(() => {
    RecordingResizeObserver.all = [];
    vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
  });
  afterEach(() => {
    for (const gantt of mounted.splice(0)) gantt.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mount(options: Partial<GanttOptions>) {
    const container = document.createElement('div');
    document.body.append(container);
    const dataset = new Dataset({ entries: sampleEntries, timeZone: 'UTC' });
    const gantt = new Gantt({
      container,
      dataset,
      barLabels: { policy: 'inside', wrap: true },
      ...options,
    });
    mounted.push(gantt);
    for (const pane of Array.from(
      container.querySelectorAll<HTMLElement>('.fg-timeline-pane, .fg-grid-pane'),
    )) {
      Object.defineProperty(pane, 'clientWidth', { value: 400 });
      Object.defineProperty(pane, 'clientHeight', { value: 10_000 });
    }
    return { container, gantt };
  }

  const labelObserver = () =>
    RecordingResizeObserver.all.find((observer) =>
      [...observer.targets].some((target) => target.classList.contains('fg-bar-label')),
    );
  const fitting = { laneCount: () => 1, laneOf: () => 0, height: 'fitLabels' as const };

  it('repaints the frame with the grown Lane after a label report', () => {
    const { container } = mount({ lanes: fitting });
    const label = container.querySelector<HTMLElement>('.fg-bar[data-label-wrap] > .fg-bar-label')!;
    giveLabelsALineHeight();
    const barHeightBefore = parseFloat(label.parentElement!.style.height);
    labelObserver()!.reportLabel(label, 3 * LINE);
    const grown = container.querySelector<HTMLElement>('.fg-bar[data-label-wrap]')!;
    expect(parseFloat(grown.style.height)).toBe(barHeightBefore + 2 * LINE);
  });

  it('creates no observer over labels without the fit rule', () => {
    const { container } = mount({ lanes: { laneCount: () => 1, laneOf: () => 0 } });
    expect(container.querySelector('[data-label-wrap]')).toBeNull();
    expect(labelObserver()).toBeUndefined();
  });

  it('paints the same DOM and geometry with wrap on as with wrap off, when no rule fits labels', () => {
    const lanes = { laneCount: () => 2, laneOf: (entry: { id: string }) => (entry.id.length % 2) as 0 | 1 };
    const wrapOff = mount({ lanes, barLabels: { policy: 'inside' } });
    const wrapOn = mount({ lanes, barLabels: { policy: 'inside', wrap: true } });
    // Each Gantt numbers its connector marker, so the number is not part of the comparison.
    const paintOf = (container: HTMLElement): string =>
      container.innerHTML.replace(/fg-connector-arrow-\d+/g, 'fg-connector-arrow');
    expect(paintOf(wrapOn.container)).toBe(paintOf(wrapOff.container));
    expect(wrapOn.container.querySelector('[data-label-wrap]')).toBeNull();
    expect(labelObserver()).toBeUndefined();
  });

  it('disconnects the observer when the rule stops fitting labels', async () => {
    const { container, gantt } = mount({ lanes: fitting });
    expect(labelObserver()).toBeDefined();
    gantt.lanes = { laneCount: () => 1, laneOf: () => 0 };
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(labelObserver()).toBeUndefined();
    expect(container.querySelector('[data-label-wrap]')).toBeNull();
  });
});
