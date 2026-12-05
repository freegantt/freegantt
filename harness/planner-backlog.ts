// The planner page's Unscheduled list: a place to park an Entry that has no date yet. A bar
// released over the list leaves the schedule (`entryDragOut`). The list owns what an item is; the
// library reports only where the pointer was released and how long the Entry lasted.

import type { Dataset, Duration, Entry, Gantt } from 'freegantt';
import type { PlannerEntryProps } from '../fixtures/planner-dataset.js';

export interface PlannerBacklogOptions {
  gantt: Gantt;
  dataset: Dataset<PlannerEntryProps>;
  container: HTMLElement;
}

/** One Entry waiting outside the schedule. It keeps what `entries.add` needs to bring it back. */
interface BacklogItem {
  readonly id: string;
  readonly name: string;
  readonly props: PlannerEntryProps | undefined;
  readonly duration: Duration;
}

export function mountPlannerBacklog({ gantt, dataset, container }: PlannerBacklogOptions): void {
  const title = Object.assign(document.createElement('h2'), {
    className: 'demo-backlog-title',
    textContent: 'Unscheduled',
  });
  const list = Object.assign(document.createElement('ul'), { className: 'demo-backlog-list' });
  container.replaceChildren(title, list);
  const items: BacklogItem[] = [];

  function render(): void {
    if (items.length === 0) {
      list.replaceChildren(
        Object.assign(document.createElement('li'), {
          className: 'demo-backlog-empty',
          textContent: 'Drag a bar here to take it off the schedule.',
        }),
      );
      return;
    }
    list.replaceChildren(
      ...items.map((item) =>
        Object.assign(document.createElement('li'), {
          className: 'demo-backlog-item',
          textContent: item.name,
        }),
      ),
    );
  }

  /** A phase carries its children, and a list item holds one Entry, so a phase stays on the chart. */
  function takeOffSchedule(entry: Entry<PlannerEntryProps>, duration: Duration): void {
    if (entry.hasChildren) return;
    items.push({ id: entry.id, name: entry.name, props: entry.toInput().props, duration });
    dataset.entries.remove(entry.id);
    render();
  }

  gantt.on('entryDragOut', ({ entry, at, duration }) => {
    if (!container.contains(document.elementFromPoint(at.x, at.y))) return;
    const stored = dataset.entries.get(entry.id);
    if (stored !== undefined) takeOffSchedule(stored, duration);
  });
  render();
}
