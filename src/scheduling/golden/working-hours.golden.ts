// Hand-worked answers for a calendar that states hours, under both meanings of one day.
// Mon-Fri work 08:00-12:00 and 13:00-17:00, so a workday is 8 hours. Friday 2026-12-11 works 08:00-12:00
// (a part day). Saturday 2026-12-12 works 08:00-12:00 (an extra day). Day 20794 is Monday 2026-12-07.
import type { DayLength } from '../working-calendar.js';
import type { GoldenCalendars, GoldenEntry, GoldenScenario } from './scenario.js';

const MON = 20794;
const TUE = 20795;
const WED = 20796;
const THU = 20797;
const FRI = 20798;
const SAT = 20799;
const NEXT_MON = 20801;

/** A date and a `'HH:MM'` time, as a count of days. */
function at(dayNumber: number, time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return dayNumber + (hours * 60 + minutes) / 1440;
}

const partDay = () => [{ from: '08:00', to: '12:00' }];

function officeWith(dayLength: DayLength): GoldenCalendars {
  return {
    named: {
      office: {
        workdays: [1, 2, 3, 4, 5],
        hours: [
          { from: '08:00', to: '12:00' },
          { from: '13:00', to: '17:00' },
        ],
        dayOverrides: [
          { date: '2026-12-11', hours: partDay() },
          { date: '2026-12-12', hours: partDay() },
        ],
        dayLength,
      },
    },
    calendar: 'office',
  };
}

const WORKDAY = 'a day is one workday';
const HOURS = 'a day is 8 working hours';

// A predecessor that ends Thursday 17:00 pushes its successor `b`.
const endsThursday = (): GoldenEntry => ['a', at(MON, '08:00'), at(THU, '17:00')];
const endsWednesday = (): GoldenEntry => ['a', at(MON, '08:00'), at(WED, '17:00')];

export const workingHoursScenarios: readonly GoldenScenario[] = Object.freeze([
  {
    name: `${WORKDAY}: a successor of a Thursday 17:00 end starts Friday 08:00 and keeps half a workday`,
    entries: [endsThursday(), ['b', at(MON, '08:00'), at(MON, '12:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith('workday'),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(FRI, '08:00')],
        ['b', 'end', at(MON, '12:00'), at(FRI, '10:00')],
      ],
    },
  },
  {
    name: `${HOURS}: a successor of a Thursday 17:00 end starts Friday 08:00 and keeps 4 hours`,
    entries: [endsThursday(), ['b', at(MON, '08:00'), at(MON, '12:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith({ hours: 8 }),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(FRI, '08:00')],
        ['b', 'end', at(MON, '12:00'), at(FRI, '12:00')],
      ],
    },
  },
  {
    name: `${WORKDAY}: a one-day lag from Thursday 17:00 lands on Saturday`,
    entries: [endsThursday(), ['b', at(MON, '08:00'), at(MON, '12:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 1]],
    calendars: officeWith('workday'),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(SAT, '08:00')],
        ['b', 'end', at(MON, '12:00'), at(SAT, '10:00')],
      ],
    },
  },
  {
    name: `${HOURS}: a one-day lag from Thursday 17:00 spends 8 hours of Friday and Saturday`,
    entries: [endsThursday(), ['b', at(MON, '08:00'), at(MON, '12:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 1]],
    calendars: officeWith({ hours: 8 }),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(NEXT_MON, '08:00')],
        ['b', 'end', at(MON, '12:00'), at(NEXT_MON, '12:00')],
      ],
    },
  },
  {
    name: `${WORKDAY}: a two-day successor moved to Thursday ends Friday 12:00`,
    entries: [endsWednesday(), ['b', at(MON, '08:00'), at(TUE, '17:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith('workday'),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(THU, '08:00')],
        ['b', 'end', at(TUE, '17:00'), at(FRI, '12:00')],
      ],
    },
  },
  {
    name: `${HOURS}: a 16-hour successor moved to Thursday ends Saturday 12:00`,
    entries: [endsWednesday(), ['b', at(MON, '08:00'), at(TUE, '17:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith({ hours: 8 }),
    expected: {
      patch: [
        ['b', 'start', at(MON, '08:00'), at(THU, '08:00')],
        ['b', 'end', at(TUE, '17:00'), at(SAT, '12:00')],
      ],
    },
  },
  {
    name: `${WORKDAY}: a 3-hour successor moved to Friday keeps 3/8 of that day`,
    entries: [endsThursday(), ['b', at(MON, '10:00'), at(MON, '14:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith('workday'),
    expected: {
      patch: [
        ['b', 'start', at(MON, '10:00'), at(FRI, '08:00')],
        ['b', 'end', at(MON, '14:00'), at(FRI, '09:30')],
      ],
    },
  },
  {
    name: `${HOURS}: a 3-hour successor moved to Friday keeps 3 hours`,
    entries: [endsThursday(), ['b', at(MON, '10:00'), at(MON, '14:00')]],
    dependencies: [['d1', 'a', 'b', 'FS', 0]],
    calendars: officeWith({ hours: 8 }),
    expected: {
      patch: [
        ['b', 'start', at(MON, '10:00'), at(FRI, '08:00')],
        ['b', 'end', at(MON, '14:00'), at(FRI, '11:00')],
      ],
    },
  },
  ...(
    [
      [WORKDAY, 'workday'],
      [HOURS, { hours: 8 }],
    ] as const
  ).map(([label, dayLength]): GoldenScenario => ({
    name: `${label}: a calendar with no hours counts as in 0.3.0`,
    entries: [
      ['a', 0, 1],
      ['b', 1, 2],
    ],
    dependencies: [['d1', 'a', 'b', 'FS', 1]],
    calendars: { named: { office: { workdays: [1, 2, 3, 4, 5], dayLength } }, calendar: 'office' },
    expected: {
      patch: [
        ['b', 'start', 1, 4],
        ['b', 'end', 2, 5],
      ],
    },
  })),
]);
