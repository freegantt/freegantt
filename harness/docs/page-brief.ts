// Every demo page opens with one short note, above the Gantt, for a reader who has never
// seen this library. It answers three questions: which features this page shows, the config that
// does it, and where the spec says so. One table holds every page's answer; every page calls one
// mount function.

import type { HarnessPageId } from '../harness-nav.js';

const DOCS_SITE = 'https://freegantt.dev/docs';
const PLUGIN_GUIDE = `${DOCS_SITE}/plugin-authoring`;
const SERVER_DATA_GUIDE = `${DOCS_SITE}/server-data`;
const STYLING_GUIDE = `${DOCS_SITE}/styling-and-theming`;
const BAR_IS_AN_ENTRY = `${DOCS_SITE}/a-bar-is-an-entry`;

/** One doorway into the spec. `label` is what a reader clicks; `href` is where it lands. */
interface SpecLink {
  readonly label: string;
  readonly href: string;
}

/** What one demo page shows: the features a reader can try, the API calls that back them, and the
 *  spec sections that govern them. */
interface PageBrief {
  readonly features: readonly string[];
  readonly config: readonly string[];
  readonly specLinks: readonly SpecLink[];
}

const PAGE_BRIEFS: Record<HarnessPageId, PageBrief> = {
  planner: {
    features: [
      'Four themes for the whole page: Auto, Light, Dark, and Paper — a consumer theme made of --fg-* tokens alone',
      'Cell renderers: phase tags, owner avatars, compact dates, and the shipped meter() for Done',
      'Bar renderers: phase colours, progress shading, a critical-path ring, and labels placed by the library',
      'The shipped diamond() variant for checkpoints, and the summary rail for phases',
      'Weekend shading, the today line, and Day / Week / Month zoom',
      'Tooltips, a context menu, inline editing, and undo / redo',
      'Drag a bar onto the Unscheduled list to take its Entry out of the schedule (allowDragOut)',
      'Drag an Unscheduled item onto the chart to schedule it: a Placeholder bar, a Drop target, and a snapped drop (beginExternalDrag)',
    ],
    config: [
      "gridColumns: [{ field: 'owner', columnRenderer }, …]",
      "barRenderer: ({ entry }) => ({ style: { '--fg-bar-fill': … } })",
      "allowDragOut: true; gantt.on('entryDragOut', ({ entry, at, duration }) => …)",
      "gantt.beginExternalDrag({ event, duration, label }).dropped → { place, start, end }",
      "document.documentElement.setAttribute('data-fg-theme', 'dark')",
      ':root.theme-paper { --fg-pane-bg: …; --fg-bar-fill: … }',
    ],
    specLinks: [
      { label: 'docs/10 — Styling and theming', href: STYLING_GUIDE },
    ],
  },
  'generic-demo': {
    features: [
      'The smallest setup that works: one Dataset, one Gantt',
      'A tree grid with editable columns, and a row that draws its children as segments',
      'The toolbar a consumer ships: undo / redo, expand / collapse, zoom, presets, snap, and Today',
      'A bench below the torn rule that drives mutation, vetoes, plugins, renderers, and JSON round-trips',
    ],
    config: ["new Dataset({ entries, timeZone: 'UTC' })", "new Gantt({ container: '#gantt', dataset })"],
    specLinks: [],
  },
  'editing-and-data': {
    features: [
      'Drag and resize bars, and edit cells in place',
      'Programmatic mutation: every edit runs in one transaction and makes one changeset',
      'Undo and redo replay the same changeset log',
      'A beforeEntryMove veto refuses a drop before a hard date line',
      'The Dataset locks an entry and refuses every new edit to it, but lets an undo or a redo through',
      'A padlock toggle column locks an entry with a click or Space, and asks before a parent unlocks',
      "A per-entry lock rule opens a locked Field for one subtree, sharper than Field.editable (#473)",
      'Plugins over the public contract: a custom bar kind, an over-budget row, a chord command, and a popup',
      'A buffer trails its task: moving the task moves the buffer, and removing the task removes the buffer, one undo each',
      'JSON export and import round-trip the whole Dataset, and Import is a full fresh start that clears undo',
      'Sync all from server diffs a fetched list against the live data, keeps a kept row selected, and records no undo step',
      'Sync changes from server applies only the rows a server changed, keeps the keys a row leaves out, and records no undo step',
      'An undo after a sync keeps the value the sync brought in',
      'A custom tickIncrement > 1 preset and snap, anchored on the calendar so gridlines hold still on a pan',
    ],
    config: [
      "dataset.entries.update(id, { name: '…' })",
      'dataset.undo() / dataset.redo()',
      "gantt.on('beforeEntryMove', (event) => event.refuse('…'))",
      "dataset.entries.update(id, { locked: true })",
      "gridColumns: [{ field: 'locked', toggle: { on, off, onToggle }, headerRenderer }]",
      "ctx.edits.setLockRule((next) => (entry, field) => …)",
      'gantt.installPlugin(bufferKind())',
      'ctx.edits.setExtender(…) / ctx.edits.setRemovalExtender(…)  — bufferTrailsTask()',
      "gantt.snap = { unit: 'hour', increment: 6 }",
      'dataset.entries.syncAll(server.fetchRows())',
      'dataset.entries.syncChanges(server.fetchChanges())',
    ],
    specLinks: [
      { label: 'docs/06 — Plugin authoring guide', href: PLUGIN_GUIDE },
      { label: 'docs/11 — Server data guide', href: SERVER_DATA_GUIDE },
    ],
  },
  'hierarchy-and-timeline': {
    features: [
      'A tree of entries with roll-ups, and a phase that keeps its own dates (an owning parent)',
      'Group, sort, and filter the rows; resize and reorder grid columns by drag',
      'A row that draws its children as segments, with bar labels that fit or move outside',
      'Presets, zoom in / out, pan to today, and a locale switch for the header',
      'Date lines, the today line, weekend shading, and entries that start or end outside the range',
      'A computed Field that sums its leaves',
      'A readout of the row, day and lane under the pointer, and a click on an empty day of the segments row that adds a bar, and a dashed cue on that day under the mouse',
      'Lanes inside one row, a row height that reads defaultHeight, and week lines or none in the body',
      'An outline, drawn by a plugin, where a moved bar sat before, in the same Lane',
      'Header ticks that carry a flag, a taller month band, and months that start on a week',
      'Crew day bars with unstyled: true, and bar labels that sit outside or hide',
      'A small second Gantt where the today highlight sits under or over the bars, and the line sits at the day center',
    ],
    config: [
      "gantt.rowSource = { source: 'entries', tree: true }",
      'gantt.hitTest(event.clientX, event.clientY)',
      "gantt.on('timelineActivate', ({ rowId, instant, lane }) => { /* add an Entry */ })",
      'ctx.view.refreshDecorations() // after the hovered day changes',
      'gantt.lanes = { laneCount: (row) => 2, laneOf: (entry) => 0 }',
      "{ kind: 'entrySpan', entryId, start, end, class }",
      'gantt.rowHeight = ({ entry, defaultHeight }) => (entry?.hasChildren ? defaultHeight * 1.5 : defaultHeight)',
      "gantt.headerTickRenderer = ({ band, tick, time }) => ({ flags: ['off'] })",
      "{ unit: 'month', increment: 1, format, alignTo: 'week', heightPx: 30 }",
      "gantt.tickLines = { unit: 'week' }",
      "variants: [{ name: 'crew-chip', unstyled: true, barLabels: { policy: 'outsideOrNone' } }]",
      "todayGantt.todayHighlight = { layer: 'overBars' }",
      "todayGantt.todayLineAt = 'dayCenter'",
      "fields: [{ key: 'start', rollUp: 'none' }, { key: 'end', rollUp: 'none' }]",
      "gantt.preset = 'weekAndMonth'",
      'gantt.zoomIn() / gantt.zoomOut() / gantt.panToToday()',
    ],
    specLinks: [
      { label: 'docs/08 — A bar is an Entry', href: BAR_IS_AN_ENTRY },
    ],
  },
  'planned-vs-actual': {
    features: [
      'A planned span under each actual bar, drawn by a plugin that reads two consumer Fields',
      'The span sits on the underBars layer, takes no clicks, and hides from screen readers',
    ],
    config: [
      "fields: [{ key: 'plannedStart' }, { key: 'plannedEnd' }]",
      "ctx.view.registerDecoration('underBars', ({ rows }) => rows.map(…))",
      "{ kind: 'rowSpan', rowId, start, end, class }",
    ],
    specLinks: [],
  },
  performance: {
    features: [
      '50,000 entries in one Dataset, with the load and first-paint times on the page',
      'Virtualized rows and columns: the DOM holds only what the viewport shows',
      'Scroll, zoom, and preset changes over the whole dataset',
      'A second Gantt that shares the time scale and the horizontal scroll axis',
    ],
    config: [
      'new Dataset({ entries: fiftyThousandEntries })',
      'new Gantt({ container, dataset, scale, scroll: { x } })',
    ],
    specLinks: [],
  },
  'related-to': {
    features: [
      'A plugin that keeps its related Entries in a plugin store and draws a line between each pair',
      'Drag from a connector port on one bar to a port on another bar to add a pair; one undo removes it',
      'A beforeConnect handler that waits 600 ms holds the drop and the preview line (Escape ends the wait)',
      'A locked Entry resolves the connect capability to false, so its bar shows no port',
      'A line that stays drawn when one end, or both ends, scroll out of the window',
      'Each line has an accessible name, and no line draws when no plugin registers a provider',
    ],
    config: [
      'ctx.view.registerConnector(() => related.map((r) => ({ id, from, to })))',
      "from: { entryId, edge: 'end' }, to: { entryId, edge: 'start' }",
      'ctx.view.onConnect(({ from, to }) => relate(from, to))',
      'capabilities: { connect: (entry) => (entry.read("locked") === true ? false : undefined) }',
    ],
    specLinks: [{ label: 'docs/10 — Styling and theming', href: STYLING_GUIDE }],
  },
  'inline-details': {
    features: [
      'Click a task: a details panel opens under its row, as wide as the grid and the timeline together',
      'The rows below the panel move down, and move back up when the panel closes',
      'Scroll the rows and the panel stays with its row; pan the timeline and it stays full width',
      'A row scrolled up under the header hides the panel too',
      'Wheel over the panel to scroll the rows; wheel inside its textarea to scroll the text',
      'Type in the panel input: the Gantt keys (arrows, Home, Enter) never run for it',
    ],
    config: [
      'ctx.view.presentRowDetail(taskId, panel) -> Disposer: the Gantt measures the panel and reserves its height',
      'The panel sets its own height with CSS; a taller panel pushes the rows further down',
      'ctx.view.onRowLayout(() => count()) — runs when a row top or height moved, never for a scroll',
    ],
    specLinks: [{ label: 'docs/06 — Plugin authoring', href: PLUGIN_GUIDE }],
  },
  dependencies: {
    features: [
      'One plugin stores the Dependencies: FS, SS, FF and SF, with a lag in days (one is negative)',
      'The Gantt draws a connector for each Dependency, named "<from> → <to>" for a screen reader',
      'Replace the whole set: scroll, zoom and collapsed groups stay as they are',
      'Remove an Entry and every Dependency that names it goes too, in the same undo step',
      'Drag from a port on one bar to a port on another: end→start adds FS, start→start SS, end→end FF, start→end SF',
      'A new Dependency pushes a successor that starts too early; one undo removes the line and puts the bar back',
      'Click a connector, or Tab to one, to select it; click anywhere else to clear. The Entry selection stays as it is',
      'Arrow keys move to the next or previous connector; Delete removes the Dependency, and one undo restores it',
      'Point at a bar and the status bar names its Entry; a tap names nothing',
    ],
    config: [
      'dependencies.on("beforeDependencyRemove", ({ dependency }) => confirmDialog(dependency)) // return false to keep it',
      'dependencies.on("dependencyRemove", ({ dependency }) => log(dependency.id))',
      "gantt.on('hoverChange', ({ to }) => show(to)) // also gantt.hoveredEntryId",
      'entryDependencies({ labelField: "name", showLabels: true }) // draw "<from> → <to>" on each line',
      'const dependencies = entryDependencies(); new Dataset({ entries, plugins: [dependencies, scheduling()] })',
      'entryDependencies({ connectByDrag: false }) // an app that only shows Dependencies: no port, no drag',
      "dependencies.replaceAll([{ id, fromId, toId, type: 'FS', lag: { value: -1, unit: 'day' } }])",
      'dependencies.add(dependency) / dependencies.remove(id) / dependencies.all()',
    ],
    specLinks: [],
  },
  scheduling: {
    features: [
      'Drag a task later and its successors move; drag it earlier and they follow',
      'One undo restores every task the drag moved',
      'A Manual column toggles manuallyScheduled: the plugin never moves that task and reports the broken link',
      'Drag a task before its predecessor ends: the Dependency wins and the task lands after it; the date stays as a floor',
      'The constraint form sets "start no earlier than", "finish no later than" or "must start on" on one task: a floor moves a task with no Dependency later, a date wins over a Dependency, and a ceiling that a Dependency breaks shows a finding',
      'A loop of Dependencies is listed by its members, and its connectors carry the cycle flag',
      'One working calendar shades weekends and two holidays and drives the schedule: drag a predecessor so a successor crosses a holiday and it skips the shaded days',
    ],
    config: [
      'new Dataset({ entries, plugins: [entryDependencies(), scheduling({ calendar, successorMoves: "pushAndPull" })] })',
      "timeShading([{ covers: calendar.offTime() }]) // the same calendar object shades what scheduling() skips",
      "gridColumns: ['name', 'start', 'end', { field: 'manuallyScheduled', toggle: true }]",
      "scheduling.on('scheduleDiagnostics', (findings) => …) / scheduling.diagnostics()",
      'scheduling.setConstraint(id, { kind: "mustStartOn", date }) / scheduling.constraintOf(id) / scheduling.clearConstraint(id)',
    ],
    specLinks: [],
  },
  'critical-path': {
    features: [
      'scheduling() writes a float (in days) and a critical flag on each task, in the same undo step as the edit that changed them',
      'One variant rule paints the critical bars; core draws nothing for float',
      'Drag a critical task later and every task after it stays critical; drag the short branch and it turns critical when its float runs out',
      'Select a task and press Show driving path: the readout beside it shows the chain of predecessors that holds it in place',
    ],
    config: [
      'new Dataset({ entries, plugins: [entryDependencies(), scheduling()] })',
      "variants: [{ name: 'critical', when: { critical: true }, paint: () => ({ class: { 'critical-bar': true } }) }]",
      "gridColumns: ['name', 'start', 'end', 'float', 'critical']",
      'scheduling.drivingPath(entryId) // the Entry ids, in order, ending with entryId',
    ],
    specLinks: [],
  },
  'custom-dependency-source': {
    features: [
      'The app keeps its Dependencies in its own array, outside entryDependencies()',
      'One plugin hands the array to the Dataset as the Dependency source, and scheduling() schedules from it',
      'Add next Dependency: the app adds one to its array, the source fires its change, and the successor moves',
      'The same plugin draws one connector for each Dependency, named by the source connectorIdOf',
    ],
    config: [
      'definePlugin({ id, dependencySource: { all, connectorIdOf, on }, view(ctx) { ctx.view.registerConnector(…) } })',
      'new Dataset({ entries, plugins: [scheduling(), appPlugin] }) // list order does not matter',
      "source.on('change', ({ origin: 'sync', successorsGained }) => …)",
    ],
    specLinks: [{ label: 'docs/06 — Be the Dependency source', href: `${PLUGIN_GUIDE}#be-the-dependency-source` }],
  },
};

