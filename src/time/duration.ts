import type { Duration, TimeUnit } from '../model/index.js';
import { isTimeUnit } from './zone.js';

/** Units whose length varies with the calendar, so only a whole count of them has a meaning. */
function isCalendarUnit(unit: TimeUnit): boolean {
  return unit === 'day' || unit === 'week' || unit === 'month' || unit === 'year';
}

/** Can `stepBy` use this duration? A negative or non-finite value, an unknown unit, and a fraction of
 *  a calendar unit all fail. */
export function isUsableDuration(duration: Duration): boolean {
  const { value, unit } = duration;
  if (!isTimeUnit(unit) || !Number.isFinite(value) || value < 0) return false;
  return !isCalendarUnit(unit) || Number.isInteger(value);
}
