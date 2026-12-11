# Plugin authoring guide

A plugin adds behavior to FreeGantt without a fork. This guide shows the one
plugin type and its two halves, where each half installs, every registration
seam a plugin can use, and the errors an author meets.

The Docusaurus site serves this page itself, so one rendering exists and not
two. This guide describes the current shipped surface, and its fenced examples typecheck
against HEAD.

Every claim below names the test that proves it. If a claim in an earlier
draft had no test, this guide drops the claim instead of stating it as fact.

## One plugin, two halves

A plugin is one object. It names an `id`, and it fills one or both halves.

| Half | What it sees | Context type | DOM access | Runs |
| --- | --- | --- | --- | --- |
| `data(ctx)` | fields, edits, events, its own store | `DatasetPluginContextOf` | No | once, on the finished Dataset |
| `view(ctx)` | rendering, interaction, commands | `PluginContextOf` | Yes | once per `Gantt`, once that Gantt is built, before its first frame |

**The install site is where the state lives.** A `data` half declares what
shapes the Dataset's own construction, and a Dataset installs its plugins
once, so a plugin with a `data` half installs on the `Dataset`.
Every `Gantt` bound to that Dataset then runs the `view` half once, each with
its own context. A chrome-only plugin — no `data` half — installs on the
`Gantt`, and `gantt.plugins` reconfigures it live.

A `data` half never touches `document` or `window` — the same DOM-free rule
`data/` itself follows.

`definePlugin` reads which halves an object fills and narrows to that arm. So a
plugin with a `data` half does not typecheck into `GanttOptions.plugins`.

### Reading the Gantt from `view()`

`view(ctx)` runs once its Gantt is built, before that Gantt's first frame — so
`ctx.gantt` is readable straight away: every option the constructor applied
(selection, zoom presets, theme, `a11yLabel`) already answers real state.

- A DOM or painted-bar question has no answer yet — `ctx.view.dom.barFor(id)`
  answers `undefined` inside `view()`. Read the DOM from a handler, never from
  the body of `view()`.
- A `view()`-time write to `ctx.gantt` (for example, `ctx.gantt.selectedEntryIds
  = [...]`) is silent: it fires no event, and no other plugin's handler hears
  it, because construction has not finished. The same write from a later
  `installPlugin` call fires normally.
- Seed data in `data()`, not in `view()`. A Dataset write inside `view()` is
  not a Gantt event — it fires the Dataset's own `change` and becomes an
  undo step, and the Gantt must never clear a shared Dataset's History on its
  own construction.
- `ctx.gantt.plugins` reads `[]` during `view()`, at construction and on a
  later `installPlugin` alike — the install commits only once every plugin's
  `view()` has returned.

## The smallest working chrome plugin

`harness/plugins/over-budget-rows.ts` is a real, shipped example. It stripes
every row whose `cost` field reads above a threshold, and registers nothing
else:

```ts
import { definePlugin } from 'freegantt';

function overBudgetRows(threshold: number) {
  return definePlugin({
    id: 'demo.overBudgetRows',
    view(ctx) {
      ctx.view.registerDecoration('underBars', ({ rows }) =>
        rows
          .filter((row) => {
            const entryId = row.entryIds[0];
            if (entryId === undefined) return false;
            const cost = ctx.dataset.entries.get(entryId)?.read('cost');
            return typeof cost === 'number' && cost > threshold;
          })
          .map((row) => ({ kind: 'rowStripe' as const, rowId: row.id })),
      );
    },
  });
}

export { overBudgetRows };
```

The plugin returns nothing from `view`. It does not need a `Disposer`,
because `ctx.disposables` already retracts the `registerDecoration` call when
the plugin is removed.

Wrap `definePlugin` in a factory, as above. One factory call is one install's
worth of state, so two Gantts on one page share none of it.

### Give every band a Part, and theme it with a Token

A decoration paints a bare rectangle. Put a class on it, and CSS can reach it.
The shipped `timeShading()` plugin is the example to copy: every band it writes
carries the Part `.fg-time-shading`, and that Part's background reads the Token
`--fg-time-shading-fill`, so the plugin looks right with no page CSS at all.

```ts
import { timeShading, daysOfWeek, type Gantt } from 'freegantt';

declare const gantt: Gantt;

gantt.installPlugin(timeShading([{ covers: daysOfWeek(6, 7), class: 'weekend' }]));
```

```css
/* Level 1: retheme every band, no selector needed. */
:root { --fg-time-shading-fill: rgb(0 0 0 / 0.08); }

/* Level 2: a rule's own `class` rides beside the Part, so two rules differ. */
.fg-time-shading.weekend { background: rgb(180 40 40 / 0.06); }
```

Write the Part yourself for your own plugin, the same way: one stable class on
every band, plus whatever the caller asked for. A consumer then themes your
plugin with a Token and never has to know your selector.

## The smallest working `data` half

A plugin declares a field on itself, the same shape `Dataset`'s own `fields`
option takes — no new API, the same path a core field takes:

```ts
import { definePlugin } from 'freegantt';

function ownerField() {
  return definePlugin({
    id: 'demo.ownerField',
    fields: [{ key: 'owner', type: 'text', editable: true }],
  });
}

export { ownerField };
```

Every plugin's `fields` list is registered before any entry is read, so a
flat `owner: 'Ada'` value on a construction entry lands the same way
`entries.load()` already reads it. After that, the field is a normal field:
`dataset.entries.update(id, { owner: 'Ada' })` reads and writes it like any
other.

## Write your own Field

A plugin's type argument names its own keys, not the consumer's. Pass it to
read and write those keys off `ctx.dataset` with no cast, and to catch a
`fields` typo at compile time:

```ts
import { Dataset, definePlugin } from 'freegantt';
import type { DataPlugin } from 'freegantt';

export interface ApprovalProps {
  approved?: boolean;
}

function approvals(): DataPlugin<ApprovalProps> & { approve(id: string): void } {
  let dataset: Dataset<ApprovalProps> | undefined;
  return {
    ...definePlugin<ApprovalProps>({
      id: 'demo.approvals',
      fields: [{ key: 'approved', type: 'boolean', editable: 'api' }],
      data(ctx) {
        dataset = ctx.dataset;
      },
    }),
    approve(id) {
      dataset?.entries.update(id, { approved: true });
    },
  };
}

export { approvals };
```

