// scheduling/civil-day — a day as an integer, and the dates that name it. The calendar rules read
// days this way so every answer is point arithmetic that needs no `Date`.

import type { Instant } from '../model/index.js';
import { InvalidWorkingCalendarError } from '../model/index.js';
import type { ZonedTime } from '../time/index.js';

export const DAYS_PER_WEEK = 7;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A day is an integer: days since 1970-01-01 plus 3. Then `day mod 7` is the ISO weekday minus 1,
// and every week starts at a multiple of 7.
const EPOCH_SHIFT = 3;

// Civil-date conversion on whole numbers (proleptic Gregorian). Eras of 400 years, 146097 days each.
// Pure integer math keeps `Date` out of this file, as the time rules require.
const DAYS_PER_ERA = 146_097;
const ERA_YEARS = 400;
const DAYS_FROM_MARCH_1_TO_EPOCH = 719_468;

export interface PlainDate {
  year: number;
  month: number;
  day: number;
}

export function modulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function dayNumber(year: number, month: number, day: number): number {
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / ERA_YEARS);
  const yearOfEra = shiftedYear - era * ERA_YEARS;
  const monthFromMarch = month > 2 ? month - 3 : month + 9;
  const dayOfYear = Math.floor((153 * monthFromMarch + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * DAYS_PER_ERA + dayOfEra - DAYS_FROM_MARCH_1_TO_EPOCH + EPOCH_SHIFT;
}

/** The day that holds `instant` in the Dataset zone. */
export function dayNumberOf(instant: Instant, time: ZonedTime): number {
  const { year, month, day } = time.toPlain(instant);
  return dayNumber(year, month, day);
}

/** The calendar date of a day number. */
export function plainDateOf(dayNumberValue: number): PlainDate {
  const shifted = dayNumberValue - EPOCH_SHIFT + DAYS_FROM_MARCH_1_TO_EPOCH;
  const era = Math.floor(shifted / DAYS_PER_ERA);
  const dayOfEra = shifted - era * DAYS_PER_ERA;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) /
      365,
  );
  const dayOfYear = dayOfEra - (yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthFromMarch = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthFromMarch + 2) / 5) + 1;
  const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
  const year = yearOfEra + era * ERA_YEARS + (month <= 2 ? 1 : 0);
  return { year, month, day };
}

/** The day number of a `'YYYY-MM-DD'` text. A text that is not a real date throws. */
export function readDayNumber(text: string, operation: string): number {
  const match = ISO_DATE.exec(text);
  if (!match)
    throw new InvalidWorkingCalendarError(`"${text}" is not a date. Write it as YYYY-MM-DD.`, operation);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const number = dayNumber(year, month, day);
  const real = plainDateOf(number);
  if (real.year !== year || real.month !== month || real.day !== day) {
    throw new InvalidWorkingCalendarError(`"${text}" is not a real date.`, operation);
  }
  return number;
}
