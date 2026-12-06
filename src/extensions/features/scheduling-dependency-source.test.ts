import { describe, expect, it } from 'vitest';
import { Dataset } from '../../api/dataset.js';
import { definePlugin } from '../../api/define-plugin.js';
import type { PluginContext } from '../../api/gantt.js';
import type { Dependency, DependencyChangeHandler, DependencySource } from '../../api/dependency-source.js';
import { MissingPluginError, entryId } from '../../model/index.js';
import type { Duration, EntryId, PluginStore, StoreRowUpdated } from '../../model/index.js';
import { entryDependencies } from './entry-dependencies.js';
import type { DependencyInput } from './entry-dependencies.js';
import { SCHEDULING_ID, scheduling } from './scheduling.js';
import type { SchedulingOptions } from './scheduling.js';

const day = (offset: number): number => Date.UTC(2026, 0, 1 + offset);
const days = (value: number): Duration => ({ value, unit: 'day' });
const finishToStart = (id: string, fromId: string, toId: string): DependencyInput => ({
  id,
  fromId,
  toId,
  type: 'FS',
  lag: days(0),
});

/** `a`, `b` and `d` start on day 0, `c` starts on day 5. */
const entries = [
  { id: 'a', name: 'a', start: day(0), end: day(1) },
  { id: 'b', name: 'b', start: day(0), end: day(1) },
  { id: 'c', name: 'c', start: day(5), end: day(6) },
];

const noLag = { value: 0, unit: 'day' } as const;
const startOf = (dataset: Dataset, id: string): number | undefined => dataset.entries.get(id)?.start;
const turns = async (count = 4): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1) await Promise.resolve();
};

interface LinkRow {
  readonly predecessors: readonly string[];
}

/**
 * A Dependency source that is not `entryDependencies()`: one finish-to-start link per pair, kept in the
 * plugin's own store. `inEdit: false` leaves out the two in-edit questions.
 */
