import { test, expect } from '@playwright/test';

// An entry span paints in the browser's own layout: its box must sit in the band of its Entry's
// Bar, under the bar layer, and let a click through. jsdom cannot show any of this.

test('an entry span outlines where a moved bar sat, in the Lane of that bar', async ({ page }) => {
  await page.goto('/hierarchy-and-timeline.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await page.locator('#lanes-checkbox').check();
  await page.locator('#moved-from-checkbox').check();
  await expect(page.locator('#gantt .fg-entry-span')).toHaveCount(0);

  const bar = page.locator('#gantt .fg-bar[data-bar-id^="req-1-tue:"]');
  await bar.scrollIntoViewIfNeeded();
  const before = (await bar.boundingBox())!;
  const x = before.x + Math.min(before.width / 2, 20);
  const y = before.y + before.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 8 });
  await page.mouse.up();

  const span = page.locator('#gantt .fg-entry-span');
  await expect(span).toHaveCount(1);
  await expect(span).toHaveAttribute('aria-hidden', 'true');
  await expect(span).toHaveCSS('pointer-events', 'none');
  await expect(span).not.toHaveAttribute('tabindex', /.*/);
  expect(await span.evaluate((node) => node.closest('.fg-decorations-under') !== null)).toBe(true);

  const spanBox = (await span.boundingBox())!;
  const barAfter = (await bar.boundingBox())!;
  expect(spanBox.y).toBeCloseTo(barAfter.y, 0);
  expect(spanBox.height).toBeCloseTo(barAfter.height, 0);
  expect(spanBox.width).toBeGreaterThan(0);
  expect(spanBox.x).toBeLessThan(barAfter.x);
});
