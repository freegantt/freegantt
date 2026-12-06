// api/ — the Calendar source port, in a leaf file. A plugin that knows which working calendar an
// Entry follows declares one, and a reader such as `scheduling()` asks it. The reader never imports
// the plugin.

import type { Entry } from '../model/index.js';
import type { WorkingCalendar } from '../scheduling/index.js';

/** The working calendar of each Entry, as `scheduling()` and other readers ask it. */
export interface CalendarSource {
  /** The calendar this Entry follows, or `undefined`: every day then counts as 24 working hours. */
  calendarOf(entry: Entry): WorkingCalendar | undefined;
}
