import { describe, expect, it } from 'vitest';
import { entryId } from '../model/index.js';
import { createZonedTime } from '../time/index.js';
import { goldenScenarios } from '../scheduling/golden/index.js';
import { toRequest } from '../scheduling/golden/scenario.js';
import type { GoldenScenario } from '../scheduling/golden/scenario.js';
import { schedule } from '../scheduling/schedule.js';
import type { ScheduleCalendar } from '../scheduling/schedule-request.js';
import { calendar } from '../extensions/features/calendar.js';

/** The calendars of a scenario, built with `calendar()` instead of `workingCalendar()`. */
function pluginCalendarsOf(scenario: GoldenScenario): ScheduleCalendar | undefined {
  const named = scenario.calendars;
  if (!named) return undefined;
  const built = new Map(Object.entries(named.named).map(([name, options]) => [name, calendar(options)]));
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

describe('every golden scenario with a calendar', () => {
  it.each(
    goldenScenarios
      .filter((scenario) => scenario.calendars)
      .map((scenario) => [scenario.name, scenario] as const),
  )('%s gives the same answer with calendar() as with workingCalendar()', (_name, scenario) => {
    const request = toRequest(scenario);
    const calendarFromPlugin = pluginCalendarsOf(scenario);

    expect(schedule({ ...request, ...(calendarFromPlugin ? { calendar: calendarFromPlugin } : {}) })).toEqual(
      schedule(request),
    );
  });
});
