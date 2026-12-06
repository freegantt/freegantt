import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

declare global {
  interface Window {
    __dataset: import('freegantt').Dataset;
    __dependencies: import('freegantt').EntryDependencies;
    __gantt: import('freegantt').Gantt;
  }
}

// `scheduling()` counts working hours in a real browser. The page's calendar works 08:00-17:00 on
// weekdays. Each test adds its own two Entries on Tuesday 2026-03-17, so a fixture edit cannot move
// the target. Dates are UTC, the page's zone. An hour snap makes a drag land on a whole hour.

const HOUR = 3_600_000;
const TUESDAY = Date.UTC(2026, 2, 17);
const WEDNESDAY = Date.UTC(2026, 2, 18);

const barOf = (page: Page, id: string): Locator =>
  page.locator(`#gantt .fg-bar[data-bar-id^="${id}:"]`).first();

const startOf = (page: Page, id: string): Promise<number> =>
  page.evaluate((entryId) => Number(window.__dataset.entries.get(entryId)!.start), id);

const hourAt = (day: number, hour: number): string => new Date(day + hour * HOUR).toISOString();

// A one-hour predecessor and a one-hour successor linked finish to start. The successor sits right after it.
async function addLinkedPair(page: Page, predecessorHour: number): Promise<Locator> {
  await page.evaluate(
    ({ predecessorStart, predecessorEnd, successorEnd }) => {
      window.__dataset.entries.add({
        id: 'hours-pred',
        name: 'Predecessor',
        start: predecessorStart,
        end: predecessorEnd,
      });
      window.__dataset.entries.add({
        id: 'hours-succ',
        name: 'Successor',
        start: predecessorEnd,
        end: successorEnd,
      });
      window.__dependencies.add({
        id: 'hours-link',
        fromId: 'hours-pred',
        toId: 'hours-succ',
        type: 'FS',
        lag: { value: 0, unit: 'day' },
      });
    },
    {
      predecessorStart: hourAt(TUESDAY, predecessorHour),
      predecessorEnd: hourAt(TUESDAY, predecessorHour + 1),
      successorEnd: hourAt(TUESDAY, predecessorHour + 2),
    },
  );
  const bar = barOf(page, 'hours-pred');
  // The new rows mount a frame after `add`, so `reveal` repeats until the bar is in the DOM.
  await expect
    .poll(async () => {
      await page.evaluate(() => window.__gantt.reveal('hours-pred'));
      return bar.count();
    })
    .toBe(1);
  await page.evaluate((start) => window.__gantt.panToDate(start, 'center'), hourAt(TUESDAY, predecessorHour));
  await bar.scrollIntoViewIfNeeded();
  await expect(bar).toBeVisible();
  return bar;
}

async function openHourView(page: Page): Promise<void> {
  await page.goto('/scheduling.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await page.evaluate(() => {
    window.__gantt.preset = 'hour';
    window.__gantt.snap = { unit: 'hour', increment: 1 };
  });
}

/** Drags a one-hour bar later by `hours`. The bar is one hour wide, so its width is the pixels of one hour. */
async function dragLaterByHours(page: Page, bar: Locator, hours: number): Promise<void> {
  const box = await bar.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + hours * box!.width, y, { steps: 12 });
  await page.mouse.up();
}

test('a predecessor dragged to end at 16:00 pushes its successor to start at 16:00 the same day', async ({
  page,
}) => {
  await openHourView(page);
  const bar = await addLinkedPair(page, 13);

  await dragLaterByHours(page, bar, 2);

  await expect.poll(() => startOf(page, 'hours-pred')).toBe(TUESDAY + 15 * HOUR);
  await expect.poll(() => startOf(page, 'hours-succ')).toBe(TUESDAY + 16 * HOUR);
});

test('a predecessor that ends at 17:00 pushes its successor to start at 08:00 the next workday', async ({
  page,
}) => {
  await openHourView(page);
  const bar = await addLinkedPair(page, 14);

  await dragLaterByHours(page, bar, 2);

  await expect.poll(() => startOf(page, 'hours-pred')).toBe(TUESDAY + 16 * HOUR);
  await expect.poll(() => startOf(page, 'hours-succ')).toBe(WEDNESDAY + 8 * HOUR);
});
