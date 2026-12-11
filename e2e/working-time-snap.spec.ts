import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

declare global {
  interface Window {
    __dataset: import('freegantt').Dataset;
    __gantt: import('freegantt').Gantt;
  }
}

// The working-time snap in a real browser, on the generic page. The page's office calendar works
// Monday to Friday, 08:00-12:00 and 13:00-17:00, with a half day on 2026-12-24. Each test adds its own
// Entry on fixed dates, so a fixture edit cannot move the target. All dates are UTC, the page's zone.

const HOUR = 3_600_000;
const FRIDAY = Date.UTC(2026, 11, 11);
const MONDAY = Date.UTC(2026, 11, 14);

// The page refuses a drop before its mobilization date, two days after today. A fixed clock keeps
// that date before every date here, so the test does not fail when the calendar reaches this week.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(Date.UTC(2026, 11, 1)) });
});

const barOf = (page: Page, id: string): Locator =>
  page.locator(`#gantt .fg-bar[data-bar-id^="${id}:"]`).first();

// The new row mounts a frame after `add`, so `reveal` repeats until the bar is in the DOM.
async function addEntry(page: Page, id: string, start: string, end: string): Promise<Locator> {
  await page.evaluate(({ id, start, end }) => window.__dataset.entries.add({ id, name: id, start, end }), {
    id,
    start,
    end,
  });
  const bar = barOf(page, id);
  await expect
    .poll(async () => {
      await page.evaluate((entryId) => window.__gantt.reveal(entryId), id);
      return bar.count();
    })
    .toBe(1);
  // Centre the bar in the pane and in the page, so a drag has room to both sides.
  await page.evaluate((from) => window.__gantt.panToDate(from, 'center'), start);
  await bar.scrollIntoViewIfNeeded();
  await expect(bar).toBeVisible();
  return bar;
}

// The page vetoes a move that starts before its mobilization line, two days after the clock's today.
// A pinned clock keeps the fixed December dates after that line on every run date.
const PINNED_TODAY = new Date('2026-12-07T09:00:00Z');

async function openPage(page: Page): Promise<void> {
  await page.clock.install({ time: PINNED_TODAY });
  await page.goto('/generic.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
}

const chooseSnap = (page: Page, id: string): Promise<string[]> => page.getByLabel('Snap').selectOption(id);

const startOf = (page: Page, id: string): Promise<number> =>
  page.evaluate((entryId) => Number(window.__dataset.entries.get(entryId)!.start), id);

const endOf = (page: Page, id: string): Promise<number> =>
  page.evaluate((entryId) => Number(window.__dataset.entries.get(entryId)!.end), id);

/** Drag a bar by `fraction` of its own width. A date-only bar covers its end date too, so it is two days wide here. */
async function dragByWidth(page: Page, bar: Locator, fraction: number): Promise<void> {
  const box = await bar.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box!.width * fraction, y, { steps: 8 });
  await page.mouse.up();
}

test('the page starts with no working-time snap', async ({ page }) => {
  await openPage(page);

  const steps = await page.evaluate(
    () => typeof window.__gantt.snap === 'object' && 'stepsTo' in window.__gantt.snap,
  );
  expect(steps).toBe(false);
  await expect(page.getByLabel('Snap')).not.toHaveValue(/working/i);
});

test('with Working days, a date-only Friday bar dragged one day later lands Monday 08:00Z-17:00Z', async ({
  page,
}) => {
  await openPage(page);
  const bar = await addEntry(page, 'friday-bar', '2026-12-11', '2026-12-12');
  await chooseSnap(page, 'workingDays');

  await dragByWidth(page, bar, 0.5);

  await expect.poll(() => startOf(page, 'friday-bar')).toBe(MONDAY + 8 * HOUR);
  expect(await endOf(page, 'friday-bar')).toBe(MONDAY + 17 * HOUR);
});

test('with Working hours, a nudge from Friday 16:00 lands Monday 08:00Z', async ({ page }) => {
  await openPage(page);
  const bar = await addEntry(page, 'friday-hour', '2026-12-11T16:00:00Z', '2026-12-11T17:00:00Z');
  await chooseSnap(page, 'workingHours');

  await bar.click();
  await page.keyboard.press('ArrowRight');

  await expect.poll(() => startOf(page, 'friday-hour')).toBe(MONDAY + 8 * HOUR);
});

test('switching to Off between two drags makes the second drag unsnapped', async ({ page }) => {
  await openPage(page);
  const bar = await addEntry(page, 'friday-bar', '2026-12-11', '2026-12-12');
  await chooseSnap(page, 'workingDays');
  await dragByWidth(page, bar, 0.5);
  await expect.poll(() => startOf(page, 'friday-bar')).toBe(MONDAY + 8 * HOUR);

  await chooseSnap(page, 'none');
  await page.evaluate(() => window.__dataset.undo());
  await expect.poll(() => startOf(page, 'friday-bar')).toBe(FRIDAY);
  await dragByWidth(page, barOf(page, 'friday-bar'), 0.25);

  // A quarter of the bar is about twelve hours. Working-time snapping would have sent the start to Monday.
  await expect.poll(() => startOf(page, 'friday-bar')).toBeGreaterThan(FRIDAY + 6 * HOUR);
  expect(await startOf(page, 'friday-bar')).toBeLessThan(FRIDAY + 18 * HOUR);
});

test('Christmas Eve shades its afternoon as off hours', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.preset = 'hour';
  });
  // A bar over the working day gives a time-to-pixel scale to read the bands against.
  const bar = await addEntry(page, 'eve', '2026-12-24T08:00:00Z', '2026-12-24T17:00:00Z');
  const box = await bar.boundingBox();
  expect(box).not.toBeNull();
  const xAt = (hour: number): number => box!.x + ((hour - 8) / 9) * box!.width;

  const bands = page.locator('#gantt .fg-range-band.fg-time-shading.off-hours');
  await expect(bands.first()).toBeVisible();
  const spans = await bands.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, right } = node.getBoundingClientRect();
      return { x, right };
    }),
  );
  const shaded = (x: number): boolean => spans.some((span) => x > span.x && x < span.right);

  expect(shaded(xAt(14))).toBe(true);
  expect(shaded(xAt(10))).toBe(false);
});
