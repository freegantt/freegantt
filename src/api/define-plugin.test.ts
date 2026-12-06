// api/ — ADR 0019's own acceptance: one plugin, two halves, one install site. Everything here goes
// through the public surface a consumer reaches, because the install site is the thing under test.

import { describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import { definePlugin } from './define-plugin.js';
import {
  DuplicatePluginIdError,
  PluginNotInstalledError,
  PluginSetupError,
  entryId,
} from '../model/index.js';
import type { ChangeSet } from '../model/index.js';
import type { ChromePlugin, DataPlugin } from './index.js';

const entries = [
  { id: 'p1', name: 'Sitework', start: '2026-09-01', end: '2026-09-02' },
  { id: 't1', name: 'Design', parentId: 'p1', start: '2026-09-01', end: '2026-09-02', props: { cost: 500 } },
];

function newDataset(plugins: readonly (ChromePlugin | DataPlugin)[] = []): Dataset {
  return new Dataset({ timeZone: 'UTC', entries, plugins });
}

function mount(
  dataset: Dataset,
  plugins?: readonly ChromePlugin[],
): { gantt: Gantt; container: HTMLElement } {
  const container = document.createElement('div');
  document.body.append(container);
  const gantt = new Gantt({ dataset, container, ...(plugins ? { plugins } : {}) });
  return { gantt, container };
}

/** Which variant each painted bar wears, by Bar id. The rendered `data-variant` attribute is the
 *  one public reading of a resolved variant. */
function variantsOn(container: HTMLElement): Record<string, string> {
  const painted: Record<string, string> = {};
  for (const bar of Array.from(container.querySelectorAll<HTMLElement>('.fg-bar'))) {
    const id = bar.getAttribute('data-bar-id');
    const variant = bar.getAttribute('data-variant');
    if (id !== null && variant !== null) painted[id] = variant;
  }
  return painted;
}

/** Both halves in one object: the `data` half declares a rolling-up Field, the `view` half paints
 *  the rows that carry it. This is the shape ADR 0019 exists for. */
function costing(seen: string[], ganttsSeen: unknown[] = []) {
  return definePlugin({
    id: 'demo.costing',
    fieldTypes: { money: { rollUp: 'sum' } },
    fields: [{ key: 'cost', type: 'money' }],
    data() {
      seen.push('data');
    },
    view(ctx) {
      seen.push('view');
      ganttsSeen.push(ctx.gantt);
      ctx.variants.add({
        name: 'costed',
        when: (entry) => entry.read('cost') !== undefined,
        paint: () => ({ class: { 'demo-costed-bar': true } }),
      });
    },
  });
}

describe('one plugin, two halves, one install site (ADR 0019)', () => {
  it('runs the data half once, on the finished Dataset — its Field and the Rollup are already there', () => {
    const seen: string[] = [];
    const dataset = newDataset([costing(seen)]);

    expect(seen).toEqual(['data']);
    expect(dataset.field('cost')?.type).toBe('money');
    expect(dataset.entries.get('p1')?.read('cost')).toBe(500);
  });

  it('runs the view half once per Gantt bound to that Dataset, each with its own context (I2)', () => {
    const seen: string[] = [];
    const ganttsSeen: unknown[] = [];
    const dataset = newDataset([costing(seen, ganttsSeen)]);
    const first = mount(dataset);
    const second = mount(dataset);

    expect(seen).toEqual(['data', 'view', 'view']);
    // One `view(ctx)` call is one Gantt's worth of state: each half saw its own Gantt.
    expect(ganttsSeen).toEqual([first.gantt, second.gantt]);
    // Neither Gantt reports the Dataset's plugin as its own, because neither installed it.
    expect(first.gantt.plugins).toEqual([]);
    expect(second.gantt.plugins).toEqual([]);
  });

  it('paints a Dataset plugin variant on the first frame, with no Gantt-side install', async () => {
    const { container } = mount(newDataset([costing([])]));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(variantsOn(container)['t1:0']).toBe('costed');
    const bar = container.querySelector<HTMLElement>('.fg-bar[data-variant="costed"]')!;
    expect(bar.classList.contains('demo-costed-bar')).toBe(true);
  });

  it('leaves a chrome-only plugin on the Gantt, and reconfigures it live', () => {
    const installed: string[] = [];
    const shading = () =>
      definePlugin({
        id: 'demo.shading',
        view() {
          installed.push('shading');
          return () => installed.push('shading disposed');
        },
      });

    const { gantt } = mount(newDataset(), [shading()]);
    expect(gantt.plugins.map((plugin) => plugin.id)).toEqual(['demo.shading']);

    gantt.plugins = [];
    expect(installed).toEqual(['shading', 'shading disposed']);

    gantt.installPlugin(shading());
    expect(gantt.hasPlugin('demo.shading')).toBe(true);
    gantt.uninstallPlugin('demo.shading');
    expect(gantt.hasPlugin('demo.shading')).toBe(false);
  });

  it('refuses to uninstall a Dataset plugin from a Gantt, because the Gantt did not install it', () => {
    const { gantt } = mount(newDataset([costing([])]));
    expect(() => gantt.uninstallPlugin('demo.costing')).toThrow(PluginNotInstalledError);
  });

  it('gives every Gantt on a Dataset a chrome-only plugin installed there', () => {
    const installed: string[] = [];
    const shading = definePlugin({
      id: 'demo.shading',
      view() {
        installed.push('shading');
      },
    });
    const dataset = newDataset([shading]);
    mount(dataset);
    mount(dataset);
    expect(installed).toEqual(['shading', 'shading']);
  });
});

describe('the wrong install site (ADR 0019)', () => {
  const costed = costing([]);

  it('throws PluginSetupError, and the message says where to install it', () => {
    const dataset = newDataset();
    // The compiler refuses this first — see the `@ts-expect-error` case below. This is the caller
    // the compiler never met: plain JavaScript, or a list a helper widened.
    const widened = [costed] as unknown as readonly ChromePlugin[];

    let thrown: unknown;
    try {
      mount(dataset, widened);
    } catch (caught) {
      thrown = caught;
    }
    expect(thrown).toBeInstanceOf(PluginSetupError);
    expect((thrown as PluginSetupError).pluginId).toBe('demo.costing');
    expect((thrown as Error).message).toMatch(/installs on the Dataset, not on the Gantt/);
    // The id is quoted, and the site is shown with no fake call around it.
    expect((thrown as Error).message).toContain('id "demo.costing"');
    expect((thrown as Error).message).toMatch(/new Dataset\(\{ entries, plugins: \[…\] \}\)/);
  });

  it('throws the same error from the live setter and from installPlugin', () => {
    const { gantt } = mount(newDataset());
    const widened = costed as unknown as ChromePlugin;
    expect(() => {
      gantt.plugins = [widened];
    }).toThrow(PluginSetupError);
    expect(() => gantt.installPlugin(widened)).toThrow(PluginSetupError);
  });

  it('does not typecheck, and this @ts-expect-error is what stops that refusal regressing', () => {
    const dataset = newDataset();
    const container = document.createElement('div');
    expect(
      () =>
        new Gantt({
          dataset,
          container,
          // @ts-expect-error ADR 0019: a plugin with a `data` half installs on the Dataset.
          plugins: [costed],
        }),
    ).toThrow(PluginSetupError);
  });

  it('does not typecheck a chrome plugin that declares a Dependency source', () => {
    const container = document.createElement('div');
    const source = { all: () => [], connectorIdOf: () => 'x', on: () => () => undefined };
    expect(
      () =>
        new Gantt({
          dataset: newDataset(),
          container,
          // @ts-expect-error a Dependency source lives on the Dataset, so a chrome-only list refuses it.
          plugins: [{ id: 'demo.source', dependencySource: source, view() {} }],
        }),
    ).not.toThrow();
  });

  it('does not typecheck a chrome plugin that declares a calendar source', () => {
    const container = document.createElement('div');
    const source = { calendarOf: () => undefined };
    expect(
      () =>
        new Gantt({
          dataset: newDataset(),
          container,
          // @ts-expect-error a calendar source lives on the Dataset, so a chrome-only list refuses it.
          plugins: [{ id: 'demo.calendars', calendarSource: source, view() {} }],
        }),
    ).not.toThrow();
  });

  it('refuses a chrome id that a Dataset plugin already holds', () => {
    const dataset = newDataset([costing([])]);
    const clash = definePlugin({ id: 'demo.costing', view() {} });
    expect(() => mount(dataset, [clash])).toThrow(DuplicatePluginIdError);
  });

  it('a fields-only plugin compiles with no data(), and installs on the Dataset alone', () => {
    const fieldsOnly = () => definePlugin({ id: 'demo.fieldsOnly', fields: [{ key: 'owner' }] });
    const dataset = newDataset([fieldsOnly()]);
    expect(dataset.field('owner')).toBeDefined();

    const container = document.createElement('div');
    expect(
      () =>
        new Gantt({
          dataset: newDataset(),
          container,
          // @ts-expect-error `data` is optional, but `fields` alone still refuses this install
          // site — a data half shapes the Dataset's own construction, and a Gantt mounts after that.
          plugins: [fieldsOnly()],
        }),
    ).toThrow(PluginSetupError);
  });

  it.each([
    ['fields', () => definePlugin({ id: 'demo.fieldsOnly', fields: [{ key: 'owner' }] })],
    [
      'fieldTypes',
      () => definePlugin({ id: 'demo.fieldTypesOnly', fieldTypes: { money: { rollUp: 'sum' } } }),
    ],
    [
      'aggregators',
      () => definePlugin({ id: 'demo.aggregatorsOnly', aggregators: { total: () => undefined } }),
    ],
    ['hierarchySource', () => definePlugin({ id: 'demo.treeOnly', hierarchySource: (next) => next })],
  ] as const)(
    'refuses a widened plugin that declares %s alone, with no data() half',
    (_member, makePlugin) => {
      // No `data` half runs, but each of these still names the Dataset as home — a Gantt must
      // refuse it the same way `costed`'s `data` half does above.
      const widened = makePlugin() as unknown as ChromePlugin;
      expect(() => mount(newDataset(), [widened])).toThrow(PluginSetupError);
    },
  );
});

describe('requires covers both halves', () => {
  it('orders a chrome plugin after the Dataset plugin it requires', () => {
    const order: string[] = [];
    const base = definePlugin({
      id: 'demo.base',
      data() {
        order.push('base data');
      },
      view() {
        order.push('base view');
      },
    });
    const rider = definePlugin({
      id: 'demo.rider',
      requires: ['demo.base'],
      view() {
        order.push('rider view');
      },
    });

    mount(newDataset([base]), [rider]);
    expect(order).toEqual(['base data', 'base view', 'rider view']);
  });

  it('lets a chrome plugin require a plugin whose only half is data', () => {
    const order: string[] = [];
    const headless = definePlugin({
      id: 'demo.headless',
      data() {
        order.push('headless data');
      },
    });
    const rider = definePlugin({
      id: 'demo.rider',
      requires: ['demo.headless'],
      view() {
        order.push('rider view');
      },
    });

    const { gantt } = mount(newDataset([headless]), [rider]);
    expect(order).toEqual(['headless data', 'rider view']);
    // A plugin with no `view` half runs nothing on the Gantt, and stays off the Gantt's own list.
    expect(gantt.plugins.map((plugin) => plugin.id)).toEqual(['demo.rider']);
  });
});

describe('a failed install unwinds what it set up before it', () => {
  it('disposes the data halves already installed, and rethrows PluginSetupError', () => {
    const log: string[] = [];
    const good = definePlugin({
      id: 'demo.good',
      data() {
        log.push('good');
        return () => log.push('good disposed');
      },
    });
    const bad = definePlugin({
      id: 'demo.bad',
      requires: ['demo.good'],
      data() {
        throw new Error('bad data half');
      },
    });

    expect(() => newDataset([good, bad])).toThrow(PluginSetupError);
    expect(log).toEqual(['good', 'good disposed']);
  });

  it('disposes the view halves already installed, and leaves the Dataset alone', () => {
    const log: string[] = [];
    const good = definePlugin({
      id: 'demo.good',
      view() {
        log.push('good');
        return () => log.push('good disposed');
      },
    });
    const bad = definePlugin({
      id: 'demo.bad',
      requires: ['demo.good'],
      view() {
        throw new Error('bad view half');
      },
    });

    const dataset = newDataset();
    expect(() => mount(dataset, [good, bad])).toThrow(PluginSetupError);
    expect(log).toEqual(['good', 'good disposed']);
    expect(dataset.entries.get('t1')?.name).toBe('Design');
  });
});

describe('a plugin names its own keys', () => {
  interface ApprovedProps {
    approved?: boolean;
  }

  it('installs a plugin typed with its own keys into a Dataset typed with the consumer keys', () => {
    interface TaskProps {
      cost?: number;
    }

    const locks = () =>
      definePlugin<ApprovedProps>({
        id: 'demo.locks',
        fields: [{ key: 'approved', type: 'boolean', editable: 'api' }],
        data(ctx) {
          ctx.dataset.entries.update('t1', { approved: true });
        },
      });

    const dataset = new Dataset<TaskProps>({ timeZone: 'UTC', entries, plugins: [locks()] });
    expect(dataset.entries.get('t1')?.read('approved')).toBe(true);
  });

  it('types the plugin write against its own keys, not the consumer keys', () => {
    const locks = () =>
      definePlugin<ApprovedProps>({
        id: 'demo.locks',
        fields: [{ key: 'approved', type: 'boolean', editable: 'api' }],
        data(ctx) {
          // @ts-expect-error `ctx.dataset` sees this plugin's own keys, not the consumer's `cost`.
          ctx.dataset.entries.update('t1', { cost: 1 });
        },
      });
    expect(locks).toBeDefined();
  });

  it('refuses a fields key that its type argument does not name', () => {
    // @ts-expect-error a fields key must be a key of the plugin's own props
    definePlugin<ApprovedProps>({ id: 'demo.typo', fields: [{ key: 'lockd' }] });
    expect(true).toBe(true);
  });

  it('a typed plugin overrides a core Field in its own fields list', () => {
    const overridesStart = definePlugin<ApprovedProps>({
      id: 'demo.overrides-start',
      fields: [{ key: 'start', editable: 'api' }],
      data() {},
    });
    expect(overridesStart).toBeDefined();
  });

  it('lets an untyped plugin declare any key', () => {
    const dataset = newDataset([definePlugin({ id: 'demo.any', fields: [{ key: 'owner' }] })]);
    expect(dataset.field('owner')).toBeDefined();
  });

  it('installs a chrome plugin typed with its own keys on a Gantt typed with the consumer keys', () => {
    interface TaskProps {
      cost?: number;
    }

    // `marks()` names a key of its own, `consumed`, that TaskProps does not — the Gantt still
    // installs it, because its type argument names only its own keys, not the consumer's.
    const marks = () => definePlugin<{ consumed?: boolean }>({ id: 'demo.marks', view() {} });

    const dataset = new Dataset<TaskProps>({ timeZone: 'UTC', entries, fields: [{ key: 'consumed' }] });
    const container = document.createElement('div');
    document.body.append(container);
    const gantt = new Gantt<TaskProps>({ dataset, container, plugins: [marks()] });

    gantt.uninstallPlugin('demo.marks');
    gantt.installPlugin(marks());
    expect(gantt.hasPlugin('demo.marks')).toBe(true);
  });
});

describe('a plugin removes an Entry through the removal hook', () => {
  it('removes the parent of the last child in one ChangeSet and one undo step', () => {
    const removesEmptyParent = definePlugin({
      id: 'demo.tidy',
      data(ctx) {
        ctx.edits.setRemovalExtender(
          () => (request) =>
            request.removedEntryIds.has(entryId('t1')) && !request.hasChildren('p1')
              ? new Set([entryId('p1')])
              : new Set(),
        );
      },
    });
    const dataset = newDataset([removesEmptyParent]);
    const changeSets: ChangeSet[] = [];
    dataset.on('change', ({ changeSet }) => {
      changeSets.push(changeSet);
    });

    dataset.entries.remove('t1');

    expect(changeSets).toHaveLength(1);
    expect(dataset.entries.has('p1')).toBe(false);

    dataset.undo();

    expect(dataset.entries.has('p1')).toBe(true);
    expect(dataset.entries.has('t1')).toBe(true);
  });
});
