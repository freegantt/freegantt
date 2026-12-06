import { test, expect } from '@playwright/test';

// The Cursor line colours. A fake DOM resolves no custom property, so a real browser answers this.

// The Cursor line tokens have no default of their own. Probes carry the part classes only, so the
// computed colours show which token each part reads.
async function cursorLineColors(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('#gantt')!;
    const probe = (className: string): HTMLElement => {
      const el = document.createElement('div');
      el.className = className;
      container.append(el);
      return el;
    };
    const line = probe('fg-cursor-line');
    const label = probe('fg-cursor-line-label');
    const colors = [
      getComputedStyle(line).borderLeftColor,
      getComputedStyle(label).backgroundColor,
      getComputedStyle(label).color,
    ];
    line.remove();
    label.remove();
    return colors;
  });
}

test('the Cursor line tokens fall back to the Date line tokens', async ({ page }) => {
  await page.goto('/e2e/cursor-line-label.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const dateLine = await page.evaluate(() => {
    const resolve = (token: string): string => {
      const el = document.createElement('div');
      el.style.color = `var(${token})`;
      document.querySelector<HTMLElement>('#gantt')!.append(el);
      const color = getComputedStyle(el).color;
      el.remove();
      return color;
    };
    const fill = resolve('--fg-date-line-color');
    return [fill, fill, resolve('--fg-date-line-label-color')];
  });
  expect(await cursorLineColors(page)).toEqual(dateLine);
});

// A Date line stroke and label must keep the Date line colours when only the Cursor tokens are set.
async function dateLineColors(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('#gantt')!;
    const line = document.createElement('div');
    line.className = 'fg-date-line';
    const label = document.createElement('div');
    label.className = 'fg-date-line-label';
    container.append(line, label);
    const colors = [
      getComputedStyle(line).borderLeftColor,
      getComputedStyle(label).backgroundColor,
      getComputedStyle(label).color,
    ];
    line.remove();
    label.remove();
    return colors;
  });
}

test('the Cursor line tokens theme the cursor apart from the Date lines', async ({ page }) => {
  await page.goto('/e2e/cursor-line-label.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const dateLineBefore = await dateLineColors(page);
  await page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('#gantt')!;
    container.style.setProperty('--fg-cursor-line-color', 'rgb(1, 2, 3)');
    container.style.setProperty('--fg-cursor-line-label-color', 'rgb(4, 5, 6)');
  });
  expect(await cursorLineColors(page)).toEqual(['rgb(1, 2, 3)', 'rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
  expect(await dateLineColors(page)).toEqual(dateLineBefore);
});