function labelledLine(label: string): HTMLParagraphElement {
  const line = document.createElement('p');
  const strong = document.createElement('strong');
  strong.textContent = `${label}: `;
  line.append(strong);
  return line;
}

/** Mounts one page's feature note into `container`. */
export function mountPageBrief(container: HTMLElement, pageId: HarnessPageId): void {
  const brief = PAGE_BRIEFS[pageId];
  container.classList.add('harness-page-brief');

  // Which features can the reader try on this page?
  const heading = document.createElement('h2');
  heading.textContent = 'Features on this page';
  const features = document.createElement('ul');
  for (const feature of brief.features) {
    const item = document.createElement('li');
    item.textContent = feature;
    features.append(item);
  }

  // Which API calls back them?
  const config = labelledLine('Config');
  brief.config.forEach((line, index) => {
    if (index > 0) config.append(' ');
    const code = document.createElement('code');
    code.textContent = line;
    config.append(code);
  });

  // Which guides go deeper? A page with none leaves the line out.
  const spec = labelledLine('Guides');
  brief.specLinks.forEach((link, index) => {
    if (index > 0) spec.append(' · ');
    const anchor = document.createElement('a');
    anchor.href = link.href;
    anchor.textContent = link.label;
    spec.append(anchor);
  });

  container.append(heading, features, config);
  if (brief.specLinks.length > 0) container.append(spec);
}
