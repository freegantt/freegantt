// api/ — the Dependency types and the edge rule, in a leaf file that imports only `model/`. Plugins
// and the built-in Dependency plugin share them with no import cycle through `api/gantt.ts`.

import type { EntryId } from '../model/index.js';

/** The plugin id other plugins name in `requires`. */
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
