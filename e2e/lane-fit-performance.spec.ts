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

// Measured 16.8 ms with the fit on and off: one 60 Hz frame, so the fit adds no scroll cost.
// Frame times come in whole 16.7 ms frames, and a loaded machine measured 50 ms, so the limit
// sits at four frames: three would fail on the noise alone.
const SCROLL_FRAME_P95_LIMIT_MS = 67;
// Measured about 62 ms with the fit on and off.
const ZOOM_FRAME_P95_LIMIT_MS = 190;
// Measured about 350 ms with the fit on (355 ms off).
const FIRST_PAINT_LIMIT_MS = 1050;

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

  test('the first paint stays under budget', async ({ page }) => {
    await openDenseLanes(page);
    const readout = await page.locator('#paint-readout').innerText();
    const firstPaintMs = Number(/([\d.]+) ms/.exec(readout)![1]);
    console.log(`first paint ${firstPaintMs} ms`);
    expect(firstPaintMs).toBeLessThanOrEqual(FIRST_PAINT_LIMIT_MS);
  });

  test('a scroll frame stays under budget', async ({ page }) => {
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
    expect(scrollP95).toBeLessThanOrEqual(SCROLL_FRAME_P95_LIMIT_MS);
  });

  test('a zoom frame stays under budget', async ({ page }) => {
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
    expect(zoomP95).toBeLessThanOrEqual(ZOOM_FRAME_P95_LIMIT_MS);
  });
});
