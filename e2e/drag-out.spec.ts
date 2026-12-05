import { test, expect, type Page } from '@playwright/test';

// A bar released over the Unscheduled list leaves the schedule. A unit test proves the payload. This
// spec proves a real browser, with real layout and real pointer events, drags the bar out of the
// chart and the page's own list takes it.

declare global {
  interface Window {
    __gantt: import('freegantt').Gantt;
  }
}

const BAR = '#gantt .fg-bar[data-bar-id^="geotech:"]';

async function openPage(page: Page): Promise<void> {
  // Tall enough that the bar and the list sit on screen together, so no scroll moves one mid-drag.
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.goto('/');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
}

const hasEntry = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((entryId) => window.__gantt.dataset.entries.get(entryId) !== undefined, id);

/** Presses the bar of `geotech`, drags it past the threshold, and releases over `target`. */
async function dragBarOnto(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  const bar = page.locator(BAR).first();
  const barBox = (await bar.boundingBox())!;
  const targetBox = (await target.boundingBox())!;
  await page.mouse.move(barBox.x + 8, barBox.y + barBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(barBox.x + 40, barBox.y + barBox.height / 2, { steps: 4 });
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 8 });
  await page.mouse.up();
}

test('a bar released over the Unscheduled list leaves the schedule and joins the list', async ({ page }) => {
  await openPage(page);
  expect(await hasEntry(page, 'geotech')).toBe(true);

  await dragBarOnto(page, page.locator('#backlog'));

  await expect.poll(() => hasEntry(page, 'geotech')).toBe(false);
  await expect(page.locator('#backlog .demo-backlog-item')).toHaveText(['Geotechnical survey']);
});

test('a bar released outside the Gantt and outside the list stays put', async ({ page }) => {
  await openPage(page);

  await dragBarOnto(page, page.locator('.page-head'));

  expect(await hasEntry(page, 'geotech')).toBe(true);
  await expect(page.locator('#backlog .demo-backlog-item')).toHaveCount(0);
});

test('a bar released inside the Gantt still moves as before', async ({ page }) => {
  await openPage(page);
  const startBefore = await page.evaluate(() => window.__gantt.dataset.entries.get('geotech')!.start);
  const bar = page.locator(BAR).first();
  const box = (await bar.boundingBox())!;

  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(() => page.evaluate(() => window.__gantt.dataset.entries.get('geotech')!.start))
    .not.toBe(startBefore);
});
