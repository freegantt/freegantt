// `e2e/cursor-line-label.spec.ts`'s own fixture: a plain chart that the spec themes with the
// Cursor line colour tokens.

import { Gantt, Dataset, MS } from 'freegantt';
import type { EntryInput } from 'freegantt';

const ORIGIN = new Date('2026-01-05T00:00:00Z');
const at = (days: number): Date => new Date(ORIGIN.getTime() + days * MS.DAY);

const entries: EntryInput[] = [
  { id: 'first', name: 'First', start: at(2), end: at(9) },
  { id: 'second', name: 'Second', start: at(4), end: at(12) },
];

const dataset = new Dataset({ entries, timeZone: 'UTC' });

new Gantt({
  container: '#gantt',
  dataset,
  range: { start: ORIGIN, end: at(20) },
  a11yLabel: 'Cursor line label',
});
