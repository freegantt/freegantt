import { test, expect, type Page } from '@playwright/test';

// Row height, Lanes, the header tick renderer, tick lines and the today highlight are live options.
// A unit test proves the frame geometry. This spec proves a real browser paints it.

declare global {
  interface Window {
    __gantt: import('freegantt').Gantt;
  }
}

async function openPage(page: Page): Promise<void> {
  await page.goto('/hierarchy-and-timeline.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
}

const firstRowBandHeight = (page: Page): Promise<number> =>
  page
    .locator('#gantt .fg-row-band')
    .first()
    .evaluate((band) => band.getBoundingClientRect().height);

test('a rowHeight resolver sets the height of every row', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.rowHeight = () => 44;
  });
  await expect.poll(() => firstRowBandHeight(page)).toBe(44);
});

test('lanes make a row as tall as its lanes, and draw one guide per lane', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.lanes = { laneCount: () => 2, laneOf: () => 1 };
  });
  // 10 padding + 30 lane + 6 gap + 30 lane + 10 padding, from the default lane tokens.
  await expect.poll(() => firstRowBandHeight(page)).toBe(86);
  const guides = page.locator('#gantt .fg-row-band').first().locator('.fg-lane');
  await expect(guides).toHaveCount(2);
});

test('a bar sits in the lane its rule names', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.lanes = { laneCount: () => 2, laneOf: () => 1 };
  });
  const guides = page.locator('#gantt .fg-row-band').first().locator('.fg-lane');
  await expect(guides).toHaveCount(2);
  const secondLane = (await guides.nth(1).boundingBox())!;
  const bar = (await page.locator('#gantt .fg-bar').first().boundingBox())!;
  expect(bar.y).toBeCloseTo(secondLane.y, 0);
  expect(bar.height).toBeCloseTo(secondLane.height, 0);
});

test('a header tick renderer paints its own content and stamps its flags', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.headerTickRenderer = () => ({ content: { tag: 'span', text: 'T' }, flags: ['marked'] });
  });
  const marked = page.locator('#gantt .fg-tick[data-flag~="marked"]');
  await expect(marked.first()).toBeVisible();
  await expect(marked.first()).toHaveText('T');
});

test('tickLines none draws no tick line', async ({ page }) => {
  await openPage(page);
  await expect(page.locator('#gantt .fg-tick-line').first()).toBeAttached();
  await page.evaluate(() => {
    window.__gantt.tickLines = 'none';
  });
  await expect(page.locator('#gantt .fg-tick-line')).toHaveCount(0);
});

test('the today highlight paints after every other band under the bars', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.todayLine = '2026-03-04T12:00:00Z';
    window.__gantt.todayHighlight = true;
  });
  await expect(page.locator('#gantt .fg-today-highlight')).toHaveCount(1);
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#gantt .fg-decorations-under > .fg-range-band')).map((band) =>
      band.classList.contains('fg-today-highlight') ? 'today' : 'other',
    ),
  );
  expect(order.at(-1)).toBe('today');
});

test('the today highlight paints over the bars when its layer is overBars', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.todayLine = '2026-03-04T12:00:00Z';
    window.__gantt.todayHighlight = { layer: 'overBars' };
  });
  await expect(page.locator('#gantt .fg-decorations-over .fg-today-highlight')).toHaveCount(1);
  await expect(page.locator('#gantt .fg-decorations-under .fg-today-highlight')).toHaveCount(0);
  const barsBeforeHighlight = await page.evaluate(() => {
    const bars = document.querySelector('#gantt .fg-bars')!;
    const highlight = document.querySelector('#gantt .fg-today-highlight')!;
    return Boolean(bars.compareDocumentPosition(highlight) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(barsBeforeHighlight).toBe(true);
});

test('a month band aligned to weeks starts every cell on a week tick', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.__gantt.preset = {
      id: 'month-by-week',
      tickUnit: 'week',
      tickIncrement: 1,
      headers: [
        { unit: 'month', increment: 1, format: { month: 'short' }, alignTo: 'week' },
        { unit: 'week', increment: 1, format: { day: 'numeric' } },
      ],
      preferredTickWidthPx: 48,
    };
  });
  const starts = async (band: number): Promise<number[]> =>
    page
      .locator('#gantt .fg-band:has(.fg-tick)')
      .nth(band)
      .locator('.fg-tick')
      .evaluateAll((ticks) => ticks.map((tick) => Math.round(tick.getBoundingClientRect().left)));
  // Poll the whole alignment, because the old preset's ticks also give two or more month cells.
  await expect
    .poll(async () => {
      const monthStarts = await starts(0);
      const weekStarts = new Set(await starts(1));
      return monthStarts.length > 1 && monthStarts.every((monthStart) => weekStarts.has(monthStart));
    })
    .toBe(true);
});

