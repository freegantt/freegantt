import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// A label that ends a few px past the range end must still get its room. The library prunes which
// labels it measures exactly with a cheap ceiling, and a ceiling that reads a few px short prunes
// the very label that needs the room. The bar ends 2 px before the label's own width, so the label
// overflows the range by 2 px. The axis must grow to hold it. Real glyph widths only: happy-dom has
// no fonts (harness/e2e/bar-label-ceiling.ts).

const LABELS = ['Task ❤️', 'Step 1️⃣', 'Narrow tail with a long name'];
const OVERFLOW_PX = 2;

type Styles = 'plain' | 'spaced' | 'spaced-px';
const STYLES: readonly Styles[] = ['plain', 'spaced', 'spaced-px'];

async function mountTail(page: Page, name: string, msBeforeRangeEnd: number): Promise<void> {
  await page.evaluate(
    ([label, ms]) =>
      (window as unknown as { __mountTail(name: string, ms: number): void }).__mountTail(
        label as string,
        ms as number,
      ),
    [name, msBeforeRangeEnd],
  );
  await expect(page.locator('#gantt .fg-bar-label')).toBeVisible();
}

/** The label's overflow past its bar's end, and the px a millisecond takes. */
async function measureTail(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('#gantt .fg-bar')!;
    const label = bar.querySelector<HTMLElement>('.fg-bar-label')!;
    const durationMs = (window as unknown as { __tailDurationMs: number }).__tailDurationMs;
    const barBox = bar.getBoundingClientRect();
    return {
      labelPastBarPx: label.getBoundingClientRect().right - barBox.right,
      pxPerMs: barBox.width / durationMs,
    };
  });
}

/** How far the label's right edge lies past the pane's scrollable extent, in px. */
async function labelPastExtent(page: Page): Promise<number> {
  return page.locator('#gantt .fg-timeline-pane').evaluate((pane) => {
    const label = pane.querySelector<HTMLElement>('.fg-bar-label')!;
    const rightInContent =
      label.getBoundingClientRect().right - pane.getBoundingClientRect().left + pane.scrollLeft;
    return rightInContent - pane.clientLeft - pane.scrollWidth;
  });
}

for (const style of STYLES) {
  for (const label of LABELS) {
    test(`a label ${OVERFLOW_PX} px past the range end gets its room (${style}: ${label})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('/e2e/bar-label-ceiling.html');
      await page.evaluate((name) => document.body.classList.add(name), style);

      await mountTail(page, label, 0);
      const { labelPastBarPx, pxPerMs } = await measureTail(page);
      expect(labelPastBarPx).toBeGreaterThan(0);

      await mountTail(page, label, (labelPastBarPx - OVERFLOW_PX) / pxPerMs);
      // The label ends past the range end by OVERFLOW_PX. The room after the range holds it, so
      // none of it hangs past the scroll extent. Half a pixel absorbs the layout's own rounding.
      expect(await labelPastExtent(page)).toBeLessThanOrEqual(0.5);
    });
  }
}
