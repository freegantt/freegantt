// #435, #436, #470, S1.12/S1.13: one Gantt over the hierarchy fixture — tree, roll-ups, row
// sources, segmented rows, and the timeline navigation surface — plus one small second Gantt where a
// feature needs its own Dataset: an owning parent's Fields opt out of the roll-up dataset-wide, so it
// cannot share a Dataset with the rows that roll up above.

import { mountHarnessChrome } from './harness-nav.js';
import {
  Dataset,
  Gantt,
  attemptMutation,
  daysOfWeek,
  diffMs,
  formatDate,
  inlineEditing,
  now,
  spansTime,
  timeShading,
} from 'freegantt';
import type {
  BarLabelSpec,
  DatasetEventMap,
  DateLineInput,
  Duration,
  Entry,
  EntryInput,
  EntryVariant,
  Field,
  GridColumnInput,
  HeaderTickRenderer,
  Instant,
  LaneRule,
  RowHeightResolver,
  RowSource,
  TickLines,
  ViewPreset,
} from 'freegantt';
import { hierarchyEntryInputs, hierarchyFieldOptions } from '../fixtures/hierarchy-dataset.js';
import type { HierarchyEntryProps } from '../fixtures/hierarchy-dataset.js';
import { emptyDayHoverCue } from './plugins/empty-day-hover-cue.js';
import { movedFromOutline } from './plugins/moved-from.js';
import { phaseHierarchy } from './plugins/phase-hierarchy.js';
import type { PhaseProps } from './plugins/phase-hierarchy.js';
import { mountGanttToolbar } from './gantt-toolbar.js';
import { prependChangeSet } from './change-log.js';
import { mountPageBrief } from './docs/page-brief.js';

mountHarnessChrome();

declare global {
  interface Window {
    __dataset: Dataset;
    __gantt: Gantt;
    __owningParentGantt: Gantt;
    __todayGantt: Gantt;
  }
}

mountPageBrief(document.querySelector<HTMLDivElement>('#page-brief')!, 'hierarchy-and-timeline');

// A plugin that owns the rows by default is unexpected, so this page mounts the phase-hierarchy
// plugin only when the URL asks for it. Plugins mount when the Dataset is built, so the "Plugin-owned
// tree (phase)" checkbox below reloads the page with `?tree=phase` rather than flipping a property.
const phaseTreeEnabled = new URLSearchParams(window.location.search).get('tree') === 'phase';

/** The fixture's own published shape (`cost`, `team`, the crew-lead row's own keys), plus the
 *  phase-hierarchy plugin's own `phaseId` (ADR 0020) — imported, never hand-copied, so this page
 *  cannot drift from either one. */
type HierarchyProps = HierarchyEntryProps & PhaseProps;

// How long is the work under this row? A leaf's own span; a parent's is the sum of its leaves'
// spans, so the gaps between them do not count.
const WORK: Field<Duration> = {
  key: 'work',
  type: 'duration',
  compute: (entry, ctx): Duration | undefined => {
    const rows = ctx.hasChildren(entry) ? ctx.leaves(entry) : [entry];
    const spans = rows.filter(spansTime);
    return spans.length === 0
      ? undefined
      : { value: spans.reduce((ms, row) => ms + diffMs(row.end, row.start), 0), unit: 'millisecond' };
  },
  column: { header: 'Work', align: 'end', width: 72 },
};

const GRID_COLUMNS: readonly GridColumnInput[] = [
  'name',
  'start',
  'end',
  'duration',
  'work',
  { field: 'cost', header: 'Cost' },
  { field: 'hours', header: 'Hours' },
];

// #436: entirely before the fixed range the Timeline panel offers, and entirely after it — the
// fixture's own "Site hold" (Mar 22–24) is the "after" case, so only the "before" case needs a row
// of its own.
const OUT_OF_RANGE_BEFORE: EntryInput<HierarchyProps> = {
  id: 'early-survey',
  name: 'Site survey',
  start: '2026-02-20',
  end: '2026-02-25',
};

