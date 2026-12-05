import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __dataset: import('freegantt').Dataset;
    __gantt: import('freegantt').Gantt;
    __dependencies: import('freegantt').EntryDependencies;
  }
}

// The Dependency store in a real browser: the plugin stores rows, core routes the connectors.
// Only a real browser has a scroll range and a painted SVG layer.

const connectorIds = (page: Page) =>
  page
    .locator('#gantt [data-connector-id]')
    .evaluateAll((nodes) => nodes.map((node) => (node as SVGElement).dataset['connectorId']!).sort());

const nextFrame = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

// Scheduling pushes each successor to its source's end, so the links touch. Zoomed in, the line's
// stroke is long enough to click.
async function openZoomedIn(page: Page): Promise<void> {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await page.evaluate(() => window.__gantt.zoomBy(3, 0));
  await nextFrame(page);
}

test('the plugin draws a named connector for each Dependency', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  // The four types sit inside the Foundation and Structure groups, near the top of the list.
  for (const id of ['dep-fs', 'dep-ss', 'dep-ff', 'dep-sf']) {
    await expect(page.locator(`#gantt [data-connector-id="dependency:${id}"]`)).toHaveCount(1);
  }
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-fs"]')).toHaveAttribute(
    'aria-label',
    'Foundation 1 → Foundation 2',
  );
});

test('Replace dependencies swaps the whole set and keeps scroll, zoom and a collapsed group', async ({
  page,
}) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  await page.locator('#collapse-foundation-btn').click();
  await page.evaluate(() => window.__gantt.zoomBy(2));
  await nextFrame(page);
  await page.evaluate(() => {
    const pane = document.querySelector('#gantt .fg-timeline-pane')!;
    pane.scrollLeft = 120;
    pane.scrollTop = 40;
  });
  const paneScroll = () =>
    page.evaluate(() => {
      const pane = document.querySelector('#gantt .fg-timeline-pane')!;
      return { left: pane.scrollLeft, top: pane.scrollTop };
    });
  await expect.poll(paneScroll).toEqual({ left: 120, top: 40 });
  const collapsedBefore = await page.evaluate(() => window.__gantt.collapsed);
  expect(collapsedBefore).toContain('foundation');
  const barWidth = () =>
    page.evaluate(
      () =>
        document.querySelector('#gantt .fg-bar[data-bar-id^="structure-1"]')!.getBoundingClientRect().width,
    );
  const zoomBefore = await barWidth();

  await page.locator('#replace-dependencies-btn').click();
  await nextFrame(page);

  await expect(page.locator('#dependency-readout')).toContainText('next-fs');
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-fs"]')).toHaveCount(0);
  expect(await connectorIds(page)).toEqual(expect.arrayContaining(['dependency:next-fs']));
  expect(await paneScroll()).toEqual({ left: 120, top: 40 });
  expect(await barWidth()).toBeCloseTo(zoomBefore, 6);
  expect(await page.evaluate(() => window.__gantt.collapsed)).toEqual(collapsedBefore);
});

test('removing an Entry removes its Dependencies, and undo restores both', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-fs"]')).toHaveCount(1);

  await page.locator('#remove-entry-btn').click();
  await expect(page.locator('#dependency-readout')).not.toContainText('dep-fs');
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-fs"]')).toHaveCount(0);
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-ss"]')).toHaveCount(0);

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(page.locator('#dependency-readout')).toContainText('dep-fs');
  await expect(page.locator('#gantt [data-connector-id="dependency:dep-fs"]')).toHaveCount(1);
});

