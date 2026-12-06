// harness/plugins/ — written as a third party would: everything below comes from 'freegantt'.
// An app keeps its Dependencies in its own array, outside `entryDependencies()`. This plugin hands
// that array to the Dataset as the Dependency source, so `scheduling()` schedules from it, and it
// draws one connector for each Dependency, named by the source's own `connectorIdOf`.
import { definePlugin } from 'freegantt';
import type { Dependency, DependencyChangeHandler, DependencySource, EntryId } from 'freegantt';

/** What the page holds after installing: the plugin, plus the calls that read and change the array. */
export interface AppDependencies {
  readonly plugin: ReturnType<typeof createPlugin>;
  all(): readonly Dependency[];
  /** Adds one Dependency to the app's array and tells every reader of the source. */
  add(dependency: Dependency): void;
}

function createPlugin(source: DependencySource, list: () => readonly Dependency[]) {
  return definePlugin({
    id: 'demo.appDependencies',
    dependencySource: source,
    view(ctx) {
      // What lines does the plugin want? One for each Dependency, named by the source.
      ctx.view.registerConnector(() =>
        list().map((dependency) => ({
          id: source.connectorIdOf(dependency),
          from: { entryId: dependency.fromId, edge: 'end' },
          to: { entryId: dependency.toId, edge: 'start' },
        })),
      );
      // When must the lines move? After each change of the array.
      return source.on('change', () => ctx.view.refreshConnectors());
    },
  });
}

export function appDependencies(initial: readonly Dependency[]): AppDependencies {
  const list: Dependency[] = [...initial];
  const handlers = new Set<DependencyChangeHandler>();

  // The three required members. The in-edit queries stay out: the app writes no Dataset store, so
  // the Dependency source reports each change with `on('change')` and origin `'sync'`.
  const source: DependencySource = {
    all: () => list,
    connectorIdOf: (dependency) => `app:${dependency.id}`,
    on(_name, handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };

  return {
    plugin: createPlugin(source, () => list),
    all: () => list,
    add(dependency) {
      list.push(dependency);
      const successorsGained = new Set<EntryId>([dependency.toId]);
      for (const handler of [...handlers]) handler({ origin: 'sync', successorsGained });
    },
  };
}