const FIXED_RANGE = { start: '2026-03-01', end: '2026-03-21' };

// A parent with a real gap between its children, for the Work column: every other parent in the
// fixture has children that overlap in time, so its own Work already exceeds its Duration (the
// leaves' spans double-count the overlap) — this is the one row that shows the opposite, a gap
// nobody works through. Both children sit inside the March fixture window, so Program's own
// envelope, and the fitDataset range built from it, stay on the existing story.
const GAP_DEMO_ENTRIES: EntryInput<HierarchyProps>[] = [
  { id: 'gap-demo', name: 'Gap demo', parentId: 'program' },
  {
    id: 'gap-demo-a',
    name: 'Early stretch',
    parentId: 'gap-demo',
    start: '2026-03-01T00:00:00Z',
    end: '2026-03-03T00:00:00Z',
  },
  {
    id: 'gap-demo-b',
    name: 'Late stretch',
    parentId: 'gap-demo',
    start: '2026-03-10T00:00:00Z',
    end: '2026-03-12T00:00:00Z',
  },
];

const STATUS_CHECK_LINE: DateLineInput = { placeAt: '2026-03-10', label: 'Status check' };

// #421 C7: one variant for the crew-lead row's day bars. `hours` carries `rollUp: 'sum'`, so an
// ancestor reads an aggregate for it too; `worker` does not roll up, so only a day itself ever
// answers it. Its label uses `insideOrNone` (#435): each day tile sits edge to edge with the next,
// so a label too wide for its own tile paints no label at all, never one that spills into the
// neighbour.
type CrewDayLabelPolicy = 'insideOrNone' | 'outsideOrNone' | 'insideWrapped';

const crewDayLabels = (policy: CrewDayLabelPolicy): BarLabelSpec =>
  policy === 'insideWrapped'
    ? { field: 'worker', policy: 'inside', wrap: true }
    : { field: 'worker', policy };

/** The library draws the bar: fill, border and radius. `paint` only picks the class. */
function crewDayVariant(policy: CrewDayLabelPolicy): EntryVariant<HierarchyProps> {
  return {
    name: 'crew-day',
    when: (entry) => entry.read('worker') !== undefined,
    paint: ({ entry }) => ({
      class: {
        'crew-day-filled': entry.read('filled') === true,
        'crew-day-open': entry.read('filled') !== true,
      },
    }),
    barLabels: crewDayLabels(policy),
    css: `
    .crew-day-filled { background: var(--fg-bar-fill); }
    .crew-day-open { background: repeating-linear-gradient(45deg, var(--rule) 0, var(--rule) 6px, var(--surface-sunk) 6px, var(--surface-sunk) 12px); }
  `,
  };
}

/** The same day bars with `unstyled: true`: the library draws no fill, border or radius, so the
 *  class below paints the whole pill. */
function crewChipVariant(policy: CrewDayLabelPolicy): EntryVariant<HierarchyProps> {
  return {
    name: 'crew-chip',
    unstyled: true,
    when: (entry) => entry.read('worker') !== undefined,
    paint: ({ entry }) => ({
      class: { 'crew-chip': true, 'crew-chip-open': entry.read('filled') !== true },
    }),
    barLabels: crewDayLabels(policy),
    css: `
    .crew-chip { background: var(--fg-bar-fill); border-radius: 999px; }
    .crew-chip-open { background: transparent; border: 2px dashed var(--fg-bar-fill); }
  `,
  };
}

const dataset = new Dataset<HierarchyProps>({
  entries: structuredClone([...hierarchyEntryInputs, OUT_OF_RANGE_BEFORE, ...GAP_DEMO_ENTRIES]),
  timeZone: 'UTC',
  ...hierarchyFieldOptions,
  fields: [...hierarchyFieldOptions.fields, WORK],
  // ADR 0020: the tree is whatever the hierarchy source answers. Off by default: a plugin-owned
  // tree offers no vertical drop yet (#606), so an ordinary row's vertical drag only reparents a
  // bar while this plugin stays out of the Dataset. A children-as-segments row still takes an
  // `into` drop, and writes `parentId` when it has no phase id of its own. The checkbox below
  // opts the plugin back in.
  plugins: phaseTreeEnabled ? [phaseHierarchy()] : [],
});

