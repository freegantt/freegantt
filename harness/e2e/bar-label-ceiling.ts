// A lone bar whose outside label ends just past the range's end. The test places the bar, so the
// label overflows the range by a few px. The axis must grow to hold it, whatever glyphs the label
// holds and whatever word spacing the page gives it. This is `e2e/bar-label-ceiling.spec.ts`'s own
// fixture. The scale keeps one density, so a bar's distance from the range end maps to px.

import { Gantt, Dataset } from 'freegantt';

const RANGE = { start: new Date('2026-01-01T00:00:00Z'), end: new Date('2026-04-01T00:00:00Z') };
const TAIL_DURATION_MS = 20 * 24 * 60 * 60 * 1000;

let current: Gantt | undefined;

/** Replaces the Gantt with one bar named `name`, ending `msBeforeRangeEnd` before the range end. */
function mountTail(name: string, msBeforeRangeEnd: number): void {
  current?.destroy();
  const end = new Date(RANGE.end.getTime() - msBeforeRangeEnd);
  current = new Gantt({
    container: '#gantt',
    dataset: new Dataset({
      entries: [{ id: 'tail', name, start: new Date(end.getTime() - TAIL_DURATION_MS), end }],
      timeZone: 'UTC',
    }),
    range: RANGE,
    preset: 'weekMonthYear',
    fit: 'preset',
    barLabels: { policy: 'outsideOrNone' },
    a11yLabel: 'bar label ceiling',
  });
}

Object.assign(window, { __mountTail: mountTail, __tailDurationMs: TAIL_DURATION_MS });
