import { describe, expect, it } from 'vitest';
import { entryId } from '../model/index.js';
import { createZonedTime } from '../time/index.js';
import { goldenScenarios } from '../scheduling/golden/index.js';
import { toRequest } from '../scheduling/golden/scenario.js';
import type { GoldenScenario } from '../scheduling/golden/scenario.js';
import { schedule } from '../scheduling/schedule.js';
import type { ScheduleCalendar } from '../scheduling/schedule-request.js';
import { calendar } from '../extensions/features/calendar.js';
import { workingCalendar } from '../scheduling/working-calendar.js';
import type { CalendarOptions, WorkingCalendar } from '../scheduling/working-calendar.js';

type MakeCalendar = (options: CalendarOptions) => WorkingCalendar;

/** The calendars of a scenario, each built with `make`. */
function calendarsOf(scenario: GoldenScenario, make: MakeCalendar): ScheduleCalendar | undefined {
  const named = scenario.calendars;
  if (!named) return undefined;
  const built = new Map(Object.entries(named.named).map(([name, options]) => [name, make(options)]));
  const base = named.calendar === undefined ? undefined : built.get(named.calendar);
  return {
    time: createZonedTime('UTC'),
    ...(base === undefined ? {} : { calendar: base }),
    ofEntry: new Map(
      Object.entries(named.ofEntry ?? {}).flatMap(([id, name]) => {
        const own = built.get(name);
        return own === undefined ? [] : [[entryId(id), own] as const];
      }),
    ),
  };
}

/** `workingCalendar()` takes workdays and holidays only. */
const takesOnlyDaysAndHolidays = (options: CalendarOptions): boolean =>
  options.hours === undefined && options.dayOverrides === undefined && options.dayLength === undefined;

const withCalendars = goldenScenarios.filter((scenario) => scenario.calendars);
const dayScenarios = withCalendars.filter((scenario) =>
  Object.values(scenario.calendars?.named ?? {}).every(takesOnlyDaysAndHolidays),
);
const hourScenarios = withCalendars.filter((scenario) => !dayScenarios.includes(scenario));

const scheduleWith = (scenario: GoldenScenario, make: MakeCalendar) => {
  const request = toRequest(scenario);
  const calendars = calendarsOf(scenario, make);
  return schedule({ ...request, ...(calendars ? { calendar: calendars } : {}) });
};

describe('every golden scenario with workdays and holidays only', () => {
  it.each(dayScenarios.map((scenario) => [scenario.name, scenario] as const))(
    '%s gives the same answer with calendar() as with workingCalendar()',
    (_name, scenario) => {
      expect(scheduleWith(scenario, calendar)).toEqual(
        scheduleWith(scenario, ({ workdays, holidays }) =>
          workingCalendar(holidays === undefined ? { workdays } : { workdays, holidays }),
        ),
      );
    },
  );
});

describe('every golden scenario with working hours', () => {
  it.each(hourScenarios.map((scenario) => [scenario.name, scenario] as const))(
    '%s gives the same answer with calendar() as with the calendar the golden runner builds',
    (_name, scenario) => {
      expect(scheduleWith(scenario, calendar)).toEqual(schedule(toRequest(scenario)));
    },
  );
});