test('Replace and Remove Foundation 2 are safe to click twice after the Entry is gone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  await page.locator('#remove-entry-btn').click();
  await expect(page.locator('#remove-entry-btn')).toBeDisabled();
  await page.locator('#replace-dependencies-btn').click();
  await expect(page.locator('#dependency-readout')).toContainText('next-fs');
  await page.locator('#replace-dependencies-btn').click();

  // The first set returns without the Dependencies that name the removed Entry.
  await expect(page.locator('#dependency-readout')).toContainText('dep-ff');
  await expect(page.locator('#dependency-readout')).not.toContainText('dep-fs');
  await page.locator('#replace-dependencies-btn').click();
  await expect(page.locator('#dependency-readout')).toContainText('next-fs');
  expect(errors).toEqual([]);

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(page.locator('#remove-entry-btn')).toBeEnabled();
});

// The connect drag in a real browser. Only a browser has ports beside the bar edges and a pointer
// that can reach them.

const barOf = (page: Page, id: string) => page.locator(`#gantt .fg-bar[data-bar-id^="${id}"]`);

async function centerOf(locator: import('@playwright/test').Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('the node has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The screen point on the dot of a bar's edge port: 5 px outside the edge, at mid height. */
async function edgeDotOf(page: Page, id: string, edge: 'start' | 'end'): Promise<{ x: number; y: number }> {
  const box = await barOf(page, id).boundingBox();
  if (box === null) throw new Error('the bar has no box');
  return { x: edge === 'start' ? box.x - 5 : box.x + box.width + 5, y: box.y + box.height / 2 };
}

/** Drags from the `fromEdge` port of `fromId` to the `toEdge` port of `toId`, then releases. */
async function dragBetweenPorts(
  page: Page,
  from: { id: string; edge: 'start' | 'end' },
  to: { id: string; edge: 'start' | 'end' },
): Promise<void> {
  await barOf(page, from.id).hover();
  const origin = await edgeDotOf(page, from.id, from.edge);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  const overTarget = await centerOf(barOf(page, to.id));
  await page.mouse.move(overTarget.x, overTarget.y, { steps: 8 });
  const target = await edgeDotOf(page, to.id, to.edge);
  await page.mouse.move(target.x, target.y, { steps: 4 });
  await page.mouse.up();
}

test('dragging from an end port to a start port creates a Finish-to-start Dependency, and undo removes it', async ({
  page,
}) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const created = page.locator('#gantt [data-connector-id="dependency:structure-2:FS:structure-3"]');
  await expect(created).toHaveCount(0);

  await dragBetweenPorts(page, { id: 'structure-2', edge: 'end' }, { id: 'structure-3', edge: 'start' });

  await expect(created).toHaveCount(1);
  await expect(page.locator('#dependency-readout')).toContainText('structure-2:FS:structure-3 (FS, 0d)');

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(created).toHaveCount(0);
  await expect(page.locator('#dependency-readout')).not.toContainText('structure-2:FS:structure-3');
});

test('a connect drag onto a bar that starts too early moves that bar, and undo puts it back', async ({
  page,
}) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const startOf = (id: string) => page.evaluate((entry) => window.__dataset.entries.get(entry)?.start, id);
  const before = await startOf('structure-3');
  const predecessorEnd = await page.evaluate(() => window.__dataset.entries.get('structure-2')?.end);
  expect(predecessorEnd).toBeGreaterThan(before!);

  await dragBetweenPorts(page, { id: 'structure-2', edge: 'end' }, { id: 'structure-3', edge: 'start' });

  await expect.poll(() => startOf('structure-3')).toBe(predecessorEnd);

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(
    page.locator('#gantt [data-connector-id="dependency:structure-2:FS:structure-3"]'),
  ).toHaveCount(0);
  await expect.poll(() => startOf('structure-3')).toBe(before);
});

test('dragging from a start port to a start port creates a Start-to-start Dependency, and undo removes it', async ({
  page,
}) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const created = page.locator('#gantt [data-connector-id="dependency:structure-2:SS:structure-4"]');
  await expect(created).toHaveCount(0);

  await dragBetweenPorts(page, { id: 'structure-2', edge: 'start' }, { id: 'structure-4', edge: 'start' });

  await expect(created).toHaveCount(1);
  await expect(page.locator('#dependency-readout')).toContainText('structure-2:SS:structure-4 (SS, 0d)');

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(created).toHaveCount(0);
});