function linkSource(options: { readonly inEdit: boolean }) {
  const ownStore = 'plugin:acme.links';
  const handlers = new Set<DependencyChangeHandler>();
  let store: PluginStore<LinkRow> | undefined;
  const isOwnRow = (row: { readonly store: string }): row is StoreRowUpdated => row.store === ownStore;
  const gained = (rows: readonly StoreRowUpdated[]): Set<EntryId> =>
    new Set(rows.filter((row) => row.to !== undefined).map((row) => row.id));

  const source: DependencySource = {
    all: () =>
      [...(store?.all ?? [])].flatMap(([toId, row]) =>
        row.predecessors.map((from): Dependency => ({
          id: `${from}>${toId}`,
          fromId: entryId(from),
          toId,
          type: 'FS',
          lag: noLag,
        })),
      ),
    connectorIdOf: (dependency) => `acme:${dependency.id}`,
    on(_name, handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    ...(options.inEdit
      ? {
          changedIn: (rows: readonly StoreRowUpdated[]) => rows.some(isOwnRow),
          successorsGainedIn: (rows: readonly StoreRowUpdated[]) => gained(rows.filter(isOwnRow)),
        }
      : {}),
  };

  const plugin = definePlugin({
    id: 'acme.links',
    dependencySource: source,
    data(ctx) {
      store = ctx.store.reserve<LinkRow>();
      ctx.events.on('change', ({ changeSet }) => {
        const rows = changeSet.updated.filter(isOwnRow);
        if (rows.length === 0) return;
        for (const handler of [...handlers])
          handler({ origin: changeSet.origin, successorsGained: gained(rows) });
      });
    },
  });

  return {
    plugin,
    source,
    handlerCount: () => handlers.size,
    /** A user write: one transaction, one undo step. */
    link(fromId: string, toId: string): void {
      store?.set(toId, { predecessors: [...(store.get(toId)?.predecessors ?? []), fromId] });
    },
    /** A user write that drops every link into `toId`. */
    unlink(toId: string): void {
      store?.remove(toId);
    },
    /** A sync write: the server sent the whole set. */
    replaceWith(links: readonly (readonly [from: string, to: string])[]): void {
      const rows = new Map<string, LinkRow>();
      for (const [from, to] of links)
        rows.set(to, { predecessors: [...(rows.get(to)?.predecessors ?? []), from] });
      store?.syncAll(rows);
    },
  };
}

function customPlan(options: { readonly inEdit: boolean }, schedulingOptions?: SchedulingOptions) {
  const links = linkSource(options);
  const plugin = scheduling(schedulingOptions);
  const dataset = new Dataset({ entries, timeZone: 'UTC', plugins: [links.plugin, plugin] });
  return { links, plugin, dataset };
}

describe('scheduling() with the dependency source it is given', () => {
  it('installs and schedules with scheduling() listed before entryDependencies()', () => {
    const dependencies = entryDependencies();
    const dataset = new Dataset({ entries, timeZone: 'UTC', plugins: [scheduling(), dependencies] });

    dependencies.add(finishToStart('d1', 'a', 'b'));
    expect(startOf(dataset, 'b')).toBe(day(1));
    dataset.undo();

    expect(dependencies.all()).toEqual([]);
    expect(startOf(dataset, 'b')).toBe(day(0));
  });

  it('throws MissingPluginError when no dependency source is installed', () => {
    const create = () => new Dataset({ entries, timeZone: 'UTC', plugins: [scheduling()] });

    expect(create).toThrow(MissingPluginError);
    expect(create).toThrow(
      `plugins: "${SCHEDULING_ID}" requires "freegantt.entryDependencies", and this plugins list does not install it. Add "freegantt.entryDependencies" to the same list.`,
    );
  });

  it('writes float in the same undo step as a user remove, with the findings of the in-edit run', () => {
    const dependencies = entryDependencies();
    const plugin = scheduling({ successorMoves: 'pushAndPull' });
    const dataset = new Dataset<{ manuallyScheduled: boolean }>({
      entries: [
        ...entries,
        { id: 'd', name: 'd', start: day(8), end: day(9), props: { manuallyScheduled: true } },
      ],
      timeZone: 'UTC',
      plugins: [dependencies, plugin],
    });
    dependencies.add(finishToStart('d1', 'a', 'b'));
    dependencies.add(finishToStart('d2', 'c', 'd'));
    const floatWithLink = dataset.entries.get('a')?.read('float');

    dependencies.remove('d1');
    const findingsAfterRemove = plugin.diagnostics();
    const floatWithoutLink = dataset.entries.get('a')?.read('float');
    dataset.undo();

    // The `pushAndPull` audit of the final state names `d` as a blocked pull. The in-edit `pushOnly` run does not.
    expect(findingsAfterRemove).toEqual([]);
    expect(floatWithoutLink).not.toBe(floatWithLink);
    expect(dataset.entries.get('a')?.read('float')).toBe(floatWithLink);
    expect(
      dependencies
        .all()
        .map((dependency) => dependency.id)
        .sort(),
    ).toEqual(['d1', 'd2']);
  });

  it('pushes a successor in the same undo step when a custom source adds a Dependency', () => {
    const { links, dataset } = customPlan({ inEdit: true });

    links.link('a', 'b');
    expect(startOf(dataset, 'b')).toBe(day(1));
    dataset.undo();

    expect(startOf(dataset, 'b')).toBe(day(0));
    expect(links.source.all()).toEqual([]);
    expect(dataset.canUndo).toBe(false);
  });

  it('pushes after the edit, in its own undo step, when the source omits the in-edit questions', async () => {
    const { links, dataset } = customPlan({ inEdit: false });

    links.link('a', 'b');
    expect(startOf(dataset, 'b')).toBe(day(0));
    await turns(2);
    expect(startOf(dataset, 'b')).toBe(day(1));
    dataset.undo();

    expect(startOf(dataset, 'b')).toBe(day(0));
    expect(links.source.all()).toHaveLength(1);
    expect(dataset.canUndo).toBe(true);
  });

  it('pushes again when a redo restores the Dependency of a source that omits the in-edit questions', async () => {
    const { links, dataset } = customPlan({ inEdit: false });
    links.link('a', 'b');
    await turns();
    dataset.undo();
    dataset.undo();
    await turns();

    dataset.redo();
    await turns();

    expect(links.source.all()).toHaveLength(1);
    expect(startOf(dataset, 'b')).toBe(day(1));
    expect(dataset.canRedo).toBe(true);
    dataset.redo();
    await turns();
    expect(startOf(dataset, 'b')).toBe(day(1));
  });

  it('pushes again when an undo restores a removed Dependency of a source that omits the in-edit questions', async () => {
    const { links, dataset } = customPlan({ inEdit: false });
    links.replaceWith([['a', 'b']]);
    await turns();
    links.unlink('b');
    await turns();
    dataset.undo();
    await turns();

    expect(links.source.all()).toHaveLength(1);
    expect(startOf(dataset, 'b')).toBe(day(1));
  });

  it('pushes a sync-added Dependency of a custom source after one microtask, with no undo step', async () => {
    const { links, dataset } = customPlan({ inEdit: true });

    links.replaceWith([['a', 'b']]);
    await turns(2);

    expect(startOf(dataset, 'b')).toBe(day(1));
    expect(dataset.canUndo).toBe(false);
  });

  it('flags a cycle by the connector id the source names', () => {
    const { links, plugin, dataset } = customPlan({ inEdit: true });
    links.replaceWith([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    const providers: (() => readonly { id: string; flags?: object }[])[] = [];
    const stub = {
      dataset,
      view: {
        registerConnector(next: () => readonly { id: string; flags?: object }[]) {
          providers.push(next);
          return () => {};
        },
        onConnect: () => () => {},
        onDomEvent: () => () => {},
      },
      interaction: { registerKeyHandler: () => () => {} },
    } as unknown as PluginContext;

    plugin.view?.(stub);

    expect(providers.flatMap((provider) => provider())).toMatchObject([
      { id: 'acme:a>b', flags: { cycle: true } },
      { id: 'acme:b>a', flags: { cycle: true } },
    ]);
  });

  it('stops following the source when the Dataset is destroyed', () => {
    const { links, dataset } = customPlan({ inEdit: true });
    expect(links.handlerCount()).toBe(1);

    dataset.destroy();

    expect(links.handlerCount()).toBe(0);
  });

  it('refreshes the findings when a source outside the Dataset changes with no commit', async () => {
    const pairs: [string, string][] = [];
    const handlers = new Set<DependencyChangeHandler>();
    const outside = definePlugin({
      id: 'acme.outside',
      dependencySource: {
        all: () =>
          pairs.map(([from, to]) => ({
            id: `${from}>${to}`,
            fromId: entryId(from),
            toId: entryId(to),
            type: 'FS' as const,
            lag: noLag,
          })),
        connectorIdOf: (dependency) => `outside:${dependency.id}`,
        on(_name, handler) {
          handlers.add(handler);
          return () => handlers.delete(handler);
        },
      },
    });
    const plugin = scheduling();
    new Dataset({ entries, timeZone: 'UTC', plugins: [outside, plugin] });

    pairs.push(['a', 'b'], ['b', 'a']);
    for (const handler of handlers) handler({ origin: 'sync', successorsGained: new Set() });
    await turns(2);

    expect(plugin.diagnostics()).toEqual([{ code: 'cycle', entryIds: [entryId('a'), entryId('b')] }]);
  });
});
