// api/ — the Dependency types, the edge rule and the Dependency source port, in a leaf file that
// imports only `model/`. Plugins and the built-in Dependency plugin share them with no import cycle
// through `api/gantt.ts`.

import type { ChangeOrigin, Disposer, EntryId, StoreRowUpdated } from '../model/index.js';

/** The plugin id of `entryDependencies()`, the built-in Dependency source. */
export const ENTRY_DEPENDENCIES_ID = 'freegantt.entryDependencies';

/** Which edge of the predecessor drives which edge of the successor. */
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

/** Days between the two edges. A negative lag lets the successor overlap its predecessor. */
export interface DependencyLag {
  readonly value: number;
  readonly unit: 'day';
}

/** A Dependency as the store holds it and `all()` reads it. */
export interface Dependency {
  readonly id: string;
  readonly fromId: EntryId;
  readonly toId: EntryId;
  readonly type: DependencyType;
  readonly lag: DependencyLag;
}

export type BarEdge = 'start' | 'end';

/** Each type joins one edge of the predecessor to one edge of the successor. */
export function edgesOf(type: DependencyType): readonly [from: BarEdge, to: BarEdge] {
  switch (type) {
    case 'FS':
      return ['end', 'start'];
    case 'SS':
      return ['start', 'start'];
    case 'FF':
      return ['end', 'end'];
    case 'SF':
      return ['start', 'end'];
  }
}

/** What a Dependency source's `change` event carries: one change of the Dependencies. */
export interface DependencyChange {
  /** The origin of the change. A source that lives outside the Dataset uses `'sync'`. */
  readonly origin: ChangeOrigin;
  /** The successors that gained a Dependency, or hold a changed one. A remove adds none. */
  readonly successorsGained: ReadonlySet<EntryId>;
}

export type DependencyChangeHandler = (change: DependencyChange) => void;

/** The one door through which a plugin reads Dependencies. `entryDependencies()` supplies one. A
 *  plugin that declares `dependencySource` supplies another.
 *
 *  A plugin that needs the in-edit answers falls back on the `change` event when the source omits
 *  `changedIn` and `successorsGainedIn`. It then reacts after the edit, in a separate undo step. */
export interface DependencySource {
  /** Every Dependency. Inside an edit, it reads the state the edit leaves. */
  all(): readonly Dependency[];
  /** The id of the connector that draws this Dependency. Another plugin flags that connector by this id. */
  connectorIdOf(dependency: Dependency): string;
  /** Calls `handler` once after each change of a Dependency. The handler must not write inside the
   *  Dataset's `change` fan-out. Returns the call that removes the handler. */
  on(name: 'change', handler: DependencyChangeHandler): Disposer;
  /** Does any of these store row changes add, change or remove a Dependency? Lets a plugin react
   *  inside the edit that wrote the Dependency, in the same undo step. */
  changedIn?(rows: readonly StoreRowUpdated[]): boolean;
  /** The successors that gained a Dependency, or hold a changed one, in these store row changes. */
  successorsGainedIn?(rows: readonly StoreRowUpdated[]): ReadonlySet<EntryId>;
}
