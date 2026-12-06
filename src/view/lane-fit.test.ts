import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { barId, entryId, rowId } from '../model/index.js';
import type { BarId, ChangeSet, EntryId } from '../model/index.js';
import type { FrameBar } from '../layout/index.js';
import { LaneFit } from './lane-fit.js';
import type { LaneFitPorts } from './lane-fit.js';

// happy-dom does no layout, so a fake observer reports the sizes a test chooses.
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly targets = new Set<Element>();
  readonly observed: Element[] = [];
  readonly #callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    FakeResizeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
    this.observed.push(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  report(target: Element, contentBlock: number, border = { inline: 50, block: contentBlock }): void {
    this.#deliver([{ target, contentBlock, border }]);
  }
  reportBatch(targets: readonly Element[], contentBlock: number): void {
    this.#deliver(
      targets.map((target) => ({ target, contentBlock, border: { inline: 50, block: contentBlock } })),
    );
  }
  #deliver(
    reports: readonly { target: Element; contentBlock: number; border: { inline: number; block: number } }[],
  ): void {
    const entries = reports.map(({ target, contentBlock, border }) => ({
      target,
      contentBoxSize: [{ blockSize: contentBlock, inlineSize: 50 }],
      borderBoxSize: [{ blockSize: border.block, inlineSize: border.inline }],
    })) as unknown as ResizeObserverEntry[];
    this.#callback(entries, this);
  }
}

const LINE = 12;

interface Harness {
  readonly fit: LaneFit;
  readonly pane: HTMLElement;
  readonly relayout: ReturnType<typeof vi.fn>;
  readonly requestPaint: ReturnType<typeof vi.fn>;
  readonly previewed: Set<BarId>;
  readonly lanes: Map<EntryId, number>;
}

function harness(): Harness {
  const pane = document.createElement('div');
  document.body.append(pane);
  const relayout = vi.fn();
  const requestPaint = vi.fn();
  const previewed = new Set<BarId>();
  const lanes = new Map<EntryId, number>();
  const ports: LaneFitPorts = {
    pane,
    relayout,
    requestPaint,
    isPreviewed: (id) => previewed.has(id),
    laneOf: (id) => lanes.get(id),
  };
  return {
    fit: new LaneFit(ports, FakeResizeObserver),
    pane,
    relayout,
    requestPaint,
    previewed,
    lanes,
  };
}

function frameBar(id: string, row = 'r1', lane = 0): FrameBar {
  return { id: barId(entryId(id)), entryId: entryId(id), rowId: rowId(row), lane } as FrameBar;
}

/** Paints a Bar node with a wrapping label, as `render/dom` does. */
function paint(h: Harness, id: string, wraps = true): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'fg-bar';
  bar.setAttribute('data-bar-id', barId(entryId(id)));
  if (wraps) bar.setAttribute('data-label-wrap', '');
  const label = document.createElement('span');
  label.className = 'fg-bar-label';
  bar.append(label);
  h.pane.append(bar);
  return label;
}

function observerOf(): FakeResizeObserver {
  return FakeResizeObserver.instances[0]!;
}

function growthOf(h: Harness, id: string): readonly number[] | undefined {
  return h.fit.growth.get(rowId(id));
}

function changeSet(parts: Partial<Pick<ChangeSet, 'removed' | 'updated'>>): ChangeSet {
  return { removed: [], updated: [], added: [], ...parts } as unknown as ChangeSet;
}

