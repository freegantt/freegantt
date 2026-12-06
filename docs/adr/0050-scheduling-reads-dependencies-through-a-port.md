---
status: accepted — ruled 2026-12-05 by the owner. Follows [ADR 0002](0002-scheduling-is-a-plugin-not-a-core-layer.md).
decided: Scheduling reads Dependencies through a `DependencySource` port. A plugin declares `dependencySource: true`, and core gives that source to `scheduling()`. `entryDependencies()` declares it.
open: none.
---

# Scheduling reads dependencies through a port

## Decision

```ts
interface DependencySource extends DataPlugin {
  all(): readonly Dependency[];
  predecessorsOf(entry: EntryId | string): readonly Dependency[];
  on(name: 'change', handler: () => void): Disposer; // once for each edit
  connectorIdOf(dependency: Dependency): string;
}

interface DataPluginContext {
  readonly dependencySource: DependencySource | undefined;
}
```

- A plugin declares `dependencySource: true` on its definition, like `hierarchySource`.
- A source is a Dataset plugin with a store.
- Two declared sources refuse when the Dataset starts.
- `scheduling()` with no declared source refuses. Core adds no source by itself.
- A source installs before `scheduling()`. Core checks the order.
- Existing apps keep working. `EntryDependencies` gets the `'change'` event.

## Options rejected

- **A plugin layer between them.** It adds a layer for one contract.
- **An option, `scheduling({ dependencies })`.** The app must name the source twice.