// Select, move through and delete a connector. A connector line is thin, so a click aims at the
// middle of its stroke, which only a browser can measure.

const lineOf = (page: Page, id: string) => page.locator(`#gantt [data-connector-id="dependency:${id}"]`);

/** The screen point at the middle of a line's stroke. */
async function strokeMiddleOf(
  locator: import('@playwright/test').Locator,
): Promise<{ x: number; y: number }> {
  return locator.evaluate((node) => {
    const path = node as unknown as SVGGeometryElement;
    const point = path.getPointAtLength(path.getTotalLength() / 2);
    const matrix = path.getScreenCTM()!;
    return { x: point.x * matrix.a + matrix.e, y: point.y * matrix.d + matrix.f };
  });
}

test('every connector reads in the accessibility tree, and one is the tab stop', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  await expect(page.getByRole('img', { name: 'Foundation 1 → Foundation 2' })).toHaveCount(1);
  await expect(page.locator('#gantt [data-connector-id][tabindex="0"]')).toHaveCount(1);
});

test('a click on a connector focuses it and leaves the Entry selection alone', async ({ page }) => {
  await openZoomedIn(page);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const before = await page.evaluate(() => window.__gantt.selectedEntryIds);

  const point = await strokeMiddleOf(lineOf(page, 'dep-fs'));
  await page.mouse.click(point.x, point.y);

  await expect(lineOf(page, 'dep-fs')).toBeFocused();
  expect(await page.evaluate(() => window.__gantt.selectedEntryIds)).toEqual(before);
});

test('arrow keys move focus between connectors', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const ids = await connectorIds(page);
  const order = await page
    .locator('#gantt [data-connector-id]')
    .evaluateAll((nodes) => nodes.map((node) => (node as SVGElement).dataset['connectorId']!));
  expect(ids.length).toBeGreaterThan(1);

  await page.locator(`#gantt [data-connector-id="${order[0]}"]`).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(`#gantt [data-connector-id="${order[1]}"]`)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator(`#gantt [data-connector-id="${order[0]}"]`)).toBeFocused();
});

test('Delete on a focused connector removes its Dependency, and one undo restores it', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await lineOf(page, 'dep-fs').focus();

  await page.keyboard.press('Delete');

  await expect(lineOf(page, 'dep-fs')).toHaveCount(0);
  await expect(page.locator('#dependency-readout')).not.toContainText('dep-fs');
  await expect(page.locator('#removal-readout')).toContainText('dep-fs');
  expect(await page.evaluate(() => window.__dataset.entries.has('foundation-1'))).toBe(true);

  await page.evaluate(() => window.__gantt.commands.run('freegantt.undo'));
  await expect(lineOf(page, 'dep-fs')).toHaveCount(1);
  await expect(page.locator('#dependency-readout')).toContainText('dep-fs');
});

test('Delete on a focused bar still removes the Entry, not a Dependency', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const dependenciesBefore = await page.evaluate(() => window.__dependencies.all().length);
  await page.locator('#gantt .fg-bar[data-bar-id^="structure-4"]').focus();

  await page.keyboard.press('Delete');

  await expect(page.locator('#gantt .fg-bar[data-bar-id^="structure-4"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__dependencies.all().length)).toBeLessThanOrEqual(
    dependenciesBefore,
  );
  expect(await page.evaluate(() => window.__dataset.entries.has('structure-4'))).toBe(false);
});

// A selection is screen-only state, so the connector shows it at once, with no other redraw.

const selectedLines = (page: Page) => page.locator('#gantt [data-connector-id][aria-current="true"]');

