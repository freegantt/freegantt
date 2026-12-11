---
last_update:
  date: 2026-09-27
---

# File inventory

An index of the tree: find the file here, then follow it into [Class map](./classes.md) for what
the class does, and into [Lifecycle](./lifecycle.md) for when it runs.

Every non-test file in `src/`, with the one thing it is for. Barrels (`index.ts`) are listed only
where they do something beyond re-export.

*Derived from `src/**` (excluding `*.test.ts`).*

### `model/` — pure — types + brand helpers, zero deps

| file | exports | what it is for |
| --- | --- | --- |
| `model/ids.ts` | `EntryId, RowId, BarId, ChangeSetId` and their helpers | Branded string ids. `barId(entry, partIndex)` is the deterministic `` `${entryId}:${partIndex}` `` rule — the one place that format is written. The `*FromDataset` helpers are the guarded way in from a DOM dataset attribute. |
| `model/time.ts` | `Instant, TimeUnit, TimeSpan, Duration` | `Instant` is branded epoch-ms so a naked number cannot pass as a date. `TimeSpan` is half-open `[start, end)`. Also holds the *input twins* — `InstantInput` and `TimeSpanInput`: what a consumer may write, as opposed to what the library stores. |
| `model/entry.ts` | `Entry` | The authored record, and it answers questions about itself: `read(key)`, `hasChildren`, `children()`, `parent()`, `descendants()`, `depth`, `toInput()`. It carries no stored classification — an Entry derives when it has children. `toInput()` gives the loose twin `entries.add()` takes, which is how a row is copied. |
| `model/tree-place.ts` | `TreePlace` | Where one Entry sits in the tree — its parent and its rank among that parent's children (#425). `view/row-drop.ts` computes it; an `entryMove` payload carries it once a drop changes the tree. |
| `model/dataset.ts` | `Dataset` | The *structural* contract (`entries` + `timeZone`) that `api/dataset.ts`'s class implements. Lives here so `layout/` can bind against it without importing `view/` or `api/`. |
| `model/geometry.ts` | `Point, Size, PixelSpan, Rect` | One vocabulary for pixels shared by `layout`, `render`, `view` — instead of four private `{x, y}` shapes. |
| `model/errors.ts` | `FreeGanttError` and the catchable subclasses | The public error base, carrying a stable `code`. Subclasses name failures a consumer can hit: dates, fields, plugins, commands, and mutation. |
| `model/change-set.ts` | `ChangeSet, FieldUpdated` | The *one write shape*: `{ added, removed, updated }`, where an update is `{ entryId, field: FieldKey, from, to }` per field. Emitted on `change`; the shape undo and redo replay. |
| `model/field.ts` | `Field, ColumnAlign` | What a value *is*. A Field key is the whole address: a core key reads and writes the Entry directly, a `compute` Field runs on read and owns no home, and everything else lives in `entry.props` under its own key. There is no more `source` to declare. |
| `model/command.ts` | `KeyChord, TargetKind` | Zero-dep command primitives. The bound `Command` types live in `api/command.ts`, which may name `Gantt`. |
| `model/error-report.ts` | `ErrorReport, ReportCode, RaiseError` | What the `error` event carries on Dataset and Gantt. Types only; the catchable class is `FreeGanttError`. |
| `model/plugin.ts` | `PluginId, Disposer, PluginStore` | Plugin primitives that name nothing outside `model/`. `ChromePlugin` lives in `api/plugin.ts`. `ExtenderWrapper` moved to `edit-request.ts` — it wraps `EditExtender`, which already lives there. |
| `model/render.ts` | `ElementDescription` | The reconciler's vocabulary as plain data. A plugin returns this instead of a live node; `render/dom/element-description.ts` is the only place that turns it into DOM. |
| `model/stored-entry.ts` | `StoredEntry, EntryInput, EntryEdit, EntryEdits, ProposedEdit, ProposedEdits, spansTime()` | What storage owns, and the loose shapes that reach it. `spansTime()` is the one place the span invariant is written: an Entry spans when it holds both `start` and `end`. `EditRequest`/`EditExtender` moved to `edit-request.ts` — see that row for why. |
| `model/field-key.ts` | `CoreFieldKey, FieldKey, CoreFieldValues, CoreFieldValue, FieldValue` | A Field key names a Field and is the changeset's `field`. Derives from `StoredEntry`, so it sits one file below `field.ts` — the live `Entry` names Field keys too, and the shared leaf keeps the two out of an import ring. |
| `model/edit-request.ts` | `EditRequest, EditExtender, ExtenderWrapper` | The extension hook's own vocabulary. A leaf on purpose: `EditRequest.writeTarget` names both `FieldKey` and `WriteTarget`, and `write-verdict.ts` already reaches `field-key.ts` through `error-report.ts` → `field.ts` — so this sits below all three and nothing in `model/` depends on it. |
| `model/hierarchy-source.ts` | `HierarchySource, HierarchySourceWrapper` | Which Entry is the parent of this one. A plugin states the answer; core owns everything downstream of it — child index, `depth`, the descendant walk, and the Rollup. |
| `model/field-lock.ts` | `FieldLockQuery, FieldLockRule, FieldLockRuleWrapper` | The per-entry lock rule (#473): a plugin opens one locked Field on one Entry, or a whole subtree, sharper than `Field.editable` alone. `data/write-rule.ts` holds the resolver every write door reads (I14). |
| `model/place-rule.ts` | `PlaceQuery, PlaceRule, PlaceRuleWrapper` | Answers whether an Entry may land under a given parent — a cross-parent drop's own seam, sharper than a lock rule's per-cell answer. `data/write-rule.ts` holds the resolver every write door reads (ADR 0038, I14). |
| `model/remove-rule.ts` | `RemoveQuery, RemoveRule, RemoveRuleWrapper` | Answers whether `entries.remove()` may take an Entry, asked once per member of its subtree — narrowest answer wins. `data/write-rule.ts` holds the resolver `EntryStore.remove()` reads (#611). |
| `model/bar-move-rule.ts` | `BarMoveRule, BarMoveRuleWrapper` | Answers whether the bar of an Entry moves — the seam a summary bar needs, since no lock rule on a derived cell can stop it. `data/write-rule.ts` holds the open bottom occupant. |
| `model/write-verdict.ts` | `WriteRefusalReason, WriteVerdict` | The verdict pair a plugin author reads off `ctx.interaction.canWrite`. Declared here, not in `data/`, because only `api/` and `model/` types are public — `data/write-rule.ts` computes it and `view/` republishes it. |
| `model/capabilities.ts` | `Capabilities, CapabilityRule, WriteRule, GestureCapability` | What a consumer, or a Variant, may say about a gesture. Declared here so `layout/variants.ts` can name `capabilities?: Capabilities` without reaching above `model/`; `view/capability.ts` is still the one file that resolves them, and it owns the separate `ResolvedCapabilities` those rules produce. |
| `model/index.ts` | barrel | Public types only; brands and error helpers re-exported. |

### `time/` — pure — the only legal home for date arithmetic

| file | exports | what it is for |
| --- | --- | --- |
| `time/instant.ts` | `instant(), now(), toISO(), addMs(), diffMs(), overlap(), mergeSpans(), complement(), MS` | Epoch-ms primitives and the `MS` constant table. `instant("…")` takes absolute values only and **rejects a zoneless ISO string** — a wall-clock reading names no instant until a zone resolves it. It refuses rather than answering `NaN`, and speaks `instant-fault.ts`'s vocabulary, so `null` is never reported as a zone problem. `overlap(a, b)` clips one `TimeSpan` to another, `undefined` when they do not touch — the public form of the clip the library already did three times internally (issue #472). `mergeSpans()` folds spans that touch into one run, and `complement()` lists the gaps a window leaves. |
| `time/instant-fault.ts` | `invalidInstant()` | The one door onto `InvalidInstantError` for the two readers that produce it — `instant()` and `toInstant()` — so one mistake never gets two vocabularies. `reason` is a closed `InvalidInstantReason` and `operation` is required (#242); `InvalidInstantError` itself builds the message. It sits below both readers because `instant.ts` cannot import `input.ts`, which already imports it. |
| `time/zone.ts` | `toPlain(), fromPlain(), startOfDay(), addDays(), addMonths(), addYears(), diffDays(), stepBy(), startOf(), SUPPORTED_TIME_UNITS` | All zone-aware arithmetic, on `temporal-polyfill`'s tree-shaken `/fns` API. The private `UNITS` table is the single source of truth for which units can step and floor — `stepBy` and `startOf` both dispatch through it so they cannot disagree. |
| `time/input.ts` | `toInstant(), toEndInstant()` | The one place a loose `InstantInput` becomes a stored `Instant`. It lives in `time/` rather than at the `api/` boundary because resolving a Plain time needs the zone and the DST fold/gap policy only `zone.ts` has — and because advancing a date-only `end` by one day is itself zone-aware arithmetic, confined to this layer. |
| `time/date-only-end.ts` | `startOfNextDay(), startOfLastCoveredDay()` | The calendar arithmetic behind a date-only `end`: where the next local day starts, and where the last day a span covers starts. Both walk a calendar day through `zone.ts`, never a fixed millisecond count, so a DST-shortened or -lengthened day still lands correctly. |
| `time/duration.ts` | `isUsableDuration()` | Says whether a `Duration` has a known unit, a finite value of 0 or more, and a whole count of a calendar unit. |
| `time/zoned-time.ts` | `ZonedTime, createZonedTime()` | The zone-bound façade a plugin author reaches through `Dataset.time`. Every method forwards to `zone.ts`; no extra arithmetic. |
| `time/zoned-time-type.ts` | `ZonedTime` | The shape of the zone-bound façade, apart from its factory, so `snap.ts` names it without a cycle. |
| `time/scale.ts` | `createTimeScale(), TimeScale, ViewPreset, pxPerMsForPreset(), pxPerMsForUnitWidth()` | Instants ⇄ pixels, plus the shipped zoom presets as frozen config objects. `ticks()` walks calendar boundaries; `MAX_TICKS` guards a misconfigured step from looping forever. |
| `time/format.ts` | `formatDate(), dateFormatter(), formatDateTime(), formatInclusiveDate(), formatStartAndEnd(), joinStartAndEnd(), lastCoveredInstant(), dropRepeatedGranularity()` | The display-side formatting helpers — inclusive ends, locale-bound labels, a start-and-end pair joined one way. Kept small and pure so any consumer-facing text goes through one path. |
| `time/presets.ts` | the shipped view presets, `ZOOM_PRESETS` | Deep-frozen preset ladder from finest hour to coarsest year, plus single-band ids. A preset is a value, never a shared mutable singleton. |
| `time/snap.ts` | `snapInstant(), SnapUnit, StepSnap, SnapEdge, SnapSpan, isStepSnap(), stepsBetween()` | Snap resolution for gestures: where a drag's committed value lands, and the contract of a snap that counts its own steps. Pure — the gesture pipeline calls this, never arithmetic of its own. A preset's `'tick'` is resolved to a unit and increment before this file sees it. |
| `time/snap-point.ts` | `snapPoint()` | Where a point with no Entry lands under any snap: the Cursor line and the start of an external drop. A step snap lands it through its own `land`. |
| `time/index.ts` | barrel | Public entry points; the façade that keeps the deps confined. |

### `data/` — pure — live state, transactions, fields — no DOM

| file | exports | what it is for |
| --- | --- | --- |
| `data/dataset-state.ts` | `DatasetState, DatasetStateOptions` | The live state one `Dataset` instance owns — a façade holding the entry store, event bus, field registry, history and edit-extender. Exposes `transaction()` as the sole commit entry point. |
| `data/entry-store.ts` | `EntryStore` | Committed entry map plus per-transaction write-set overlay. Exposes `add/update/remove/load/syncAll/syncChanges` and a token-gated staging/apply surface so a transaction can stage edits it does not want to leak mid-flight. |
| `data/entry-lock.ts` | `lockedEntryLockRule(), lockedEntryRemoveRule(), lockedEntryBarMoveRule()` | core lock (ADR 0038), built on same public `FieldLockRuleWrapper`/`RemoveRuleWrapper`/`BarMoveRuleWrapper` seams plugin uses. `api/dataset.ts` installs all three first, so a plugin can narrow or widen the lock. A dependency-cruiser rule holds file to `model/` imports only. |
| `data/entry-batch.ts` | `assertEntryBatchIsSound(), readEntryBatch(), assertNoOpenTransaction(), assertNoRunningExtensionHook()` | The checks and the placement a whole-list write (`entries.load()`, and `entries.syncAll()`, #517) runs before it stages anything: no duplicate id, every `parentId` known, no cycle, each entry's rank among its siblings from list position, and no open transaction. Pure over the list a caller hands in, so `load` and `syncAll` share it without either reading the store. |
| `data/entry-batch-changes.ts` | `changesToMatchBatch()` | The pure diff behind `entries.syncAll()` (#517): reads a committed batch and a target batch, hands back a `ChangeSet`'s own three lists (added, removed, updated). No store, no transaction, no commit — `entry-store.ts` applies what it returns. |
| `data/entry-delta.ts` | `readBatchAfterDelta(), CommittedEntries, BatchAfterDelta` | The batch `entries.syncChanges()` checks, places and diffs (#527): the committed rows with a delta laid on top. Pure over what the caller hands in — no store, no transaction, no commit. |
| `data/parent-cycle.ts` | `findParentCycleMembers()` | One colouring walk over a `parentId` chain, shared by `entry-batch.ts`'s whole-list check and `replay-changes.ts`'s replay: every id whose chain loops back onto itself. |
| `data/entry-reader.ts` | `toEntries(), toEntry(), toEntryAfterUpsert(), toEditReading()` | Maps `EntryInput`/`EntryEdit` through `time/`'s zone conversion into stored `Entry`/`StoredEdit` shapes — the single place field reading and date normalization meet. `toEntryAfterUpsert()` folds an `entries.syncChanges()` row's partial edit onto the entry it kept. |
| `data/change-set.ts` | `diffEdit(), foldChangeSet(), invertChangeSet()` | Field-aware changeset building: diffs a `StoredEdit` against committed state, folds a transaction's edits into one `ChangeSet`, and inverts it for undo. |
| `data/transaction.ts` | `runTransaction(), commitChangeSet(), applyConstructionRollUp(), rollUpFreshBatch()` | The transaction runner. Mints a `TxToken`, runs the body, calls the edit-extender once, runs hierarchy promotion, runs rollup, folds the changeset, and emits `beforeChange`/`change`. `rollUpFreshBatch` is construction's own Rollup shape, opened to `entries.load()` (#496) as its one door onto `rollUpFields`. |
| `data/build-commit-change-set.ts` | `buildCommitChangeSet()` | The four-stage commit pipeline: body edits → extension hook → rollup → fold. The only module that imports `rollup.ts` on the commit path (`rollup-is-removable`). |
| `data/entry-tree.ts` | `buildEffectiveEntries(), childIdsByParent(), parentIdIn(), commitMovesNoRow()` | Shared entry-tree helpers for the rollup pass and `edit-request.ts`: overlays proposed edits on committed state so a pass reads an effective tree. `commitMovesNoRow` is the shortcut both files share, rather than each re-deriving it. |
| `data/edit-request.ts` | `createEditRequest()` | The one place an `EditRequest` is built. `build-commit-change-set.ts` (commit path) and `api/dataset.ts`'s `extraEditsFor` (preview path) both call this, so the two paths cannot answer `hasChildren`/`writeTarget` two different ways. Builds the effective child index lazily — only on the first call that needs it. |
| `data/history.ts` | `History, HistoryOptions` | The undo/redo stack. Subscribes to `change`, records user changesets, and replays inverted/copied changesets through `replayChangeSet`. |
| `data/rollup.ts` | `rollUpFields()` | Gives every roll-up-kind parent every rolling-up field from its children, bottom-up, on every commit. Yields to the body-proposed field — a user value is never overwritten. |
| `data/computed-cache.ts` | `ComputedFieldCache` | Revision-keyed memo for compute-sourced fields; cleared once per committed changeset. |
| `data/edit-extension.ts` | `EditRequest, EditExtender, identityExtender` | The extension hook shape. `identityExtender` returns an empty map (the unoccupied default); a Dataset plugin or a scheduling plugin occupies this slot by wrapping. |
| `data/plugin-store.ts` | `PluginStores, pluginStoreName()` | Per-plugin per-entry rows, staged through the same write-set a transaction already uses for entries. Not `Entry.props`. |
| `data/error-reporting.ts` | `raiseErrorOn(), createErrorRaiser(), buildRefusalReport()` | Stamps an Error report with `now()` and raises it on a bus. Builds the one shape a refused `before*` veto reports. `render/` and `extensions/` take a `RaiseError` by injection instead. |
| `data/dev-mode.ts` | `isDevMode()` | One home for the Vite/dev-mode flag. The named leaf `render/` and `extensions/` may import without opening a `data/` edge. |
| `data/event-bus.ts` | `EventBus, RefusalNote` | Generic typed pub/sub with sync veto. The `beforeChange`/`change` fan-out channel shared by dataset and view. `RefusalNote` holds the first `refuse(reason)` words from one emit. |
| `data/reactivity.ts` | `signal(), computed(), batch()` | The façade over `alien-signals` — the only file touching the reactive dependency. One of exactly two runtime deps, each confined to one façade file. |
| `data/replay.ts` | `replayChangeSet()` | Computes what an undo/redo changeset still has to write (`changesToReplay`) and commits it through `commitChangeSet`, with no extension hook — `changesToReplay` itself re-rolls the parents it touches. |
| `data/replay-changes.ts` | `changesToReplay()` | The pure diff behind undo, redo and `dataset.replay()`: writes a recorded changeset onto the store's current values instead of blind, skipping a row a sync has already settled, cascading a removal to the committed children it did not name, and renumbering each sibling group it touches dense from 0. |
| `data/fields/aggregators.ts` | `SHIPPED_AGGREGATORS` | Built-in aggregator functions — min, max, sum, count, none, weightedMeanByDuration — registered by name so a function reference can serialize into a document. |
| `data/fields/core-fields.ts` | `CORE_FIELDS` | Declares the six core fields — name, start, end, parentId, duration, hierarchyParentId — as `Field` declarations of the same shape a consumer writes. |
| `data/fields/field-access.ts` | `createFieldAccess(), mergeProposedEdits(), ambientFieldContext(), createComputeContext()` | The one reader behind every by-key value: a core key, a `props` key, or a `compute` Field. It also merges and overlays proposed edits, so a rule reads the row an edit would produce. |
| `data/fields/field-registry.ts` | `FieldRegistry` | One registry per dataset. Resolves field types, merges core + consumer declarations, validates uniqueness, and provides lookup by key. |
| `data/live-entry.ts` | `LiveEntries, EntrySource` | Builds the live `Entry`: `model/` declares the interface, `data/` builds it, `layout/` names the type but never the file. Every read goes back to the store, so a row read inside an open transaction sees the write set overlaid on committed state. |
| `data/hierarchy-source.ts` | `storedParentSource, parentIdFrom(), ParentIndex, CheckedHierarchy, checkHierarchyAnswers()` | Core's own hierarchy source, plus the check core runs over any source's answers. An unknown parent id reads as a root, and a cycle's closing link breaks. Both are refused answers, and neither throws — the check reports nothing itself; the caller raises. |
| `data/sibling-order.ts` | `siblingIndexesInListOrder(), siblingIndexesAfterDelta(), renumberSiblingGroups(), siblingBlockMove(), SiblingChange, SiblingGroupKey, SiblingBlockMove` | The pure math behind the sibling-order Field: a rank per id from list order at ingest, a rank per id from a write's ordered log of moves, replayed over each touched group's committed order, and a rank per id from an `entries.syncChanges()` delta laid over the committed order. `buildCommitChangeSet` calls it for a live write, `changesToReplay` for undo and redo, `entry-delta.ts` for a sync delta. `siblingBlockMove` is the vertical-drag case: one or more Entries land together at one drop index, keeping their own row order. |
| `data/write-rule.ts` | `resolveWriteTarget(), libraryWriteRule(), editableAnswerFor(), fieldEditableRule(), assertFieldTakesWrite(), WriteTarget` | The one write resolver where three questions meet: does the Field exist, is it editable (the Field's own default, or a plugin's per-entry lock rule, #473), is it derived here. `view/capability.ts` asks before it opens a cell; `entry-store.ts`'s `update()` and an `EditExtender` cascade ask the same resolver before they stage a write. |
| `data/fields/column-sizing.ts` | `sizingOfColumn(), ColumnSizingCandidate` | The `width`/`flex` pair merges as one pair, never key by key. The Field-column merge and the Gantt-column merge each fixed that bug independently once; this is the one function both now call. |
| `data/fields/field-types.ts` | `text, number, percent, date, duration, currency(), SHIPPED_FIELD_TYPES` | The shipped Field types: `text`, `number`, `percent`, `date`, `duration`, plus `currency()`. `currency({ code })` is a factory, not a seeded name. `percent` formats through `Intl.NumberFormat`'s own `'percent'` style, so a stored `35` divides by 100 first and locale spacing is right — a hand-rolled `${value}%` gets French and Arabic wrong. |
| `data/fields/format-field-value.ts` | `formatFieldValue(), createFormatContext()` | The one read for a Field's displayed text: its own `formatValue`, or `stringifyPrimitive` of a plain value. The Grid, the bar label and `gantt.formatFieldValue` all call it, so none can disagree. `createFormatContext` is the one `FormatContext` builder they all share. |
| `data/index.ts` | barrel | Re-exports `DatasetState`, `DatasetStateOptions`, `HistoryOptions`, `EntryStore`; everything else internal. |

### `layout/` — pure — headless geometry — rows, bars, frame

| file | exports | what it is for |
| --- | --- | --- |
| `layout/frame.ts` | `computeFrame(), GeometryFrame, LayoutInput, FrameRow/Bar/Header*, Overscan, DEFAULT_OVERSCAN` | The full pure layout pass: resolves rows, produces bars per row, culls to the visible window, and computes header ticks and date-line decorations. One call in → one `GeometryFrame` out. |
| `layout/frame-layout.ts` | `FrameLayout` | The stateful wrapper that keeps a `RowHeightIndex` and per-row bar memo alive across renders. One instance per Gantt. |
| `layout/frame-memory.ts` | `FrameMemory` | Holds one layout pass's cross-render memory — the `RowHeightIndex` plus a `Map` of per-row bar memos — so a later frame reuses geometry where the inputs did not change. |
| `layout/row-height.ts` | `RowHeight, RowHeightContext, RowHeightResolver` | The types of the `rowHeight` option: one number for every Row, or a function that answers per Row. |
| `layout/row-height-index.ts` | `RowHeightIndex, PrefixSumHeightIndex` | O(log n) prefix sums with binary search for `indexAtY`. Behind an interface so variable row heights can swap the implementation without touching `computeFrame`. |
| `layout/row-drop-zone.ts` | `rowDropZoneAt(), RowDropZone, RowDropSide, ROW_CHANGE_THRESHOLD_PX, DROP_ZONE_HYSTERESIS_PX` | Turns a vertical drag's pointer y into which row it sits over, and which third (`before`/`into`/`after`), with a dead zone around the source row and hysteresis at every boundary so the answer does not flicker. |
| `layout/row-drop-target.ts` | `dropPlaceFor(), RowsForDrop, DropPlace, DropPlaceAnswer` | Turns a resolved `RowDropZone` into where the drop lands in the tree — a parent, a rank among its current children, the Insertion line's depth and y — or a refusal for a group header row. |
| `layout/column.ts` | `FrameColumn, ResolvedColumn, FieldCompare` | Pure data types for the grid-column paint shape and its locale-bound formatter. |
| `layout/column-renderers.ts` | `meter(), image()` | Shipped Grid-column renderers as DOM-free description trees. `meter()` paints a percent as a track; `image()` paints a stored URL as an img. The look lives in the always-on sheet — a Column renderer cannot carry a css string the way a variant can. |
| `layout/lane.ts` | `laneRowHeight()`, `laneBandsOf()`, `uniformLaneStack()` | Lane geometry: the Lane stack, the Row height that holds it, and where each Lane sits. |
| `layout/header-tick.ts` | `HeaderTickPaintCache` | Calls the consumer's `headerTickRenderer` once per tick and caches the paint, so the frame loop allocates nothing. |
| `layout/date-line.ts` | `resolveDateLines()` | Resolves the today-line and authored date lines into positioned `DateLine` decorations. |
| `layout/today-highlight.ts` | `resolveTodayHighlight()` | Turns the `todayHighlight` option into its normal form: `false` or `{ layer }`. |
| `layout/bar-preview.ts` | `BarPreview`, `previewedBox()` | Where a drag preview shows one bar. A frame, a connector and the backend paint read this one rule. |
| `layout/gesture-draft.ts` | `draftForMove(), draftForResize(), previewOffsets(), cursorInstantForX(), cursorLabelAt(), cursorLabelForX()` | Pure gesture math for drag previews. All date computation stays here so `interaction/` performs no arithmetic. |
| `layout/drag-label.ts` | `dragLabelContext()`, `DragLabelContext`, `DragLabelResolver` | Builds what the app's `dragLabel` function reads while a bar drags, and types that function. |
| `layout/decoration.ts` | `DecorationLayer, DecorationProvider, RangeBand, RowStripe` | The decoration seam's own types — range bands and row stripes as pixel-resolved shapes. |
| `layout/decorations.ts` | `DecorationRunner` | Runs registered decoration providers into the frame's under-bar and over-bar layers. |
| `layout/connector-input.ts` | `ConnectorInput, ConnectorEnd, ConnectorProvider, ConnectorFlags, CONNECTOR_FLAG_KEYS, PathCommand` | The connector seam's own types. A provider names two bar edges and core does the rest. |
| `layout/connectors/connector-router.ts` | `ConnectorRouter` | Runs registered connector providers into the frame's connectors. It finds both bars for any Entry, routes once per revision and clips per frame. |
| `layout/connectors/bar-index.ts` | `BarIndex, VerticalPlacer` | Finds an x for a vertical connector segment that crosses no bar in the rows between. |
| `layout/connectors/connector-arrow.ts` | `ConnectorArrow, DEFAULT_CONNECTOR_ARROW` | The consumer's choice of arrowhead on a connector: at the arrival end, or none. |
| `layout/connectors/connector-routing.ts` | `ConnectorRouting, resolveConnectorRouting()` | The consumer's choices for bar avoidance: on or off, and the row cap. |
| `layout/connectors/route-connector.ts` | `routeConnector(), CONNECTOR_STUB_PX` | The orthogonal path between two bar edges. |
| `layout/connectors/clip-path.ts` | `clipPath(), boundsOf(), boundsTouchWindow()` | Clips a connector path to the window. |
| `layout/connectors/frame-connector.ts` | `FrameConnector` | One connector as the frame carries it. |
| `layout/frame-row.ts` | `FrameRow` | The painted-row shape `computeFrame` emits and a cell renderer reads. |
| `layout/span-duration.ts` | `spanDuration()` | How long an Entry's span is, as a `Duration`: calendar days when both dates sit on day starts, else elapsed milliseconds. A drag out reports it so a drag back in keeps the span. |
| `layout/placeholder-bar.ts` | `externalDropSpan(), placeholderBarBox()` | Pure math for an external drag: the snapped span a release lands on, and where the Placeholder bar paints for it. |
| `layout/pick-defined.ts` | `pickDefined()` | Copies only defined keys from a patch onto a settings object. |
| `layout/entry-rule.ts` | `compileEntryRule(), EntryRule, EntryPredicate, FieldMatch, EntryRulePorts` | One match syntax for "which Entry does this rule claim?" — a variant's `when` and a row source's `childrenAsSegments` both compile through this, so `bars/` and `rows/` never import each other over it. |
| `layout/registration-table.ts` | `createRegistrationTable()` | Stack-per-key registration with a disposer that removes exactly its own entry. Named leaf that `extensions/` may import. |
| `layout/renderer.ts` | `BarRenderer, GridCellRenderer, HeaderRenderer, TooltipRenderer` | Renderer callback vocabulary. Plugin and consumer options share these types. |
| `layout/bars/produce-bars.ts` | `produceBarsForRow(), resolveBars()` | Turns a row's entries into Bars. Nothing dispatches on a type tag: the variant registry answers what one Entry draws, and that variant's producer builds the Bars. A header row produces none. |
| `layout/rows/resolve-rows.ts` | `resolveRows()` | Dispatches to the correct row source based on `source.source`, stamping each row with a sequential index. |
| `layout/rows/row-source.ts` | `RowSource, EntriesRowSource, GroupRowSource, CustomRowSource, PlannedRow, etc.` | Pure data types defining the three row-source configs and their shared options (`filter`, `sort`, `filterPolicy`). |
| `layout/rows/entries-source.ts` | `resolveEntriesSource()` | Flat mode maps each entry one-to-one; tree mode does a depth-first walk using `parentId`. |
| `layout/rows/group-source.ts` | `resolveGroupSource()` | Buckets entries by the consumer-supplied `groupBy` function, emitting header rows then member rows. |
| `layout/rows/custom-source.ts` | `resolveCustomSource()` | Adapts a consumer-supplied `resolve()` callback's `CustomRow[]` into `UnindexedRow[]`. |
| `layout/rows/collapse.ts` | `applyCollapse()` | Drops descendants of collapsed row ids from the unindexed row list. |
| `layout/rows/filter.ts` | `applyFilter(), visibleRowIds()` | Applies the row-source filter, with hide vs. keep-ancestors policy. |
| `layout/rows/sort.ts` | `applySort()` | Applies the row-source sort inside each sibling group. |
| `layout/viewport/batched-notifier.ts` | `BatchedNotifier` | Depth counter + pending flag + `finally` flush. Several writes, at most one notification, no observer ever sees an intermediate state. |
| `layout/viewport/bound-value.ts` | `BoundValue, BoundValueContract, BoundValueHandle` | The binding side of a shareable model: one `Map<Binding, onChange>` serving both membership and notification, a memoized resolved value, and the notify-iff-changed rule. |
| `layout/viewport/time-scale-model.ts` | `TimeScaleModel, TimeScaleIntent, ScaleBinding, ScaleBindingHandle` | Shareable x-axis. Takes *intent* (preset, range) and resolves zone/span/zoom from the Gantts bound to it. Two Gantts sharing one instance are x-synced by construction. |
| `layout/viewport/scroll-axis.ts` | `ScrollAxis, ScrollAxisState, ScrollAxes, ScrollAxisBinding, ScrollAxisBindingHandle, bindScrollAxis()` | Shareable one-direction scroll position. Owns one shared position for one axis; each bound Gantt clamps it locally. A Gantt holds two, `{ x, y }`. |
| `layout/viewport/viewport.ts` | `Viewport, ViewportOptions, ViewportHandle` | The fan-in: one bind, one handle, one reaction over both models plus this Gantt's own pane size, content size and overscan. |
| `layout/bars/bar.ts` | `Bar, BarProducer, BarAnchor, FixedBarBox, DrawnVariant, VariantBars, entryBar(), wholeEntryBar(), fixedWidthBar()` | What one row draws, as plain data — one Bar is one bar. Holds the Bar vocabulary alone, so `variants.ts` may name `BarProducer` and `produce-bars.ts` may name both, with no import ring between the three. |
| `layout/bars/variants.ts` | `VariantRegistry, createVariantRegistry(), EntryRule, ResolvedVariant, EntryVariant, bar, summary, diamond` | The Variant rule, and the file where a row meets one. One object answers five questions about a row's shape: which rows wear it (`when`), what shape it draws (`bars`), how it looks (`paint`), what you can do to it (`can`), and the rules its look needs (`css`). |
| `layout/entry-double.ts` | `entryDouble(), entryDoubles(), entryDoublesById(), entryValuesOf(), EntryDoubleValues` | **Test-only.** The live `Entry` a `layout/` test builds by hand. It also proves the seam by construction: `layout/` satisfies the whole interface out of `model/` and `time/` alone, so the `layout-boundary` rule stays untouched. |
| `layout/index.ts` | barrel | Public layout entry points; the re-export that reaches `model/` types. |

### `render/` — DOM — `GeometryFrame` → pixels

| file | exports | what it is for |
| --- | --- | --- |
| `render/backend.ts` | `RenderBackend<THost>, RenderSurfaces, InteractionState, HitResult` | The backend seam. Names no DOM type itself — `THost` carries that. |
| `render/dom/index.ts` | `createDomBackend()` | The default backend: four absolutely-positioned layers plus a 1×1 content sizer, driven by `syncKeyed`. |
| `render/dom/sync-keyed.ts` | `syncKeyed(), SyncKeyedSpec, KeyedLayer, NestedKeyedLayers` | The whole reconciler. Look-up-or-create per key → patch only if geometry changed → prune vanished keys. Scope is hard-bounded to attr/class/style/text + keyed children. |
| `render/dom/pixel-property.ts` | `readPixelProperty(), PixelPropertyPolicy` | One reader for every `--fg-*` pixel custom property, with an explicit validity policy so "zero is nonsense" and "zero is a choice" are stated, not implied. |
| `render/dom/date-line.ts` | `attachDateLines(), DateLineAttachment` | Renders the today-line and authored date lines as positioned decoration elements. |
| `render/dom/connect-affordance.ts` | `ConnectAffordance` | Draws the connector ports beside the hovered bar's edges and the connect drag's preview line. It builds nothing until the first connectable bar is hovered. |
| `render/dom/connectors.ts` | `ConnectorsAttachment` | Turns `FrameConnector` into keyed SVG paths in one layer below the bars, plus a layer above them for the selected line, the label text and the arrowhead marker. |
| `render/dom/decorations.ts` | `DecorationsAttachment` | Turns `RangeBand`/`RowStripe` into keyed DOM nodes. |
| `render/dom/dom-contract.ts` | `BAR_CLASS, ROW_CLASS, …` | Class names and data attributes this backend writes. Nothing outside `render/dom` may retype them; `view/gantt-dom.ts` resolves a node from these constants alone. |
| `render/dom/element-description.ts` | `buildElement()` | Turns one `ElementDescription` into a live DOM subtree. Stays inside the reconciler's hard-bounded scope. |
| `render/dom/css-escape.ts` | `cssEscapeAttr()` | One place for the `CSS.escape` feature-detect every `[data-field="…"]` selector needs. |
| `render/dom/row-twisty.ts` | `rowIdFromTwistyClick()` | Row twisty hit target. Keeps `.fg-row-twisty`, `.fg-row` and `data-row-id` out of `view/` so a second backend owns its own control geometry. |
| `render/dom/tick-lines.ts` | `attachTickLines(), TickLineAttachment` | The timeline grid lines, as one keyed layer. The geometry is `GeometryFrame.tickLines` from `layout/frame.ts`; this file only paints it. A consumer opts out through `--fg-tick-line-color`. |
| `render/dom/text-ruler.ts` | `createTextRuler(), fontOf(), TextRuler` | Measures a bar label's width in CSS px off a canvas 2D context set to the label's font. It reads the font on the first measurement, when the element is in the document. `measureText` reads glyph metrics with no layout pass, which is what keeps a placement check affordable for every bar on every frame. |
| `render/null/index.ts` | `createNullBackend(), NullBackend` | Headless backend recording the last frame. For tests, SSR-of-data, and the future export seam. |

### `view/` — DOM — the shell, gestures, capabilities, navigation

| file | exports | what it is for |
| --- | --- | --- |
| `view/gantt-shell.ts` | `GanttShell, GanttShellOptions` | The composition root. Constructs the `Viewport`, `FrameLayout`, `PaneLayout`, `RenderBackend`, `EventBus`, `FrameScheduler`, `GesturePipeline`, `PluginRuntime`, `TreeCollapse` and every attachment; exposes live-reconfigurable properties. |
| `view/frame-settings.ts` | `FrameSettings, DEFAULT_ROW_HEIGHT` | Every live setting that says what the next frame draws, plus the table of what each change invalidates. |
| `view/plugin-ports.ts` | `buildPluginPorts(), PluginContextParts` | Everything a `PluginContext` carries that `GanttShell` owns. Spread into the public context; `api/gantt.ts` adds only `dataset` and `gantt`. |
| `view/pointer-hover.ts` | `PointerHover, PointerHoverPorts` | What the pointer is over: the bar and row the hover ring paints, and the Entry the app last heard about in a `hoverChange` event. Touch reports nothing. |
| `view/connect-context.ts` | `ConnectGestureContext, ConnectDraft` | What the connect controller asks the shell: a hit test, one capability answer, content coordinates, a paint door and a propose door. |
| `view/connect-proposal.ts` | `proposeConnect(), ConnectHandlers, ConnectHandler` | Runs `beforeConnect`, then each connect handler, then `connect`. It holds the handler list, so the controller exists only while one is registered. |
| `view/plugin-registrations.ts` | `PluginRegistrations` | The five seams a plugin registers into — renderer, decoration, bar producer, kind default, grid column — each with the refresh it owes. |
| `view/renderer-registry.ts` | `RendererRegistry` | Resolves which renderer paints one bar/cell/header/tooltip. Consumer config always wins over a plugin. |
| `view/gantt-dom.ts` | `GanttDom, ContainerDom, DomTarget` | This Gantt's rendered DOM as a read surface: is this node mine, what is it, where is the element for this entry. |
| `view/gantt-hit.ts` | `GanttHit, GanttHitPorts, hitAt, isEmptyTimeline` | What lies under one client point: the pane, the Row, the Instant, the Lane, and the Bar or Connector. `Gantt.hitTest` and `timelineActivate` both read it. |
| `view/mount-layer.ts` | `MountLayer` | Where a plugin mounts and how it stays put. Overlay escapes the pane box; row layer travels with the rows. |
| `view/lane-fit.ts` | `LaneFit, LaneFitPorts` | Measures the painted wrapping labels with one observer and answers how much each Lane grows. Exists only while `lanes.height` is `'fitLabels'`. |
| `view/row-details.ts` | `RowDetails` | Mounts, measures and places the content a plugin presents under a Row. Costs nothing while no Row detail is open. |
| `view/row-layout-watch.ts` | `RowLayoutWatch` | Tells a plugin after a frame moved a row top or height. A scroll never does. |
| `view/column-chrome.ts` | `ColumnChrome` | Grid-column resolve, live resize/reorder preview, and the one commit sequence pointer drag and `gantt.gridColumns = …` share. |
| `view/column-toggle.ts` | `toggleCellContent`, `switchToggleCell` | A toggle column's cell look, and the one gated switch a click and a key press share. |
| `view/column-gesture-context.ts` | `ColumnGestureContext` | The seam `interaction/column-gestures.ts` drives and `GanttShell` implements. |
| `view/core-commands.ts` | `registerCoreCommands()` | The core command catalog, split out of the shell so it is reviewable as a table. |
| `view/tree-collapse.ts` | `TreeCollapse` | Collapsed `RowId`s as per-Gantt view state, plus the tree-arrow and ancestor-expand policy. Propose/commit two-step, so a `beforeCollapseChange` veto can cancel the commit. |
| `view/today-landing.ts` | `panToTodayLine()` | Today-landing policy. The shell asks this; Viewport only pans. |
| `view/pane-layout.ts` | `PaneLayout` | Builds the three-pane DOM skeleton — grid, splitter, timeline. |
| `view/scroll-attachment.ts` | `attachScroll(), ScrollAttachment` | The only file allowed to touch `scrollTop`/`scrollLeft` (invariant I12). ε-filtered so a model-driven write cannot bounce back as a user scroll. |
| `view/pane-size-attachment.ts` | `attachPaneSize(), PaneSizeAttachment` | The only file that observes element size. Reports a box and stops. |
| `view/splitter.ts` | `attachSplitter()` | Pointer-drag handler on the splitter chrome that resizes the grid pane. |
| `view/styles.ts` | `ensureBaseStyles()` | Idempotently injects the library's base stylesheet once per `document`. |
| `view/frame-scheduler.ts` | `FrameScheduler` | Coalesces render requests into at most one `requestAnimationFrame` per tick — the throttle between "a change happened" and "a frame drew". |
| `view/row-edge-scroll.ts` | `createRowEdgeScroll(), edgeScrollSpeed(), RowEdgeScroll` | Scrolls the rows while a row drag rests near the top or bottom edge of the rows viewport. |
| `view/row-hover-expand.ts` | `createRowHoverExpand(), HOVER_EXPAND_DELAY_MS, RowHoverExpand` | Expands a collapsed parent while a row drag rests in its "into" zone, so a drop can land between its children. |
| `view/dataset-change-subscription.ts` | `subscribeToDatasetChanges()` | Bridges the dataset's `change` event into the shell's render pipeline. |
| `view/grid-columns.ts` | `resolveColumns(), resolveFieldCompares(), resolveGanttFields()` | Bridges the consumer's `gridColumns` input and field declarations to layout's `ResolvedColumn[]` model. |
| `view/bar-labels.ts` | `resolveBarLabelText(), resolveBarLabelPolicy()` | Bridges the Gantt's own `barLabels` and a row's own variant `barLabels` to a Field — the bar's own `resolveColumns`. |
| `view/capability.ts` | `resolveCapabilities()` | Merges the consumer's `Interactions` overrides with the per-kind default table; returns `Capabilities` with a `can(capability, entry)` method (invariant I14). |
| `view/affordance-projection.ts` | `projectAffordances()` | Pure projection of hovered/movable/resizable paint tokens from hover, selection, and capability resolution. |
| `view/entry-gesture-context.ts` | `EntryGestureContext, EntryGestureSession, EntryHit` | The type-seam between `view/` (which implements it) and `interaction/` (which drives it). |
| `view/external-drag-context.ts` | `ExternalDragOptions, ExternalDrop, ExternalDrag, ExternalDragSpec, ExternalDragSession, ExternalDragContext` | The type-seam for a drag that starts outside the chart: what a drop answers, and what `interaction/` calls to preview, commit or cancel it. |
| `view/external-drag-pipeline.ts` | `ExternalDragPipeline` | Turns a pointer over the chart into a snapped drop, a Placeholder bar, a Cursor line and a Drop target. Refuses over a group header. Follows the rows edge only inside the timeline pane. |
| `view/gesture-pipeline.ts` | `GesturePipeline` | Owns the full gesture lifecycle for move/resize — entry resolution, draft math, preview rAF coalescing, snap resolution, and a commit pipeline with sync/async veto. |
| `view/row-drop.ts` | `resolveRowDrop(), RowDrop, RowDropInput, RowDropRefusal, PlacedEntry` | The one resolver a vertical drag's preview and commit both call: wires `dropPlaceFor` and `canPlace` together, refuses a drop onto the moved Entry's own subtree, and turns a `place` answer into `siblingBlockMove`'s writes. |
| `view/snap-unit.ts` | `resolveSnapUnit()` | The one answer for what unit a drag snaps to. A bar drag and an external drag both call it. |
| `view/entry-step.ts` | `resolveEntryStep(), EntryStep, EntryStepInput, EntryStepVerdict, EntryStepRefusal, ENTRY_STEP_REFUSAL_TEXT, entryStepRefusalMessage()` | Turns one keyboard step (`up`, `down`, `indent`, `outdent`) into the Tree place it writes, or a refusal with its reason. It asks the same place rule as a row drop. |
| `view/entry-step-tree.ts` | `EntryStepTree` | Holds the moves a run of keyboard steps made so far. Each later step reads the Tree as the earlier steps left it. |
| `view/viewport-gestures.ts` | `resolveViewportGestures()` | Resolves per-gesture on/off flags for wheel zoom/pan and keyboard pan. |
| `view/convenience-chords.ts` | `ConvenienceChords, ResolvedConvenienceChords, resolveConvenienceChords()` | Resolves per-command on/off flags (#262) for the 11 convenience chords — the ones a chord shares with a button, a menu entry, or `commands.run`. |
| `view/collapse-state.ts` | `CollapseChange` | The payload both collapse events carry. The state itself lives in `view/tree-collapse.ts`. |
| `view/attach-row-twisty.ts` | `attachRowTwisty()` | Grid-pane click on a row twisty toggles collapse. Lives here, not in `interaction/`: collapse is viewport state, not a data gesture. |
| `view/keyboard-navigation.ts` | `attachKeyboardNavigation()` | Keydown handler for viewport navigation when nothing is selected. |
| `view/wheel-navigation.ts` | `attachWheelNavigation()` | ctrl/cmd+wheel zoom and shift+wheel pan. |
| `view/event-bus.ts` | `GanttEventMap` | Declares the ten-plus event names and payload types, re-exporting the generic `EventBus` mechanism from `data/event-bus.ts`. |
| `view/theme.ts` | `resolveTheme(), ResolvedTheme, MatchMedia` | Theme resolution. The consumer states `Theme` (`'auto'`, `'light'`, `'dark'`); `ResolvedTheme` is what is actually painted once `'auto'` settles. Reads the nearest ancestor's `data-fg-theme`, so a wrapping app's pin reaches every Gantt inside it. |
| `view/variant-styles.ts` | `attachVariantStyles(), VariantStyles` | The second stylesheet a Gantt writes: the rules behind an installed Variant's own class. One node per Gantt, never one shared refcounted node per document — disposing one Gantt removes exactly its own rules. |
| `view/grid-pane-width.ts` | `GridPaneWidth, GridWidth, GridPaneWidthPorts` | The grid pane's width rules: the minimum-width floor, the ceiling over the resolved columns' right edge, and the `'fitColumns'` standing instruction that keeps the pane on that edge across every rebind. Split out of `GanttShell` so the rules are testable on their own. |
| `view/entry-selection.ts` | `EntrySelection, EntrySelectionRow, EntrySelectionPorts` | One sentence: given what is selected, what would a click select? The pane rule ran as two switches — one here, one in `interaction/entry-gestures.ts`. Now it runs once, in `view/`, and `interaction/` only ever asks for the answer. Selection holds `EntryId` alone — a former Segment is an ordinary child Entry now. |
| `view/roving-focus.ts` | `RovingFocus, RovingFocusRow, RovingFocusPorts` | Which bar a keyboard action lands on. Restores by key, not by node: a virtualized row's node comes and goes as the window scrolls, but the row it stands for does not. The nudge and resize themselves stay `interaction/keyboard-editing.ts`'s job. |
| `view/live-region.ts` | `LiveRegion, LiveRegionFeed` | One polite live region per Gantt. A screen reader announces a change to its text, so this is how a keyboard action reaches a screen-reader user. It subscribes to the Gantt's own `error` event, and grows no second call path for a plugin to reach it through. |
| `view/index.ts` | public barrel | Re-exports the shell and the view-surface types `api/` needs. |

### `interaction/` — DOM — drives the gesture seam, no layout math

| file | exports | what it is for |
| --- | --- | --- |
| `interaction/external-drag.ts` | `beginExternalDragStream()` | Reads the pointer for one external drag from the app's own `pointerdown`. It arms, previews, commits or cancels the session, and stops Escape from clearing the Selection. |
| `interaction/connect.ts` | `attachConnect()` | The Connect controller: a drag from a connector port to a port of another bar. It proposes the two ends on a drop and writes nothing itself. |
| `interaction/entry-gestures.ts` | `attachEntryGestures()` | Wires pointer events on entries into the `EntryGestureContext`'s session lifecycle. |
| `interaction/row-reorder-drag.ts` | `createRowReorderDrag()` | A grid row drag over its own pointer stream: grabs the row's subject and arms a `{ kind: 'reorder' }` session, tree-only, no date write. |
| `interaction/column-gestures.ts` | `attachColumnGestures()` | Resize and reorder pointer sequences for grid columns, over the same `createPointerGesture` controller. |
| `interaction/keyboard-editing.ts` | `attachKeyboardEditing()` | Handles Delete/arrow-key edits on selected entries. |
| `interaction/pointer-gesture.ts` | `createPointerGesture()` | Low-level pointer capture/release and move/up dispatch. Owns no DOM listeners of its own. |
| `interaction/index.ts` | barrel | Re-exports the attach functions and `createPointerGesture`. |

### `api/` — public — the only import a consumer makes

| file | exports | what it is for |
| --- | --- | --- |
| `api/dataset.ts` | `Dataset, DatasetOptions` | The public data store. Entries CRUD, transactions, events, fields, undo/redo — all delegated into `data/`. |
| `api/gantt.ts` | `Gantt, GanttOptions` | The public `Gantt` class. Constructs one `GanttShell` and forwards; exposes the live properties (preset, range, gridColumns, rowSource, collapsed, selection, plugins, commands, …). |
| `api/plugin.ts` | `ChromePluginOf, DataPluginOf, PluginOf` | The public Gantt-plugin contract, generic over `TGantt` so this file never imports `Gantt` (no cycle). |
| `api/define-plugin.ts` | `definePlugin()` | The one door a plugin author writes a plugin through. It returns the object it is given; what it adds is the type, so a mistake in the `data` half is a red squiggle in the editor, not a failure at mount. |
| `api/grid-column-helper.ts` | `createGridColumnHelper()` | The typed way to write a Grid column. `column(field, options)` returns the plain column object; what it adds is the type, so a column renderer reads `fieldValue` as the key's own value. |
| `api/plugin-context.ts` | `PluginContextOf` | What a plugin's `view` half receives. Generic over the Gantt and Dataset types so `api/` has no import ring; `api/gantt.ts` binds the arguments once as `PluginContext`, which is the name a plugin author writes. |
| `api/dataset-plugin.ts` | `DatasetPluginContextOf, mergeEntryEdits(), moveEntryTo()` | The public Dataset-plugin contract, plus the one legal merge of two extenders' writes. |
| `api/calendar-source.ts` | `CalendarSource` | Leaf file for the Calendar source port: the one door through which a reader asks which working calendar an Entry follows. It imports only `model/` and the calendar type, so `scheduling()` and `calendar()` share it with no cycle. |
| `api/dependency-source.ts` | `ENTRY_DEPENDENCIES_ID, Dependency, DependencyLag, DependencyType, edgesOf(), DependencySource, DependencyChange` | Leaf file for the Dependency types, the edge each type joins and the Dependency source port. It imports only `model/`, so plugins and `entryDependencies()` share it with no cycle. |
| `api/command.ts` | `CommandOf, CommandContextOf, BuiltInCommandId` | The public command and keybinding contract, generic over `TGantt`. |
| `api/attempt-mutation.ts` | `attemptMutation()` | Runs a mutating body and returns `false` when `beforeChange` refuses, instead of throwing. |
| `api/watch-all-errors.ts` | `watchAllErrors()` | One handler over the Dataset `error` feed and the Gantt's, de-duplicated. |
| `api/time-facade.ts` | `addMs, complement, diffMs, isCoarserThan, mergeSpans, readPlainTime, startOfLastCoveredDay, startOfNextDay` | Narrow slice of `time/` that `extensions/features/time-shading.ts`, `extensions/features/time-shading-covers.ts`, and `extensions/features/inline-editing.ts`, and `extensions/features/calendar-snap.ts` need without importing the public barrel (that barrel re-exports `tooltips`/`inlineEditing`). |
| `api/schedule-facade.ts` | `schedule(), calculateFloat(), findDrivingPath(), FloatRequest, FloatResult, ScheduleConstraint, ScheduleDiagnostic, ScheduleEntry, ScheduleRequest, SuccessorMoves` | Narrow slice of `scheduling/` that `extensions/features/scheduling.ts` needs. It avoids the `api/index.ts` barrel, which would close a cycle. |
| `api/decoration-facade.ts` | `DecorationLayer, DecorationContext, DecorationInput` | Narrow slice of `layout/`'s decoration vocabulary that `extensions/features/time-shading.ts` needs without importing the public barrel (that barrel re-exports `timeShading`). |
| `api/index.ts` | the public surface | The allow-list with a sealed `exports` map. Re-exports `Gantt`/`Dataset`/the viewport models, the plugin and command contracts, the shipped built-ins, and the `model/` and `time/` types a consumer needs. |

### `extensions/` — DOM — plugin runtime + shipped built-ins

| file | exports | what it is for |
| --- | --- | --- |
| `extensions/plugin-runtime.ts` | `PluginRuntime, RegistrationGate` | Installs, uninstalls, and sets up Gantt plugins. The shell constructs one; a built-in never imports the shell. |
| `extensions/install-dataset-plugins.ts` | `installDatasetPlugins(), resolveSetupOrder()` | Orders Dataset plugins by `requires` and installs them onto a Dataset. |
| `extensions/disposables.ts` | `DisposableStore` | A plugin's cleanup list. Runs on uninstall or `Gantt.destroy()`. |
| `extensions/commands.ts` | `CommandRegistry` | Command registry, generic over its Gantt type. Core commands and plugin commands share it. |
| `extensions/keymap.ts` | `Keymap, normalizeChord()` | Newest-first key handler resolver. Innermost popup wins. |
| `extensions/popup.ts` | `createPopup()` | Anchoring, flipping, clamping, and dismissal. Tooltips and the context menu each hold their own instance, so both may show. |
| `extensions/focus-trap.ts` | `activateFocusTrap()` | Tab cycling and focus restore for `Popup`'s trap policy. |
| `extensions/features/tooltips.ts` | `tooltips()` | Shipped tooltip plugin. Ordinary `ChromePlugin`; dogfoods the public contract. |
| `extensions/features/context-menu.ts` | `contextMenu()` | Shipped context-menu plugin. Asks `ctx.view.dom` what a node is. |
| `extensions/features/menu-view.ts` | `MenuItem, MenuEntry` | Menu vocabulary and `ElementDescription` builder. Pure; no DOM mount. |
| `extensions/features/inline-editing.ts` | `inlineEditing()` | Shipped cell editor. Owns a live control rather than a static `Popup` content tree. |
| `extensions/features/date-input.ts` | `DateInput, DateInputFactory` | Default date seam: wraps `<input type="date">`. No extra runtime dep. |
| `extensions/features/time-shading-covers.ts` | `TimeCover, DayOfWeek, daysOfWeek(), hours(), dates(), spans(), notCovered(), mergeSpans(), complement(), coarsestFloor()` | The five `TimeCover` builders behind `timeShading()`, plus the span merge/complement they and the rule level share. |
| `extensions/features/calendar.ts` | `calendar(), CALENDAR_ID, Calendar, WorkingTimeSnapOptions` | Shipped plugin and working calendar value in one frozen object. It states workdays, holidays, working hours and dated hours. It offers `offHours()` and `workingTimeSnap()`. It holds no install state. |
| `extensions/features/calendar-snap.ts` | `workingTimeSnapOf()` | The step snap of one calendar. It counts steps in working time and lands dates through `placeOf` and `instantAt`. |
| `extensions/features/time-shading.ts` | `timeShading(), ShadingRule, CoverPredicate` | Shipped plugin that shades regions of the time axis. Ordinary `ChromePlugin`, layer `underBars` always. Every band carries the `.fg-time-shading` Part, themed by the `--fg-time-shading-fill` Token. |
| `extensions/features/entry-dependencies.ts` | `entryDependencies(), DependencyInput, EntryDependencies, EntryDependenciesOptions`, and re-exports of `ENTRY_DEPENDENCIES_ID, Dependency, DependencyLag, DependencyType` | Shipped plugin that stores Dependencies in a plugin store, one row per successor. It removes a Dependency when an Entry goes, it registers one connector for each, and a connect drag adds one. Needs no scheduling plugin. |
| `extensions/features/entry-dependencies-selection.ts` | `connectorIdOfDependencyId, connectorSelection, ConnectorSelection, ConnectorSelectionPorts` | Which Dependency connector the user selected, and the click, focus, arrow and Delete handlers that act on it. |
| `extensions/features/scheduling-float.ts` | `floatFields, floatWrites(), FLOAT_FIELD, CRITICAL_FIELD, HeldFloat, FloatWrite` | The `float` and `critical` Fields of `scheduling()`, and the writes that make each Entry hold its analysed float. |
| `extensions/features/scheduling.ts` | `scheduling(), SCHEDULING_ID, Scheduling, SchedulingOptions, EntryConstraint, EditedDate, ScheduleDiagnosticsHandler` | Shipped plugin that keeps Dependencies true. It runs the engine in the edit hook, declares the `manuallyScheduled` Field, stores one start floor per Entry, raises `scheduleDiagnostics`, and flags cycle connectors. It reads the installed Dependency source, so it works with `entryDependencies()` or with another source. |
| `extensions/plugin-order.ts` | `resolveSetupOrder(), assertNoDuplicateIds(), OrderedPlugin` | The one place that answers "in what order do plugins set up?". A plugin's two halves share one `requires` list between them, so the sort belongs to neither install site alone. Generic over the plugin shape — it reads `id`, `requires`, `dependencySource` and `requiresDependencySource`, and nothing else. |
| `extensions/index.ts` | barrel | Re-exports the runtime, commands, keymap, and the shipped built-ins. |

### `scheduling/` — pure — the propagation engine, no DOM

| file | exports | what it is for |
| --- | --- | --- |
| `scheduling/apply-lag.ts` | `applyLag()` | Turns a lag into a distance in time. Every sub-day lag goes through it; `day-counting.ts` wraps it for workdays. |
| `scheduling/day-counting-types.ts` | `DayCounting, Span` | The shapes every way of counting days shares. `day-counting.ts` picks one, and each counting names the shape here, so no import cycle forms. |
| `scheduling/day-counting.ts` | `dayCountingFor(), DayCounting, ScheduleCalendar, Span` | Counts days for one Entry: in workdays with a working calendar, in 24-hour days without one. A lag lands through it and a moved Entry keeps its length through it. |
| `scheduling/working-time-counting.ts` | `workingTimeCounting(), WorkingTimeScale` | Counts days for one Entry whose calendar states working hours. A lag, a moved span and a day count become sums of places on the working-time line, so the engine and the working-time snap agree. A start in off time moves to the next work start. An end moves back to the last work stop. |
| `scheduling/dependency-order.ts` | `orderByDependency(), OrderStep` | Orders Entries so each predecessor comes first, and finds loops. It uses no recursion. |
| `scheduling/find-driving-path.ts` | `findDrivingPath()` | The chain of predecessors that holds one Entry in place. It uses no recursion. |
| `scheduling/float-graph.ts` | `buildFloatGraph(), FloatRequest, FloatGraph, FloatNode, FloatEdge, drivenField(), anchorField()` | The dated leaf Entries and readable Dependencies that the float analysis and the driving path both read. It marks loop members. |
| `scheduling/float.ts` | `calculateFloat(), FloatResult, EntryFloat` | Total float and the critical flag for each scheduled Entry, from a backward pass over the Dependencies. It uses no recursion. |
| `scheduling/golden/calendar.golden.ts` | `calendarScenarios` | Hand-worked answers for a working calendar: a lag over a weekend and a holiday, a negative lag, two calendars, and none. |
| `scheduling/golden/conflict.golden.ts` | `conflictScenarios` | Hand-worked answers for manually scheduled Entries, parents, loops, and unreadable dependencies. |
| `scheduling/golden/constraint.golden.ts` | `constraintScenarios` | Hand-worked answers for each constraint kind and for the precedence between a constraint, a dependency and a manually scheduled Entry. |
| `scheduling/golden/dependency-types.golden.ts` | `dependencyTypeScenarios` | Hand-worked answers for each dependency type, each lag sign, and chains. |
| `scheduling/golden/edit.golden.ts` | `editScenarios` | Hand-worked answers for a user edit: a move, a resize, and a conflict. |
| `scheduling/golden/follow.golden.ts` | `followScenarios` | Hand-worked answers for how a successor follows: earlier or only later, and the start floor. |
| `scheduling/golden/index.ts` | `goldenScenarios` | Joins the scenario lists into one list for the engine tests. |
| `scheduling/golden/scenario.ts` | `GoldenScenario, GoldenEntry, GoldenDependency, GoldenChange, GoldenDiagnostic, day(), toRequest(), toExpectedResult()` | The scenario shape, in whole days. It converts a scenario to a request and to the expected result. |
| `scheduling/golden/working-hours.golden.ts` | `workingHoursScenarios` | Hand-worked answers for a calendar with hours, under both day lengths: a day lag, a moved Entry and a part day. |
| `scheduling/index.ts` | barrel | Re-exports the engine, the policy, the request and result types, and the working calendar. |
| `scheduling/propagate.ts` | `moveSuccessor(), movableFields(), FIELDS, Node, Edge, Run` | Moves one Entry to satisfy the dependencies that reach it. It uses no recursion. |
| `scheduling/schedule-entry.ts` | `ScheduleEntry, ScheduleField` | The slice of an Entry that the engine reads. |
| `scheduling/schedule-request.ts` | `ScheduleRequest, ScheduleDependency, ScheduleDependencyType, ProposedEntryDates` | The plain data that `schedule()` takes. |
| `scheduling/schedule-result.ts` | `ScheduleResult, ScheduleChange, ScheduleDiagnostic, CycleDiagnostic, BlockedMoveDiagnostic, BlockReason, InvalidDependencyDiagnostic` | The patch and the diagnostics that `schedule()` answers. |
| `scheduling/schedule.ts` | `schedule()` | The pure, deterministic propagation engine. It never changes its input. |
| `scheduling/scheduling-policy.ts` | `SchedulingPolicy, EditResolution, ScheduleRuleKind, defaultPolicy` | The policy seam. It decides which fields move and how the engine resolves a conflicting edit. |
| `scheduling/civil-day.ts` | `modulo(), dayNumberOf(), plainDateOf(), readDayNumber(), DAYS_PER_WEEK, PlainDate` | A day as an integer, and the `'YYYY-MM-DD'` dates that name it. Integer math keeps `Date` out of the calendar rules. |
| `scheduling/working-calendar.ts` | `workingCalendar(), buildCalendar(), WorkingCalendar, WorkingCalendarOptions, CalendarOptions, BuiltCalendar, OffTimeCover, Workday` | An immutable set of workdays, holidays and working hours. It answers `isWorkday`, `addWorkdays` and `workdaysBetween` with integer day arithmetic, and `workingSpans` when it states hours. `offTime()` and `offHours()` return `TimeCover`-shaped covers for `timeShading()`. `buildCalendar()` is the one builder behind every calendar factory. |
| `scheduling/working-hours.ts` | `readCalendarHours(), workingSpansIn(), dateSpansWhere(), subtractSpans(), WorkingHours, DayOverride, CalendarHours` | Reads and checks the hours of a calendar, and refuses hours that overlap, a night shift's spill included. It answers the working spans that overlap a window. |
| `scheduling/working-time.ts` | `placeOf(), instantAt(), WorkingTimeUnit, PlaceEdge` | The place of an instant on the line of a calendar's working time, in workdays, working hours or working minutes, and the instant of a place. The working-time snap and the scheduling engine read the same places. |