`fields: [{ key: 'approvd' }]` — a typo — fails to compile: `ApprovalProps`
names `approved`, not `approvd`. `dataset?.entries.update(id, { approved: true })`
compiles with no cast, because `dataset` is typed `Dataset<ApprovalProps>`.

A consumer installs `approvals()` on any Dataset, typed with its own props or
none: `new Dataset({ entries, plugins: [approvals()] })`. That Dataset sees
`approved` as `unknown` on its own `entries.get(id)?.read('approved')` — for a
typed read, the consumer writes its own props to include it:
`new Dataset<TaskProps & ApprovalProps>({ … })`. Locking an Entry outright is
core's own job now — `locked` is a core Field (ADR 0038); see docs/05's "Lock
an Entry".

A chrome plugin cannot declare a Field (`fields?: never`) — its type argument
names the keys its `view()` half reads and writes instead, and the page that
installs it declares those keys itself. `entries.update()` refuses an
undeclared one with `UnknownFieldError`, at the same door it refuses one from
any other caller.

## Hierarchy source

A plugin that owns the tree declares `hierarchySource` on itself, the same
way it declares `fields` (ADR 0031):

```ts
import { definePlugin } from 'freegantt';

interface PhaseProps {
  phaseId?: string;
}

function phases() {
  return definePlugin<PhaseProps>({
    id: 'demo.phases',
    fields: [{ key: 'phaseId' }],
    hierarchySource: (next) => (entry) => entry.props.phaseId ?? next(entry),
  });
}

export { phases };
```

Read aloud: "its hierarchy source is the entry's phase id, or the next
source's answer." `next` is the source composed so far — core's own
`(entry) => entry.parentId` for the first plugin to declare one, or the
plugin declared just before it in setup order. `Dataset` folds every
declared source before the construction Rollup runs, so the Rollup always
walks the finished tree.

`entry` is a `StoredEntry`, not the live `Entry` — `parent()`, `children()`,
`depth` and `descendants()` are all built from this function, so a source
that read one of those would ask the question it exists to answer.

## Installing a plugin

### At construction

Both install sites take a `plugins` array in their constructor options:

```ts
import type { ChromePlugin, DataPlugin } from 'freegantt';
import { Dataset, Gantt } from 'freegantt';

declare function ownerField(): DataPlugin;
declare function overBudgetRows(threshold: number): ChromePlugin;

const dataset = new Dataset({ entries: [], plugins: [ownerField()] });
const gantt = new Gantt({ container: '#app', dataset, plugins: [overBudgetRows(10000)] });

export { gantt };
```

`ownerField()` and `overBudgetRows()` are the two factories written above.

### Live, on a `Gantt` only

