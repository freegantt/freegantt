---
status: accepted — ruled 2026-12-05 by the owner. Follows [ADR 0002](0002-scheduling-is-a-plugin-not-a-core-layer.md).
decided: Scheduling reads Dependencies through a `DependencySource` port. A plugin declares `dependencySource: true`, core hands that one source to every plugin as `ctx.dependencySource`, and `entryDependencies()` declares it.
open: none.
---

# Scheduling reads dependencies through a port

`DependencySource` is a plain interface in a leaf file (`all()`, `successorsGainedIn(rows)` for the in-edit answer, `connectorIdOf(dependency): string`, and a `'change'` event), so `scheduling()` reads Dependencies only through it and never through another plugin's store rows; a plugin declares `dependencySource: true` on its definition, core sorts a declared source before every other plugin and never refuses a list order, two sources throw, and `scheduling()` with no source keeps today's `MissingPluginError`. Existing apps change nothing: `[scheduling(), entryDependencies()]` still installs, an added Dependency still moves its successors in the same undo step, and every scheduling test passes unedited. Ids stay plain strings, because no connector id type exists and a brand here would ask every connector provider to change. Rejected: scheduling reading the Dependency store directly (two plugins share one storage format), a value passed to `scheduling({ dependencies })` beside the plugin (the app names one source twice), and refusing a source listed after `scheduling()` (it breaks 0.3.0 apps).
