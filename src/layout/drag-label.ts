// layout/ — the app's text for the Cursor line label while a bar drags (the `dragLabel` option).

import type { Entry, FormatContext, Instant, TreePlace } from '../model/index.js';
import { createZonedTime } from '../time/index.js';
import type { TimeScale, ZonedTime } from '../time/index.js';

/** What a `dragLabel` function knows about the bar drag in flight. It extends `FormatContext`, so
 *  `formatDate(context.end, context)` formats in the Dataset zone and the Gantt locale. */
export interface DragLabelContext extends FormatContext {
  /** The capability the drag uses. `'move'` shifts time, `'resize'` drags one edge, and `'reorder'`
   *  moves the bar to another row. */
  readonly kind: 'move' | 'resize' | 'reorder';
  /** The Entry the user grabbed. */
  readonly entry: Entry;
  /** The grabbed Entry's start, snapped to `gantt.snap`. An Alt release writes the unsnapped date,
   *  and this value stays snapped. */
  readonly start: Instant;
  /** The grabbed Entry's end, snapped to `gantt.snap`. An Alt release writes the unsnapped date,
   *  and this value stays snapped. */
  readonly end: Instant;
  /** The edge the user drags. Set for a resize only. */
  readonly edge?: 'start' | 'end';
  /** Where the grabbed Entry lands in the tree. Set only when the drop changes its tree place. */
  readonly place?: TreePlace;
  /** The Instant under the pointer, snapped. The library text is `formatDate(instant, context)`. */
  readonly instant: Instant;
  /** The Dataset zone, bound once, for day math such as `time.diffDays(start, end)`. */
  readonly time: ZonedTime;
}

/** The app's text for the Cursor line label. `undefined` keeps the library text. `''` hides the
 *  label and keeps the line. */
export type DragLabelResolver = (context: DragLabelContext) => string | undefined;

/** What one bar drag proposes for its grabbed Entry, as the view knows it. */
export interface DragLabelSubject {
  readonly kind: 'move' | 'resize' | 'reorder';
  readonly entry: Entry;
  readonly start: Instant;
  readonly end: Instant;
  readonly edge?: 'start' | 'end';
  readonly place?: TreePlace;
}

/** The context a `dragLabel` function reads, for the Cursor line at `instant`. */
export function dragLabelContext(
  subject: DragLabelSubject,
  instant: Instant,
  scale: TimeScale,
  locale: Intl.LocalesArgument,
): DragLabelContext {
  return {
    ...subject,
    instant,
    timeZone: scale.timeZone,
    locale,
    time: createZonedTime(scale.timeZone),
  };
}