test('a click on a connector shows it selected at once, and a click on empty chart clears it', async ({
  page,
}) => {
  await openZoomedIn(page);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  await expect(selectedLines(page)).toHaveCount(0);

  const point = await strokeMiddleOf(lineOf(page, 'dep-fs'));
  await page.mouse.click(point.x, point.y);

  await expect(selectedLines(page)).toHaveCount(1);
  await expect(lineOf(page, 'dep-fs')).toHaveAttribute('aria-current', 'true');
  await expect(lineOf(page, 'dep-fs')).toHaveAttribute('data-flag', /selected/);

  // The timeline's far right edge holds no bar and no connector.
  const pane = await page.locator('#gantt .fg-timeline-pane').boundingBox();
  await page.mouse.click(pane!.x + pane!.width - 30, pane!.y + 8);

  await expect(selectedLines(page)).toHaveCount(0);
  await expect(lineOf(page, 'dep-fs')).not.toHaveAttribute('data-flag', /selected/);
});

test('arrow keys move the selected style with the focus', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const order = await page
    .locator('#gantt [data-connector-id]')
    .evaluateAll((nodes) => nodes.map((node) => (node as SVGElement).dataset['connectorId']!));

  await page.locator(`#gantt [data-connector-id="${order[0]}"]`).focus();
  await expect(page.locator(`#gantt [data-connector-id="${order[0]}"]`)).toHaveAttribute(
    'aria-current',
    'true',
  );

  await page.keyboard.press('ArrowDown');

  await expect(page.locator(`#gantt [data-connector-id="${order[1]}"]`)).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(selectedLines(page)).toHaveCount(1);
});

test('a backward connector runs its long horizontal along the gap above the target row', async ({ page }) => {
  await openZoomedIn(page);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  const route = await page.evaluate(() => {
    const line = document.querySelector('#gantt [data-connector-id="dependency:dep-back"]')!;
    const target = document.querySelector('#gantt .fg-bar[data-bar-id^="tail-3"]')!;
    const layer = document.querySelector('#gantt .fg-connectors-svg')!;
    const numbers = line
      .getAttribute('d')!
      .match(/-?\d+(\.\d+)?/g)!
      .map(Number);
    const points = Array.from({ length: numbers.length / 2 }, (_, i) => ({
      x: numbers[2 * i]!,
      y: numbers[2 * i + 1]!,
    }));
    const targetBox = target.getBoundingClientRect();
    const layerBox = layer.getBoundingClientRect();
    return {
      points,
      targetCentreY: targetBox.top + targetBox.height / 2 - layerBox.top,
    };
  });

  // Four bends: stub, drop to the gap, run back, hook into the target.
  expect(route.points).toHaveLength(6);
  const run = route.points[2]!.y;
  expect(route.points[3]!.y).toBe(run);
  // The run sits half a row (16 px) above the target centre. A border can shift the box by a pixel.
  expect(Math.abs(route.targetCentreY - run - 16)).toBeLessThanOrEqual(1.5);
});

// A line passes behind the bars it crosses. Only the selected line shows above them.

test('a connector lies below the bars it crosses, and a click on the selected line still works', async ({
  page,
}) => {
  await openZoomedIn(page);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  const crossing = await page.evaluate(() => {
    const paths = Array.from(document.querySelectorAll<SVGPathElement>('#gantt path[data-connector-id]'));
    for (const path of paths) {
      const box = path.ownerSVGElement!.getBoundingClientRect();
      const length = path.getTotalLength();
      for (let at = 0; at < length; at += 2) {
        const point = path.getPointAtLength(at);
        const hit = document.elementFromPoint(box.left + point.x, box.top + point.y);
        if (hit?.closest('.fg-bar')) {
          return { x: box.left + point.x, y: box.top + point.y, id: path.dataset['connectorId']! };
        }
      }
    }
    return undefined;
  });
  expect(crossing).toBeDefined();

  const order = await page.evaluate(() => {
    const children = Array.from(document.querySelector('#gantt .fg-bars')!.parentElement!.children);
    return {
      under: children.findIndex((child) => child.matches('.fg-connectors:not(.fg-connectors-over)')),
      bars: children.findIndex((child) => child.matches('.fg-bars')),
      over: children.findIndex((child) => child.matches('.fg-connectors-over')),
    };
  });
  expect(order.under).toBeLessThan(order.bars);
  expect(order.bars).toBeLessThan(order.over);

  const point = await strokeMiddleOf(lineOf(page, 'dep-fs'));
  await page.mouse.click(point.x, point.y);
  await expect(lineOf(page, 'dep-fs')).toHaveAttribute('data-flag', /selected/);
  await expect(page.locator('#gantt .fg-connectors-over path[data-flag~="selected"]')).toHaveCount(1);
});

