import { describe, expect, it } from 'vitest';
import { Dataset, Gantt, calendar, entryId } from './index.js';
import type { EntryInput } from './index.js';

const OFFICE = {
  workdays: [1, 2, 3, 4, 5],
  hours: [
    { from: '08:00', to: '12:00' },
    { from: '13:00', to: '17:00' },
  ],
} as const;

// 2026-12-07 is a Monday.
function mount(entries: readonly EntryInput[], withCalendar = true) {
  const office = calendar(OFFICE);
  const dataset = new Dataset({
    entries,
    timeZone: 'UTC',
    ...(withCalendar ? { plugins: [office] } : {}),
  });
  const container = document.createElement('div');
  const gantt = new Gantt({ container, dataset });
  const timeline = container.querySelector<HTMLElement>('.fg-timeline-pane')!;
  const nudge = (key = 'ArrowRight') =>
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  const datesOf = (id: string) => {
    const entry = dataset.entries.get(entryId(id))!;
    return [dataset.time.toPlain(entry.start!), dataset.time.toPlain(entry.end!)];
  };
  return { office, dataset, gantt, nudge, datesOf };
}

const { time } = new Dataset({ entries: [], timeZone: 'UTC' });
const plain = (text: string) => time.toPlain(time.toInstant(text));

describe('a Gantt with a working-time snap', () => {
  it('moves one working hour on one keyboard nudge', () => {
    const { office, gantt, nudge, datesOf } = mount([
      { id: 'a', name: 'a', start: '2026-12-07T11:00:00Z', end: '2026-12-07T12:00:00Z' },
    ]);
    gantt.snap = office.workingTimeSnap({ unit: 'hour' });
    gantt.selectedEntryIds = [entryId('a')];

    nudge();

    expect(datesOf('a')).toEqual([plain('2026-12-07T13:00:00'), plain('2026-12-07T14:00:00')]);
    gantt.destroy();
  });

  it('moves two selected bars one workday and keeps them two hours apart', () => {
    const { office, gantt, nudge, datesOf } = mount([
      { id: 'a', name: 'a', start: '2026-12-07T08:00:00Z', end: '2026-12-07T09:00:00Z' },
      { id: 'b', name: 'b', start: '2026-12-07T10:00:00Z', end: '2026-12-07T11:00:00Z' },
    ]);
    gantt.snap = office.workingTimeSnap({ unit: 'day' });
    gantt.selectedEntryIds = [entryId('a'), entryId('b')];

    nudge();

    expect(datesOf('a')).toEqual([plain('2026-12-08T08:00:00'), plain('2026-12-08T09:00:00')]);
    expect(datesOf('b')).toEqual([plain('2026-12-08T10:00:00'), plain('2026-12-08T11:00:00')]);
    gantt.destroy();
  });

  it("stays off until the app sets it: installing calendar() leaves gantt.snap at 'none'", () => {
    const { gantt } = mount([{ id: 'a', name: 'a', start: '2026-12-07', end: '2026-12-08' }]);
    expect(gantt.snap).toBe('none');
    gantt.destroy();
  });
});
