import { test, expect, type Locator, type Page } from '@playwright/test';

// An item dragged from the Unscheduled list onto the chart. A unit test proves the arithmetic. This
// spec proves a real browser, with real layout and real pointer events, paints the Placeholder bar and
// the Drop target, scrolls the rows at their edge, and hands the page a drop it writes itself.

declare global {
  interface Window {
    __gantt: import('freegantt').Gantt;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ITEM = '#backlog .demo-backlog-item';
const PLACEHOLDER = '#gantt .fg-placeholder-bar:not([hidden])';

async function openPageWithOneItem(page: Page): Promise<void> {
  // Tall enough that the chart and the list sit on screen together, so no scroll moves one mid-drag.
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.goto('/');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const bar = (await page.locator('#gantt .fg-bar[data-bar-id^="geotech:"]').first().boundingBox())!;
  const list = (await page.locator('#backlog').boundingBox())!;
  await page.mouse.move(bar.x + 8, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + 40, bar.y + bar.height / 2, { steps: 4 });
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(ITEM)).toHaveText(['Geotechnical survey']);
  // The planner leaves snapping off, so the drop lands where the pointer is. A day snap lets a spec
  // read the drop back as a whole day.
  await page.evaluate(() => {
    window.__gantt.snap = { unit: 'day', increment: 1 };
  });
}

const entryExists = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((entryId) => window.__gantt.dataset.entries.get(entryId) !== undefined, id);

const parentOf = (page: Page, id: string): Promise<string | undefined> =>
  page.evaluate((entryId) => window.__gantt.dataset.entries.get(entryId)?.parent()?.id, id);

const childIdsOf = (page: Page, id: string): Promise<string[]> =>
  page.evaluate(
    (entryId) =>
      window.__gantt.dataset.entries
        .get(entryId)
        ?.children()
        .map((child) => child.id) ?? [],
    id,
  );

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  return (await locator.boundingBox())!;
}

/** The point in a row of the grid that sits `fraction` of the way down it, over the timeline pane. */
async function pointInRow(page: Page, rowId: string, fraction: number): Promise<{ x: number; y: number }> {
  const row = await boxOf(page.locator(`#gantt .fg-grid-pane .fg-row[data-row-id="${rowId}"]`));
  const pane = await boxOf(page.locator('#gantt .fg-timeline-pane'));
  return { x: pane.x + pane.width / 2, y: row.y + row.height * fraction };
}

/** Presses the list item and drags it to `to`, without releasing. */
async function dragItemTo(page: Page, to: { x: number; y: number }): Promise<void> {
  const item = await boxOf(page.locator(ITEM).first());
  await page.mouse.move(item.x + item.width / 2, item.y + item.height / 2);
  await page.mouse.down();
  await page.mouse.move(item.x + item.width / 2 + 10, item.y - 20, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
}

const rowTop = async (page: Page, rowId: string): Promise<number> =>
  (await boxOf(page.locator(`#gantt .fg-grid-pane .fg-row[data-row-id="${rowId}"]`))).y;

test('an item released on a row middle becomes a child of that row, on a whole day', async ({ page }) => {
  await openPageWithOneItem(page);
  await page.evaluate(() => {
    window.__gantt.selectedEntryIds = ['permits'] as never;
  });

  await dragItemTo(page, await pointInRow(page, 'rebar', 0.5));
  await expect(page.locator(PLACEHOLDER)).toBeVisible();
  await expect(page.locator('#gantt .fg-row[data-row-id="rebar"][data-drop="into"]').first()).toBeVisible();
  await page.mouse.up();

  await expect.poll(() => entryExists(page, 'geotech')).toBe(true);
  expect(await parentOf(page, 'geotech')).toBe('rebar');
  const start = await page.evaluate(() => Number(window.__gantt.dataset.entries.get('geotech')!.start));
  expect(start % DAY_MS).toBe(0);
  await expect(page.locator(ITEM)).toHaveCount(0);
  await expect(page.locator(PLACEHOLDER)).toHaveCount(0);
  // The release is the page's, not a click on the chart: the Selection stays.
  expect(await page.evaluate(() => [...window.__gantt.selectedEntryIds])).toEqual(['permits']);
});

test('an item released on a row top quarter becomes that row sibling, above it', async ({ page }) => {
  await openPageWithOneItem(page);

  await dragItemTo(page, await pointInRow(page, 'rebar', 0.1));
  await expect(page.locator('#gantt .fg-drop-line').first()).toBeVisible();
  await page.mouse.up();

  await expect.poll(() => entryExists(page, 'geotech')).toBe(true);
  expect(await parentOf(page, 'geotech')).toBe('foundation');
  const siblings = await childIdsOf(page, 'foundation');
  expect(siblings.indexOf('geotech')).toBe(siblings.indexOf('rebar') - 1);
});

test('Escape mid-drag adds no Entry and keeps the Selection', async ({ page }) => {
  await openPageWithOneItem(page);
  await page.evaluate(() => {
    window.__gantt.selectedEntryIds = ['permits'] as never;
  });

  await dragItemTo(page, await pointInRow(page, 'rebar', 0.5));
  await expect(page.locator(PLACEHOLDER)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect(page.locator(PLACEHOLDER)).toHaveCount(0);
  expect(await entryExists(page, 'geotech')).toBe(false);
  await expect(page.locator(ITEM)).toHaveCount(1);
  expect(await page.evaluate(() => [...window.__gantt.selectedEntryIds])).toEqual(['permits']);
});

test('a drag held at the rows bottom edge inside the pane scrolls the rows', async ({ page }) => {
  await openPageWithOneItem(page);
  const pane = await boxOf(page.locator('#gantt .fg-timeline-pane'));
  const before = await rowTop(page, 'rebar');

  await dragItemTo(page, { x: pane.x + pane.width / 2, y: pane.y + pane.height - 6 });

  await expect.poll(() => rowTop(page, 'rebar')).toBeLessThan(before);
  await page.mouse.up();
});

test('a drag held below the Gantt does not scroll the rows', async ({ page }) => {
  await openPageWithOneItem(page);
  const pane = await boxOf(page.locator('#gantt .fg-timeline-pane'));
  const list = await boxOf(page.locator('#backlog'));
  const before = await rowTop(page, 'rebar');

  await dragItemTo(page, { x: pane.x + pane.width / 2, y: list.y + 4 });
  // Proving a negative needs a wait: 500 ms is enough for one max-speed edge-scroll frame to move the rows.
  await page.waitForTimeout(500);

  expect(await rowTop(page, 'rebar')).toBe(before);
  await expect(page.locator(PLACEHOLDER)).toHaveCount(0);
  await page.mouse.up();
  expect(await entryExists(page, 'geotech')).toBe(false);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a long press then a drag drops the item on a row', async ({ page, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'raw touch events need CDP Input.dispatchTouchEvent, Chromium-only',
    );
    await openPageWithOneItem(page);
    const cdp = await page.context().newCDPSession(page);
    const item = await boxOf(page.locator(ITEM).first());
    const from = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    const to = await pointInRow(page, 'rebar', 0.5);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    // The touch long-press arms the drag after 400 ms; 600 ms is safely past it.
    await page.waitForTimeout(600);
    for (let step = 1; step <= 10; step += 1) {
      const point = {
        x: from.x + ((to.x - from.x) * step) / 10,
        y: from.y + ((to.y - from.y) * step) / 10,
      };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect.poll(() => entryExists(page, 'geotech')).toBe(true);
    expect(await parentOf(page, 'geotech')).toBe('rebar');
  });
});
