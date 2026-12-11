import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// `barLabels.overflowX` (harness/e2e/bar-label-overflow.ts). The last bar ends on the pinned range's
// end, so its outside label has no room inside the range. Real measured widths only: happy-dom does
// no layout, so this is a Playwright check.

/** The pane's scroll extent against its own box, and the right edge of the box's content area. */
async function paneOf(page: Page, gantt: string) {
  return page.locator(`${gantt} .fg-timeline-pane`).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      contentRight: box.left + el.clientLeft + el.clientWidth,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/e2e/bar-label-overflow.html');
  await expect(page.locator('#painted .fg-bar').first()).toBeVisible();
});

test("overflowX 'expand' (default): the label at the range end paints, and ends on the pane's edge", async ({
  page,
}) => {
  const bar = page.locator('#expand .fg-bar[data-bar-id^="late:"]');
  await expect(bar).toHaveAttribute('data-label', 'outside');
  const label = bar.locator('.fg-bar-label');
  await expect(label).toBeVisible();

  const pane = await paneOf(page, '#expand');
  const labelBox = (await label.boundingBox())!;
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
  // Flush: the label's own right edge is the axis end, within rounding. Not short, not past.
  expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(pane.contentRight + 1);
  expect(labelBox.x + labelBox.width).toBeGreaterThan(pane.contentRight - 3);
});

test("overflowX 'clip': the range stays exact, and 'outsideOrNone' hides the label", async ({ page }) => {
  const bar = page.locator('#clip .fg-bar[data-bar-id^="late:"]');
  await expect(bar).toHaveAttribute('data-label', 'hidden');

  const pane = await paneOf(page, '#clip');
  const barBox = (await bar.boundingBox())!;
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
  // The bar itself ends on the pane's edge: no room was added after it.
  expect(Math.abs(barBox.x + barBox.width - pane.contentRight)).toBeLessThan(2);
});

test("overflowX 'clip' with 'fitBar': a narrow bar keeps its label inside, and the range stays exact", async ({
  page,
}) => {
  const bar = page.locator('#clipFitBar .fg-bar[data-bar-id^="tail:"]');
  await expect(bar).toHaveAttribute('data-label', 'inside');

  const pane = await paneOf(page, '#clipFitBar');
  const barBox = (await bar.boundingBox())!;
  const labelBox = (await bar.locator('.fg-bar-label').boundingBox())!;
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
  expect(Math.abs(barBox.x + barBox.width - pane.contentRight)).toBeLessThan(2);
  expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
});

test("a paint's own child past the range end never widens the scroll extent", async ({ page }) => {
  await expect(page.locator('#painted .painted-tail')).toHaveCount(1);
  const pane = await paneOf(page, '#painted');
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
});
