import { describe, expect, it } from 'vitest';
import { resolveSetupOrder } from './plugin-order.js';
import type { OrderedPlugin } from './plugin-order.js';
import { MissingPluginError, PluginRequirementCycleError } from '../model/index.js';
import type { PluginId } from '../model/index.js';

/** The two members the sort reads, and nothing else (ADR 0019: one `requires` list covers both
 *  halves, so this sort never names a half). */
function plugin(
  id: PluginId,
  options: {
    requires?: readonly PluginId[];
    dependencySource?: true;
    requiresDependencySource?: true;
  } = {},
): OrderedPlugin {
  return { id, ...options };
}

describe('resolveSetupOrder (D-S5-31)', () => {
  it('sets up a required plugin first, whichever order the array writes', () => {
    const a = plugin('a');
    const b = plugin('b', { requires: ['a'] });
    expect(resolveSetupOrder([b, a]).map((p) => p.id)).toEqual(['a', 'b']);
    expect(resolveSetupOrder([a, b]).map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('keeps the array order between plugins that require nothing of each other', () => {
    expect(resolveSetupOrder([plugin('b'), plugin('a')]).map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('resolves a chain of requirements before its dependents', () => {
    const engine = plugin('engine', { requires: ['links'] });
    const links = plugin('links', { requires: ['calendar'] });
    const calendar = plugin('calendar');
    expect(resolveSetupOrder([engine, links, calendar]).map((p) => p.id)).toEqual([
      'calendar',
      'links',
      'engine',
    ]);
  });

  it('throws MissingPluginError naming both ids when a prerequisite is absent', () => {
    const thrown = (): unknown => resolveSetupOrder([plugin('engine', { requires: ['links'] })]);
    expect(thrown).toThrow(MissingPluginError);
    expect(thrown).toThrow(/"engine" requires "links"/);
  });

  it('throws PluginRequirementCycleError naming every plugin in the cycle', () => {
    const a = plugin('a', { requires: ['b'] });
    const b = plugin('b', { requires: ['a'] });
    let error: unknown;
    try {
      resolveSetupOrder([a, b]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(PluginRequirementCycleError);
    expect((error as PluginRequirementCycleError).pluginIds).toEqual(['a', 'b', 'a']);
  });

  describe('a declared dependency source', () => {
    const source = plugin('source', { dependencySource: true });

    it('sets up just before each plugin that requires one, whatever the list order', () => {
      const reader = plugin('reader', { requiresDependencySource: true });
      const other = plugin('other');
      expect(resolveSetupOrder([other, reader, source]).map((p) => p.id)).toEqual([
        'other',
        'source',
        'reader',
      ]);
      expect(resolveSetupOrder([reader, source, other]).map((p) => p.id)).toEqual([
        'source',
        'reader',
        'other',
      ]);
    });

    it('keeps list order when no plugin requires a source', () => {
      expect(resolveSetupOrder([plugin('b'), source, plugin('a')]).map((p) => p.id)).toEqual([
        'b',
        'source',
        'a',
      ]);
    });

    it("sets up a source's own requires before the source", () => {
      const base = plugin('base');
      const needy = plugin('source', { dependencySource: true, requires: ['base'] });
      const reader = plugin('reader', { requiresDependencySource: true });
      expect(resolveSetupOrder([reader, needy, base]).map((p) => p.id)).toEqual(['base', 'source', 'reader']);
    });
  });
});