// An arrowhead shows at the arrival end of every connector until the page switches it off.

test('the arrowhead shows with connectorArrow end and goes with none', async ({ page }) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();
  const arrowed = page.locator('#gantt path[data-connector-id][marker-end]');
  const lines = page.locator('#gantt path[data-connector-id]');

  expect(await lines.count()).toBeGreaterThan(0);
  await expect(arrowed).toHaveCount(await lines.count());
  await expect(page.locator('#gantt marker .fg-connector-arrow')).toHaveCount(1);

  await page.getByLabel('Arrowheads').uncheck();
  await expect(arrowed).toHaveCount(0);
  expect(await page.evaluate(() => window.__gantt.connectorArrow)).toBe('none');

  await page.getByLabel('Arrowheads').check();
  await expect(arrowed).toHaveCount(await lines.count());
});

// A line follows the drag preview. The dragged bar and the successor the plugin pushes show at their
// preview places, so the lines end there too. Escape sends everything back.

test('connectors follow a bar drag and the successor it pushes, and go back on Escape', async ({ page }) => {
  await openZoomedIn(page);
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  const edges = () =>
    page.evaluate(() => {
      const layer = document.querySelector('#gantt .fg-connectors-svg')!.getBoundingClientRect();
      const line = document.querySelector('#gantt [data-connector-id="dependency:dep-fs"]')!;
      const numbers = line
        .getAttribute('d')!
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number);
      const barBox = (prefix: string) =>
        document.querySelector(`#gantt .fg-bar[data-bar-id^="${prefix}"]`)!.getBoundingClientRect();
      const first = barBox('foundation-1');
      const second = barBox('foundation-2');
      return {
        lineStart: numbers[0]!,
        lineEnd: numbers[numbers.length - 2]!,
        firstEnd: first.right - layer.left,
        secondStart: second.left - layer.left,
      };
    });

  const committed = await edges();
  expect(committed.lineStart).toBeCloseTo(committed.firstEnd, 0);
  // The successor starts at the source's end, so the line drops 8 px inside the bar's left edge.
  expect(committed.lineEnd).toBeCloseTo(committed.secondStart + 8, 0);

  const bar = (await page.locator('#gantt .fg-bar[data-bar-id^="foundation-1"]').boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2 + 400, bar.y + bar.height / 2, { steps: 12 });
  await nextFrame(page);

  const dragging = await edges();
  expect(dragging.firstEnd).toBeGreaterThan(committed.firstEnd + 100);
  expect(dragging.secondStart).toBeGreaterThan(committed.secondStart + 50);
  expect(dragging.lineStart).toBeCloseTo(dragging.firstEnd, 0);
  expect(dragging.lineEnd).toBeCloseTo(dragging.secondStart + 8, 0);

  await page.keyboard.press('Escape');
  await page.mouse.up();
  await nextFrame(page);

  const restored = await edges();
  expect(restored.lineStart).toBeCloseTo(committed.lineStart, 0);
  expect(restored.lineEnd).toBeCloseTo(committed.lineEnd, 0);
  expect(restored.firstEnd).toBeCloseTo(committed.firstEnd, 0);
});

