import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import { ScrollAxis } from '../layout/index.js';
import type { SnapSetting } from './index.js';

type ResizeObserverCallback = ConstructorParameters<typeof ResizeObserver>[0];

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}

  fire(size: { width: number; height: number }): void {
    this.#callback(
      [
        {
          contentBoxSize: [{ inlineSize: size.width, blockSize: size.height }],
        } as unknown as ResizeObserverEntry,
      ],
      this,
    );
  }
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** A pan larger than one day at the day preset, so a day snap reads it. */
const PAN_PX = 130;
const DRAG_PX = 40;

interface Mounted {
  container: HTMLDivElement;
  dataset: Dataset;
  gantt: Gantt;
  starts: string[];
}

function mountOn(
  scroll: ScrollAxis,
  paneWidth: number,
  options: { snap?: SnapSetting; labelled?: boolean } = {},
): Mounted {
  const container = document.createElement('div');
  const dataset = new Dataset({
    timeZone: 'UTC',
    entries: [
      { id: 'a', name: 'A', start: '2026-01-05', end: '2026-01-07' },
      { id: 'z', name: 'Z', start: '2026-04-01', end: '2026-04-10' },
    ],
  });
  const starts: string[] = [];
  const gantt = new Gantt({
    container,
    dataset,
    fit: 'preset',
    preset: 'day',
    scroll: { x: scroll },
    ...(options.snap === undefined ? {} : { snap: options.snap }),
    ...(options.labelled === true
      ? {
          dragLabel: (context) => {
            starts.push(context.start.toString());
            return 'drag';
          },
        }
      : {}),
  });
  FakeResizeObserver.instances.at(-1)!.fire({ width: paneWidth, height: 200 });
  return { container, dataset, gantt, starts };
}

/** Grabs the bar of `a` at x 5, then drags to `x`. The pointer stays down. */
async function dragTo(container: HTMLElement, x: number): Promise<void> {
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
  document.elementFromPoint = original;
}

async function release(container: HTMLElement, x: number): Promise<void> {
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  timeline.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: 5, pointerId: 1 }));
  await frame();
}

const startOfA = (dataset: Dataset): string => String(dataset.entries.get('a')!.read('start'));

/** Drops `a` after a plain drag of `travelPx` with no pan: what the pointer alone would write. */
async function dropWithoutPan(travelPx: number, snap?: SnapSetting): Promise<string> {
  const { container, dataset, gantt } = mountOn(new ScrollAxis(), 300, snap === undefined ? {} : { snap });
  await dragTo(container, 5 + travelPx);
  await release(container, 5 + travelPx);
  gantt.destroy();
  return startOfA(dataset);
}

/** Drops `a` after a drag of `DRAG_PX` and a pan of `PAN_PX` under a still pointer. */
async function dropAfterPan(snap?: SnapSetting): Promise<string> {
  const scroll = new ScrollAxis();
  const { container, dataset, gantt } = mountOn(scroll, 300, snap === undefined ? {} : { snap });
  await dragTo(container, 5 + DRAG_PX);
  scroll.panTo(PAN_PX);
  await frame();
  await release(container, 5 + DRAG_PX);
  gantt.destroy();
  return startOfA(dataset);
}

describe('a drag while the timeline pans (#717)', () => {
  beforeEach(() => {
    FakeResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('drops at the date under the pointer after a pan', async () => {
    const underPointer = await dropWithoutPan(DRAG_PX + PAN_PX);
    const pointerAlone = await dropWithoutPan(DRAG_PX);

    expect(underPointer).not.toBe(pointerAlone);
    expect(await dropAfterPan()).toBe(underPointer);
  });

  it('drops on the day under the pointer after a pan, with a day snap', async () => {
    const snap: SnapSetting = { unit: 'day', increment: 1 };
    const underPointer = await dropWithoutPan(DRAG_PX + PAN_PX, snap);
    const pointerAlone = await dropWithoutPan(DRAG_PX, snap);

    expect(underPointer).not.toBe(pointerAlone);
    expect(await dropAfterPan(snap)).toBe(underPointer);
  });

  it('moves the start the Cursor line label reports by the pan', async () => {
    const scroll = new ScrollAxis();
    const { container, gantt, starts } = mountOn(scroll, 300, { labelled: true });
    await dragTo(container, 5 + DRAG_PX);
    await frame();
    const beforePan = starts.at(-1);

    scroll.panTo(PAN_PX);
    // `panTo` previews at once, and the preview paints on the next animation frame.
    await frame();

    const atPan = starts.at(-1);
    gantt.destroy();
    const control = mountOn(new ScrollAxis(), 300, { labelled: true });
    await dragTo(control.container, 5 + DRAG_PX + PAN_PX);
    await frame();
    expect(atPan).not.toBe(beforePan);
    expect(atPan).toBe(control.starts.at(-1));
    control.gantt.destroy();
  });

  it('stops the travel at the extent of a shorter Gantt on a shared axis', async () => {
    const shared = new ScrollAxis();
    // A narrow pane gives the second Gantt a longer scroll range, so the shared axis reaches further.
    const shorter = mountOn(shared, 300, { labelled: true });
    const longer = mountOn(shared, 100);
    await dragTo(shorter.container, 5 + DRAG_PX);

    shared.panTo(1_000_000);
    // `panTo` previews at once, and the preview paints on the next animation frame.
    await frame();
    const atEnd = shorter.starts.at(-1);

    const alone = new ScrollAxis();
    const control = mountOn(alone, 300, { labelled: true });
    await dragTo(control.container, 5 + DRAG_PX);
    alone.panTo(1_000_000);
    await frame();

    expect(shared.state.max).toBeGreaterThan(alone.state.max);
    expect(atEnd).toBe(control.starts.at(-1));
    shorter.gantt.destroy();
    longer.gantt.destroy();
    control.gantt.destroy();
  });

  it('answers a hit on a shorter Gantt at its own extent on a shared axis', async () => {
    const shared = new ScrollAxis();
    const shorter = mountOn(shared, 300);
    const longer = mountOn(shared, 100);
    const alone = new ScrollAxis();
    const control = mountOn(alone, 300);
    shared.panTo(1_000_000);
    alone.panTo(1_000_000);
    await frame();

    const hitOf = (mounted: Mounted): unknown => {
      const timeline = mounted.container.querySelector<HTMLElement>('.fg-timeline-pane')!;
      // The test DOM has no layout, so the visible box of the pane needs a size.
      Object.defineProperty(timeline, 'clientWidth', { value: 300 });
      Object.defineProperty(timeline, 'clientHeight', { value: 200 });
      const original = document.elementFromPoint.bind(document);
      document.elementFromPoint = () => timeline;
      const hit = mounted.gantt.hitTest(5, 5);
      document.elementFromPoint = original;
      return hit?.instant;
    };

    expect(shared.state.max).toBeGreaterThan(alone.state.max);
    expect(hitOf(shorter)).toBeDefined();
    expect(hitOf(shorter)).toBe(hitOf(control));
    shorter.gantt.destroy();
    longer.gantt.destroy();
    control.gantt.destroy();
  });
});
