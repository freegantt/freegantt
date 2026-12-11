import { describe, expect, it } from 'vitest';
import { CALENDAR_ID, calendar } from './index.js';
import type {
  Calendar,
  CalendarOptions,
  DayOverride,
  StepSnap,
  WorkingCalendar,
  WorkingHours,
} from './index.js';

describe('calendar() types', () => {
  it('a Calendar assigns to WorkingCalendar and its snap to StepSnap', () => {
    const office: Calendar = calendar({ workdays: [1, 2, 3, 4, 5] });
    const asValue: WorkingCalendar = office;
    const snap: StepSnap = office.workingTimeSnap({ unit: 'hour' });
    expect([asValue, typeof snap.shift, CALENDAR_ID]).toEqual([office, 'function', 'freegantt.calendar']);
  });

  it('names the hours and the dated hours', () => {
    const hours: WorkingHours = { from: '08:00', to: '17:00' };
    const dayOverride: DayOverride = { date: '2026-12-24', hours: [hours] };
    const options: CalendarOptions = { workdays: [1], hours: [hours], dayOverrides: [dayOverride] };
    expect(options.dayOverrides).toHaveLength(1);
  });

  it('refuses a unit that is not day, hour or minute at compile time', () => {
    // @ts-expect-error a working-time snap counts days, hours or minutes
    const snap = () => calendar({ workdays: [1] }).workingTimeSnap({ unit: 'week' });
    expect(snap).toThrow();
  });
});
