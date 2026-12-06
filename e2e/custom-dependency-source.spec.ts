import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __dataset: import('freegantt').Dataset;
  }
}

// A Dependency source the app supplies: scheduling() follows the app's own array, with no
// entryDependencies() installed.

const startMs = (page: Page, id: string): Promise<number> =>
  page.evaluate((entryId) => Number(window.__dataset.entries.get(entryId)?.start), id);
const endMs = (page: Page, id: string): Promise<number> =>
  page.evaluate((entryId) => Number(window.__dataset.entries.get(entryId)?.end), id);

test('adding a Dependency to the app array moves the successor and draws its connector', async ({ page }) => {
  await page.goto('/custom-dependency-source.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  const successorStart = await startMs(page, 'pour');
  const predecessorEnd = await endMs(page, 'dig');
  expect(predecessorEnd).toBeGreaterThan(successorStart);
  await expect(page.locator('#gantt [data-connector-id]')).toHaveCount(0);

  await page.locator('#add-dependency-btn').click();

  // scheduling() pushes after the source's change, so the date settles a microtask later.
  await expect.poll(() => startMs(page, 'pour')).toBe(predecessorEnd);
  await expect(page.locator('#gantt [data-connector-id="app:dig-pour"]')).toHaveCount(1);
});