test('a column header follows --fg-cell-padding-inline until the app sets its own header padding', async ({
  page,
}) => {
  await openPage(page);
  const headerPadding = (): Promise<string> =>
    page
      .locator('#gantt .fg-col-header')
      .first()
      .evaluate((node) => getComputedStyle(node).paddingLeft);
  await page.addStyleTag({ content: '#gantt { --fg-cell-padding-inline: 16px; }' });
  await expect.poll(headerPadding).toBe('16px');
  await page.addStyleTag({ content: '#gantt { --fg-col-header-padding-inline: 6px; }' });
  await expect.poll(headerPadding).toBe('6px');
});

// Lanes that fit wrapped labels. The library reads the painted label, so only a real browser can
// prove the Lane grows, and that the label is not clipped by its own Bar.

async function fitFramingCrewLabels(page: Page): Promise<void> {
  await page.locator('#lane-fit-checkbox').check();
  await page.locator('#label-policy-select').selectOption('insideWrapped');
}

test('a Lane grows to hold a wrapped label', async ({ page }) => {
  await openPage(page);
  await fitFramingCrewLabels(page);
  const wrapped = page.locator('#gantt .fg-bar[data-label-wrap]').first();
  await expect(wrapped).toBeVisible();
  // Poll one settled frame: the Lane grows after the first paint reports the label height.
  await expect
    .poll(() =>
      wrapped.evaluate((bar) => {
        const label = bar.querySelector('.fg-bar-label')!;
        const lineHeight = parseFloat(getComputedStyle(label).lineHeight);
        return label.getBoundingClientRect().height > lineHeight + 1;
      }),
    )
    .toBe(true);
  const measured = await wrapped.evaluate((bar) => {
    const label = bar.querySelector('.fg-bar-label')!;
    const barBox = bar.getBoundingClientRect();
    const labelBox = label.getBoundingClientRect();
    const guides = Array.from(
      bar.closest('.fg-bars')!.parentElement!.querySelectorAll('.fg-row-band .fg-lane'),
    );
    const middle = barBox.top + barBox.height / 2;
    const guide = guides.find((node) => {
      const box = node.getBoundingClientRect();
      return box.top <= middle && middle <= box.bottom;
    })!;
    const laneToken = parseFloat(
      getComputedStyle(bar.closest('.fg-container')!).getPropertyValue('--fg-lane-height'),
    );
    return {
      labelTop: labelBox.top,
      labelBottom: labelBox.bottom,
      barTop: barBox.top,
      barBottom: barBox.bottom,
      barHeight: barBox.height,
      guideHeight: guide.getBoundingClientRect().height,
      laneToken,
    };
  });
  // The label box lies inside its Bar box, so nothing is clipped. Half a pixel absorbs sub-pixel layout.
  expect(measured.labelTop).toBeGreaterThanOrEqual(measured.barTop - 0.5);
  expect(measured.labelBottom).toBeLessThanOrEqual(measured.barBottom + 0.5);
  expect(measured.guideHeight).toBeGreaterThan(measured.laneToken);
  expect(measured.barHeight).toBeCloseTo(measured.guideHeight, 0);
});

test('a themed label (letter-spacing, uppercase) paints with no clipped label line', async ({ page }) => {
  await openPage(page);
  await page.addStyleTag({
    content: '#gantt .fg-bar-label { letter-spacing: 0.12em; text-transform: uppercase; }',
  });
  await fitFramingCrewLabels(page);
  const clipped = (): Promise<number> =>
    page.evaluate(
      () =>
        Array.from(document.querySelectorAll('#gantt .fg-bar[data-label-wrap]')).filter((bar) => {
          const label = bar.querySelector('.fg-bar-label')!;
          return label.getBoundingClientRect().height > bar.getBoundingClientRect().height + 0.5;
        }).length,
    );
  await expect(page.locator('#gantt .fg-bar[data-label-wrap]').first()).toBeVisible();
  // Poll one settled frame: the Lane grows after the first paint reports the label height.
  await expect.poll(clipped).toBe(0);
});

// 200 fitted Rows. The Entries come from the test, so no fixture value repeats here.
// Returns the height of an unfitted Row: what an unpainted Row holds before its label paints.
async function fitManyRows(page: Page): Promise<number> {
  await page.evaluate(() => {
    const { dataset } = window.__gantt;
    for (let index = 0; index < 200; index += 1) {
      dataset.entries.add({
        id: `fit-${index}`,
        name: 'A long label that wraps onto a second line',
        start: '2026-03-02',
        end: '2026-03-04',
      });
    }
    window.__gantt.lanes = { laneCount: () => 1, laneOf: () => 0 };
  });
  await expect(page.locator('#gantt .fg-row-band .fg-lane').first()).toBeAttached();
  const estimate = await firstRowBandHeight(page);
  await page.evaluate(() => {
    window.__gantt.lanes = { laneCount: () => 1, laneOf: () => 0, height: 'fitLabels' };
    window.__gantt.variants = [
      { name: 'wrapped', when: () => true, barLabels: { policy: 'inside', wrap: true } },
    ];
  });
  await expect(page.locator('#gantt .fg-bar[data-label-wrap]').first()).toBeVisible();
  return estimate;
}

