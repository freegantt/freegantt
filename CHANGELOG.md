# Changelog

This file records every change a consumer of FreeGantt can see. The newest release is at the top.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). A breaking change does not change the major version before 1.0.

## [Unreleased]

## [0.3.1] - 2026-12-11

This release is about **planning boards**: apps that schedule work by hand, by the hour, and from their own lists.

- **Working time:** `calendar()` states working hours and part days. `scheduling()` and a new step snap count working time, not whole days.
- **Plugins as sources:** a plugin can supply the Dependencies and the working calendar that the Dataset reads.
- **Drag in and out:** `beginExternalDrag` drops an item from an app's own list onto the chart, and `allowDragOut` hands a bar back to that list.
- **Pointer:** `hitTest`, `timelineActivate` and `hoverChange` tell an app what is under the pointer. `moveAxis: 'both'` moves a bar in row and time in one drag.
- **Labels and Lanes:** a label at the range end grows the axis to fit, and a Lane can grow to hold wrapped labels.
- **Decorations:** an `entrySpan` follows its Entry's Bar, and `refreshDecorations` repaints state that only the screen shows.

Every new option is opt-in except one: a label at the range end now grows the axis. See _Upgrading from 0.3.0_ below.

### Added

- `isEmptyTimeline(hit)` tells a plugin that a hit is an empty timeline cell, where a click fires `timelineActivate`. ([#726](https://github.com/freegantt/freegantt/issues/726))
- `ctx.view.refreshDecorations()` asks every decoration provider again and repaints the decorations. Call it when state that only the screen shows changes, such as the day under the mouse. Several calls before the next frame give one repaint. ([#726](https://github.com/freegantt/freegantt/issues/726))
- Harness: on _Hierarchy and timeline_, move the mouse over an empty day of the segments row. A dashed cell follows it. No cue shows on a bar, on touch, or on another row.
- `barLabels.overflowX` says what a label outside its bar does at the end of the range. `'expand'` grows the axis to hold the label. `'clip'` keeps the range exact. Set it on the Gantt or on an `EntryVariant`. New type `BarLabelOverflowX`. `TimeScale.rangeWidth` is the range's own width in px. `contentWidth` adds the room after it, and a bar never paints in that room.
- Harness: `e2e/bar-label-overflow.html` shows `'expand'`, `'clip'`, and a paint's own child past the range end.
- Harness: on _Hierarchy and timeline_, turn on "Outline where a bar was" and drag a crew day. A dashed outline stays where the bar sat, in the same Lane.
- The `start` and `end` of an `entrySpan` belong to your provider, not to the Entry. A decoration provider can return `{ kind: 'entrySpan', entryId, start, end, class?, text? }`. The Gantt paints a box between the two Instants in the band where that Entry's Bar sits. The band is its Lane, or the centred bar band in a Row with no Lanes. The box follows the Entry when it moves Row or Lane, and a grown Lane gives it the grown band. `start` and `end` belong to the provider, not to the Entry. The node has the class `fg-entry-span` and your `class`. It takes no pointer events and no focus. The new type `EntrySpan` is the resolved shape. ([#710](https://github.com/freegantt/freegantt/issues/710))
- A plugin can be the Dataset's Dependency source. Declare `dependencySource` with an object that implements `DependencySource`. Every `data()` reads it as `ctx.dependencySource`. A plugin that needs one declares `requiresDependencySource: true`, and core sets the source up just before it, in any list order.
- A plugin can say which working calendar each Entry follows. Declare `calendarSource` with an object that implements `CalendarSource`, whose `calendarOf(entry)` answers a calendar or `undefined`. Every `data()` reads it as `ctx.calendarSource`. `calendar()` declares one that answers itself for every Entry.
- `scheduling()` counts working time when the calendar states hours. A start in off time moves to the next work start, and an end moves back to the last work stop. A calendar with no hours counts as in 0.3.0.
- `scheduling()` reads the installed calendar source. `ConflictingCalendarError` (`'conflicting-calendar'`) names the clash with the deprecated calendar options.
- `DuplicateSourceError` (`'duplicate-source'`) when two plugins declare the same source key. It names the key and both plugin ids.
- `entryDependencies()` is the built-in Dependency source. Its handle has a new member, `dependencySource`. It answers `all()`, `connectorIdOf(dependency)`, `on('change')`, `changedIn(rows)` and `successorsGainedIn(rows)`. An app that uses `entryDependencies()` provides nothing.
- A custom Dependency source can leave out `changedIn` and `successorsGainedIn`. A plugin then reacts to its `change` event after the edit, in a separate undo step.
- Harness: the _Custom Dependency source_ page keeps Dependencies in the app's own array. A button adds one, the source fires its change, and `scheduling()` moves the successor.
- The new `allowDragOut` Gantt option and the `entryDragOut` event hand a bar to your own list. A bar move released outside the Gantt writes nothing, and `entryDragOut` fires with the Entry, every Entry the drag carried, the release point and the Entry's `duration`. ([#706](https://github.com/freegantt/freegantt/issues/706))
- `allowDragOut` is `false` by default and changes live. A bar held outside the Gantt parks at home and stops the row edge scroll.
- Harness: on _Planner_, drag a bar onto the Unscheduled list below the chart to take its Entry out of the schedule.
- `gantt.beginExternalDrag({ event, duration, label? })` drags an item from your own list onto the chart. Call it from the item's `pointerdown`. Core paints a Placeholder bar, snaps it, shows the Drop target and scrolls the rows at their edge. It writes nothing. `drag.dropped` settles with `{ place, start, end, lane? }`, or with `undefined` on a release elsewhere, Escape or `drag.cancel()`. You create the Entry: `entries.add({ id, ...drop.place, start: drop.start, end: drop.end })`. ([#706](https://github.com/freegantt/freegantt/issues/706))
- A drop over a group header is refused. The release that ends a drag never clears the Selection. A drop into a row that draws its children as segments makes a child of that row's Entry. Pass the `duration` from `entryDragOut` straight back to keep the span.
- New types `ExternalDragOptions`, `ExternalDrag` and `ExternalDrop`. New errors `InvalidDragEventError`, for an event that is not a `pointerdown`, and `InvalidDurationError`, for a negative, non-finite or fractional-day duration.
- Harness: on _Planner_, drag an item from the Unscheduled list onto the chart. A Placeholder bar and the Drop target show where the Entry lands, and the release adds it there.
- The new `dragLabel` Gantt option sets the app's own text in the Cursor line label during a bar drag or a resize. A function gets the grabbed Entry, its snapped start and end, and the drop place. `undefined` keeps the library date.
- Harness: the generic page shows the new length in days in the Cursor line label during a resize.
- `gantt.hitTest(clientX, clientY)` answers the pane, Row, Instant, Lane, and Bar or Connector under a client point. ([#703](https://github.com/freegantt/freegantt/issues/703))
- `timelineActivate` fires on a click on empty timeline space, with the Row, the exact Instant and the Lane. It writes nothing, so the app adds its own Entry. It follows `pointerActivation`. ([#703](https://github.com/freegantt/freegantt/issues/703))
- Harness: on _Hierarchy and timeline_, click an empty day on the segments row to add a bar there. A readout names the row, day and lane under the pointer.
- The new `moveAxis` Gantt option lets one bar drag change the row and the time.
- `'single'` (the default) keeps the 0.3.0 axis lock.
- `'both'` moves the bar to the row and the time under the pointer, as one undo step.
- If `reorder` refuses any moved Entry, the whole drag moves in time only.
- `moveAxis` changes live. The next bar drag reads the new value.
- Under `'both'`, an `entryMove` can carry `place` and `shiftsTime: true` together.
- The generic harness page has a Move axis select. `'both'` changes row and time in one bar drag.
- `hoverChange` event and `gantt.hoveredEntryId`: the Entry whose bar a mouse or pen is over. A touch never fires it.
- Harness: the dependencies page names the Entry under the pointer in its status bar.
- `--fg-cursor-line-color` and `--fg-cursor-line-label-color` theme the Cursor line apart from the Date lines. Neither has a default of its own, so `--fg-cursor-line-color` follows `--fg-date-line-color`, and `--fg-cursor-line-label-color` follows `--fg-date-line-label-color`, until you set it. ([#728](https://github.com/freegantt/freegantt/issues/728))
- New types `StepSnap`, `SnapEdge` and `SnapSpan`. A `StepSnap` counts its own steps, so `gantt.snap` can move dates by workdays or working hours. Its `stepsTo` and `shift` count and land dates. Its optional `follow` moves both dates of one Entry, and its optional `land` lands a point with no Entry. See [Write a step snap](docs/06-plugin-authoring.md).
- `beginExternalDrag` takes `snap`. The default `true` lands the drop by `gantt.snap`. `snap: false` lands it where the pointer is.
- New report code `step-snap-failed`: a `StepSnap` answered a drag with a step count that is not a whole number. That frame moves nothing, and the drag goes on.
- New `calendar()` makes a working calendar. It takes `workdays`, `holidays`, and now `hours` and `dayOverrides`. It is a working calendar value and a Dataset plugin in one object, so one calendar serves shading, the snap and many Datasets. Hours are opt-in: a calendar with no `hours` and no `dayOverrides` works whole days, as in 0.3.0. See [Working calendars](docs/13-dependencies-and-scheduling.md).
- `hours` lists the working hours of every workday. `dayOverrides` gives one date its own hours, a part day or work on a day off. `dayLength` is `'workday'` (default) or `{ hours: n }`, with `n` above 0 and at most 24. Overlapping hours throw `InvalidWorkingCalendarError`.
- `calendar().workingSpans(window, time)` answers the working time in a window. `calendar().offHours()` is a cover for `timeShading()` that shades the off time on workdays.
- `calendar().workingTimeSnap({ unit?, increment? })` is a `StepSnap` that moves dates by whole days, hours or minutes of working time. It is opt-in: set it with `gantt.snap`. A start lands where work starts, an end lands where work stops, and a drop on off time lands at the next work start.
- New types `Calendar`, `CalendarOptions`, `DayLength`, `DayOverride`, `WorkingHours`, `WorkingTimeSnapOptions` and `WorkingTimeUnit`. New constant `CALENDAR_ID`. New error `UnsupportedWorkingTimeUnitError`, for a working-time snap unit that is not day, hour or minute.
- `scheduling()` counts working time when the installed calendar states `hours` or `dayOverrides`. `dayLength` chooses what one day means for a day lag, a moved Entry and `float`: `'workday'` (default, a part day counts as its share) or `{ hours: n }` (n working hours, as Primavera P6 counts). A calendar has a read-only `dayLength` when it states hours. A calendar with no hours schedules as in 0.3.0 under either value. See [Scheduling with hours](docs/13-dependencies-and-scheduling.md).
- Harness: the scheduling page installs a `calendar()` with 08:00 to 17:00 hours and two holidays, and shades the off hours at the hour zoom. A successor now starts at 08:00 or later, never at midnight. ([#708](https://github.com/freegantt/freegantt/issues/708))
- Harness: the generic page installs an office `calendar()` with lunch breaks and a half day on 24 December. Its Snap picker gains _Working days_ and _Working hours_, and the page shades the off hours at the hour zoom. The page still starts with the 0.3.0 snap. ([#708](https://github.com/freegantt/freegantt/issues/708))
- The new `LaneRule.height` option, `'fitLabels'`, lets a Lane grow past `--fg-lane-height`. Without it, every Lane keeps the token height. New type `LaneHeight`. ([#709](https://github.com/freegantt/freegantt/issues/709))
- The new `BarLabelSpec.wrap` option, `true`, lets an `'inside'` label in a Lane break onto up to `--fg-bar-label-max-lines` lines. The last line ends in an ellipsis. It defaults to `false`, and a Variant can set it. ([#709](https://github.com/freegantt/freegantt/issues/709))
- Harness: the _Performance_ page takes `?lanes=fitLabels&barsPerRow=N` to draw crew Rows with Lanes that grow to hold wrapped labels. ([#709](https://github.com/freegantt/freegantt/issues/709))
- The new `--fg-bar-label-max-lines` token sets the most lines a wrapping label shows. It defaults to `2`.
- A Bar with a wrapping label carries `data-label-wrap`. Its label takes `line-height: 1.2`.
- Harness: on _Hierarchy & timeline_, the Dense board has a Lanes fit wrapped labels checkbox and an Inside, wrapped crew day label. The Framing crew Lanes grow to hold the wrapped worker names.

### Changed

- A label outside its bar at the end of the range now grows the axis to fit (`barLabels.overflowX: 'expand'`, the default). Before, `'outsideOrNone'` hid it, and `'outside'` and `'fitBar'` painted it inside the bar. Under `fit: 'pane'`, the density drops a little so the label ends on the pane's right edge. Set `overflowX: 'clip'` to keep the 0.3.0 layout. Above 20,000 Entries, the room comes one frame after the first paint.
- `.fg-bars` is as wide as the content and clips on the x axis. A `paint` child past the end of the content is cut there. Before, it widened the pane's scroll extent, and with `fit: 'pane'` the pane's scrollbars could turn on and off on each frame.
- `InvalidWorkingCalendarError` takes an optional second argument, `operation`, that starts its message. It defaults to `'workingCalendar()'`.
- A drag keeps the snap it had when it started, for every `gantt.snap` value. A change to `gantt.snap` during a drag applies from the next drag.
- An external drag reads `gantt.snap` once, when it starts.
- `navigationChange` fires only when its payload changes. The payload is `presetId`, `fit`, `canZoomIn`, `canZoomOut` and `visibleSpan`, compared by value. A vertical scroll or a content height change no longer fires it. A horizontal pan, a zoom and a pane resize that changes the time window still fire it. ([#721](https://github.com/freegantt/freegantt/issues/721))
- Harness: the performance page counts rendered rows on `navigationChange` and on a capture-phase `scroll` listener.
- `scheduling()` reads Dependencies from the installed Dependency source, so it no longer names `entryDependencies()` in `requires`. `[scheduling(), entryDependencies()]` still installs, in any order. With no source, the Dataset still throws `MissingPluginError`.
- A Dependency source outside the Dataset that fires `change` with no Dataset commit now refreshes the scheduling findings.
- A frame writes nothing to a Bar whose place, size, label and flags stay the same. Before, each frame wrote every painted Bar again. A Lane fit that grows Lanes during a scroll then lays out only the Bars it moves. ([#709](https://github.com/freegantt/freegantt/issues/709))

### Fixed

- A bar label wider than the pane gets its room at the range end. Before, a `fitBar` bar as wide as the pane, or a bar that ended more than one pane width before the range end, got none, so the label was cut short and the axis stayed put. ([#739](https://github.com/freegantt/freegantt/pull/739))
- An outside label with `tabular-nums`, `letter-spacing`, `text-transform` or font features is now measured in the DOM. A canvas cannot carry these styles, so it measured such a label short, and the room at the range end was too small.
- A bar label is measured in its own font. The ruler read the font before the bar layer was in the document, which gives no font, so every label was measured in the canvas default (10px sans-serif). An outside label is measured in the font of `.fg-bar[data-label='outside'] .fg-bar-label`.
- A decoration provider runs again after a commit. Before, an edit that kept the same rows in view left a `rowSpan` or a band at its old place until the next scroll. ([#710](https://github.com/freegantt/freegantt/issues/710))
- A dragged bar stays under the pointer when the timeline pans, and the drop lands at the Cursor line. A bar move and a resize count the pan as travel, and a pan with a still pointer moves the preview. On a shared x axis, a shorter Gantt stops counting at its own extent. ([#717](https://github.com/freegantt/freegantt/issues/717))
- `ctx.view.refreshConnectors()` requests no frame after `gantt.destroy()`. Before, a plugin that kept its context could schedule a render on a destroyed Gantt.

### Deprecated

**`workingCalendar()` and `WorkingCalendarOptions`.** They work as in 0.3.0 and go away in 0.4.

- Migrate: replace `workingCalendar({ workdays, holidays })` with `calendar({ workdays, holidays })`. The options and the answers are the same.
- Pass the result to `scheduling({ calendar })` and `timeShading()` as before, or install it on the Dataset.

**`scheduling({ calendar, calendars, calendarField })`.** They work as in 0.3.0 and go away in 0.4.

- Migrate: install `calendar()` on the Dataset. `scheduling()` reads it.
- For a calendar per Entry, install a plugin that declares `calendarSource`, and answer in `calendarOf(entry)`.
- Pass any of these options while a calendar source is installed, and the Dataset throws `PluginSetupError`, with `ConflictingCalendarError` as its cause.

### Upgrading from 0.3.0

#### Medium impact

**`navigationChange` no longer fires on a vertical scroll.**

- Who it reaches: code that used the event as a vertical scroll signal, or as a signal for a content height change.
- Fix for a vertical scroll: listen for the DOM `scroll` event in the capture phase on your own mount element: `container.addEventListener('scroll', handler, { capture: true })`.
- That listener covers a vertical scroll only. The library no longer signals a content height change through this event.

**A bar label at the end of the range now grows the axis.**

- What changed: `barLabels.overflowX` defaults to `'expand'`. A label that would pass the range end gets room after it. Under `fit: 'pane'`, the density drops a little so the label ends on the pane's right edge.
- Who it reaches: apps with an outside label, or a `'fitBar'` label on a narrow bar, near the range end. Screenshot tests and tests that read `contentWidth` or bar x positions see the change.
- Fix: none is needed. To keep the 0.3.0 layout, set `barLabels: { overflowX: 'clip' }` on the Gantt or on one `EntryVariant`.

#### Low impact

**`PluginContextParts.view` has a new member: `refreshDecorations`.**

- Who it reaches: tests that build a plugin context by hand.
- Fix: add the new member to the test double.

**`.fg-bars` clips on the x axis.**

- Who it reaches: a `paint` child that reaches past the end of the content. It is now cut there and no longer widens the scroll extent.
- Fix: keep painted content inside the content width.

**`DecorationInput` and `ResolvedDecoration` have a new member: `entrySpan`.**

- Who it reaches: code that switches on `kind` and checks that every member has a case.
- Fix: add a case for `entrySpan`, or let the default branch take it.

**`scheduling().requires` is now absent.**

- Who it reaches: code that reads `scheduling().requires`. The plugin sets `requiresDependencySource: true` instead.
- Fix: read `requiresDependencySource`.

**`EntryDependencies` has a new member: `dependencySource`.**

- Who it reaches: code that builds an object typed as `EntryDependencies` by hand, such as a test double.
- Fix: add the member, or build the double from `entryDependencies()`.

**`DatasetPluginContext` has a new optional member: `dependencySource`.**

- Who it reaches: code with a mapped type such as `Required<DatasetPluginContext>`, or a type that lists every key of it.
- Fix: handle the new key, or ignore it.

**`DatasetPluginContext` has a second new optional member: `calendarSource`.**

- Who it reaches: code with a mapped type such as `Required<DatasetPluginContext>`, or a type that lists every key of it.
- Fix: handle the new key, or ignore it.

**`Calendar` has a new member: `calendarSource`.**

- Who it reaches: code that builds an object typed as `Calendar` by hand, such as a test double.
- Fix: add the member, or build the double from `calendar()`.

**`BuiltInThrownCode` has a new member: `'conflicting-calendar'`.**

- Who it reaches: code that switches on `error.code` and checks that every member has a case.
- Fix: add a case for the new code, or let the default branch take it.

**`BuiltInThrownCode` has a new member: `'duplicate-source'`.**

- Who it reaches: code that switches on `error.code` and checks that every member has a case.
- Fix: add a case for the new code, or let the default branch take it.

**A horizontal pan during a bar move now moves the bar with the content.**

- Who it reaches: a test that pans the timeline in the middle of a bar move and expects the old drift. The old result was a bug.
- Fix: expect the bar to stay under the pointer, and the drop to land at the Cursor line.

**`WorkingCalendar` has a new optional member: `workingSpans`.**

- Who it reaches: code that uses a mapped type, or `keyof WorkingCalendar`, that lists every member.
- Fix: add the key, or ignore it. A hand-written calendar needs no change.

**`WorkingCalendar` has a second new optional member: `dayLength`.**

- Who it reaches: code that uses a mapped type, or `keyof WorkingCalendar`, that lists every member.
- Fix: add the key, or ignore it. A hand-written calendar needs no change.

**`DataPluginOf` has a new optional member: `calendarSource`.**

- Who it reaches: code that uses a mapped type, or `keyof DataPluginOf`, that lists every member.
- Fix: add the key, or ignore it. A plugin that does not declare one needs no change.

**`SnapSetting` and `SnapUnit` have a new member: `StepSnap`.**

- Who it reaches: code that reads `gantt.snap`, rules out strings and functions, then reads `.unit` or `.increment`.
- Fix: test `'stepsTo' in setting` before you read `.unit`.
- `snapInstant` takes the members of `SnapUnit` that name a boundary, so it no longer takes a `StepSnap`.

**`BuiltInThrownCode` has a new member: `'unsupported-working-time-unit'`.**

- Who it reaches: code that switches on `error.code` and checks that every member has a case.
- Fix: add a case, or let the default branch take it.

**`GanttEventMap` has a new key: `entryDragOut`.**

- Who it reaches: code that builds a `GanttEventMap` object by hand, or a type that lists every key of it.
- Fix: add the new key, or ignore it.

**`BuiltInThrownCode` has two new members: `'invalid-drag-event'` and `'invalid-duration'`.**

- Who it reaches: code that switches on `error.code` and checks that every member has a case.
- Fix: add a case for each new code, or let the default branch take them.

**`GanttEventMap` has a new key, `timelineActivate`.**

- Who it reaches: code that builds a `GanttEventMap` object by hand, or a type that lists every key of it.
- Fix: add the new key.

**`GanttEventMap` has a new key: `hoverChange`.**

- Who it reaches: code with an exhaustive `switch` or a mapped type over the keys of `GanttEventMap`.
- Fix: handle the new key, or ignore it.

## [0.3.0] - 2026-11-24

This release is about **dense boards**: timelines where a row holds several bars side by side, where rows have different heights, and where each header cell carries its own meaning.

- **Rows:** Rows can hold Lanes and size themselves. `lanes` stacks bars inside one Row, and `rowHeight` sets a height per Row.
- **Header:** `headerTickRenderer` draws and flags each tick, and `alignTo` lines a coarse band up with a finer one.
- **Body:** the timeline body can draw week lines only, and it can tint today.
- **Bars:** bars can opt out of library styling and paint themselves.
- **Plugins:** `ctx.view.presentRowDetail` opens content under a row, as wide as both panes. The rows below move down by the height of that content. `fullWidthRowLayer`, `rowBox` and `onRowLayout` let a plugin place its own content against the layout.

Every new option defaults to the 0.2.0 look. An app that sets none of them renders as before. See [Styling and theming](docs/10-styling-and-theming.md) for the new tokens, and [Plugin authoring](docs/06-plugin-authoring.md) for the row layer.

### Upgrading from 0.2.0

Each item has an impact rating, the apps it reaches, and the fix.

#### Medium impact

**A cell drawn by a `gridCellRenderer` now has an accessible name.**

- What changed: the cell's `gridcell` gets an `aria-label` that holds the library's text for the cell. A renderer whose root element sets its own `aria-label` keeps that name, and the cell gets none.
- Who it reaches: apps that use `gridCellRenderer` and test accessible names (for example `getByRole('gridcell', { name })`) or snapshot the accessibility tree.
- Fix: update the expected names. To keep a custom name, set `aria-label` on the renderer's root element.

#### Low impact

**`PluginContextParts.view` has four new members: `fullWidthRowLayer`, `rowBox`, `onRowLayout` and `presentRowDetail`.**

- Who it reaches: tests that build a plugin context by hand.
- Fix: add the new members to the test double.

**Three unions have new values.**

- `InvalidPresetError.rule` gains `'header-height'` and `'header-align'`.
- `BarLabelPolicy` gains `'outsideOrNone'`.
- `BuiltInReportCode` gains `'row-layout-listener-failed'`.
- Who it reaches: code with an exhaustive `switch` over one of them.
- Fix: add the new cases.

**`ResolvedVariant` has a new member, `unstyled: boolean`.**

- Who it reaches: code that builds a `ResolvedVariant` object by hand.
- Fix: set `unstyled: false`.

**`ScaleModel.ticks` takes `TickStep & { alignTo? }`.**

- Who it reaches: apps that implement their own `ScaleModel`.
- Fix: accept the wider argument. You can ignore `alignTo`.

**New DOM attributes on rows and header ticks.**

- What changed: a row and its timeline band now carry `data-kind`, `data-depth` and, when the row has children, `data-parent`. A header tick can carry `data-flag`, and the library adds `today`.
- Who it reaches: DOM snapshot tests, and app CSS whose attribute selectors are broad enough to match these.
- Fix: update the snapshots. Nothing changes the default look.

**The bundle is about 6.4 KB larger.**

- What changed: the features above. The core entry grew by 6373 B, as the bundle check measures it.
- Who it reaches: apps with a strict bundle-size budget.

#### Not breaking (listed because they look like they might be)

- **Column header padding.** The header has its own tokens, `--fg-col-header-padding-inline` and `--fg-col-header-padding-block`. When they are not set, the header still follows `--fg-cell-padding-*`, as in 0.2.0.
- **`todayLine`.** It keeps its 0.2.0 type. The new `todayLineAt` option chooses where the line sits.
- **`HeaderFormat`.** It now receives a `HeaderFormatContext`, which extends `FormatContext`. A function typed against `FormatContext` still compiles.
- **Group rows.** A parent or header row keeps its stripe and its hover, selection and drop colours. `--fg-group-row-bg` replaces only the stripe.
- **Twisty.** With no twisty token set, the arrow renders exactly as in 0.2.0.

### Added

#### Rows and lanes

- The new `lanes` Gantt option gives Rows Lanes: `{ laneCount(row), laneOf(entry) }`. `laneCount` gets the Row's `entry`, `kind` and `depth`, so a header Row can hold Lanes.
  - A Row with Lanes grows to hold them. A bar sits in the Lane that `lanes.laneOf(entry)` names, and `FrameBar.lane`, `y` and `height` say where.
  - A Row with no Lanes centres its bar as before.
  - The Lane size comes from `--fg-lane-height`, `--fg-lane-gap` and `--fg-lane-padding`.
  - Rows draw empty `.fg-lane` guides, styled by `--fg-lane-bg`, `--fg-lane-border` and `--fg-lane-radius`.
  - Frame rows carry `lanes`.
  - It changes live.
- The new `rowHeight` Gantt option sets a Row's height: a number for every Row, or a function that answers per Row from its Entry, kind, depth, `laneCount`, `laneHeight` and `defaultHeight`.
  - `--fg-row-height` stays the default.
  - A bar centres in its own Row, and a connector leaves from the middle of its bar. In a Row with Lanes, that is the middle of its Lane.
  - It changes live.
- A row now carries `data-kind` (`entry` or `header`) and `data-depth`, plus `data-parent` when it holds children. The timeline row band carries the same three attributes.
  - Two new tokens style a group row: `--fg-group-row-bg` and `--fg-group-row-border`.

#### Header

- The new `headerTickRenderer` Gantt option draws each header tick and flags it.
  - The function gets `band`, `tick`, `time`, `locale` and `rangeStart`, and returns `content` and `flags`, or nothing.
  - Each flag becomes a `data-flag` token on the tick. An empty flag, a flag with whitespace and a repeated flag are dropped. The library adds a `today` flag to the finest band's tick that holds today.
  - A throw reports on the `error` event with code `renderer-failed`, and that tick keeps its library label.
  - It changes live.
- `ViewPresetHeader.alignTo` makes a header band's cells start and end on the boundaries of a finer unit. A month band with `alignTo: 'week'` owns the weeks whose first day falls in that month.
  - A coarser or equal `alignTo` throws `InvalidPresetError` (rule `'header-align'`).
- A header band takes `heightPx` in its preset, and it wins over `--fg-band-height`.
  - A height of zero or less throws `InvalidPresetError` (rule `'header-height'`).
- A header `format` function now gets `rangeStart` in its context (`HeaderFormatContext`).
- New tokens style the header:
  - **Tick text:** `--fg-band-font-size`, `--fg-band-font-weight`, `--fg-tick-font-size` and `--fg-tick-font-weight`.
  - **Tick state:** `--fg-tick-edge-color`, `--fg-tick-off-bg`, `--fg-tick-today-bg` and `--fg-tick-today-color`.
- The column header can be styled apart from the row cells:
  - **Padding:** `--fg-col-header-padding-inline` and `--fg-col-header-padding-block`.
  - **Text:** `--fg-col-header-transform`, `--fg-col-header-tracking`, `--fg-col-header-font-size` and `--fg-col-header-font-weight`.
  - **Alignment:** `--fg-col-header-align` sets the label to `center` (the default) or to the bottom edge with `flex-end`.

#### Timeline body and today

- The new `tickLines` Gantt option sets which body lines the timeline draws:
  - `'tick'`, the default: one line per tick.
  - `'none'`: no lines.
  - `{ unit: 'week' }`: one line at each week start.

  It changes live.

- The new `todayHighlight` Gantt option tints the finest header tick that holds today.
  - The default is `false`, and it changes live.
  - `true` paints under the bars. `{ layer: 'overBars' }` paints over the bars, for opaque bars.
  - The getter returns the normal form: `false` or `{ layer }`. Its types are `TodayHighlight`, `TodayHighlightSpec` and `ResolvedTodayHighlight`.
  - The `--fg-today-highlight-bg`, `--fg-today-highlight-border` and `--fg-today-highlight-min-width` tokens style it.
  - The tint paints last in its layer, so an off-day band never covers it.
- The new `--fg-today-line-color` token sets the today line colour. Unset, the line follows `--fg-date-line-color`.
- The new `todayLineAt` Gantt option sets where the clock-driven today line sits: `'now'` (the default) or `'dayCenter'`.
  - `'dayCenter'` puts the line in the middle of the current day.
  - A pinned `todayLine` Instant ignores it.
  - It changes live.
- Three new tokens style the Today line: `--fg-today-line-width`, `--fg-today-line-opacity` and `--fg-today-line-animation`.
  - Each default keeps the 0.2.0 look.
  - The `fg-today-glow` keyframes run only for a reader who accepts motion.

#### Bars and labels

- A Variant takes `unstyled: true`. The library then draws no fill, border, radius or padding on that bar, and the bar carries `data-unstyled`, so a renderer can paint the whole bar.
- There's a new `BarLabelPolicy` value, `'outsideOrNone'`.
  - The label paints beside the bar when it fits before the next bar in the same Lane, and paints nowhere otherwise.
  - The other policies are unchanged.

#### Plugin API

- `ctx.view.fullWidthRowLayer` is a mount layer as wide as the grid pane and the timeline pane together.
  - It follows the rows' vertical scroll and stays still on a horizontal pan.
  - It hides content that has scrolled up under the header.
  - A key pressed inside its content never reaches the Gantt.
  - A wheel over its content scrolls the rows and pans the timeline, unless the content scrolls itself and isn't at its edge.
- `ctx.view.rowBox(id)` returns `{ top, height }` from the layout, for an entry's row or a row id.
  - It returns `undefined` for a hidden or unknown row.
  - The `RowBox` type is exported, so a consumer can name the result.
- `ctx.view.onRowLayout(callback)` calls a plugin after a frame moved a row's top or height: a row height change, a collapse, a filter or a data change.
  - A scroll alone never calls it.
  - A listener that throws reports on the `error` event with code `row-layout-listener-failed`. The other listeners still run. The plugin's disposables stop the listener on uninstall.

- `ctx.view.presentRowDetail(rowId, content)` presents content under one Row, as wide as both panes, and pushes the rows below it down.
  - The Gantt measures the content, so the height follows what it holds. A fixed height is your own CSS.
  - A Row holds one detail. A second call for the same Row replaces the first.
  - The returned `Disposer` removes the detail once, and the rows close up. Focus inside the detail moves to the Row. The plugin's disposables remove it on uninstall.
  - A detail of a Row that is collapsed, filtered or unknown stays mounted, hidden and spaceless.
  - It is not a Row and not an Entry: it has no ARIA row, no selection and no key path. Give the content its own role and label.
  - It replaces the bar-less spacer Entry recipe.
- The new `--fg-timeline-pane-left` and `--fg-timeline-pane-width` tokens say where the Timeline pane sits.
  - The Gantt writes them in px on the full-width row layer, so every child and every Row detail inherits them. A consumer reads them and never sets them.
  - `left` counts from the left edge of the full-width row layer. `width` is the visible width of the Timeline pane, without the vertical scrollbar.
  - They follow a splitter drag, a window resize and a scrollbar that appears. They replace a `getBoundingClientRect()` read on `.fg-header`.
- A frame that only changes a Row detail height now calls an `onRowLayout` listener too.
- A Page Down or Page Up in the grid moves by the rows in the visible window, counted by pixels, so a tall Row detail shortens the page.

#### Twisty

- Five new tokens style the row twisty: `--fg-twisty-glyph-collapsed`, `--fg-twisty-glyph-expanded`, `--fg-twisty-rotation-expanded`, `--fg-twisty-transition` and `--fg-twisty-gap`.
- Four more tokens draw the twisty as a mask image: `--fg-twisty-icon`, `--fg-twisty-icon-color`, `--fg-twisty-icon-size` and `--fg-twisty-icon-align`.
- The defaults keep the 0.2.0 look.

#### Accessibility

- A cell drawn by a `gridCellRenderer` now gets an `aria-label` on its `gridcell`, holding the library's text for the cell.
  - A renderer whose root element sets its own `aria-label` keeps that name, and the cell gets none.

#### Harness

- The new "Inline details" page opens a details panel under a task and pushes the rows below it down. It's built on `presentRowDetail`. A line in the panel lines up with the timeline columns through the new Timeline pane tokens.
- The harness "Hierarchy & timeline" page has a "Dense board" panel and a "Today" panel.
  - The Dense board panel switches `lanes`, a `rowHeight` function, `headerTickRenderer`, a header preset with `heightPx` and `alignTo`, `tickLines`, a Variant with `unstyled: true`, and the `outsideOrNone` bar label policy.
  - The Today panel is a second Gantt around the real today. It switches `todayHighlight` between the two layers, and `todayLineAt` between `'now'` and `'dayCenter'`.

### Changed

- A column header reads `--fg-col-header-padding-inline` and `--fg-col-header-padding-block` first, then falls back to `--fg-cell-padding-inline` and `--fg-cell-padding-block`. An app that set the cell tokens keeps aligned headers. `--fg-col-header-padding-block` takes a shorthand, such as `0 10px`.
- `HeaderFormat` takes a `HeaderFormatContext`, which extends `FormatContext` with `rangeStart`. A function typed against `FormatContext` still compiles.
- Every default keeps the 0.2.0 look. The type changes below can still break TypeScript code.
- `InvalidPresetError.rule` gains `'header-height'` and `'header-align'`. A `switch` over `rule` that must be exhaustive needs two more cases.
- `PluginContextParts.view` gains `fullWidthRowLayer`, `rowBox`, `presentRowDetail` and `onRowLayout`. A test double that builds `view` by hand needs the four members.
- `ResolvedVariant` gains `unstyled: boolean`. Code that builds a `ResolvedVariant` by hand must set it.
- `ScaleModel.ticks` takes `TickStep & { alignTo? }`. A custom `ScaleModel` must accept the wider argument.

### Fixed

- A scroll in the same frame that resizes the Gantt keeps its position. Before, the Gantt clamped the scroll to the old pane size and the pane jumped back.

## [0.2.0] - 2026-11-02

Dependencies and scheduling. `entryDependencies()` stores links between Entries and draws them as connectors. A user connects two bars by drag, and selects, labels and deletes a line. `scheduling()` keeps the links true: a move pushes the successors, in working days when you pass a working calendar. It also reads constraints and manually scheduled Entries, and it writes float, critical and a driving path. Both plugins use generic seams that any plugin can use. The seams are connector providers, the connect gesture, plugin store writes with an edit, and an extender that sees store-only changes. Read the new guide [Dependencies and scheduling](docs/13-dependencies-and-scheduling.md).

### Added

- New read-only `EditRequest.isPreview` field. It is `true` on a drag-preview frame and `false` on a commit. An extender may skip work on a preview that only changes a derived field, such as float.
- A bar label outside its bar draws above the connector lines, with a halo in the pane color, so a line behind it never cuts the text. The new `--fg-bar-label-halo-color` token sets the halo color, and `transparent` turns it off.
- The harness "Dependencies" page shows connector arrowheads and has an Arrowheads box that switches `connectorArrow`.
- The new `connectorArrow: 'end' | 'none'` Gantt option changes live. The default `'end'` draws a filled arrowhead at the arrival end of every connector, pointing into the target bar's edge. `'none'` draws none. The arrowhead stays inside the 12 px stub, so no route changes. Two tokens style it: `--fg-connector-arrow-size` (default `8px`) and `--fg-connector-arrow-color` (default the line colour, so a selected connector gets the selected colour). New type `ConnectorArrow` and Part `.fg-connector-arrow`.
- The new `fitDatasetPaddingPx` Gantt option (also on `TimeScaleModel`) sets the empty axis before the first bar and after the last bar under `range: 'fitDataset'`. It changes live. The default is `24` px, room for a connector stub and its arrowhead, so a hook into the first bar stays in view. `0` removes the margin. A pinned `range` has none. A `'fitDataset'` axis now starts 24 px before the first date and ends 24 px after the last.
- Connector lines now pass behind the bars they cross. The selected line and the label text still draw above the bars. A click on a line between bars still selects it.
- Connecting two bars is easier. A drop anywhere on a bar joins its nearer edge: the left half is `start`, the right half is `end`. A drop on a port still joins that port's edge. While you drag, the bar under the pointer gets an outline, its snap edge shows an active port, and every connectable bar shows its ports. The port hit area is 20 px wide (32 px on a coarse pointer) and as tall as the bar, and the dot is 10 px. The resize handle keeps the middle of the edge. The new `.fg-connect-target` outline class marks the target bar, and `ConnectDraft` gains `targetBarId` and `connectableBarIds`.
- The harness "Dependencies" page installs `scheduling()`. A connect drag onto a bar that starts too early moves that bar, and one undo puts the bar back and removes the line.
- `scheduling()` moves a successor in the same step as a new Dependency. `entryDependencies().add()` and the connect drag push a successor that starts too early, and its followers, with `pushOnly` rules. A manually scheduled Entry stays, and constraints apply. One undo removes the link and the move, and the float follows in the same step. A removed Dependency moves nothing. `replaceAll()` pushes too, in a sync change set with no undo step.
- `EditRequest` gains `changedStoreRows`: the plugin store rows the transaction changes, each with its `from` and `to` row. A transaction that writes only a plugin store already reached the edit extension hook. Now the extender can see which rows changed, read the store as the commit leaves it, and answer with Entry edits in the same ChangeSet, so one undo reverts both. A drag preview and a transaction with no store write give an empty list.
- `ctx.view.refreshConnectors()` asks every connector provider again and redraws the connectors. A plugin calls it when screen-only state changes, such as a selected connector. Several calls before the next frame give one redraw. It writes nothing to the Dataset, makes no undo step and fires no change event.
- The harness "Dependencies" page has a backward finish-to-start link, `dep-back`, that shows the route along the gap above its target row.
- The new `connectorRouting: { avoidBars, maxAvoidRows }` Gantt option changes live. A vertical connector segment now slides sideways to miss bars in the rows it crosses, up to 48 px from its default place. `avoidBars` defaults to `true`. A vertical across more than `maxAvoidRows` rows (default `200`) keeps its default place. New type `ConnectorRouting`.
- Connector routes read better. A backward finish-to-start runs along the near gap of the target row, not the source row. Start-to-start and finish-to-finish draw one vertical outside both bars, with two bends. A same-row backward connector loops along the bottom gap of its row. The stub is 12 px, not 8.
- The harness "Scheduling" page has a constraint form. It sets "start no earlier than", "finish no later than" or "must start on" on a chosen task, and it clears the constraint. A list names the task that breaks a ceiling, or keeps a must-start-on date and breaks a Dependency.
- `scheduling().setConstraint(entry, constraint)` sets a `startNoEarlierThan`, `finishNoLaterThan` or `mustStartOn` constraint on one Entry. It moves the Entry and its successors to meet the constraint, in one undo step, and `diagnostics()` names a constraint the Entry breaks. A user drag keeps a `mustStartOn` or `finishNoLaterThan` constraint and replaces only a `startNoEarlierThan` floor. `EntryConstraint` now holds all three kinds.
- `schedule()` reads two more constraint kinds. `{ kind: 'finishNoLaterThan', date }` is a ceiling: the engine never moves an Entry to meet it. When a dependency pushes the finish past it, the dependency wins and the new `constraint-violated` diagnostic names the constraint and the Entry. `{ kind: 'mustStartOn', date }` is a hard date. It wins over a dependency, and a dependency it breaks gives a `blocked-move` diagnostic with the new reason `'mustStartOn'`. The order is: manually scheduled, `mustStartOn`, dependency, `startNoEarlierThan`. `defaultPolicy.precedence` and `ScheduleRuleKind` gain `'mustStartOn'`. New types `ScheduleConstraintKind` and `ConstraintViolationDiagnostic`.
- `scheduling()` declares two Fields, `float` (days) and `critical` (boolean), and writes them with every edit that moves a date, in the same change set, so one undo restores them. A Dataset as built, a replaced or added Dependency, and an undo refresh them in one sync change set with no undo step. `float` is the days a leaf Entry can start later without moving the project finish. It counts workdays when `scheduling({ calendar })` has a calendar. `critical` is true when `float` is zero or less. A summary Entry, an Entry with a missing date and a loop member have neither. Core paints nothing: style critical bars with a variant rule, `{ name: 'critical', when: { critical: true } }`. Both Fields take `editable: 'api'`, so a grid column can show them. Constraints do not change float.
- `scheduling().drivingPath(entryId)` returns the Entry ids, in order, of the chain of predecessors that holds an Entry in place. The Entry comes last. A loop member gives `[]`.
- `calculateFloat({ entries, dependencies, calendar? })` and `findDrivingPath(request, entryId)` are new pure exports. They need no plugin. New types `FloatRequest`, `FloatResult` and `EntryFloat`.
- The harness has a "Critical path" page. A variant rule paints the critical bars, and a "Show driving path" button prints the chain behind the selected task.
- `schedule({ calendar })` counts workdays. `calendar` is `{ time, calendar?, ofEntry? }`: the Dataset's `ZonedTime`, a `WorkingCalendar` for every Entry, and a map from Entry id to its own `WorkingCalendar`. A day lag skips the days off, a negative lag too. A moved Entry keeps its length in workdays. A lag counts in the calendar of its successor, the default of Primavera P6. A week, month or year lag gives `unsupported-lag-unit` when a calendar applies. With no calendar, a day is 24 hours as before. New type `ScheduleCalendar`.
- `scheduling({ calendar, calendars, calendarField })` counts lags and moves in workdays. Pass the same `WorkingCalendar` that `timeShading()` shades from, and the shading and the schedule agree. `calendars` is a record of named calendars. `calendarField` is the key of a Field whose value names one. An Entry with no value, or an unknown name, uses `calendar`, then 24-hour days. All three are optional.
- The harness "Dependencies" page selects a connector by click or Tab, moves the selection with the arrow keys, and removes it with Delete. One undo restores it. A readout names the Dependency that a key removed. axe checks the page.
- `ConnectorInput` gains `showLabel?: boolean`. With `showLabel: true` and a `label`, core draws the label as SVG text, class `fg-connector-text`, at the middle of the line. The text is `aria-hidden`, because the line keeps the label as its accessible name. No `showLabel`, no text node. `entryDependencies({ showLabels: true })` turns it on for every Dependency connector. Default `false`.
- `entryDependencies()` owns connector selection. A click or focus on a connector selects its Dependency and sets the `selected` flag. A click or focus elsewhere clears it. The Entry Selection does not change. A connector is focusable: arrows move focus to the next or previous connector, and `Delete` removes the focused Dependency, with one undo step. On any other target the keys keep their core meaning. `entryDependencies().on('beforeDependencyRemove', handler)` may veto: return `false`, or a Promise of `false`. `on('dependencyRemove', handler)` fires after the remove. Both fire for the keyboard remove only, not for `remove(id)`. `on` returns the call that removes the handler. New types `DependencyEvents`, `DependencyRemoval`, `BeforeDependencyRemoveHandler` and `DependencyRemoveHandler`.
- `entryDependencies({ labelField })` names each Entry in the connector label "<from> → <to>" from that Field. Default `name`. The label is always the connector's accessible name.
- `ctx.view.dom.connectorFor(id)` returns the mounted connector line for a provider id, or `undefined` when the frame draws none. A plugin moves focus to it, like `barFor` for a bar.
- A connector line takes the pointer on its stroke only, and a connector with a `label` takes focus. One labelled connector is the tab stop: the one with the `selected` flag, else the first in frame order. The others have `tabindex="-1"`. `CONNECTOR_FLAG_KEYS` gains `'selected'`. It sets `data-flag="selected"` and `aria-current="true"`, and `.fg-connector[data-flag~="selected"]` is the style hook.
- A `ctx.interaction.registerKeyHandler` handler may return `false` to decline a key. The keymap then offers the key to the next older binding, and core keeps its own meaning. Before, any matching handler took the key and called `preventDefault`. New type `KeyHandler`. A plugin that binds `Delete` or an arrow must decline every target it does not own.
- `ctx.view.dom.targetUnder` and `ctx.view.onDomEvent` now resolve a drawn connector line. `TargetKind` gains `'connector'`, and `DomTarget` gains `connectorId`, the id the provider gave. A connector stands for no Entry, so `entryIds` is empty.
- A decoration provider can return `{ kind: 'rowSpan', rowId, start, end, class? }`. The Gantt paints a box inside that row between the two Instants, on `underBars` or `overBars`. The node has the class `fg-row-span` and the consumer's `class`, and it takes no pointer events and no focus. A row outside the window paints nothing. The new type `RowSpan` is the resolved shape. The optional `text` is a plain string the Gantt paints at the span's end, inside the same node.
- The harness has a "Planned vs actual" page. A plugin reads two consumer Fields and draws a row span of the planned dates under each actual bar. It writes the slip as the span's `text`, for example "+4d", on each late Entry.
- New `workingCalendar({ workdays, holidays })` returns an immutable `WorkingCalendar`. It answers `isWorkday(day, time)`, `addWorkdays(instant, count, time)` and `workdaysBetween(a, b, time)` in the Dataset zone, and `calendar.offTime()` returns a cover that `timeShading([{ covers: calendar.offTime() }])` shades. The library ships no holiday list. New types `WorkingCalendarOptions`, `OffTimeCover` and `Workday`, and `InvalidWorkingCalendarError` for a bad weekday or holiday. The generic harness page shades its weekends and two holidays from one calendar.
- `ctx.view.registerConnector(provider)` draws a line between two bars. The provider returns `ConnectorInput` values: an `id`, a `from` and a `to` end (`{ entryId, edge: 'start' | 'end' }`), and optional `flags`, `class` and `label`. Core finds both bars for any Entry, routes an orthogonal path and clips it to the window, so a line stays drawn while one end is off screen. An end inside a collapsed group attaches to its nearest visible ancestor. `GeometryFrame.connectors` holds the lines, and the timeline pane draws them as SVG paths with `data-connector-id`, `data-flag` and an accessible name from `label`. `CONNECTOR_FLAG_KEYS` and the types `ConnectorInput`, `ConnectorEnd`, `ConnectorEdge`, `ConnectorFlags` and `ConnectorProvider` are public. The harness has a new "Related to" page.
- `schedule()` and `defaultPolicy` are new exports. `schedule({ entries, dependencies, proposed, manuallyScheduled })` is a pure function. It moves each successor to the earliest date that meets each `FS`, `SS`, `FF` and `SF` dependency, with a positive or negative lag in fixed-length units, and answers `{ patch, diagnostics }`. A cycle names its exact member Entries. A manually scheduled Entry never moves, and the engine reports the move it skipped. It never writes a date you proposed. New types `ScheduleRequest`, `ScheduleResult`, `ScheduleChange`, `ScheduleDiagnostic`, `ScheduleDependency` and `SchedulingPolicy`. It needs no plugin.
- `schedule()` follows its predecessors in both directions by default: a successor moves earlier too. Pass `successorMoves: 'pushOnly'` to move successors later only. Pass `constraints`, a map from Entry id to `{ kind: 'startNoEarlierThan', date }`, to stop a start from moving before a date. A dependency still moves the Entry later than that date. A manually scheduled Entry keeps its dates, and the `blocked-move` diagnostic names the broken dependency. New types `ScheduleConstraint` and `SuccessorMoves`.
- `ctx.edits.writeRowsWithEdit(writer)` lets a data plugin change rows of its own store with each edit and removal. The writer receives the `EditRequest` and answers `StoreRowWrite` values, `{ id, row }`, where `row: undefined` removes the row. The edit and the row writes land in one change set, and one undo restores both. A throw in the writer aborts the transaction. A store write inside the writer still throws `MutationDuringExtensionHookError`. New types `EditRowWriter` and `StoreRowWrite`.
- `overridingProposed(fields, edit)` lets a plugin's edit result replace a Field the user proposed on the same Entry. The marked value wins in the same change set, and one undo restores the previous value. An unmarked write to a proposed Field still throws in dev mode.
- `PluginStore.syncAll(rows)` makes a plugin's store hold exactly the rows in a `Map`. It writes, adds and removes rows in one change set with origin `'sync'`, as `entries.syncAll` does: no undo step, and Redo stays. An id with no Entry throws `EntryNotFoundError` and writes nothing.
- New `entryDependencies()` plugin stores Dependencies between Entries: `{ id, fromId, toId, type: 'FS' | 'SS' | 'FF' | 'SF', lag }`, with the lag in days and a negative lag allowed. Install it with `new Dataset({ plugins: [dependencies] })`. Then call `dependencies.replaceAll(list)`, `add(dependency)`, `remove(id)`, `all()` and `predecessorsOf(entry)`. `add` and `remove` are undoable. `replaceAll` records no undo step and throws, with no write, for an unknown Entry id. A lag in another unit throws `UnsupportedLagUnitError`, and a repeated id throws `DuplicateDependencyIdError`. Removing an Entry removes every Dependency that names it, in the same change set. The Gantt draws one connector for each Dependency, named "<from name> → <to name>" for a screen reader. It needs no scheduling plugin. New exports: `entryDependencies`, `ENTRY_DEPENDENCIES_ID`, the types `Dependency`, `DependencyInput`, `DependencyLag`, `DependencyType` and `EntryDependencies`, and `DependencyStoreNotInstalledError`.
- The harness has a "Dependencies" page. It installs `entryDependencies()` on a fixture with all four types and one negative lag. A "Replace dependencies" button swaps the whole set, and scroll, zoom and collapsed groups stay as they are.
- A connect drag now adds a Dependency. `entryDependencies()` registers the connect handler, so a bar shows a port at each edge. The pair of edges sets the type: end→start `FS`, start→start `SS`, end→end `FF`, start→end `SF`. The lag is 0 days, and one undo step removes the Dependency. A drop on the same Entry, or a repeat of a stored Dependency with the same ends and type, adds nothing. Pass `entryDependencies({ connectByDrag: false })` for an app that only shows Dependencies: no port draws. New type `EntryDependenciesOptions`. The "Dependencies" harness page drags each type.
- `ctx.view.onConnect(handler)` switches on the connect gesture. While a plugin registers a handler, the hovered bar shows a connector port beside each edge. The user drags from a port and drops on a port of another bar, and a preview line follows the pointer. The Gantt fires `beforeConnect`, then calls each handler, then fires `connect`. All three carry `{ from, to }`, two `{ entryId, edge }` ends. The payload never names a dependency type, so the plugin maps the pair to its own record. `beforeConnect` may veto, and its handler may return a Promise: the line stays drawn, dimmed, until the Promise settles, and Escape ends the wait. A drop on the same Entry's own edge, or on no port, does nothing. With no handler, no port draws and no event fires. The new capability `connect` gates the port and the drag together: `capabilities: { connect: (entry) => … }`, and an Entry that cannot connect shows no port. A locked Entry keeps `connect` open unless `capabilities.connect` says no. New types `ConnectEnds` and `ConnectHandler`, and the new report code `connect-handler-failed`. There is no keyboard connect: add a connector from your own form through the host API of your plugin. The "Related to" harness page drags a new connector, shows an async hold and shows a locked Entry with no port.
- New `scheduling()` plugin keeps Dependencies true. Install it after `entryDependencies()`. Moving an Entry moves its successors in the same change set, so one undo restores every Entry. A successor follows its predecessor earlier too. Pass `successorMoves: 'pushOnly'` to move successors later only.
- `scheduling()` declares a boolean Field `manuallyScheduled`. Bind a grid column to it for a toggle. The plugin never moves an Entry with the flag on, and a broken Dependency gives a diagnostic.
- A date a user sets on a scheduled Entry becomes its "start no earlier than" constraint. `scheduling().constraintOf(id)` reads it and `clearConstraint(id)` removes it. The Dependency still wins: the Entry lands where the Dependency allows, and the date stays as the floor. Pass `editedDate: 'userDateWins'` to keep the user's date instead. Then a `blocked-move` diagnostic marks the broken link.
- `scheduling().on('scheduleDiagnostics', handler)` reports cycles, blocked moves and unreadable Dependencies after each commit. `scheduling().diagnostics()` reads the latest. The connectors of a cycle carry the `cycle` flag.
- New error `SchedulingNotInstalledError` (`code: 'scheduling-not-installed'`) for a `scheduling()` call before a Dataset installs it.
- The harness has a "Scheduling" page. It installs `scheduling()` on a chain of six tasks joined by all four Dependency types and one negative lag. Drag a task later and its successors move. Drag it earlier and they follow. One undo restores them all. A Manual column toggles `manuallyScheduled`, and a loop of three tasks shows its members from the diagnostics.

### Changed

- `scheduling()` skips its float pass on a drag-preview frame, so a drag on a long chain costs less per frame. Float and critical marks update on commit, as before.
- A finish-to-start connector to a bar that starts at, or within two stubs (24 px) after, the end of its source now takes one bend. The line runs right from the source, then drops onto the successor's top edge (or rises onto its bottom edge), and the arrowhead points into the bar. A start-to-finish connector does the same, mirrored. It used to zig-zag back across both bars. `ConnectorAnchor` gains `barTop` and `barBottom`. A bar in the way of the new vertical keeps the old route.
- A `startNoEarlierThan` floor now moves an Entry that has no incoming dependency. A floor later than the start moves the Entry later. Before, such a floor changed nothing.

### Fixed

- `schedule()` with a working calendar keeps a finish-to-finish Dependency after it meets a finish-to-start Dependency. The engine compared the two demands in elapsed time, so a weekend could choose the smaller one. It now compares them in workdays.
- `schedule()` keeps the other edge when a proposal names one edge. A proposed `end` alone resizes the bar from its end, and a proposed `start` alone resizes it from its start. A proposal with both edges moves the bar. A grid edit of `end` no longer moves the start.
- The grid header no longer draws a divider through the column names when the timeline header has two bands. The grid header draws one divider at its bottom edge.
- A grab on a connector port now always starts a connect drag. The port sat on top of the bar's resize handle, so a grab on the dot started a resize. The port now sits outside the bar, past the handle, and the new `--fg-connector-port-gap` token (default `4px`) sets that space.
- `entries.syncAll()` drops the collapse state of a row the new list removes. `gantt.collapsed` no longer lists an id that names no row, and `collapseChange` announces the drop. A kept row stays collapsed, and scroll position and zoom stay as they were. `entries.load()` is unchanged: it starts the view over by design.
- Connectors follow a drag. While you move or resize a bar, each line ends on the preview place of the bar, and on the preview place of each successor the drag pushes. On release the lines no longer jump, and Escape sends them back.
- Resize handles and connect ports follow a drag. While you move or resize a bar, its two handles and its two ports sit on the preview edges of the bar. Before, they stayed at the committed place. On release or Escape they go back.
- `scheduling().setConstraint()` no longer leaves a "start no earlier than" floor on the Entries it moves. Before, a start floor on `a` also pinned `b` and `c` to their new dates. After `clearConstraint('a')`, a drag of `a` back now pulls them back under `pushAndPull`.
- A drag that a Dependency overrules no longer moves unrelated Entries. Before, when the overruled bar was the only edit, `scheduling()` recomputed the whole plan and pulled every late successor to its earliest date. Now the run starts from the overruled bar alone.
- `scheduling()` runs one push after several Dependency replacements in one turn. Before, each replacement queued its own full schedule run and its own write.
- A decoration that reuses a node no longer keeps the old width or text. Before, a scroll that dropped a row span could leave a row stripe or a range band with the span's width and text.
- `'invalid-working-calendar'` is now in the `BuiltInThrownCode` union. Before, an exhaustive `switch (error.code)` missed the code `workingCalendar()` throws.
- The project finish from the float analysis now counts the end of an Entry in a Dependency loop. Before, a loop member that ended last gave a finish that was too early, and every float was too small.
- `entryDependencies()` removes its arrow and Delete key handlers when the Gantt is destroyed. Before, a key on a connector after that called a disposed plugin and threw `DependencyStoreNotInstalledError`.
- A Delete on a connector now reports a failed `beforeDependencyRemove` answer on the Gantt's `error` event, with code `dependency-remove-failed`. Before, a rejected answer was an unhandled rejection. The Dependency stays.
- The Dependencies harness page no longer throws when you click "Remove Foundation 2" twice or click "Replace" after the removal. The button waits while the Entry is gone, `Replace` drops each Dependency whose Entry is gone, and the page flag names the set on screen.
- The related-to harness plugin removes a pair when its `to` Entry goes, in the same change set, so one undo restores both. Before, the pair stayed in the store, and its line came back if an Entry with that id returned.

## [0.1.0] - 2026-09-30

The first release. Install it with `npm install freegantt`.

### Changed

- The four keyboard steps (`freegantt.moveEntryUp`, `freegantt.moveEntryDown`, `freegantt.indentEntry`, `freegantt.outdentEntry`) act on every selected Entry, from the keys and from the context menu, in both panes. Each Entry takes the step it would take alone and asks its own `reorder` capability, lock rule and place rule. A refused Entry stays, and the others still move. `up` and `indent` go from the top row down, and `down` and `outdent` go from the bottom row up. Each moved Entry fires its own `beforeEntryMove` and `entryMove`, and one key press is one undo step. One `entry-step-refused` report names every refused Entry. A `beforeEntryMove` handler may answer with a Promise. The Gantt waits for each answer in turn, then writes every accepted move at once. ([#639](https://github.com/freegantt/freegantt/issues/639))
- The generic demo page starts its data 2 weeks before today. Its Mobilization date line sits 2 days after today and reads "can't move before this". The editing-and-data page uses the same label. ([#627](https://github.com/freegantt/freegantt/issues/627))
- **Breaking:** `Delete` on a bar removes the Entry the bar draws. It no longer clears the dates. A parent's bar removes the parent and its subtree, and the remove rule can refuse. The command `freegantt.clearDates` clears dates. ([#648](https://github.com/freegantt/freegantt/issues/648))
- The report `entry-remove-refused` now says "Entries", not "rows": "A remove rule refuses these Entries, or an Entry below them: …". ([#648](https://github.com/freegantt/freegantt/issues/648))
- `Alt+ArrowUp` and `Alt+ArrowDown` on the timeline pane no longer move focus to the bar in the next row. They move the Entry in the tree. `ArrowUp` and `ArrowDown` still move focus. ([#614](https://github.com/freegantt/freegantt/issues/614))
- An edit extender and a removal extender read their own Fields typed. `EditRequest`, `EditExtender`, `RemovalExtender`, their wrappers and `DatasetEditHook` take a `TProps` parameter, and `ctx.edits` carries the plugin's own props. `moveEntryTo` accepts any `StoredEntry<TProps>`. ([#626](https://github.com/freegantt/freegantt/issues/626))
- `parentId` is now `editable: 'anywhere'`. A vertical drag may re-parent an Entry; the grid cell still shows no editor for it, because `entryId` ships no `parseValue`. ([#425](https://github.com/freegantt/freegantt/issues/425))
- **Breaking:** `FieldLockRule` always returns a `FieldEditable` answer; it no longer returns `undefined` for "no opinion". Call `next(query, field)` in place of returning `undefined` to defer to the next rule. ([#612](https://github.com/freegantt/freegantt/issues/612))

### Added

- The editing-and-data harness page shows `bufferTrailsTask()`, a plugin over `ctx.edits.setExtender` and `ctx.edits.setRemovalExtender`. A buffer follows the `end` of its task and leaves with it, in one undo step. ([#620](https://github.com/freegantt/freegantt/issues/620))
- A locked Entry looks locked. The library sets `data-locked` on its row and on each of its bars, and clears it when the Entry unlocks. A plugin that changes a bar move rule with no write calls `ctx.edits.rulesChanged()`, and the next frame repaints the attribute. The built-in themes show `cursor: not-allowed` on a locked bar. A refused drop shows its reason in a `.fg-drop-note` beside the pointer. On release, the Gantt raises the new `entry-drop-refused` report, and the live region announces it. ([#649](https://github.com/freegantt/freegantt/issues/649))
- The `editing-and-data` and generic harness pages lock an Entry with a padlock toggle column. It replaces the lock checkbox. On `editing-and-data` it asks before a parent unlocks. ([#641](https://github.com/freegantt/freegantt/issues/641))
- A grid column can be a toggle: `{ field: 'done', toggle: true }` on a `boolean` Field. One click, or `Space` or `Enter` on the focused cell, writes the opposite value as one undo step, and the cell opens no editor. `toggle: { on, off }` sets an icon for each value, and `onToggle` replaces the default write (call its `announceEdit()` after your write so `entryEdit` fires). The Field's `editable`, the lock rule, `capabilities.edit` and `beforeChange` gate it, and a closed toggle draws its value, does nothing, and carries `aria-readonly="true"`. The library writes the accessible name (`role="checkbox"`, `aria-checked`, the column `header`). New types `ColumnToggle` and `ColumnToggleContext`, new command `freegantt.switchToggle`, and `ToggleFieldNotBooleanError` for a toggle on a Field that is not a boolean. ([#641](https://github.com/freegantt/freegantt/issues/641), [#646](https://github.com/freegantt/freegantt/issues/646))
- A grid column takes its own `headerRenderer`, beside `columnRenderer`. It wins over the Gantt-wide `headerRenderer` for its column, and the library adds the `header` string as visually hidden text beside the output, so a header that draws only an icon or an inline SVG (`{ html: '<svg …>' }`) keeps its accessible name. New types `ColumnHeaderRenderer` and `ColumnHeaderRendererContext`. ([#641](https://github.com/freegantt/freegantt/issues/641))
- A keybinding chord names the space bar as `Space`, for example `Shift+Space`. ([#641](https://github.com/freegantt/freegantt/issues/641))
- New command `freegantt.clearDates`, labelled "Clear dates". It clears `start` and `end` of the selected Entries and keeps them. It has no key, and the context menu lists it only when an Entry has dates of its own to clear. A refusal by a lock or `beforeChange` writes nothing and raises one `info` report, code `entry-clear-dates-refused`. ([#648](https://github.com/freegantt/freegantt/issues/648))
- The keyboard moves an Entry in the tree. In the grid pane, with a row or a cell focused, `Alt+ArrowUp` and `Alt+ArrowDown` move it one sibling up or down. `Alt+Shift+ArrowRight` makes it the last child of the sibling above it. `Alt+Shift+ArrowLeft` moves it just after its parent, and its later siblings stay with the parent. In the timeline pane, with a bar focused, `Alt+ArrowUp` and `Alt+ArrowDown` move the row. The horizontal arrows on a bar keep their time meaning, so a bar reaches indent and outdent through the context menu. Each chord runs a new command: `freegantt.moveEntryUp`, `freegantt.moveEntryDown`, `freegantt.indentEntry`, `freegantt.outdentEntry`. A context menu lists them too, so a user with no drag has a path. Each step asks the same `reorder` capability, lock rule and place rule as a drag, fires `beforeEntryMove` and `entryMove` with `shiftsTime: false`, and is one undo step. A refused step changes nothing and raises the new `entry-step-refused` report, which the live region announces. ([#614](https://github.com/freegantt/freegantt/issues/614))
- A row drag that rests in the "into" zone of a collapsed parent for 700 ms expands it, so the drop can land between its children. It applies to a vertical bar drag and to a grid row drag. The expand is view state: it writes no Dataset change and adds no undo step. A cancelled drag leaves the parent expanded. ([#604](https://github.com/freegantt/freegantt/issues/604))
- A row drag scrolls the rows when the pointer rests within 40 px of the top or bottom edge of the rows viewport. The speed grows toward the edge, up to 900 px per second. It applies to a vertical bar drag and to a grid row drag. Escape, a drop, and the end of the content stop it. ([#603](https://github.com/freegantt/freegantt/issues/603))
- A Dataset plugin can remove an Entry: `ctx.edits.setRemovalExtender(wrap)` takes a `RemovalExtender`, `(request) => ReadonlySet<EntryId>`. The removal lands in the same `ChangeSet` and the same undo step as the edit that caused it. New types `RemovalExtender` and `RemovalExtenderWrapper`. ([#629](https://github.com/freegantt/freegantt/issues/629))
- A vertical drag on a bar moves its Entry to another row: before a row, after a row, or into a row as a child. The drag picks a time axis or a row axis after 4 px of travel and holds it for the whole gesture. A tree row splits into three drop zones, an insertion line marks where the bar lands, a refused drop paints `data-drop="refused"` with a `not-allowed` cursor and commits nothing, and one drop is one transaction that one undo reverses. ([#425](https://github.com/freegantt/freegantt/issues/425))
- New capability `reorder`. `gantt.setCapabilityRule('reorder', false)` turns off vertical drag for every row. ([#425](https://github.com/freegantt/freegantt/issues/425))
- `entryMove` and `beforeEntryMove` carry `place` and `currentPlace` (a new `TreePlace` type) when a drag changes the tree, and `shiftsTime` when a drag changes the dates. A handler tells a vertical move from a horizontal one. **Breaking:** `EntryMove` is now a discriminated union on `shiftsTime` — `start`/`end` are `Instant` only when `shiftsTime` is `true`; a handler narrows on it before reading either. This lets a tree-only move report an undated Entry, for #602's grid row drag. ([#425](https://github.com/freegantt/freegantt/issues/425), [#602](https://github.com/freegantt/freegantt/issues/602))
- New report code `rollup-preview-failed`: a plugin aggregator threw while a drag previewed the new parent's Rollup dates. The frame paints with no Rollup ghost, and the drag goes on. ([#425](https://github.com/freegantt/freegantt/issues/425))
- The hierarchy-and-timeline harness page's phase-plugin tree is now opt-in (`?tree=phase`); by default the page drags like the generic page. The generic harness page gains a "Lock tree" checkbox. ([#425](https://github.com/freegantt/freegantt/issues/425))
- A drag on a grid row moves its Entry before, after or into another row, with the same drop zones, Insertion line and refusal as a vertical bar drag. `reorder: false` turns off both. ([#602](https://github.com/freegantt/freegantt/issues/602))
- `locked` is a new core `Entry` Field. A locked Entry protects only its own row: its cells, its bar and its own delete refuse the user at preview. Its children still move, resize, reorder, leave and join, and a user may drop an Entry under a locked parent. A locked parent's summary bar does not move, and the Rollup still writes its dates. App code still writes past the lock; only the user-facing doors close. Set it through `entries.update(id, { locked: true })`. List `'locked'` in `gridColumns` to give the user a lock toggle. The Field brings a default column (header "Locked", centered, 80 px wide) and a checkbox editor. The default grid shows no lock column. `capabilities.edit` closes the toggle. ([#612](https://github.com/freegantt/freegantt/issues/612), [#638](https://github.com/freegantt/freegantt/issues/638))
- New seam `ctx.edits.setPlaceRule(wrap)` on `DatasetEditHook`, with the matching `PlaceRule`, `PlaceQuery` and `PlaceRuleWrapper` types. A plugin's place rule refuses a drop into or out of an Entry, for the bar drag and the grid row drag alike, and `entries.add()`/`entries.update()` throw the new `PlaceRefusedError` (thrown code `place-refused`) when app code crosses it. Core installs no place rule. A `PlaceQuery` holds `entry`, `parent` and `currentParent`, each a `FieldLockQuery`, so a rule asks `place.parent?.isDescendantOf(root)` with no `ctx.dataset` lookup. ([#612](https://github.com/freegantt/freegantt/issues/612))
- New door `ctx.edits.rulesChanged()` on `DatasetEditHook`. Call it after a lock rule or a place rule's answer changes with no dataset write — a rule that reads the clock, for example — so every bound Gantt re-resolves its affordances. ([#612](https://github.com/freegantt/freegantt/issues/612))
- The generic, editing-and-data, data, and hierarchy harness pages lock a row through the core `locked` Field, not a hand-built plugin. `harness/plugins/lock-entries.ts` is replaced by `freezePastWork()`: a plugin that locks an Entry once its own work is past, and refuses a drop into a parent whose work is all past, through the public `setLockRule`/`setPlaceRule` seams alone. ([#612](https://github.com/freegantt/freegantt/issues/612))
- New seam `ctx.edits.setRemoveRule(wrap)` on `DatasetEditHook`, with the matching `RemoveRule`, `RemoveQuery` and `RemoveRuleWrapper` types. A plugin's remove rule refuses `entries.remove()`, asked once for the removed id and once for every member of its subtree, and `entries.remove()` throws the new `RemoveRefusedError` (thrown code `remove-refused`) when app code crosses it. The core lock installs one too: a locked row, or a row holding a locked descendant, now opens its removal to the API only. `RemoveQuery.currentParent` is a `FieldLockQuery | undefined`. ([#611](https://github.com/freegantt/freegantt/issues/611))
- A row Delete on a locked row, or on a parent that holds a locked row, removes nothing. It raises one `info` report with code `entry-remove-refused` that names the refused rows. A Delete on several rows is all or nothing, and it is one undo step. A user may still delete an unlocked child of a locked row. ([#611](https://github.com/freegantt/freegantt/issues/611))
- New seam `ctx.edits.setBarMoveRule(wrap)` on `DatasetEditHook`, with the matching `BarMoveRule` and `BarMoveRuleWrapper` types. A plugin's bar move rule answers whether the bar of an Entry moves, for the drag and the keyboard nudge alike. A plugin freezes a summary bar with it, or releases the bar of a locked parent. Core installs its lock rule, remove rule and bar move rule before every plugin, so a plugin wraps each one and can narrow or widen it. A plugin that calls `next()` leaves the core lock in force. ([#638](https://github.com/freegantt/freegantt/issues/638))

### Fixed

- Hour ticks in a zone with a 30-minute DST shift (`Australia/Lord_Howe`) are right at the switch. A one-unit tick starts where `startOf` says, in every zone, and ends where the next tick starts. The short 30-minute hour is 30 minutes wide, and the repeated hour at the DST end stays one tick. ([#599](https://github.com/freegantt/freegantt/issues/599))
- A row Delete on a parent and its selected child no longer throws `EntryNotFoundError`. The parent's removal takes the child, and the Delete passes over the child. A Delete on several rows was one undo step per row, and is now one undo step. ([#611](https://github.com/freegantt/freegantt/issues/611))
- A bar drag on the row axis asks the `reorder` capability, the same as a grid row drag. A parent with a locked dated child changes rows from its bar, and still refuses a time move. A drag on the time axis still asks `move`. ([#615](https://github.com/freegantt/freegantt/issues/615))
- The planner harness page's `#` cell no longer keeps a work row's number after the row becomes a phase. ([#618](https://github.com/freegantt/freegantt/issues/618))
- A dataset write that closes a row's capabilities with no capability-rule change of its own — locking the only selected Entry, for example — now refreshes its affordances right away. Before, a stale resize handle or drop indicator stayed painted until the next hover, Selection change, or capability change. ([#612](https://github.com/freegantt/freegantt/issues/612))

## [0.0.1] - 2026-09-28

The first release on npm: `npm install freegantt`.

### Changed

- **Breaking:** The default date editor opens on a date that has a time of day. It no longer refuses it, and the `time-of-day` report code is removed. When the user commits the same day, the stored time of day stays. A new day stores the start of that day. ([#596](https://github.com/freegantt/freegantt/issues/596))
- **Breaking:** `DateInput` has a new required member, `showsTimeOfDay`. `inlineEditing()` now applies the date-only end rule to each control that reports `false`, not only to the default control. A consumer date picker on `end` opens on the last covered day, and a typed day stores the start of the next day. A control that reports `true` works as before. ([#579](https://github.com/freegantt/freegantt/issues/579))
- The default `zoomPresets` has ten steps, not nine. `quarterAndYear` sits between `monthAndYear` and `year`, so one zoom-out step no longer jumps from months to years. To keep the old steps, filter it out of `gantt.zoomPresets`. ([#101](https://github.com/freegantt/freegantt/issues/101))
- `sum`, `min` and `max` also fold `Duration` values in milliseconds, and answer a `Duration`. `docs/05` shows a computed Field that sums its children. ([#582](https://github.com/freegantt/freegantt/issues/582))
- **Breaking:** `dataset.entries.sync(rows)` is now `dataset.entries.syncAll(rows)`. The behavior does not change. The new name pairs with `syncChanges`: `syncAll` takes every row, and `syncChanges` takes only the rows that changed. ([#527](https://github.com/freegantt/freegantt/issues/527))
- `dataset.entries.add()`, `load()`, `syncAll()`, `EntryDelta.upsert`, and the `Dataset` constructor's `entries` option now also take a plain `EntryInput<TProps>` row, not only `FlatEntryInput<TProps>`. A function generic over `TProps` can now pass an `EntryInput<TProps>` value straight through, with no cast. ([#527](https://github.com/freegantt/freegantt/issues/527))
- The ingest warning for a flat key that no Field declares now says that the value drops. It also names both fixes: declare the key in `fields`, or nest it as `props: { key }`. ([#524](https://github.com/freegantt/freegantt/issues/524))
- **Breaking:** `formatDate` is now a Formatter: `formatDate(value, ctx)`, date only, `''` for a missing value. It no longer takes an `options` parameter. `ctx` is a `FormatContext` (`{ timeZone, locale }`), where `locale` may be `undefined` as a value. Migrate `formatDate(v, ctx, opts)` to `dateFormatter(opts)(v, ctx)`. ([#577](https://github.com/freegantt/freegantt/issues/577))
- **Breaking:** `HeaderFormat` now takes one `ctx: FormatContext` in place of positional `zone` and `locale`: `(value, ctx) => string`. `formatHour` and `formatWeekNumber` follow, and both give `''` for a missing value. ([#577](https://github.com/freegantt/freegantt/issues/577))
- **Breaking:** The `dateOnlyEnd` Dataset option and the `DateOnlyEndRule` type are removed. A date-only `end` string always means "through that day" now: it stores the start of the next day. Pass a timed string, such as `'2026-09-09T00:00:00'`, for an exclusive end. ([#577](https://github.com/freegantt/freegantt/issues/577))
- **Breaking:** `formatEndInclusive` is removed. Use `formatInclusiveDate` as a Field's `formatValue`, or call `lastCoveredInstant` and pass its result to `formatDate` directly. ([#577](https://github.com/freegantt/freegantt/issues/577))
- The core `end` Field now names the shipped `formatInclusiveDate` as its `formatValue`, in place of a private, unexported formatter that did the same job. ([#577](https://github.com/freegantt/freegantt/issues/577))
- `formatValue` is now a consumer override every core Field accepts, not only `start` and `end`. ([#577](https://github.com/freegantt/freegantt/issues/577))
- **Breaking:** `measureDuration` and `DurationMeasure` are removed. A parent's duration is the span of its rolled-up start and end. The gaps between children count. ([#428](https://github.com/freegantt/freegantt/issues/428))
- **Breaking:** `entry.duration()`, `ComputeContext.duration()` and `RollUpContext.durations()` are removed. Read `entry.read('duration')`, `ctx.read('duration')` or `ctx.values('duration')`. ([#428](https://github.com/freegantt/freegantt/issues/428))
- `duration` is now a normal computed Field. A consumer `formatValue` override works on it as on any other Field. ([#428](https://github.com/freegantt/freegantt/issues/428))
- A bar's accessible label names a one-day bar's date once, instead of reading it twice as a start and an end. ([#578](https://github.com/freegantt/freegantt/issues/578))

### Added

- The shipped `quarterAndYear` preset: a year band over a calendar quarter band. `formatQuarter` gives its `Q1`–`Q4` label in the dataset zone, for a custom preset too. ([#101](https://github.com/freegantt/freegantt/issues/101))
- `dataset.formatFieldValue(entry, key, locale?)` gives a Field's text with no Gantt, for an export or
  a server-side report. It is the text a grid cell shows, in the Dataset's zone. `locale` beats this
  Dataset's own `locale`; omit both for the runtime's own locale. `gantt.formatFieldValue(entry, key)`
  now reads through it with this Gantt's own locale first, then its Dataset's, then the runtime's own.
  ([#583](https://github.com/freegantt/freegantt/issues/583))
- `new Dataset({ locale })`, a locale a consumer names once instead of on every `formatFieldValue`
  call. `dataset.locale` reads it back. A `formatFieldValue` call's own `locale` still beats it, and
  it beats only the runtime's own. A `Gantt` with no `locale` of its own now falls back to its
  Dataset's `locale` before the runtime's, in the Grid, a bar label, the header and
  `gantt.formatFieldValue` alike. ([#583](https://github.com/freegantt/freegantt/issues/583))
- The default date editor's own consumer `dateInput` factory now also sees the Dataset's `locale`
  fallback, through `gantt.formatContext`, in place of a raw `gantt.locale` that skipped the Dataset
  when the Gantt named no locale of its own. ([#583](https://github.com/freegantt/freegantt/issues/583))
- `createGridColumnHelper(dataset)` types a column renderer's `fieldValue` from the column's key. `columnHelper.column('start', { columnRenderer: ({ fieldValue }) => … })` reads `fieldValue` as `Instant | undefined`, with no cast and no annotation. The helper is optional: it returns the plain column object, and a plain column object still reads `fieldValue` as `unknown`. `ColumnRendererContext<TValue>` and `ColumnRenderer<TValue>` take the value type, and both default to `unknown`. See `docs/12-grid-columns.md`. ([#522](https://github.com/freegantt/freegantt/issues/522))
- `EntryDelta<TProps>`, the shape `dataset.entries.syncChanges()` takes: `{ upsert, remove }`. An `upsert` row adds an entry for an unknown id and edits a known one. A key the row leaves out keeps its value. `remove` lists ids to remove, and an unknown id is ignored. ([#527](https://github.com/freegantt/freegantt/issues/527))
- `DuplicateEntryIdError`'s `kind` gains `'upsert-and-remove'`: an id named in both `EntryDelta.upsert` and `EntryDelta.remove` throws instead of silently picking a winner. ([#527](https://github.com/freegantt/freegantt/issues/527))
- `dataset.entries.syncChanges(delta)`, which applies a server delta with the same ingest rules as `syncAll`. ([#527](https://github.com/freegantt/freegantt/issues/527))
- A "Sync changes from server" button on the editing-and-data harness page, beside "Sync all from server". It calls `dataset.entries.syncChanges(server.fetchChanges())` against a scripted delta. ([#527](https://github.com/freegantt/freegantt/issues/527))
- `formatDateTime` and `formatInclusiveDate`, the two shipped date formatters, and `lastCoveredInstant`, the instant `formatInclusiveDate` builds on: `end` stepped back one millisecond, unchanged on a zero-length span. See `docs/05-consumer-api.md`. ([#577](https://github.com/freegantt/freegantt/issues/577))
- `gantt.formatFieldValue(entry, key)`, the text a Field shows for one Entry, outside the grid — a status line, a CSV row, a tooltip. Reads the same door a grid cell and a bar label read through, and follows `gantt.locale` live. Throws `UnknownFieldError` for a key no Field declares. ([#576](https://github.com/freegantt/freegantt/issues/576))
- `dateFormatter(options)`, a factory that builds a Formatter for one frozen `Intl.DateTimeFormatOptions` set. `formatDate` and `formatDateTime` are both built on it. See `docs/05-consumer-api.md`. ([#576](https://github.com/freegantt/freegantt/issues/576))
- `formatStartAndEnd(pair, ctx)`, a Formatter that reads a start and an end as one line, date only; `joinStartAndEnd(startText, endText, separator?)`, which joins two texts a caller already read through each side's own Field `formatValue`. Both keep a missing side's dash and show two equal texts once. See `docs/05-consumer-api.md`. ([#578](https://github.com/freegantt/freegantt/issues/578))
- `gantt.formatContext`, the `FormatContext` a grid cell, a bar label, and `formatFieldValue` all format through. A caller building its own Formatter call, such as `formatStartAndEnd`, reads this instead of assembling a second `{ timeZone, locale }`. Live: follows `gantt.locale`. ([#578](https://github.com/freegantt/freegantt/issues/578))
- `RollUpContext.values(key)` types a Field's values from its key. ([#428](https://github.com/freegantt/freegantt/issues/428))
- `spansTime` is exported. A `duration` Field's `compute` reads a row's own `start` and `end`, and `spansTime` checks both are set. ([#428](https://github.com/freegantt/freegantt/issues/428))

### Fixed

- A consumer `dateInput` control that shows no time of day no longer drops the time of day of a `start` or a custom date Field when the user presses Enter on an unchanged day. ([#596](https://github.com/freegantt/freegantt/issues/596))
- A date-only `end` on a DST transition day (`2026-09-06` in `America/Santiago`) now resolves to the correct next-day instant. The old rule stepped a plain calendar day, which could land on the wrong wall-clock time across the transition. ([#577](https://github.com/freegantt/freegantt/issues/577))