const rowsModeSelect = document.querySelector<HTMLSelectElement>('#rows-mode')!;
const sortFieldSelect = document.querySelector<HTMLSelectElement>('#sort-field')!;
const filterTeamBtn = document.querySelector<HTMLButtonElement>('#filter-team-btn')!;
const reparentBtn = document.querySelector<HTMLButtonElement>('#reparent-btn')!;
const phaseBtn = document.querySelector<HTMLButtonElement>('#phase-btn')!;
const phaseTreeCheckbox = document.querySelector<HTMLInputElement>('#phase-tree-checkbox')!;
const moveGateTopBtn = document.querySelector<HTMLButtonElement>('#move-gate-top-btn')!;
const crewDaysBtn = document.querySelector<HTMLButtonElement>('#crew-days-btn')!;
const localeSelect = document.querySelector<HTMLSelectElement>('#locale-select')!;
const rangeModeSelect = document.querySelector<HTMLSelectElement>('#range-mode')!;
const dateLinesCheckbox = document.querySelector<HTMLInputElement>('#date-lines-checkbox')!;
const movedFromCheckbox = document.querySelector<HTMLInputElement>('#moved-from-checkbox')!;
const laneFitCheckbox = document.querySelector<HTMLInputElement>('#lane-fit-checkbox')!;
const lanesCheckbox = document.querySelector<HTMLInputElement>('#lanes-checkbox')!;
const tallRowsCheckbox = document.querySelector<HTMLInputElement>('#tall-rows-checkbox')!;
const headerPresetSelect = document.querySelector<HTMLSelectElement>('#header-preset')!;
const weekendFlagCheckbox = document.querySelector<HTMLInputElement>('#weekend-flag-checkbox')!;
const tickLinesSelect = document.querySelector<HTMLSelectElement>('#tick-lines-select')!;
const unstyledDaysCheckbox = document.querySelector<HTMLInputElement>('#unstyled-days-checkbox')!;
const labelPolicySelect = document.querySelector<HTMLSelectElement>('#label-policy-select')!;
const selectionReadout = document.querySelector<HTMLParagraphElement>('#selection-readout')!;
const pointerReadout = document.querySelector<HTMLSpanElement>('#pointer-readout')!;
const log = document.querySelector<HTMLDivElement>('#log')!;

let filterTeam: 'alpha' | 'beta' | null = null;

// #429: the fresh source for a `source` switch (tree, flat or grouped). A fresh source carries no
// filter and no sort. It is also the one literal the Gantt reads at first mount.
function freshRowSource(rowsMode: string): RowSource {
  if (rowsMode === 'grouped') {
    return { source: 'group', groupBy: (entry: Entry) => String(entry.read('team') ?? 'unassigned') };
  }
  // #421 C7: "Framing crew" draws its day children as segments on every entries-sourced
  // arrangement, flat or tree alike — a segment rule is orthogonal to nesting.
  return { source: 'entries', tree: rowsMode !== 'flat', childrenAsSegments: { showDaysOnRow: true } };
}

const gantt = new Gantt<HierarchyProps>({
  container: '#gantt',
  dataset,
  gridColumns: GRID_COLUMNS,
  // #157: the pane sits on its columns' own right edge, and keeps sitting there as they change.
  gridWidth: 'fitColumns',
  rowSource: freshRowSource(rowsModeSelect.value),
  range: 'fitDataset',
  preset: 'weekAndMonth',
  plugins: [
    inlineEditing(),
    // The segments row adds a bar on a click, so only that row offers the cue.
    emptyDayHoverCue({
      className: 'demo-hover-cue',
      offersAdd: (rowId) => dataset.entries.get(rowId)?.read('showDaysOnRow') === true,
    }),
  ],
  variants: [crewDayVariant('insideOrNone')],
  dateLines: [STATUS_CHECK_LINE],
});

