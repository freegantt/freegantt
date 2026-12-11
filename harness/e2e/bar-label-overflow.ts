// `barLabels.overflowX`: what a label outside its bar does at the end of a pinned range. Three Gantt
// instances share one dataset and one range. The last bar ends on the range's last instant.
// - `#expand`: the default. The axis grows past the range end to hold the label, and still ends on
//   the pane's right edge.
// - `#clip`: the range stays exact, and `'outsideOrNone'` hides the label.
// - `#painted`: a variant paint puts its own child past the bar's end. The library cannot measure
//   it, so the bar layer clips it at the content edge instead of letting it widen the scroll extent.
// This is `e2e/bar-label-overflow.spec.ts`'s own fixture.

import { Gantt, Dataset } from 'freegantt';
import type { BarLabels, EntryInput, EntryVariant } from 'freegantt';

const RANGE = { start: new Date('2026-01-01T00:00:00Z'), end: new Date('2026-04-01T00:00:00Z') };

const entries: EntryInput[] = [
  {
    id: 'early',
    name: 'Early',
    start: new Date('2026-01-05T00:00:00Z'),
    end: new Date('2026-02-01T00:00:00Z'),
  },
  { id: 'late', name: 'Late finish 18', start: new Date('2026-02-10T00:00:00Z'), end: RANGE.end },
];

function mount(container: string, barLabels: BarLabels, variants: readonly EntryVariant[] = []): Gantt {
  return new Gantt({
    container,
    dataset: new Dataset({ entries, timeZone: 'UTC' }),
    range: RANGE,
    preset: 'weekMonthYear',
    barLabels,
    variants,
    a11yLabel: container,
  });
}

const painted: EntryVariant = {
  name: 'painted-tail',
  when: (entry) => entry.id === 'late',
  paint: () => ({ children: [{ tag: 'span', class: { 'painted-tail': true }, text: 'Overdue 18' }] }),
};

const expand = mount('#expand', { policy: 'outsideOrNone' });
const clip = mount('#clip', { policy: 'outsideOrNone', overflowX: 'clip' });
const paintedGantt = mount('#painted', { policy: 'outsideOrNone' }, [painted]);

Object.assign(window, { __expand: expand, __clip: clip, __painted: paintedGantt });