`gantt.plugins` is a live, reconfigurable property. Assign a new array and
FreeGantt diffs it by `id`, then by object identity: a new `id` is set up, a
missing `id` is disposed, the same object is left running, and a *fresh*
object under an installed `id` replaces that occupant. The last rule is what
makes one assignment reconfigure a plugin — `gantt.plugins =
[timeShading(next)]` paints the new rules (`src/extensions/plugin-runtime.test.ts`,
"runs setup once per plugin, in list order", "assigning the same object again
sets nothing up again" and "a fresh instance under an installed id replaces
it").

```ts
import type { ChromePlugin, Gantt } from 'freegantt';

declare const gantt: Gantt;
declare function overBudgetRows(threshold: number): ChromePlugin;

gantt.plugins = [...gantt.plugins, overBudgetRows(10000)];
```

`dataset.plugins` has no setter. A plugin with a `data` half installs once, at
construction, and never again. A field must exist before a rollup can use it,
so there is no safe later point to add one.

A plugin with a `data` half handed to a `Gantt` raises `PluginSetupError`, and
the message names the Dataset as the site to use instead
(`src/api/define-plugin.test.ts`, "the message says where to install it").

## Edit extender

A `data` half can cascade one edit into more writes — a `Field` a document
computes for itself, a scheduling plugin that shifts a dependent's dates when
its predecessor moves. `ctx.edits.setExtender` claims the one hook every
proposed edit passes through before it commits. `docs/edit-extension-flow.md`
walks the whole mechanism; this section covers the two seams a plugin author
reaches through `ctx.edits` — the extender, and the per-entry lock rule.

```ts
import { definePlugin, mergeEntryEdits } from 'freegantt';
import type { EditExtender } from 'freegantt';

const cascadeStartDate: EditExtender = ({ entries, proposed }) => {
  const extraEdits = new Map();
  for (const [id, edit] of proposed) {
    if (edit.start === undefined) continue;
    const dependent = [...entries.values()].find((e) => e.parentId === id);
    if (dependent) extraEdits.set(dependent.id, { start: edit.start });
  }
  return extraEdits;
};

function cascadesStart() {
  return definePlugin({
    id: 'demo.cascadesStart',
    data(ctx) {
      ctx.edits.setExtender((next) => (request) => mergeEntryEdits(next(request), cascadeStartDate(request)));
    },
  });
}

export { cascadesStart };
```

### Opening a locked Field for one Entry, or a subtree

`Field.editable` locks a Field for every Entry alike — the grid never opens
it, and `entries.update()` refuses it. A plugin that must open one locked
Field on one Entry, or on a whole subtree, installs a per-entry lock rule
instead of asking for the Field to reopen everywhere:

```ts
import { definePlugin } from 'freegantt';

function unlockCostUnder(subtreeRootId: string) {
  return definePlugin({
    id: 'demo.unlockCost',
    data(ctx) {
      ctx.edits.setLockRule(
        (next) => (entry, field) =>
          field === 'cost' && entry.isDescendantOf(subtreeRootId) ? 'anywhere' : next(entry, field),
      );
    },
  });
}

export { unlockCostUnder };
```

That reads: open `cost` on every descendant of one subtree root, otherwise
whatever the next rule says. `entry` is a `FieldLockQuery` — `id`, and
`isDescendantOf(ancestorId)` for the subtree question — not the live `Entry`.
A rule always answers now (ADR 0038): "no opinion" calls `next(entry, field)`,
never returns `undefined`, so a narrowing rule can only tighten what the
chain below it already answered, never widen it.

**The root itself stays locked.** `isDescendantOf(subtreeRootId)` answers
`false` when `entry.id` is `subtreeRootId` — an Entry is not its own
ancestor (#473). A caller who checks before writing sees the difference:

```ts
function checkCostLock(request: import('freegantt').EditRequest, subtreeRootId: string, childId: string) {
  const rootLock = request.editableOf(subtreeRootId, 'cost'); // 'never' unless Field.editable already opened it
  const childLock = request.editableOf(childId, 'cost'); // 'anywhere', once childId sits under subtreeRootId
  return { rootLock, childLock };
}
```

Write `entry.id === subtreeRootId || entry.isDescendantOf(subtreeRootId)` in
the lock rule itself to open the root too.

**The cascade meets the same lock a person at a keyboard meets.** A cascade
that writes a `'never'` Field throws `FieldNotEditableError`, the same as
`entries.update()`, unless a lock rule opened that cell first
(`docs/edit-extension-flow.md`, "A cascade onto a locked Field"). An extender
can check `request.editableOf(id, field)` before it writes, and a consumer
can check the same answer through `dataset.editableOf(id, field)` — one
resolved answer, published on both doors (I14, `plans/01` §11).

**Installing composes**, the same way `setExtender` and a declared
`hierarchySource` do (D-S5-23): the wrapper receives the current occupant, so
a second plugin's rule adds to the first's instead of evicting it. See
"Every registration seam" below for `edits.setLockRule`'s row.

## Data a consumer must keep

A plugin's own store (`ctx.store.reserve<T>()`) is not export data. `entries.load()`
(#496) does not read it, and `toInput()` does not either — a store is state the plugin
needs while it runs, never a document (#496 Q8).

Per-entry data a consumer must save and load back goes in a Field instead — the one door
`toInput()` and `entries.load()` both read. Declare it `editable: 'api'`: an app writes
it through `entries.update()`, and no gesture writes it — not the cell editor, not a
drag, not a resize. Give it no `column`, and no grid draws one either.

Core's own `locked` Field is the model case (ADR 0038): it is a Field, not a store
row, so a saved document that names a locked entry loads locked again.

**Where a Field does not fit:** state a consumer does not save — which subtree is open
right now (`harness/plugins/subtree-unlock.ts`) — stays in the plugin's own store. A
store row belongs to one Entry, keyed by its id: `store.set` throws `EntryNotFoundError`
for an id with no Entry, and removing the Entry removes its rows. The plugin publishes
its own reader and writer (ADR 0016).

### Reacting to a load

`entries.load()` replaces the whole Dataset in one commit, `origin: 'load'`. A plugin
reads it the same way it reads any other commit — through `change`, which every `data`
half already subscribes to:

```ts
import { definePlugin } from 'freegantt';

function resetsOnLoad() {
  let cache: unknown;
  return definePlugin({
    id: 'demo.resetsOnLoad',
    data(ctx) {
      ctx.events.on('change', ({ changeSet }) => {
        if (changeSet.origin === 'load') cache = undefined;
      });
    },
  });
}

export { resetsOnLoad };
```

`beforeChange` carries the same `origin`, so a plugin may veto a load too. A veto that
depends on state a load is about to remove has to let `origin: 'load'` through, or a
load could never remove that state — the core `locked` Field's own refusal steps aside
for a load for exactly this reason (ADR 0015's write door governs `entries.update()`
only, not `load`).

### Reacting to a sync

`entries.syncAll()` and `entries.syncChanges()` both commit their whole change in one step,
`origin: 'sync'` — but unlike a load, a sync carries only the rows that changed: entry Field rows
for an added, removed or edited entry, and a plugin-store row only for a removed id. A plugin reads
a sync the same `change` subscription reads a load, and does not need a second one. It reads every
other origin — `'user'`, `'undo'`, `'redo'` — the same way: only `'load'` is a fresh start,
so a plugin folds `added`/`removed`/`updated` into its cache on every other origin, sync
included, rather than singling sync out:

```ts
import { definePlugin } from 'freegantt';
import type { EntryId } from 'freegantt';

function resetsOnLoadOnly() {
  const cache = new Map<EntryId, string>();
  return definePlugin({
    id: 'demo.resetsOnLoadOnly',
    data(ctx) {
      ctx.events.on('change', ({ changeSet }) => {
        if (changeSet.origin === 'load') {
          cache.clear(); // a full fresh start: nothing survives
          return;
        }
        // Every other origin — a user edit, an undo, a redo, a sync — carries only the rows
        // that changed: fold them into the cache instead of resetting it.
        for (const { entity } of changeSet.removed) cache.delete(entity.id);
        for (const { entity } of changeSet.added) cache.set(entity.id, entity.name ?? '');
        for (const row of changeSet.updated) {
          if (row.store === 'entries' && row.field === 'name') cache.set(row.id, String(row.to ?? ''));
        }
      });
    },
  });
}

export { resetsOnLoadOnly };
```

A plugin must not reset a cache on `origin: 'sync'` the way it does on `'load'`: sync keeps
per-entry state for a kept id on purpose, and clearing a cache on every poll throws that
away for no reason. It must instead fold the changed rows into the cache it already holds —
on every origin but `'load'`, not sync alone, or a rename or an undo leaves the cache stale.

A sync is not an undo step: it records nothing on the History stack. An undo after a sync
can carry rows the recorded step never had — it writes onto the entry's current value, not
the value the step recorded, so a plugin's `change` handler must read `row.to`, never assume
it matches what the plugin remembers recording earlier (`docs/11-server-data.md`).

## Why a factory, not a name-keyed table

`overBudgetRows()` and `ownerField()` are functions that return a plugin
object. FreeGantt has no registry that looks a plugin up by a string name.
A factory carries its own configuration as ordinary function arguments and
closure state, so two installations of the same plugin with different
settings need no second, parallel config path — the arguments already are
the config. A name-keyed table would need one anyway, plus a place to keep
names unique.

## Draw a line between two bars

A plugin states two ends. Core finds both bars, routes an orthogonal path and clips it to the window. This is the connector seam.
`harness/plugins/related-to.ts` is a full example. It keeps pairs in its own store and draws one connector for each.

```ts
import { definePlugin } from 'freegantt';
import type { ConnectEnds, EntryId } from 'freegantt';

function relatedTo() {
  const pairs = new Map<string, ConnectEnds>();

  return definePlugin({
    id: 'demo.relatedTo',
    view(ctx) {
      const nameOf = (id: EntryId): string => ctx.dataset.entries.get(id)?.name ?? '';

      // What lines does the plugin want? Core asks again on every frame that needs them.
      ctx.view.registerConnector(() =>
        [...pairs].map(([id, { from, to }]) => ({
          id,
          from,
          to,
          label: `${nameOf(from.entryId)} is related to ${nameOf(to.entryId)}`,
        })),
      );

      // What happens when the user drags from one port to another bar?
      ctx.view.onConnect((ends) => {
        pairs.set(`${ends.from.entryId}->${ends.to.entryId}`, ends);
        ctx.view.refreshConnectors();
      });
    },
  });
}

export { relatedTo };
```

- `ctx.view.registerConnector(provider)` returns a `Disposer`. The provider returns `ConnectorInput` values: an `id`, a `from` and a `to` end (`{ entryId, edge: 'start' | 'end' }`), and optional `flags`, `class`, `label` and `showLabel`.
- The provider states what to draw. It never states a path. An end inside a collapsed group attaches to its nearest visible ancestor.
- `flags` take `inactive`, `cycle` and `selected`. They set `data-flag` on the line. `selected` also sets `aria-current="true"`.
- The `label` is the accessible name of the line. A line with a `label` takes focus. With `showLabel: true`, core also draws the text at the middle of the line.
- The line takes pointer events on its stroke only. Core draws it behind the bars it crosses.

### Redraw for screen-only state

Core asks the provider again when the Dataset or the view changes. When a plugin changes state that only the provider reads, such as a selected connector, call `ctx.view.refreshConnectors()`.
Several calls before the next frame give one redraw. The call writes nothing to the Dataset, makes no undo step and fires no change event.

A decoration provider is the same. When state that only the provider reads changes, such as the day under the mouse, call `ctx.view.refreshDecorations()`.
Several calls before the next frame give one repaint. After the Gantt is destroyed, the call does nothing.
For an example, read `harness/plugins/empty-day-hover-cue.ts`. It reads `ctx.gantt.hitTest` in a `pointermove` handler, one read for each animation frame.

### Own the connect gesture

`ctx.view.onConnect(handler)` switches the connect gesture on. While one plugin registers a handler, a hovered bar shows a port at each edge. With no handler, no port draws and no event fires.
The Gantt fires `beforeConnect`, calls each handler, then fires `connect`. The payload is `{ from, to }`. It never names a type of link, so the plugin maps the pair to its own record.
A drop on a bar body joins the nearer edge. A drop on the same Entry does nothing. The capability `connect` closes the gesture for chosen Entries. There is no keyboard connect.

### Find a line in the DOM

- `ctx.view.dom.connectorFor(id)` returns the mounted line for a provider id, or `undefined` when the frame draws none. Use it to move focus, as `barFor` does for a bar.
- `ctx.view.dom.targetUnder(node)` and `ctx.view.onDomEvent` resolve a drawn line. The `DomTarget` has `kind: 'connector'` and `connectorId`, the id the provider gave. A connector stands for no Entry, so `entryIds` is empty.

```ts
import { definePlugin } from 'freegantt';

function logsConnectorClicks() {
  return definePlugin({
    id: 'demo.logsConnectorClicks',
    view(ctx) {
      ctx.view.onDomEvent('click', (event) => {
        const target = ctx.view.dom.targetUnder(event.target as Node);
        if (target?.kind === 'connector') console.log('Clicked connector', target.connectorId);
      });
    },
  });
}

export { logsConnectorClicks };
```

## Be the Dependency source

`scheduling()` reads Dependencies through one door, a `DependencySource`. `entryDependencies()` is one such source. An app that keeps its Dependencies elsewhere supplies another.
A plugin names its source as a value: `dependencySource: source`. Core hands that object to every `data()` half as `ctx.dependencySource`.

A `DependencySource` has three required members:

- `all()` returns every Dependency.
- `connectorIdOf(dependency)` returns the id of the connector that draws it. Another plugin flags that connector by this id.
- `on('change', handler)` calls the handler after each change. The `change` carries an `origin` and the `successorsGained`. Return the call that removes the handler.

The example keeps Dependencies in a plain array that the plugin owns. It draws one connector for each and tells the source's readers when the list changes.

```ts
import { Dataset, Gantt, definePlugin, entryId, scheduling } from 'freegantt';
import type { Dependency, DependencyChangeHandler, DependencySource } from 'freegantt';

declare const container: HTMLElement;

function appDependencies(initial: readonly Dependency[]) {
  let list = initial;
  const handlers = new Set<DependencyChangeHandler>();

  const source: DependencySource = {
    all: () => list,
    connectorIdOf: (dependency) => `app:${dependency.id}`,
    on(_name, handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };

  const plugin = definePlugin({
    id: 'app.dependencies',
    dependencySource: source,
    view(ctx) {
      // What lines does the plugin want? One for each Dependency, named by the source.
      ctx.view.registerConnector(() =>
        list.map((dependency) => ({
          id: source.connectorIdOf(dependency),
          from: { entryId: dependency.fromId, edge: 'end' },
          to: { entryId: dependency.toId, edge: 'start' },
        })),
      );
    },
  });

  return {
    plugin,
    // Who learns about a new list? Every reader of the source. Origin `'sync'` records no undo step.
    replaceAll(next: readonly Dependency[]): void {
      list = next;
      const successorsGained = new Set(next.map((dependency) => dependency.toId));
      for (const handler of [...handlers]) handler({ origin: 'sync', successorsGained });
    },
  };
}

const dependencies = appDependencies([]);
const dataset = new Dataset({
  timeZone: 'UTC',
  entries: [
    { id: 'dig', name: 'Dig', start: '2026-03-02T00:00:00Z', end: '2026-03-06T00:00:00Z' },
    { id: 'pour', name: 'Pour', start: '2026-03-02T00:00:00Z', end: '2026-03-06T00:00:00Z' },
  ],
  plugins: [dependencies.plugin, scheduling()],
});

new Gantt({ container, dataset, range: 'fitDataset', gridWidth: 'fitColumns' });

dependencies.replaceAll([
  { id: 'd1', fromId: entryId('dig'), toId: entryId('pour'), type: 'FS', lag: { value: 0, unit: 'day' } },
]);
```

`scheduling()` follows the `change` event and moves `pour` after `dig`. A `Gantt` plugin reads Dependencies from its own object. Its `view()` half does not get `ctx.dependencySource`.

### The trade: the optional in-edit queries

A source can also answer two optional questions about the store rows of one edit:

- `changedIn(rows)` says whether any of those rows adds, changes or removes a Dependency.
- `successorsGainedIn(rows)` names the successors that gained a Dependency, or hold a changed one.

A source that keeps its Dependencies in its own `ctx.store.reserve()` store can answer both. `scheduling()` then pushes the successors inside the edit that wrote the Dependency. One undo step undoes both. `entryDependencies()` answers both, so an app that uses it provides nothing.

A source that leaves them out still works. `scheduling()` waits for the `change` event, then pushes after the edit. The push lands in its own undo step. A sync change (`origin: 'sync'`) never records an undo step, so the example above needs no queries.

### `requiresDependencySource` and the order

A reader of the source declares `requiresDependencySource: true`. `scheduling()` does so. Core sets the source up just before each such reader. The list order of the plugins does not matter. Core never refuses a list order.
With no source in the list, the reader's Dataset throws `MissingPluginError`. Two plugins that declare `dependencySource` throw `DuplicateSourceError`.

### `ctx.dependencySource`

- Every `data()` half reads `ctx.dependencySource`. The key is absent when no plugin declares a source.
- A plugin that sets up before the source can see a handle whose `all()` throws until the source's own `data()` runs. `entryDependencies()` does this. Call `all()` inside a handler, never in the body of `data()`.
- Declare `requiresDependencySource: true` to set up after the source.

## Bind a key and decline it

`ctx.interaction.registerKeyHandler(chord, handler)` binds a key. A handler that does not own the key returns `false`. The keymap then offers the key to the next older binding, and core keeps its own meaning.
A handler that returns nothing takes the key and calls `preventDefault`.

A plugin that binds `Delete` or an arrow must decline every target it does not own. Otherwise it breaks the core meaning, such as removing an Entry:

```ts
import { definePlugin } from 'freegantt';

function deletesConnectors(remove: (connectorId: string) => void) {
  return definePlugin({
    id: 'demo.deletesConnectors',
    view(ctx) {
      ctx.interaction.registerKeyHandler('Delete', (event) => {
        const target = ctx.view.dom.targetUnder(event.target as Node);
        if (target?.kind !== 'connector' || target.connectorId === undefined) return false;
        remove(target.connectorId);
      });
    },
  });
}

export { deletesConnectors };
```

## Write rows of your own store with an edit

A data plugin keeps rows in its own store (`ctx.store.reserve<T>()`). When an Entry edit or a removal should change those rows too, use `ctx.edits.writeRowsWithEdit(writer)`.
The writer receives the `EditRequest` and answers `StoreRowWrite` values, `{ id, row }`. A `row` of `undefined` removes the row.

```ts
import { definePlugin } from 'freegantt';

interface NoteRow {
  readonly text: string;
}

function notes() {
  return definePlugin({
    id: 'demo.notes',
    data(ctx) {
      const store = ctx.store.reserve<NoteRow>();

      // What happens to a note when its Entry goes? The note goes in the same change set.
      ctx.edits.writeRowsWithEdit((request) =>
        [...store.all.keys()]
          .filter((id) => request.removedEntryIds.has(id))
          .map((id) => ({ id, row: undefined })),
      );
    },
  });
}

export { notes };
```

The edit and the row writes land in one change set, so one undo restores both. A throw in the writer aborts the transaction. A store write inside the writer still throws `MutationDuringExtensionHookError`.

### React to a store write: `changedStoreRows`

A transaction that writes only a plugin store still reaches the edit extender. `request.changedStoreRows` lists the rows that changed, each with its `store`, `id`, `from` and `to`.
Read the whole store as the commit leaves it, then answer with Entry edits. The edits land in the same ChangeSet, so one undo reverts both.
A drag preview and a transaction with no store write give an empty list. `scheduling()` uses this to push a successor when a Dependency is added.

### Skip work on a drag preview: `isPreview`

`request.isPreview` is `true` on a drag-preview frame and `false` on a commit. A preview never commits, and it runs on every frame.
An extender may skip work whose result is not a date or another bar position. The commit runs the extender again.
Answer the same dates on both. `scheduling()` skips its float pass when `isPreview` is `true`.

```ts
import type { EditExtender } from 'freegantt';

const countsOnCommit: EditExtender = (request) => {
  if (request.isPreview) return new Map();
  return new Map([...request.proposed.keys()].map((id) => [id, { props: { touched: true } }]));
};
```

### Replace what the user proposed: `overridingProposed`

An extender that writes a Field the same transaction proposed throws in dev mode. To replace the proposed value on purpose, mark the Field:

```ts
import { instant, overridingProposed } from 'freegantt';
import type { EditExtender } from 'freegantt';

const floor = instant('2026-03-02T00:00:00Z');

// Which start wins? The floor replaces a proposed start that is too early.
const holdsStartAtFloor: EditExtender = ({ proposed }) => {
  const edits = new Map();
  for (const [id, edit] of proposed) {
    if (edit.start === undefined || edit.start >= floor) continue;
    edits.set(id, overridingProposed(['start'], { start: floor }));
  }
  return edits;
};

export { holdsStartAtFloor };
```

The marked value wins in the same change set, and one undo restores the previous value. A reviewer finds every override by searching for the call.

### Refresh a store from outside: `syncAll`

`PluginStore.syncAll(rows)` makes the store hold exactly the rows of a `Map`. It writes, adds and removes rows in one change set with origin `'sync'`.
It records no undo step, and Redo stays, as `entries.syncAll` does. An id with no Entry throws `EntryNotFoundError` and writes nothing.

```ts
import { definePlugin } from 'freegantt';

interface NoteRow {
  readonly text: string;
}

function syncedNotes() {
  const sync = { run: (_rows: ReadonlyMap<string, NoteRow>): void => {} };
  const plugin = definePlugin({
    id: 'demo.syncedNotes',
    data(ctx) {
      const store = ctx.store.reserve<NoteRow>();
      sync.run = (rows) => store.syncAll(rows);
    },
  });
  return { plugin, refresh: (rows: ReadonlyMap<string, NoteRow>) => sync.run(rows) };
}

export { syncedNotes };
```

## Paint a span inside a row

A decoration provider can return `{ kind: 'rowSpan', rowId, start, end, class?, text? }`. The Gantt paints a box inside that row between the two Instants, on `underBars` or `overBars`.
The node has the class `fg-row-span` and your `class`. It takes no pointer events and no focus. A row outside the window paints nothing.
The optional `text` is a plain string the Gantt paints at the span's end. `harness/plugins/planned-vs-actual.ts` draws the planned dates under each actual bar and writes the slip, for example "+4d", as `text`.

```ts
import { definePlugin, instant } from 'freegantt';

function marksFirstWeek() {
  return definePlugin({
    id: 'demo.marksFirstWeek',
    view(ctx) {
      ctx.view.registerDecoration('underBars', ({ rows }) =>
        rows.map((row) => ({
          kind: 'rowSpan' as const,
          rowId: row.id,
          start: instant('2026-03-02T00:00:00Z'),
          end: instant('2026-03-09T00:00:00Z'),
          class: 'demo-first-week',
          text: 'Week 1',
        })),
      );
    },
  });
}

export { marksFirstWeek };
```

## Paint a span in one Entry's band

The `start` and `end` of an `entrySpan` belong to your provider, not to the Entry.
A decoration provider can return `{ kind: 'entrySpan', entryId, start, end, class?, text? }`. The Gantt paints a box between the two Instants in the band where that Entry's Bar sits.
The band is the Entry's Lane, or the centred bar band in a Row with no Lanes. The box follows the Entry when it moves Row or Lane, and a grown Lane gives it the grown band.
Return one `entrySpan` for each Entry. The Gantt paints one box in every Row that lists the Entry. An Entry on two Rows gets two boxes. The node has the class `fg-entry-span` and your `class`. It takes no pointer events and no focus.
A Bar drag moves the Bar only. The span stays at the committed band until the commit. `harness/plugins/moved-from.ts` outlines where a moved bar sat.

```ts
import { definePlugin } from 'freegantt';
import type { EntryId, Instant } from 'freegantt';

function outlinesWhereItWas(was: ReadonlyMap<EntryId, { start: Instant; end: Instant }>) {
  return definePlugin({
    id: 'demo.outlinesWhereItWas',
    view(ctx) {
      ctx.view.registerDecoration('underBars', () =>
        [...was].map(([entryId, before]) => ({
          kind: 'entrySpan' as const,
          entryId,
          start: before.start,
          end: before.end,
          class: 'demo-was',
        })),
      );
    },
  });
}

export { outlinesWhereItWas };
```

## Mount content in a layer

A plugin mounts HTML in one of three layers through `ctx.view`. Each layer answers one question: what does the content follow?

| Layer | Spans | Follows vertical scroll | Follows horizontal pan |
| --- | --- | --- | --- |
| `overlay` | The whole Gantt | No. A popup dismisses on scroll. | No |
| `rowLayer` | The grid pane, clipped to it | Yes | Yes |
| `fullWidthRowLayer` | Grid pane and timeline pane together, below the header | Yes | No |

Each layer takes `present(content)` and gives back a disposer. `onResize` and `bounds` work the same on all three.
`fullWidthRowLayer` hides content that scrolled up under the header. Pointer events pass through it, except on your content.
A key pressed inside content in `fullWidthRowLayer` stays there. The Gantt's keymap and pan keys never run for it. A mouse press and a text selection inside it stay there too, so a user can select text in your input.
A mouse wheel over that content scrolls the rows, and a sideways or Shift wheel pans the timeline, as over a pane. Content that scrolls by itself, such as a textarea, keeps the wheel until it reaches its edge.

`ctx.view.rowBox(id)` returns `{ top, height }` for a row. `top` counts from the top of `fullWidthRowLayer`. It reads the layout, so a row scrolled out of the window answers. It returns `undefined` for a row a collapsed parent hides and for an unknown id.
A row's top moves when a row height changes, a parent collapses or expands, a filter changes or data changes. `ctx.view.onRowLayout(callback)` tells you after the frame that moved a row, and the callback reads `rowBox` again. It never runs for a scroll, because a scroll moves no row top. It does not run for the frame painted when you register, so read `rowBox` once yourself. It gives back a disposer.

### An inline panel under a row

Call `ctx.view.presentRowDetail(rowId, content)`. The Gantt mounts `content` under that Row, as wide as both panes. The Gantt measures the content and pushes the rows below it down. The call gives back a disposer.

```ts
import { definePlugin } from 'freegantt';

function detailsPanel() {
  let present: (taskId: string) => () => void = () => () => {};
  let close: () => void = () => {};

  const plugin = definePlugin({
    id: 'demo.detailsPanel',
    view(ctx) {
      present = (taskId) => {
        const panel = document.createElement('section');
        panel.textContent = 'Details';
        return ctx.view.presentRowDetail(taskId, panel);
      };
    },
  });

  return Object.assign(plugin, {
    open(taskId: string) {
      close();
      close = present(taskId);
    },
    close: () => close(),
  });
}
```

- The content sets its own height with CSS. A panel that grows or shrinks moves the rows below it.
- A Row holds one detail. A second call for the same Row replaces the first.
- The disposer removes the detail once. Focus inside the detail moves to its Row.
- A Row that is collapsed, filtered or unknown keeps its detail mounted and hidden. It takes no space. The detail comes back at its last height.
- A detail is not a Row and not an Entry. It has no ARIA row, no selection and no key path. Give the content its own role and label.
- Keys, the mouse and the wheel work as in `fullWidthRowLayer`.

#### Line up with the timeline

The detail spans both panes. To put content under the timeline columns, use the two tokens the Gantt writes: `--fg-timeline-pane-left` and `--fg-timeline-pane-width`. The detail wrapper inherits them. They stay correct when a splitter drag, a window resize or a scrollbar moves the Timeline pane. They are read-only.

```ts
function timelineNote(text: string): HTMLElement {
  const note = document.createElement('p');
  note.textContent = text;
  note.style.marginLeft = 'var(--fg-timeline-pane-left)';
  note.style.width = 'var(--fg-timeline-pane-width)';
  return note;
}
```

Append the note to the detail content. Keep padding off the content itself, or the line starts inside that padding. See [Styling and theming](./10-styling-and-theming.md) for the tokens.

`harness/` has a runnable version.

## Write a step snap

A `TickStep` snap rounds a date to a clock unit. A step snap counts its own steps instead. Use one for
workdays, working hours or sprints. Set it with `gantt.snap = mySnap`.

Core measures the pointer. Core also keeps a selection rigid, clamps a resize, and turns Alt into no snap.
The step snap only counts steps and lands dates.

```ts
import type { StepSnap } from 'freegantt';

const weekSnap: StepSnap = {
  // Whole weeks from the grabbed date to the pointer. Never against the drag.
  stepsTo: (grabbed, to, time) => Math.trunc(time.diffDays(to, grabbed.at) / 7),
  // The date after `steps` weeks.
  shift: (date, steps, time) => time.addDays(date.at, steps * 7),
};
```

- `stepsTo` returns a whole number. Later is positive. Zero moves nothing.
- `stepsTo` never returns a step against the drag. A date never moves the wrong way.
- `shift` returns `date.at` for zero steps.
- `follow` is optional. It moves both dates of one Entry together.
- `land` is optional. It lands a point with no Entry: the Cursor line and an external drop.

`calendar().workingTimeSnap()` is a step snap that ships with the library. See [Working calendars](13-dependencies-and-scheduling.md).

A keyboard nudge is one step. A drag keeps the snap it had when it started. A new `gantt.snap` applies
from the next drag.

## Every registration seam

All of these calls are legal only inside a plugin's own half. Each row
names the seam, the key it registers under, and what happens when two
plugins claim the same key.

| Seam | Key | Two claims on the same key | Test |
| --- | --- | --- | --- |
| `commands.register(command)` | `command.id` | Newest wins; falls back to the older one on dispose | `src/extensions/commands.test.ts` |
| `interaction.registerKeybinding(binding)` | `binding.chord` | Newest-first resolution; falls back on dispose | `src/extensions/keymap.test.ts` |
| `variants.add(variant)` | `variant.name` | Newest registration wins, and the older one answers again on dispose | `src/layout/bars/variants.test.ts` |
| `view.registerRenderer(point, renderer)` | `RendererPoint` (`'bar'` \| `'cell'` \| `'header'` \| `'tooltip'`) | Exclusive — the second claim throws `RendererAlreadyRegisteredError` | `src/view/renderer-registry.test.ts`, "register: a second plugin claiming the whole bar point throws, naming both plugin ids" |
| `view.registerDecoration(layer, provider)` | `DecorationLayer` (`'underBars'` \| `'overBars'`) | Additive — every registered provider paints, in registration order | `src/view/plugin-registrations.test.ts` |
| `view.refreshDecorations()` | none | Not a registration — every provider answers again on the next frame | `src/api/refresh-decorations.test.ts` |
| `view.registerConnector(provider)` | none | Additive — every provider's lines draw, and core routes them | `src/view/plugin-registrations.test.ts` |
| `view.onConnect(handler)` | none | Additive — every handler runs, in registration order | `src/api/connect-gesture.test.ts` |
| `interaction.registerKeyHandler(chord, handler)` | `chord` | Newest-first; a handler that returns `false` declines, and the next older binding runs | `src/api/connector-keyboard.test.ts` |
| `edits.writeRowsWithEdit(writer)` | none | Additive — every writer runs, and its rows join the edit's change set | `src/api/dataset.test.ts` |
| `view.registerGridColumn(column)` | none | Additive — an ordered, appendable list | `src/view/plugin-registrations.test.ts` |
| `store.reserve<T>()` | the calling plugin's own `id` | Idempotent — the same plugin gets the same store back on repeat calls | `src/extensions/plugin-runtime.test.ts` |
| `edits.setExtender(wrap)` | the one edit hook | Composes — the second extender receives the first and may call it | `src/data/edit-extension.test.ts` |
| `edits.setLockRule(wrap)` | the one lock seam | Composes — the second rule receives the first and may call it | `src/data/entry-store.mutation.test.ts`, "a plugin's per-entry lock rule opens a locked Field (#473)" |
| `edits.setPlaceRule(wrap)` | the one place seam | Composes — the second rule receives the first and may call it | `src/data/entry-store.mutation.test.ts` (ADR 0038) |
| `edits.setRemoveRule(wrap)` | the one remove seam | Composes — the second rule receives the first and may call it | `src/api/lock-lanes.test.ts` |
| `edits.setBarMoveRule(wrap)` | the one bar move seam | Composes — the second rule receives the first and may call it | `src/api/lock-lanes.test.ts` |
| `events.on(name, handler)` | none | Additive — every handler runs, in registration order; the returned `Disposer` removes only that one handler | `src/data/event-bus.test.ts` |

### Build a different lock

The core lock protects only its own row: its cells, its bar, and its own delete. Core installs its
lock rule, remove rule, and bar move rule before every plugin. Your rule wraps each one. Answer
`next(...)` to leave the core lock in force. Answer `'anywhere'` (or `true`) to release it. Core
adds no option for a wider lock. Compose the public seams.

Lock the whole subtree of `root`:

```ts
import { definePlugin, type FieldLockQuery } from 'freegantt';

function lockSubtree(root: string) {
  const inSubtree = (q?: FieldLockQuery) => q !== undefined && (q.id === root || q.isDescendantOf(root));
  return definePlugin({
    id: 'demo.lockSubtree',
    data(ctx) {
      ctx.edits.setLockRule((next) => (entry, field) => (inSubtree(entry) ? 'api' : next(entry, field)));
      ctx.edits.setPlaceRule((next) => (place) =>
        inSubtree(place.entry) || inSubtree(place.parent) ? 'api' : next(place),
      );
      ctx.edits.setRemoveRule((next) => (removal) => (inSubtree(removal.entry) ? 'api' : next(removal)));
      ctx.edits.setBarMoveRule((next) => (entry) => (inSubtree(entry) ? false : next(entry)));
    },
  });
}

export { lockSubtree };
```

Lock the children list of `parent`. The parent's own cells stay open:

```ts
import { definePlugin } from 'freegantt';

function lockChildren(parent: string) {
  return definePlugin({
    id: 'demo.lockChildren',
    data(ctx) {
      ctx.edits.setPlaceRule((next) => (place) =>
        place.parent?.id === parent || place.currentParent?.id === parent ? 'api' : next(place),
      );
      ctx.edits.setRemoveRule((next) => (removal) =>
        removal.currentParent?.id === parent ? 'api' : next(removal),
      );
    },
  });
}

export { lockChildren };
```

`src/api/lock-lanes.test.ts` builds both lanes. Call `ctx.edits.rulesChanged()` when a rule's outside
state moves with no dataset write.

A Field, a Field type or an Aggregator is not on this table: a plugin
declares those on itself — `fields`, `fieldTypes`, `aggregators` — never
through a `ctx` call (#496 grill round 3, R1/R2). `Dataset`'s constructor
registers every plugin's declarations, alongside its own, before any entry
is read — a key two sources both declare throws `DuplicateFieldKeyError`,
the same error a claimed key in the table above throws. See "The smallest
working `data` half" above.

`events.on` is not gated — a plugin may call it after its own half returns,
for example from inside another handler — but it is still tracked like every
other seam: uninstalling the plugin, reassigning `plugins`, or calling
`destroy()` removes the handler. The returned `Disposer` still works too, for
a plugin that wants to remove its own handler early.

`store.read<T>(pluginId)` is not a registration. It gives one plugin
read-only access (`get`/`all`, no `set`/`remove`) to a store another plugin
reserved, or `undefined` if that plugin never reserved one.

## The registration gate

Every `register*` call in the table above is legal only while that plugin's
own half is running. The moment that half returns, the gate closes for that
plugin. `fields`/`fieldTypes`/`aggregators` are not on this gate at all —
they are read before `data()` ever runs (see "Every registration seam"
above), so there is no later call to refuse.

Calling a gated method after that half has returned throws
`RegistrationClosedError`:

```ts
import { definePlugin } from 'freegantt';

function lateRegistration() {
  return definePlugin({
    id: 'demo.lateRegistration',
    view(ctx) {
      setTimeout(() => {
        // Throws RegistrationClosedError: view() already returned.
        ctx.commands.register({ id: 'demo.tooLate', label: 'Too late', run() {} });
      }, 0);
    },
  });
}

export { lateRegistration };
```

Some parts of the context stay open after that half returns, because they
are not registrations — `interaction.canWrite`, for example, is a plain
read and keeps working.

## Disposal

`ctx.disposables` is a `DisposableStore`. Every gated registration a plugin
makes is added to it automatically, so removing the plugin retracts every
registration with no extra code from the plugin author.

A half's own return value — a `Disposer` — is for a resource
the plugin owns itself: a timer, a socket, a subscription outside
FreeGantt. Most plugins return nothing, as `overBudgetRows()` above does.
When a plugin does return a `Disposer`, it runs after `ctx.disposables`
has already retracted every registration.

Two `Gantt` instances never share a registration: disposing a plugin on one
leaves the other's registrations untouched.

## `requires` and setup order

A plugin may declare `requires: readonly PluginId[]` — the ids of plugins that
must finish setting up first. One list covers both halves:

```ts
import { definePlugin, fieldRowsOf } from 'freegantt';

function lockAwareReport() {
  return definePlugin({
    id: 'demo.lockAwareReport',
    data(ctx) {
      // `locked` is a core Field now (ADR 0038), read the same way any consumer reads it — no
      // `requires` needed, because core registers it before the first commit either way.
      ctx.events.on('beforeChange', ({ changeSet }) => {
        const touchesLockedEntry = fieldRowsOf(changeSet).some(
          (row) => ctx.dataset.entries.get(row.id)?.read('locked') === true,
        );
        return touchesLockedEntry ? false : undefined;
      });
    },
  });
}

export { lockAwareReport };
```

Setup order follows `requires`, not array position — a required plugin runs
first no matter where the array places it. A chain of requirements resolves
transitively.

A Dependency source is the one other input to the order. Core sets it up just
before each plugin that declares `requiresDependencySource: true`. See
[Be the Dependency source](#be-the-dependency-source).

Two errors come from a bad `requires` list:

- A required plugin that is not in the array at all throws
  `MissingPluginError`, naming both the plugin and the missing requirement.
- A requirement cycle throws `PluginRequirementCycleError`, naming every
  plugin in the cycle.

A `Gantt` sorts the Dataset's own plugins together with its own chrome, under
that one `requires` graph.

## Errors an author will meet

| Error | Code | Thrown when | Test |
| --- | --- | --- | --- |
| `DuplicatePluginIdError` | `'duplicate-plugin-id'` | Two plugins in one install share an `id` | `src/extensions/plugin-runtime.test.ts`, "a duplicate id throws DuplicatePluginIdError" |
| `MissingPluginError` | `'missing-plugin'` | A plugin's `requires` names an `id` not present in the install list | `src/extensions/plugin-order.test.ts` |
| `DuplicateSourceError` | `'duplicate-source'` | Two plugins in one list declare `dependencySource` or `calendarSource` | `src/api/dependency-source.test.ts` |
| `ConflictingCalendarError` | `'conflicting-calendar'` | `scheduling()` got a calendar option while a plugin declares `calendarSource` | `src/extensions/features/scheduling.test.ts` |
| `PluginRequirementCycleError` | `'plugin-requirement-cycle'` | Two or more plugins require each other in a cycle | `src/extensions/plugin-order.test.ts` |
| `RegistrationClosedError` | `'registration-closed'` | A gated method is called after that plugin's half has returned | `src/view/plugin-ports.test.ts` |
| `PluginSetupError` | `'plugin-setup-failed'` | A plugin's half throws, or a plugin with a `data` half reaches a `Gantt` | `src/api/define-plugin.test.ts`, "the message says where to install it" |
| `RendererAlreadyRegisteredError` | `'renderer-already-registered'` | Two plugins claim the same `RendererPoint` slot | `src/view/renderer-registry.test.ts` |
| `PluginNotInstalledError` | `'plugin-not-installed'` | `gantt.uninstallPlugin(id)` is called with an `id` that is not installed | |
| `EntryNotFoundError` | `'entry-not-found'` | `store.set` names an id with no Entry | `src/data/plugin-store.test.ts`, "throws EntryNotFoundError that names store.set, and commits nothing" |

A throw during a batch install unwinds only that batch, in
reverse order, and leaves the plugins that were already installed before
the batch started untouched.

## Where to go next

- `CONTEXT.md` — the glossary entries for `Plugin`, `PluginContext`, and
  `PluginStore`.
- `harness/e2e/plugins.html` — every plugin in this guide, running.
