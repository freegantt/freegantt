import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

// A click on an empty day of the segments row adds a bar there, through the public `hitTest` and
// `timelineActivate`. A unit test proves the payload. This spec proves a real browser, with real
// layout and real pointer events, names the same row, day and lane.

declare global {
  interface Window {
    __gantt: import('freegantt').Gantt;
    __dataset: import('freegantt').Dataset;
  }
}

async function openPage(page: Page): Promise<void> {
  await page.goto('/hierarchy-and-timeline.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
}

/** The Row the harness draws as segments, found by the Field it reads rather than by name. */
async function segmentsRowId(page: Page): Promise<string> {
  const id = await page.evaluate(
    () => window.__dataset.entries.all.find((entry) => entry.read('showDaysOnRow') === true)?.id,
  );
  expect(id).not.toBeUndefined();
  return id!;
}

const entryCount = (page: Page): Promise<number> => page.evaluate(() => window.__dataset.entries.all.length);

/** Reads the ids now, so a later call can name the one Entry the click added. */
async function rememberEntryIds(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __idsBefore: string[] }).__idsBefore = window.__dataset.entries.all.map(
      (entry) => entry.id,
    );
  });
}

/** The one Entry added since `rememberEntryIds`. */
const addedEntry = (page: Page) =>
  page.evaluate(() => {
    const before = (window as unknown as { __idsBefore: string[] }).__idsBefore;
    const added = window.__dataset.entries.all.filter((entry) => !before.includes(entry.id));
    const entry = added[0]!;
    return {
      count: added.length,
      parentId: entry.parent()?.id,
      start: entry.start,
      end: entry.end,
      filled: entry.read('filled'),
    };
  });

interface EmptyPoint {
  readonly x: number;
  readonly y: number;
}

/** A client point inside the Row band, in the timeline pane, with no bar under it. */
async function emptyPointOnRow(page: Page, rowId: string, yFraction = 0.5): Promise<EmptyPoint> {
  const point = await page.evaluate(
    ({ id, fraction }) => {
      const band = document.querySelector<HTMLElement>(`#gantt .fg-row-band[data-row-id="${id}"]`);
      const pane = document.querySelector<HTMLElement>('#gantt .fg-timeline-pane');
      if (band === null || pane === null) return null;
      const rect = band.getBoundingClientRect();
      const paneRect = pane.getBoundingClientRect();
      const y = rect.top + rect.height * fraction;
      for (let x = paneRect.left + 20; x < paneRect.right - 40; x += 6) {
        const element = document.elementFromPoint(x, y);
        if (element !== null && pane.contains(element) && element.closest('.fg-bar') === null)
          return { x, y };
      }
      return null;
    },
    { id: rowId, fraction: yFraction },
  );
  expect(point).not.toBeNull();
  return point!;
}

test('clicking an empty day on a segments row adds a one-day bar there', async ({ page }) => {
  await openPage(page);
  const rowId = await segmentsRowId(page);
  const at = await emptyPointOnRow(page, rowId);
  const before = await entryCount(page);
  await rememberEntryIds(page);
  const dayStart = await page.evaluate(({ x, y }) => {
    const hit = window.__gantt.hitTest(x, y)!;
    return window.__dataset.time.startOf(hit.instant!, 'day');
  }, at);

  await page.mouse.click(at.x, at.y);

  expect(await entryCount(page)).toBe(before + 1);
  const added = await addedEntry(page);
  expect(added.parentId).toBe(rowId);
  expect(added.start).toBe(dayStart);
  expect(await page.evaluate((start) => window.__dataset.time.addDays(start, 1), added.start!)).toBe(
    added.end,
  );
});

test('clicking a bar does not add a bar', async ({ page }) => {
  await openPage(page);
  const before = await entryCount(page);

  await page.locator('#gantt .fg-bar:not(.fg-bar-summary)').first().click();

  expect(await entryCount(page)).toBe(before);
});

test('dragging across empty timeline does not add a bar', async ({ page }) => {
  await openPage(page);
  const at = await emptyPointOnRow(page, await segmentsRowId(page));
  const before = await entryCount(page);

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  // 12 px is past the 4 px drag threshold, and short enough to stay on the same row.
  await page.mouse.move(at.x + 12, at.y, { steps: 4 });
  await page.mouse.up();

  expect(await entryCount(page)).toBe(before);
});

test('the readout names the row and the day under the pointer', async ({ page }) => {
  await openPage(page);
  const rowId = await segmentsRowId(page);
  const at = await emptyPointOnRow(page, rowId);

  // The readout formats the day with the library's own `formatDate`, so the test builds the same text.
  const dayLabel = await page.evaluate(
    async ({ x, y, entry }) => {
      const { formatDate } = await import(/* @vite-ignore */ entry);
      const hit = window.__gantt.hitTest(x, y)!;
      return formatDate(hit.instant!, { timeZone: window.__dataset.timeZone, locale: window.__gantt.locale });
    },
    { ...at, entry: `/@fs${path.resolve('src/api/index.ts')}` },
  );

  await page.mouse.move(at.x, at.y);

  await expect(page.locator('#pointer-readout')).toContainText(`Pointing at row ${rowId}, ${dayLabel}`);
});

test('with Lanes on, a click in the second Lane adds an unfilled bar', async ({ page }) => {
  await openPage(page);
  const rowId = await segmentsRowId(page);
  await page.locator('#lanes-checkbox').check();
  // The checkbox sits below the Gantt, and checking it scrolls the page away from the row.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator(`#gantt .fg-row-band[data-row-id="${rowId}"] .fg-lane`)).toHaveCount(2);
  const secondLane = (await page
    .locator(`#gantt .fg-row-band[data-row-id="${rowId}"] .fg-lane`)
    .nth(1)
    .boundingBox())!;
  const band = (await page.locator(`#gantt .fg-row-band[data-row-id="${rowId}"]`).boundingBox())!;
  const at = await emptyPointOnRow(
    page,
    rowId,
    (secondLane.y + secondLane.height / 2 - band.y) / band.height,
  );
  const before = await entryCount(page);
  await rememberEntryIds(page);

  await page.mouse.click(at.x, at.y);

  expect(await entryCount(page)).toBe(before + 1);
  expect((await addedEntry(page)).filled).toBe(false);
});
