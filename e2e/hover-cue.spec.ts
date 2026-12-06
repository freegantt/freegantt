import { test, expect, type Page } from '@playwright/test';

// The dashed cue under the mouse on an empty day of the segments row. It moves with the mouse
// through `hitTest` and `ctx.view.refreshDecorations`. It stays off bars, other rows and touch.

declare global {
  interface Window {
    __dataset: import('freegantt').Dataset;
  }
}

const CUE = '#gantt .demo-hover-cue';

/** Shows the cue on an empty day. A later move that draws nothing must then remove it, which
 *  proves the plugin ran. The cue leaves on the next animation frame, so `toHaveCount(0)` waits
 *  for that paint and a plugin that ignored the move would fail. */
async function showCueOnEmptyDay(page: Page, rowId: string): Promise<{ xs: number[]; y: number }> {
  const points = await emptyPoints(page, rowId);
  await page.mouse.move(points.xs[0]!, points.y);
  await expect(page.locator(CUE)).toHaveCount(1);
  return points;
}

async function openPage(page: Page): Promise<void> {
  await page.goto('/hierarchy-and-timeline.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
}

async function segmentsRowId(page: Page): Promise<string> {
  return page.evaluate(
    () => window.__dataset.entries.all.find((entry) => entry.read('showDaysOnRow') === true)!.id,
  );
}

/** Client x positions on the Row band with no bar under them, plus the band's middle y. */
async function emptyPoints(page: Page, rowId: string): Promise<{ xs: number[]; y: number }> {
  const found = await page.evaluate((id) => {
    const band = document.querySelector<HTMLElement>(`#gantt .fg-row-band[data-row-id="${id}"]`)!;
    const pane = document.querySelector<HTMLElement>('#gantt .fg-timeline-pane')!;
    const rect = band.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    const xs: number[] = [];
    for (let x = paneRect.left + 20; x < paneRect.right - 40; x += 6) {
      const element = document.elementFromPoint(x, y);
      if (element !== null && pane.contains(element) && element.closest('.fg-bar') === null) xs.push(x);
    }
    return { xs, y };
  }, rowId);
  expect(found.xs.length).toBeGreaterThan(0);
  return found;
}

test('a dashed cell follows the mouse over empty days of the segments row', async ({ page }) => {
  await openPage(page);
  const { xs, y } = await emptyPoints(page, await segmentsRowId(page));
  const first = xs[0]!;
  const farther = xs[xs.length - 1]!;

  await page.mouse.move(first, y);
  await expect(page.locator(CUE)).toHaveCount(1);
  const before = await page.locator(CUE).boundingBox();

  await page.mouse.move(farther, y);
  await expect.poll(async () => (await page.locator(CUE).boundingBox())?.x).not.toBe(before?.x);
  await expect(page.locator(CUE)).toHaveCount(1);
});

test('the cue leaves with the mouse', async ({ page }) => {
  await openPage(page);
  const { xs, y } = await emptyPoints(page, await segmentsRowId(page));
  await page.mouse.move(xs[0]!, y);
  await expect(page.locator(CUE)).toHaveCount(1);

  await page.mouse.move(5, 5);

  await expect(page.locator(CUE)).toHaveCount(0);
});

test('no cue over a bar', async ({ page }) => {
  await openPage(page);
  await showCueOnEmptyDay(page, await segmentsRowId(page));
  const box = (await page.locator('#gantt .fg-bar:not(.fg-bar-summary)').first().boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  await expect(page.locator(CUE)).toHaveCount(0);
});

test('no cue on a row that adds nothing', async ({ page }) => {
  await openPage(page);
  const otherRowId = await page.evaluate(
    () =>
      window.__dataset.entries.all.find((entry) => entry.read('showDaysOnRow') !== true && entry.start)!.id,
  );
  await showCueOnEmptyDay(page, await segmentsRowId(page));
  const { xs, y } = await emptyPoints(page, otherRowId);

  await page.mouse.move(xs[0]!, y);

  await expect(page.locator(CUE)).toHaveCount(0);
});

test('no cue for a touch pointer', async ({ page }) => {
  await openPage(page);
  const { xs, y } = await showCueOnEmptyDay(page, await segmentsRowId(page));

  await page.evaluate(
    ({ x, py }) => {
      const target = document.elementFromPoint(x, py)!;
      target.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: x,
          clientY: py,
          pointerType: 'touch',
        }),
      );
    },
    { x: xs[xs.length - 1]!, py: y },
  );

  await expect(page.locator(CUE)).toHaveCount(0);
});