window.__dataset = dataset;
window.__gantt = gantt;

mountGanttToolbar({ gantt, container: document.querySelector<HTMLDivElement>('#toolbar')! });

// #404: weekends shade under the bars — the shipped built-in, the shipped fill, no CSS of this
// page's own.
gantt.installPlugin(timeShading([{ covers: daysOfWeek(6, 7) }]));

// #424: the selected row's own collapse state, read straight off `gantt.collapseStateOf` rather
// than scanned out of `gantt.collapsed` — the row tree's answer, not a set membership test.
function renderSelection(): void {
  const ids = gantt.selectedEntryIds;
  if (ids.length === 0) {
    selectionReadout.textContent = 'No selection';
    return;
  }
  const state = gantt.collapseStateOf(ids[0]!) ?? 'no row';
  selectionReadout.textContent = `Selected: ${ids.join(', ')} (${state})`;
}

// #429: the page holds no second copy of an answer `gantt.rowSource` already gives. A filter or
// sort change reads it back and spreads its own key (`docs/07-row-source-updates.md`).
// `filterTeam` stays local: the getter hands back the filter closure, not the team name inside it.
function applyRowsMode(): void {
  filterTeam = null;
  gantt.rowSource = freshRowSource(rowsModeSelect.value);
  syncRowSourceControls();
}

function applyFilter(): void {
  if (gantt.rowSource.source !== 'entries') return;
  // #495 follow-up: `filterRows` is the read-back-and-spread shorthand — the sort `applySort` owns
  // survives untouched.
  gantt.filterRows(filterTeam === null ? undefined : (entry: Entry) => entry.read('team') === filterTeam);
  syncRowSourceControls();
}

function applySort(): void {
  if (gantt.rowSource.source !== 'entries') return;
  const sortField = sortFieldSelect.value;
  // #495 follow-up: `sortRows` is `filterRows`'s sibling — same shorthand, `sort` instead of `filter`.
  gantt.sortRows(sortField === 'none' ? undefined : { field: sortField as 'start' | 'cost' | 'name' });
  syncRowSourceControls();
}

// UI state that mirrors the row source reads it back from `gantt.rowSource`, not from a local copy.
function syncRowSourceControls(): void {
  const current = gantt.rowSource;
  const grouped = current.source === 'group';
  filterTeamBtn.disabled = grouped;
  sortFieldSelect.disabled = grouped;
  crewDaysBtn.disabled = grouped;
  filterTeamBtn.textContent = filterTeam === null ? 'Filter team: off' : `Filter team: ${filterTeam}`;
  sortFieldSelect.value = current.source === 'entries' ? (current.sort?.field ?? 'none') : 'none';
}

// #421 C7: nothing here decides the row shape directly — `showDaysOnRow` does, and
// `childrenAsSegments` reads it (`freshRowSource`, above). This button writes the one Field the row
// source already matches on.
function syncCrewDaysLabel(): void {
  const drawsSegments = dataset.entries.get('req-1')?.read('showDaysOnRow') === true;
  crewDaysBtn.textContent = drawsSegments
    ? 'Open Framing crew into sub-rows'
    : 'Draw Framing crew days as segments';
}

dataset.on('change', ({ changeSet }: DatasetEventMap['change']) => {
  prependChangeSet(log, changeSet);
  renderSelection();
  syncCrewDaysLabel();
});
gantt.on('selectionChange', renderSelection);
// #424 review point 1: a collapse or expand fires `collapseChange` alone, with no `selectionChange`
// and no dataset `change` — the readout needs this subscription too, or it goes stale.
gantt.on('collapseChange', renderSelection);

