import { describe, expect, it } from 'vitest';
import { Dataset } from '../../api/dataset.js';
import { definePlugin } from '../../api/define-plugin.js';
import type { DataPlugin } from '../../api/gantt.js';
import type { DependencyChange, DependencySource } from '../../api/dependency-source.js';
import { entryId } from '../../model/index.js';
import type { Duration, EntryId, StoreRowUpdated } from '../../model/index.js';
import { ENTRY_DEPENDENCIES_ID, entryDependencies } from './entry-dependencies.js';

const days = (value: number): Duration => ({ value, unit: 'day' });
const day = (offset: number): number => Date.UTC(2026, 0, 1 + offset);

const dependency = (id: string, fromId: string, toId: string, lag = 0) => ({
  id,
  fromId,
  toId,
  type: 'FS' as const,
  lag: days(lag),
});

function plan() {
  const dependencies = entryDependencies();
  const dataset = new Dataset({
    entries: ['a', 'b', 'c'].map((id) => ({ id, name: id, start: day(0), end: day(1) })),
    timeZone: 'UTC',
    plugins: [dependencies],
  });
  return { dependencies, dataset };
}

const row = (store: StoreRowUpdated['store'], from: unknown, to: unknown): StoreRowUpdated => ({
  store,
  id: entryId('b'),
  from,
  to,
});
const predecessors = (lag: number) => ({
  predecessors: [{ id: 'd1', fromId: entryId('a'), type: 'FS', lag: days(lag) }],
});
const ownStore = `plugin:${ENTRY_DEPENDENCIES_ID}` as const;

describe('entryDependencies() as the Dependency source', () => {
  it('declares itself the source, and a reader receives it', () => {
    const dependencies = entryDependencies();
    const received: (DependencySource | undefined)[] = [];
    const reader = definePlugin({
      id: 'acme.reader',
      requiresDependencySource: true,
      data(ctx) {
        received.push(ctx.dependencySource);
      },
    });

    new Dataset({ entries: [], timeZone: 'UTC', plugins: [reader, dependencies] });

    expect(received).toEqual([dependencies.dependencySource]);
  });

  it('is both a plugin and a source', () => {
    const plugin: DataPlugin = entryDependencies();
    const source: DependencySource = entryDependencies().dependencySource;
    expect([plugin, source]).toHaveLength(2);
  });

  it('answers all() with the Dependencies', () => {
    const { dependencies } = plan();
    dependencies.add(dependency('d1', 'a', 'b'));

    expect(dependencies.dependencySource.all().map((one) => one.id)).toEqual(['d1']);
  });

  it('names the connector of a Dependency dependency:<id>', () => {
    const { dependencies } = plan();
    dependencies.add(dependency('d1', 'a', 'b'));
    const [added] = dependencies.all();

    expect(dependencies.dependencySource.connectorIdOf(added!)).toBe('dependency:d1');
  });

  describe('changedIn', () => {
    const source = entryDependencies().dependencySource;
    const changedIn = (rows: readonly StoreRowUpdated[]): boolean | undefined => source.changedIn?.(rows);

    it('is true for an add, a change and a remove-only row of its store', () => {
      expect(changedIn([row(ownStore, undefined, predecessors(0))])).toBe(true);
      expect(changedIn([row(ownStore, predecessors(0), predecessors(1))])).toBe(true);
      expect(changedIn([row(ownStore, predecessors(0), undefined)])).toBe(true);
    });

    it('is false for another store', () => {
      expect(changedIn([row('plugin:acme.other', undefined, predecessors(0))])).toBe(false);
    });
  });

  describe('successorsGainedIn', () => {
    const source = entryDependencies().dependencySource;
    const successorsGainedIn = (rows: readonly StoreRowUpdated[]): ReadonlySet<EntryId> | undefined =>
      source.successorsGainedIn?.(rows);

    it('names the successor of an added Dependency', () => {
      expect(successorsGainedIn([row(ownStore, undefined, predecessors(0))])).toEqual(
        new Set([entryId('b')]),
      );
    });

    it('names the successor of a Dependency with a changed lag', () => {
      expect(successorsGainedIn([row(ownStore, predecessors(0), predecessors(2))])).toEqual(
        new Set([entryId('b')]),
      );
    });

    it('names no successor for a remove-only row', () => {
      expect(successorsGainedIn([row(ownStore, predecessors(0), undefined)])?.size).toBe(0);
    });

    it('names no successor for another store', () => {
      expect(successorsGainedIn([row('plugin:acme.other', undefined, predecessors(0))])?.size).toBe(0);
    });
  });

  describe("on('change')", () => {
    function record() {
      const { dependencies, dataset } = plan();
      const changes: DependencyChange[] = [];
      const stop = dependencies.dependencySource.on('change', (change) => changes.push(change));
      return { dependencies, dataset, changes, stop };
    }

    it('fires once for an add, naming the successor', () => {
      const { dependencies, changes } = record();

      dependencies.add(dependency('d1', 'a', 'b'));

      expect(changes).toEqual([{ origin: 'user', successorsGained: new Set([entryId('b')]) }]);
    });

    it('fires once for a replaceAll, with the sync origin', () => {
      const { dependencies, changes } = record();

      dependencies.replaceAll([dependency('d1', 'a', 'b'), dependency('d2', 'b', 'c')]);

      expect(changes.map((change) => change.origin)).toEqual(['sync']);
    });

    it('fires once for a remove, naming no successor', () => {
      const { dependencies, changes } = record();
      dependencies.add(dependency('d1', 'a', 'b'));
      changes.length = 0;

      dependencies.remove('d1');

      expect(changes).toEqual([{ origin: 'user', successorsGained: new Set() }]);
    });

    it('fires once for an undo', () => {
      const { dependencies, dataset, changes } = record();
      dependencies.add(dependency('d1', 'a', 'b'));
      changes.length = 0;

      dataset.undo();

      expect(changes.map((change) => change.origin)).toEqual(['undo']);
    });

    it('fires once when an Entry remove takes a Dependency with it', () => {
      const { dependencies, dataset, changes } = record();
      dependencies.add(dependency('d1', 'a', 'b'));
      changes.length = 0;

      dataset.entries.remove('a');

      expect(changes).toHaveLength(1);
      expect(dependencies.all()).toEqual([]);
    });

    it('does not fire for an Entry date edit', () => {
      const { dependencies, dataset, changes } = record();
      dependencies.add(dependency('d1', 'a', 'b'));
      changes.length = 0;

      dataset.entries.update('c', { start: day(3), end: day(4) });

      expect(changes).toEqual([]);
    });

    it('stops when the returned Disposer runs', () => {
      const { dependencies, changes, stop } = record();

      stop();
      dependencies.add(dependency('d1', 'a', 'b'));

      expect(changes).toEqual([]);
    });
  });
});
