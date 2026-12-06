import { describe, expect, it, vi } from 'vitest';
import { Dataset } from './dataset.js';
import { definePlugin } from './define-plugin.js';
import type { DependencySource } from './dependency-source.js';
import { DuplicateSourceError, MissingPluginError, PluginSetupError } from '../model/index.js';
import type { PluginId } from '../model/index.js';

/** A source that answers no Dependency. */
const emptySource = (): DependencySource => ({
  all: () => [],
  connectorIdOf: (dependency) => `empty:${dependency.id}`,
  on: () => () => undefined,
});

const sourcePlugin = (id: PluginId, source: DependencySource, setups: PluginId[] = []) =>
  definePlugin({
    id,
    dependencySource: source,
    data() {
      setups.push(id);
    },
  });

describe('a plugin that declares dependencySource', () => {
  it('hands the source to every data() as ctx.dependencySource, with the reader listed first', () => {
    const source = emptySource();
    const setups: PluginId[] = [];
    const seen: (DependencySource | undefined)[] = [];
    const reader = definePlugin({
      id: 'acme.reader',
      requiresDependencySource: true,
      data(ctx) {
        setups.push('acme.reader');
        seen.push(ctx.dependencySource);
      },
    });
    const bystander = definePlugin({
      id: 'acme.bystander',
      data(ctx) {
        seen.push(ctx.dependencySource);
      },
    });

    new Dataset({
      timeZone: 'UTC',
      entries: [],
      plugins: [reader, bystander, sourcePlugin('acme.links', source, setups)],
    });

    expect(seen).toEqual([source, source]);
    expect(setups).toEqual(['acme.links', 'acme.reader']);
  });

  it('leaves ctx.dependencySource absent when no plugin declares one', () => {
    const seen: boolean[] = [];
    const plain = definePlugin({
      id: 'acme.plain',
      data(ctx) {
        seen.push('dependencySource' in ctx);
      },
    });

    new Dataset({ timeZone: 'UTC', entries: [], plugins: [plain] });

    expect(seen).toEqual([false]);
  });

  it('throws DuplicateSourceError naming the key and both plugins when two declare it', () => {
    const plugins = [sourcePlugin('acme.one', emptySource()), sourcePlugin('acme.two', emptySource())];

    const error = catchError(() => new Dataset({ timeZone: 'UTC', entries: [], plugins }));

    expect(error).toBeInstanceOf(DuplicateSourceError);
    expect((error as DuplicateSourceError).code).toBe('duplicate-source');
    expect((error as DuplicateSourceError).flag).toBe('dependencySource');
    expect((error as DuplicateSourceError).pluginIds).toEqual(['acme.one', 'acme.two']);
  });

  it('throws MissingPluginError for a reader with no source, before any data() runs', () => {
    const data = vi.fn();
    const reader = definePlugin({ id: 'acme.reader', requiresDependencySource: true, data });

    const error = catchError(() => new Dataset({ timeZone: 'UTC', entries: [], plugins: [reader] }));

    expect(error).toBeInstanceOf(MissingPluginError);
    expect(error).not.toBeInstanceOf(PluginSetupError);
    expect((error as MissingPluginError).pluginId).toBe('acme.reader');
    expect((error as MissingPluginError).requiredId).toBe('freegantt.entryDependencies');
    expect(data).not.toHaveBeenCalled();
  });
});

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}