test('a connector to a bar that starts at the end of its source drops onto the top edge', async ({
  page,
}) => {
  await page.goto('/dependencies.html');
  await expect(page.locator('#gantt .fg-bar').first()).toBeVisible();

  const route = await page.evaluate(() => {
    const line = document.querySelector<SVGPathElement>('#gantt [data-connector-id="dependency:dep-touch"]')!;
    const bar = document.querySelector('#gantt .fg-bar[data-bar-id^="tail-2"]')!;
    const layer = bar.closest('.fg-bars-layer, .fg-timeline-content') ?? bar.parentElement!;
    const origin = layer.getBoundingClientRect();
    const box = bar.getBoundingClientRect();
    const marker = document.getElementById(
      /url\(#(.+)\)/.exec(line.getAttribute('marker-end') ?? '')?.[1] ?? '',
    );
    return {
      d: line.getAttribute('d') ?? '',
      barTop: box.top - origin.top,
      hasArrowhead: marker !== null,
    };
  });
  const points = [...route.d.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }));
  expect(route.hasArrowhead).toBe(true);
  expect(points).toHaveLength(3);
  const [bend, last] = [points[1]!, points[2]!];
  // One bend: right along the source row, then straight down onto the successor.
  expect(bend.y).toBe(points[0]!.y);
  expect(last.x).toBe(bend.x);
  expect(last.y).toBeGreaterThan(bend.y);
  expect(last.y).toBeCloseTo(route.barTop, 0);
});

// The resize handles and the connect ports sit on their bar. A drag preview moves the bar, so they
// move with it. Escape sends them back.

test('resize handles and connect ports follow a bar drag, and go back on Escape', async ({ page }) => {
  await page.goto('/dependencies.html');
  const barSelector = '#gantt .fg-bar[data-bar-id^="foundation-1"]';
  await expect(page.locator(barSelector)).toBeVisible();

  const endEdges = () =>
    page.evaluate((selector) => {
      const bar = document.querySelector(selector)!.getBoundingClientRect();
      const handle = document
        .querySelector('#gantt .fg-bar-handle[data-edge="end"]')!
        .getBoundingClientRect();
      const portNode = document.querySelector<HTMLElement>('#gantt .fg-connector-port[data-edge="end"]')!;
      // A port shows only while the pointer hovers its bar, and WebKit drops that hover mid-drag.
      const port = portNode.hidden ? undefined : portNode.getBoundingClientRect().left;
      // Compare each box by its left edge. A handle and a port keep their own offset from the bar edge.
      return { bar: bar.right, handle: handle.left, port };
    }, barSelector);

  const box = (await page.locator(barSelector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await nextFrame(page);
  const committed = await endEdges();

  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 400, box.y + box.height / 2, { steps: 12 });
  await nextFrame(page);
  const dragging = await endEdges();
  expect(dragging.bar).toBeGreaterThan(committed.bar + 100);
  expect(dragging.handle - dragging.bar).toBeCloseTo(committed.handle - committed.bar, 0);
  if (dragging.port !== undefined) {
    expect(dragging.port - dragging.bar).toBeCloseTo(committed.port! - committed.bar, 0);
  }

  await page.keyboard.press('Escape');
  await page.mouse.up();
  await nextFrame(page);
  const restored = await endEdges();
  expect(restored.bar).toBeCloseTo(committed.bar, 0);
  expect(restored.handle).toBeCloseTo(committed.handle, 0);
  if (restored.port !== undefined) expect(restored.port).toBeCloseTo(committed.port!, 0);
});

test('pointing at a bar names its Entry in the status bar, and leaving clears it', async ({ page }) => {
  await page.goto('/dependencies.html');
  const readout = page.locator('#hover-readout');
  await expect(readout).toHaveText('Pointer over: none');

  await barOf(page, 'foundation-1').hover();
  await expect(readout).toHaveText('Pointer over: Foundation 1');

  await page.locator('.fg-grid-pane').hover();
  await expect(readout).toHaveText('Pointer over: none');
});