// `#phase-btn` writes `phaseId`, so it only means something once the plugin reads that key. With
// the plugin off, the button stays disabled and says why.
phaseTreeCheckbox.checked = phaseTreeEnabled;
phaseBtn.disabled = !phaseTreeEnabled;
phaseBtn.title = phaseTreeEnabled
  ? ''
  : 'Turn on "Plugin-owned tree (phase)" first. This button writes a phase id, and only the plugin reads it.';

syncRowSourceControls();
renderSelection();
syncCrewDaysLabel();

rowsModeSelect.addEventListener('change', () => applyRowsMode());
sortFieldSelect.addEventListener('change', () => applySort());

filterTeamBtn.addEventListener('click', () => {
  if (rowsModeSelect.value === 'grouped') return;
  filterTeam = filterTeam === null ? 'alpha' : filterTeam === 'alpha' ? 'beta' : null;
  applyFilter();
});

reparentBtn.addEventListener('click', () => {
  attemptMutation(() => dataset.entries.update('task-beta', { parentId: 'plain-parent' }));
});

// ADR 0020: one `phaseId` write moves the row, with no `parentId` edit anywhere. "Empty phase"
// gains a child, so it derives: the Rollup gives it Gate review's own span and cost.
phaseBtn.addEventListener('click', () => {
  const nested = dataset.entries.get('gate')?.parent()?.id === 'phase-empty';
  attemptMutation(() => dataset.entries.update('gate', { phaseId: nested ? undefined : 'phase-empty' }));
  phaseBtn.textContent = nested
    ? 'Nest Gate review under Empty phase (plugin tree)'
    : 'Hand Gate review back to Phase A';
});

// The Dataset builds its plugin list once, at construction, so turning the plugin on or off needs a
// fresh page load, not a property flip. The URL carries the choice across that reload.
phaseTreeCheckbox.addEventListener('change', () => {
  const url = new URL(window.location.href);
  if (phaseTreeCheckbox.checked) url.searchParams.set('tree', 'phase');
  else url.searchParams.delete('tree');
  window.location.assign(url.toString());
});

// ADR 0034: siblingIndex is an ordinary Field, so a move is one undo step like any other write —
// no parentId edit, no phase write, just a new rank in the group Gate review already sits in.
moveGateTopBtn.addEventListener('click', () => {
  attemptMutation(() => dataset.entries.update('gate', { siblingIndex: 0 }));
});

crewDaysBtn.addEventListener('click', () => {
  const drawsSegments = dataset.entries.get('req-1')?.read('showDaysOnRow') === true;
  attemptMutation(() => dataset.entries.update('req-1', { showDaysOnRow: !drawsSegments }));
});

localeSelect.addEventListener('change', () => {
  gantt.locale = localeSelect.value;
});

rangeModeSelect.addEventListener('change', () => {
  gantt.range = rangeModeSelect.value === 'fixed' ? FIXED_RANGE : 'fitDataset';
});

dateLinesCheckbox.addEventListener('change', () => {
  gantt.dateLines = dateLinesCheckbox.checked ? [STATUS_CHECK_LINE] : [];
});

// ---- Dense board: rows, header and bars. Each control writes one public option on the main Gantt. ----

const FRAMING_CREW_ID = 'req-1';

// Framing crew holds two Lanes, and an open day drops into the second one. Every other row has none.
const framingCrewLanes: LaneRule = {
  laneCount: (row) => (row.entry?.id === FRAMING_CREW_ID ? 2 : 0),
  laneOf: (entry) => (entry.read('filled') === false ? 1 : 0),
};

// A parent row is taller than a leaf row. `defaultHeight` is `--fg-row-height`, so no pixel repeats here.
const tallParentRows: RowHeightResolver = ({ entry, defaultHeight }) =>
  entry?.hasChildren ? defaultHeight * 1.5 : defaultHeight;
const defaultRowHeight: RowHeightResolver = ({ defaultHeight }) => defaultHeight;

