import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// harness/performance.ts in its dense Lane mode: 10,000 crew Rows, each drawing BARS_PER_ROW
// one-day Bars in two Lanes that grow to hold a wrapped label. The budgets below keep the cost of
// measuring painted labels visible. Each limit is about 3x the value measured on the dev machine
// (headless Chromium), so a slow runner passes and a real regression does not.
//
// Frame times are `requestAnimationFrame` intervals: headless Chromium paces them at 60 Hz, so a
// frame that does no work still reads about 16.7 ms.

const CREW_ROWS = 10_000;
// 20, not 200: the page builds every Entry before it paints, and at 200 Bars a Row (2,000,000
// Entries) the Dataset build alone takes about 15 s. That cost belongs to the Dataset, not to the
// Lane fit, and it would bury the first-paint number this spec guards.
const BARS_PER_ROW = 20;
const DENSE_LANES_URL = `/performance.html?count=${CREW_ROWS}&lanes=fitLabels&barsPerRow=${BARS_PER_ROW}`;

const SCROLL_FRAMES = 90;
const SCROLL_STEP_PX = 300;
const ZOOM_STEPS = 20;

// Scroll frame p95, three runs per engine with the fit on. A frame that mounts new wrapping labels
// lays out twice: once to paint them, once more after the observer grows their Lanes.
// - Chromium: 16.7 to 16.8 ms on the dev machine and on CI. With the fit off: 16.7 ms.
// - Firefox: 17.2 ms on the dev machine, 50 ms on CI. With the fit off: 17.2 to 49 ms.
// - WebKit: 46 to 67 ms on the dev machine, 132 to 158 ms on CI. With the fit off: 51 to 69 ms.
// Chromium and Firefox pace frames at 60 Hz, so a frame time is a whole number of 16.7 ms frames.
// A loaded machine reads three frames, so their limit is four frames. WebKit does not pace its
// frames, and its fit-off scroll is as slow as its fit-on scroll, so its limit is about 3x its
// dev-machine value.
const SCROLL_FRAME_P95_LIMIT_MS = { chromium: 67, firefox: 67, webkit: 170 } as const;
// Zoom frame p95, three runs per engine on the dev machine. The fit adds no measurable cost:
// the fit-on and fit-off ranges overlap in every engine.
// - Chromium: about 62 ms with the fit on and off. 110 ms on CI.
// - Firefox: 86 to 108 ms with the fit on, 118 to 155 ms off. 196 to 216 ms on CI.
// - WebKit: 146 to 227 ms with the fit on, 136 to 187 ms off.
// Each limit is about 1.5x the slowest value seen, so a slow runner passes and a real regression
// does not.
const ZOOM_FRAME_P95_LIMIT_MS = { chromium: 190, firefox: 330, webkit: 450 } as const;
// First paint, three runs per engine on the dev machine. The fit adds no measurable cost.
// - Chromium: about 350 ms with the fit on and off. 584 ms on CI.
// - Firefox: 564 to 576 ms with the fit on, 552 to 780 ms off. 886 to 1165 ms on CI, so the limit
//   carries CI headroom.
// - WebKit: 677 to 956 ms with the fit on, 658 to 1932 ms off. 1238 to 1307 ms on CI.
const FIRST_PAINT_LIMIT_MS = { chromium: 1050, firefox: 1500, webkit: 2000 } as const;

function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;
}

async function openDenseLanes(page: Page): Promise<void> {
  await page.goto(DENSE_LANES_URL);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await expect(page.locator('#paint-readout')).toContainText(/First paint: [\d.]+ ms/);
  // The budgets mean nothing if the fit is off: a wrapping label must be painted.
  await expect(page.locator('#gantt .fg-bar[data-label-wrap]').first()).toBeVisible();
}

test.describe('Lane fit at 10,000 crew Rows', () => {
  test.setTimeout(120_000);

  test('the first paint stays under budget', async ({ page, browserName }) => {
    await openDenseLanes(page);
    const readout = await page.locator('#paint-readout').innerText();
    const firstPaintMs = Number(/([\d.]+) ms/.exec(readout)![1]);
    console.log(`first paint ${firstPaintMs} ms`);
    expect(firstPaintMs).toBeLessThanOrEqual(FIRST_PAINT_LIMIT_MS[browserName]);
  });

  test('a scroll frame stays under budget', async ({ page, browserName }) => {
    await openDenseLanes(page);
    const frameMs = await page.evaluate(
      async ({ frames, step }) => {
        const pane = document.querySelector<HTMLElement>('#gantt .fg-timeline-pane')!;
        const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const samples: number[] = [];
        let previous = await nextFrame();
        for (let i = 0; i < frames; i += 1) {
          pane.scrollTop += step;
          const now = await nextFrame();
          samples.push(now - previous);
          previous = now;
        }
        return samples;
      },
      { frames: SCROLL_FRAMES, step: SCROLL_STEP_PX },
    );
    const scrollP95 = p95(frameMs);
    console.log(`scroll frame p95 ${scrollP95.toFixed(1)} ms over ${frameMs.length} frames`);
    expect(scrollP95).toBeLessThanOrEqual(SCROLL_FRAME_P95_LIMIT_MS[browserName]);
  });

  test('a zoom frame stays under budget', async ({ page, browserName }) => {
    await openDenseLanes(page);
    const frameMs = await page.evaluate(async (steps) => {
      const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      // A message-channel task runs right after the frame's paint, so it ends the zoom's frame.
      const afterPaint = () =>
        new Promise<void>((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(null);
        });
      const gantt = window.__gantt;
      const samples: number[] = [];
      await nextFrame();
      for (let i = 0; i < steps; i += 1) {
        const started = performance.now();
        if (i % 2 === 0) gantt.zoomIn();
        else gantt.zoomOut();
        await nextFrame();
        await afterPaint();
        samples.push(performance.now() - started);
      }
      return samples;
    }, ZOOM_STEPS);
    const zoomP95 = p95(frameMs);
    console.log(`zoom frame p95 ${zoomP95.toFixed(1)} ms over ${frameMs.length} zooms`);
    expect(zoomP95).toBeLessThanOrEqual(ZOOM_FRAME_P95_LIMIT_MS[browserName]);
  });
});