beforeEach(() => {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ lineHeight: `${LINE}px` } as CSSStyleDeclaration);
  FakeResizeObserver.instances.length = 0;
  document.body.replaceChildren();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LaneFit', () => {
  it('grows the Lane by the label height past its own line height', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 3 * LINE);
    expect(growthOf(h, 'r1')).toEqual([2 * LINE]);
    expect(h.relayout).toHaveBeenCalledTimes(1);
  });

  it('adds no growth for a one-line label', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, LINE);
    expect(h.fit.growth.size).toBe(0);
    expect(h.relayout).not.toHaveBeenCalled();
  });

  it('reads the content box, so a padding-block on the label adds no growth', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, LINE, { inline: 50, block: LINE + 20 });
    expect(h.fit.growth.size).toBe(0);
  });

  it('keeps the old measurement on a zero-size report', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    observerOf().report(label, 0, { inline: 0, block: 0 });
    expect(growthOf(h, 'r1')).toEqual([LINE]);
  });

  it('stores growth 0 for a whitespace label', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    observerOf().report(label, 0, { inline: 8, block: 0 });
    expect(h.fit.growth.size).toBe(0);
  });

  it('drops the measurement of a painted Bar that has no wrapping label', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    label.parentElement!.removeAttribute('data-label-wrap');
    h.fit.track([frameBar('e1')]);
    expect(h.fit.growth.size).toBe(0);
    expect(h.requestPaint).toHaveBeenCalled();
  });

  it('keeps the measurement of a Bar that is no longer painted, and stops observing its label', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    label.parentElement!.remove();
    h.fit.track([]);
    expect(growthOf(h, 'r1')).toEqual([LINE]);
    expect(observerOf().targets.has(label)).toBe(false);
  });

  it('ignores a report for a node it no longer tracks', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    label.parentElement!.remove();
    h.fit.track([]);
    observerOf().report(label, 3 * LINE);
    expect(h.fit.growth.size).toBe(0);
    expect(h.relayout).not.toHaveBeenCalled();
  });

  it('relayouts once for a batch of reports', () => {
    const h = harness();
    const first = paint(h, 'e1');
    const second = paint(h, 'e2');
    h.fit.track([frameBar('e1', 'r1'), frameBar('e2', 'r2')]);
    observerOf().reportBatch([first, second], 2 * LINE);
    expect(h.fit.growth.size).toBe(2);
    expect(h.relayout).toHaveBeenCalledTimes(1);
  });

  it('does not relayout for a report that changes no growth', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    observerOf().report(label, 2 * LINE);
    expect(h.relayout).toHaveBeenCalledTimes(1);
  });

  it('observes a label that mounted during a report in the next frame', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    let late: HTMLElement | undefined;
    h.relayout.mockImplementation(() => {
      late = paint(h, 'e2');
      h.fit.track([frameBar('e1'), frameBar('e2', 'r2')]);
    });
    observerOf().report(label, 2 * LINE);
    expect(observerOf().targets.has(late!)).toBe(false);
    expect(h.requestPaint).toHaveBeenCalled();
    h.fit.track([frameBar('e1'), frameBar('e2', 'r2')]);
    expect(observerOf().targets.has(late!)).toBe(true);
  });

  it('ignores a report for a previewed Bar and measures it again after the preview', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    h.previewed.add(barId(entryId('e1')));
    observerOf().report(label, 3 * LINE);
    expect(h.fit.growth.size).toBe(0);
    h.fit.track([frameBar('e1')]);
    const observedBefore = observerOf().observed.length;
    h.previewed.clear();
    h.fit.track([frameBar('e1')]);
    expect(observerOf().observed.length).toBe(observedBefore + 1);
  });

  it('forgets the Entries of a ChangeSet and measures their painted labels again', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    h.fit.forgetEntries(
      changeSet({
        updated: [{ store: 'entries', id: entryId('e1'), field: 'name', from: 'a', to: 'b' }] as never,
      }),
    );
    expect(h.fit.growth.size).toBe(0);
    const observedBefore = observerOf().observed.length;
    h.fit.track([frameBar('e1')]);
    expect(observerOf().observed.length).toBe(observedBefore + 1);
  });

  it('keeps the growth of an Entry when only a plugin-store row changes', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    h.fit.forgetEntries(
      changeSet({ updated: [{ store: 'locks', id: entryId('e1'), from: false, to: true }] as never }),
    );
    expect(growthOf(h, 'r1')).toEqual([LINE]);
  });

  it('keeps every measurement when the rule changes, and reads each Entry lane again', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1', 'r1', 0)]);
    observerOf().report(label, 2 * LINE);
    h.lanes.set(entryId('e1'), 1);
    h.fit.regroup();
    expect(growthOf(h, 'r1')).toEqual([0, LINE]);
  });

  it('disconnects and forgets everything on destroy', () => {
    const h = harness();
    const label = paint(h, 'e1');
    h.fit.track([frameBar('e1')]);
    observerOf().report(label, 2 * LINE);
    h.fit.destroy();
    expect(observerOf().targets.size).toBe(0);
    expect(h.fit.growth.size).toBe(0);
  });

  it('creates no observer until a wrapping label paints', () => {
    const h = harness();
    paint(h, 'e1', false);
    h.fit.track([frameBar('e1')]);
    expect(FakeResizeObserver.instances).toHaveLength(0);
  });
});