// The month band starts each cell on a week boundary, and it is taller than the bands below it.
const DAY_BAND = 2;
const alignedDayPreset: ViewPreset = {
  id: 'dayWeekMonthAligned',
  tickUnit: 'day',
  tickIncrement: 1,
  headers: [
    { unit: 'month', increment: 1, format: { month: 'short' }, alignTo: 'week', heightPx: 30 },
    { unit: 'week', increment: 1, format: { day: 'numeric', month: 'short' } },
    { unit: 'day', increment: 1, format: { day: 'numeric' } },
  ],
  preferredTickWidthPx: 32,
  minTickWidthPx: 28,
};

// A weekend day tick carries the `off` flag, and `--fg-tick-off-bg` shades it.
const flagWeekendTicks: HeaderTickRenderer = ({ band, tick, time }) =>
  band === DAY_BAND && time.dayOfWeek(tick.instant) >= 6 ? { flags: ['off'] } : undefined;

const TICK_LINES: Readonly<Record<string, TickLines>> = {
  tick: 'tick',
  week: { unit: 'week' },
  none: 'none',
};

function applyCrewDayVariant(): void {
  const policy = labelPolicySelect.value as CrewDayLabelPolicy;
  gantt.variants = [unstyledDaysCheckbox.checked ? crewChipVariant(policy) : crewDayVariant(policy)];
}

function applyCrewLanes(): void {
  if (laneFitCheckbox.checked) gantt.lanes = { ...framingCrewLanes, height: 'fitLabels' };
  else gantt.lanes = lanesCheckbox.checked ? framingCrewLanes : undefined;
}

// The outline is a plugin, so the checkbox installs and removes it.
const movedFromPlugin = movedFromOutline();
movedFromCheckbox.addEventListener('change', () => {
  if (movedFromCheckbox.checked) gantt.installPlugin(movedFromPlugin);
  else gantt.uninstallPlugin(movedFromPlugin);
});

lanesCheckbox.addEventListener('change', applyCrewLanes);
laneFitCheckbox.addEventListener('change', applyCrewLanes);

tallRowsCheckbox.addEventListener('change', () => {
  gantt.rowHeight = tallRowsCheckbox.checked ? tallParentRows : defaultRowHeight;
});

headerPresetSelect.addEventListener('change', () => {
  gantt.preset = headerPresetSelect.value === 'aligned' ? alignedDayPreset : 'weekAndMonth';
});

weekendFlagCheckbox.addEventListener('change', () => {
  gantt.headerTickRenderer = weekendFlagCheckbox.checked ? flagWeekendTicks : undefined;
});

tickLinesSelect.addEventListener('change', () => {
  gantt.tickLines = TICK_LINES[tickLinesSelect.value] ?? 'tick';
});

unstyledDaysCheckbox.addEventListener('change', applyCrewDayVariant);
labelPolicySelect.addEventListener('change', applyCrewDayVariant);

// ---- Today: a small second Gantt built around the real today, so the highlight and the line are
// on screen on any date. The main Gantt's March fixture sits far from it. ------------------------

const DAY_MS = 86_400_000;
const startOfToday = Math.floor(now() / DAY_MS) * DAY_MS;
const aroundToday = (fromDay: number, toDay: number, id: string, name: string): EntryInput => ({
  id,
  name,
  start: startOfToday + fromDay * DAY_MS,
  end: startOfToday + toDay * DAY_MS,
});

const todayDataset = new Dataset({
  entries: [
    aroundToday(-3, 1, 'today-design', 'Design'),
    aroundToday(-1, 3, 'today-build', 'Build'),
    aroundToday(2, 5, 'today-ship', 'Ship'),
  ],
  timeZone: 'UTC',
});

const todayHighlightSelect = document.querySelector<HTMLSelectElement>('#today-highlight-select')!;
const todayLineAtSelect = document.querySelector<HTMLSelectElement>('#today-line-at-select')!;

const todayGantt = new Gantt({
  container: '#today-gantt',
  dataset: todayDataset,
  gridColumns: ['name'],
  range: 'fitDataset',
  preset: 'day',
  gridWidth: 'fitColumns',
  todayLine: true,
  todayLineAt: 'now',
  todayHighlight: true,
  a11yLabel: 'Today Gantt',
});
window.__todayGantt = todayGantt;

