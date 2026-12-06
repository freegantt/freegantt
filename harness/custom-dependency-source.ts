// A Dependency source the app supplies. The app keeps its Dependencies in its own array. One plugin
// hands that array to the Dataset, `scheduling()` schedules from it, and `entryDependencies()` is
// not installed.
import { mountHarnessChrome } from './harness-nav.js';
import { Dataset, Gantt, entryId, scheduling } from 'freegantt';
import type { Dependency, EntryInput } from 'freegantt';
import { mountPageBrief } from './docs/page-brief.js';
import { appDependencies } from './plugins/app-dependencies.js';

mountHarnessChrome();
mountPageBrief(document.querySelector<HTMLDivElement>('#page-brief')!, 'custom-dependency-source');

// Three tasks start on the same day, so each added Dependency has a successor to move.
const entries: readonly EntryInput[] = [
  { id: 'dig', name: 'Dig', start: '2026-03-02T00:00:00Z', end: '2026-03-06T00:00:00Z' },
  { id: 'pour', name: 'Pour', start: '2026-03-02T00:00:00Z', end: '2026-03-05T00:00:00Z' },
  { id: 'frame', name: 'Frame', start: '2026-03-02T00:00:00Z', end: '2026-03-07T00:00:00Z' },
];

const noLag = { value: 0, unit: 'day' } as const;
const waiting: Dependency[] = [
  { id: 'dig-pour', fromId: entryId('dig'), toId: entryId('pour'), type: 'FS', lag: noLag },
  { id: 'pour-frame', fromId: entryId('pour'), toId: entryId('frame'), type: 'FS', lag: noLag },
];

// The app's own array, outside any plugin store. The plugin order does not matter.
const app = appDependencies([]);
const dataset = new Dataset({
  entries,
  timeZone: 'UTC',
  plugins: [scheduling({ successorMoves: 'pushOnly' }), app.plugin],
});

const gantt = new Gantt({
  container: '#gantt',
  dataset,
  range: 'fitDataset',
  gridWidth: 'fitColumns',
  a11yLabel: 'Custom Dependency source Gantt',
});

declare global {
  interface Window {
    __dataset: Dataset;
    __gantt: Gantt;
  }
}
window.__dataset = dataset;
window.__gantt = gantt;

const readout = document.querySelector<HTMLSpanElement>('#dependency-readout')!;
const button = document.querySelector<HTMLButtonElement>('#add-dependency-btn')!;

function showDependencies(): void {
  const list = app.all();
  readout.innerHTML = `Dependencies: <b>${list.length}</b> — ${list.map((d) => d.id).join(', ')}`;
  button.disabled = waiting.length === 0;
}
showDependencies();

// What happens on a press? The app adds one Dependency to its array, and the source fires its change.
button.addEventListener('click', () => {
  const next = waiting.shift();
  if (next) app.add(next);
  showDependencies();
});