test('no window error while scrolling and zooming 200 fitted rows', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The observer loop warning is an `error` event on window, so listen there too.
  await page.addInitScript(() => {
    window.addEventListener('error', (event) => {
      (window as unknown as { __errors: string[] }).__errors ??= [];
      (window as unknown as { __errors: string[] }).__errors.push(event.message);
    });
  });
  await openPage(page);
  await fitManyRows(page);
  const pane = page.locator('#gantt .fg-timeline-pane');
  for (const fraction of [0.3, 0.6, 1, 0.5, 0]) {
    await pane.evaluate((node, at) => {
      node.scrollTop = (node.scrollHeight - node.clientHeight) * at;
    }, fraction);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  }
  for (const zoom of ['zoomIn', 'zoomOut', 'zoomOut', 'zoomIn'] as const) {
    await page.evaluate((name) => window.__gantt[name](), zoom);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  }
  const windowErrors = await page.evaluate(
    () => (window as unknown as { __errors?: string[] }).__errors ?? [],
  );
  expect([...errors, ...windowErrors]).toEqual([]);
});

// Rows may jump: a Row paints at an estimate, then grows when its label paints. This test does not
// hold the Row still. It records how far one Row moves, so the owner can see the size of the jump.
test('a row in view moves by the growth of a Lane above it', async ({ page }) => {
  await openPage(page);
  const estimate = await fitManyRows(page);
  const pane = page.locator('#gantt .fg-timeline-pane');
  const settle = (): Promise<unknown> =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const bandHeights = (): Promise<Record<string, number>> =>
    page.evaluate(() =>
      Object.fromEntries(
        Array.from(document.querySelectorAll<HTMLElement>('#gantt .fg-row-band')).map((band) => [
          band.dataset['rowId']!,
          band.getBoundingClientRect().height,
        ]),
      ),
    );
  const bandTop = (rowId: string): Promise<number> =>
    page.evaluate(
      (id) => document.querySelector(`#gantt .fg-row-band[data-row-id="${id}"]`)!.getBoundingClientRect().top,
      rowId,
    );

  await pane.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await settle();
  const before = await bandHeights();
  const reference = await pane.evaluate((node) => {
    const paneTop = node.getBoundingClientRect().top;
    const bands = Array.from(node.querySelectorAll<HTMLElement>('.fg-row-band'));
    const first = bands.find((band) => band.getBoundingClientRect().bottom > paneTop)!;
    return { rowId: first.dataset['rowId']!, distance: Math.floor(node.clientHeight / 2) };
  });
  const referenceTop = await bandTop(reference.rowId);

  // One write of half a pane, further than the two-Row overscan, so the Rows above enter unmeasured.
  // Half, not a whole pane: the reference Row must stay painted to be read after the scroll.
  await pane.evaluate((node, distance) => {
    node.scrollTop -= distance;
  }, reference.distance);
  await settle();
  const after = await bandHeights();
  const shift = (await bandTop(reference.rowId)) - (referenceTop + reference.distance);

  // Every wrapping label lies inside its Bar, so the grown Lane clips nothing.
  const clipped = await page.evaluate(
    () =>
      Array.from(document.querySelectorAll('#gantt .fg-bar[data-label-wrap]')).filter(
        (bar) =>
          bar.querySelector('.fg-bar-label')!.getBoundingClientRect().height >
          bar.getBoundingClientRect().height + 0.5,
      ).length,
  );
  expect(clipped).toBe(0);

  // Expected jump: each Row above the reference grew from the Row height it painted before (an
  // unpainted Row sits at its estimate) to the height it paints now.
  const rowIdsInOrder = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('#gantt .fg-row-band')).map(
      (band) => band.dataset['rowId']!,
    ),
  );
  const rowsAbove = rowIdsInOrder.slice(0, rowIdsInOrder.indexOf(reference.rowId));
  const expected = rowsAbove.reduce((sum, id) => sum + (after[id]! - (before[id] ?? estimate)), 0);

  console.log(`row-shift-px (scroll up): ${shift}`);
  test.info().annotations.push({ type: 'row-shift-px', description: String(shift) });
  expect(shift).toBeGreaterThanOrEqual(0);
  expect(Math.abs(shift - expected)).toBeLessThanOrEqual(1);
});