todayHighlightSelect.addEventListener('change', () => {
  const choice = todayHighlightSelect.value;
  todayGantt.todayHighlight =
    choice === 'off' ? false : { layer: choice === 'overBars' ? 'overBars' : 'underBars' };
});

todayLineAtSelect.addEventListener('change', () => {
  todayGantt.todayLineAt = todayLineAtSelect.value === 'dayCenter' ? 'dayCenter' : 'now';
});

// ---- Owning parent (#470): a second Dataset, because `rollUp: 'none'` is a Field's own answer —
// dataset-wide, not a per-entry opt-out — and the tree above relies on the ordinary roll-up for its
// own `start`/`end`. Two Datasets, two Fields tables, one page. ------------------------------------

const OWNING_PARENT_ENTRIES: EntryInput[] = [
  { id: 'phase', name: 'Phase', start: '2026-01-01', end: '2026-01-06' },
  { id: 'task-a', name: 'Task A', parentId: 'phase', start: '2026-01-01', end: '2026-01-02' },
  { id: 'task-b', name: 'Task B', parentId: 'phase', start: '2026-01-03', end: '2026-01-08' },
];

const owningParentDataset = new Dataset({
  entries: OWNING_PARENT_ENTRIES,
  timeZone: 'UTC',
  fields: [
    { key: 'start', rollUp: 'none' },
    { key: 'end', rollUp: 'none' },
  ],
});

const owningParentGantt = new Gantt({
  container: '#owning-parent-gantt',
  dataset: owningParentDataset,
  range: 'fitDataset',
  gridWidth: 'fitColumns',
  a11yLabel: 'Owning parent Gantt',
});
window.__owningParentGantt = owningParentGantt;

const owningParentUndoBtn = document.querySelector<HTMLButtonElement>('#owning-parent-undo-btn')!;

function refreshOwningParentUndo(): void {
  owningParentUndoBtn.disabled = !owningParentDataset.canUndo;
}

owningParentDataset.on('change', ({ changeSet }: DatasetEventMap['change']) => {
  prependChangeSet(log, changeSet);
});
owningParentDataset.on('historyChange', refreshOwningParentUndo);

owningParentUndoBtn.addEventListener('click', () => attemptMutation(() => owningParentDataset.undo()));

refreshOwningParentUndo();

// ---- Point at an empty day: read it with `hitTest`, and click it to add a bar. ----
function dayLabel(instant: Instant): string {
  return formatDate(instant, { timeZone: dataset.timeZone, locale: gantt.locale });
}

document.querySelector<HTMLDivElement>('#gantt')!.addEventListener('pointermove', (event) => {
  const hit = gantt.hitTest(event.clientX, event.clientY);
  if (hit?.rowId === undefined || hit.instant === undefined) {
    pointerReadout.textContent = 'Point at the timeline';
    return;
  }
  const lane = hit.lane === undefined ? '' : `, lane ${hit.lane + 1}`;
  pointerReadout.textContent = `Pointing at row ${hit.rowId}, ${dayLabel(hit.instant)}${lane}`;
});

let nextCrewDayId = 1;

// A click on an empty day of the segments row adds a one-day bar there. Any other row only reads out.
gantt.on('timelineActivate', ({ rowId, instant, lane }) => {
  const drawsSegments = dataset.entries.get(rowId)?.read('showDaysOnRow') === true;
  if (!drawsSegments) {
    pointerReadout.textContent = `Clicked row ${rowId}, ${dayLabel(instant)}`;
    return;
  }
  const start = dataset.time.startOf(instant, 'day');
  attemptMutation(() =>
    dataset.entries.add({
      id: `crew-day-${nextCrewDayId++}`,
      name: 'New day',
      parentId: rowId,
      start,
      end: dataset.time.addDays(start, 1),
      props: { hours: 8, worker: 'New', filled: lane !== 1 },
    }),
  );
});
