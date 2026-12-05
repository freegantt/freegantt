// The planner page's Unscheduled list: a place to park an Entry that has no date yet. A bar
// released over the list leaves the schedule (`entryDragOut`), and an item dragged onto the chart
// joins it (`beginExternalDrag`). The list owns what an item is; the library reports only where the
// pointer was released, how long the Entry lasted, and where a drop lands.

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
          textContent: 'Drag a bar here to take it off the schedule, or drag an item onto the chart.',
        }),
      );
      return;
    }
    list.replaceChildren(...items.map(renderItem));
  }

  function renderItem(item: BacklogItem): HTMLLIElement {
    const element = Object.assign(document.createElement('li'), {
      className: 'demo-backlog-item',
      textContent: item.name,
      draggable: false,
    });
    element.addEventListener('pointerdown', (event) => void dragOntoChart(item, event));
    return element;
  }

  /** The drop says where the Entry goes. The list writes it, because core writes nothing. */
  async function dragOntoChart(item: BacklogItem, event: PointerEvent): Promise<void> {
    const drag = gantt.beginExternalDrag({ event, duration: item.duration, label: item.name });
    const drop = await drag.dropped;
    if (drop === undefined) return;
    dataset.entries.add({
      id: item.id,
      name: item.name,
      ...(item.props === undefined ? {} : { props: item.props }),
      ...drop.place,
      start: drop.start,
      end: drop.end,
    });
    items.splice(items.indexOf(item), 1);
    render();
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
