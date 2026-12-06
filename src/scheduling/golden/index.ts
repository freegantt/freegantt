import { calendarScenarios } from './calendar.golden.js';
import { constraintScenarios } from './constraint.golden.js';
import { conflictScenarios } from './conflict.golden.js';
import { dependencyTypeScenarios } from './dependency-types.golden.js';
import { editScenarios } from './edit.golden.js';
import { followScenarios } from './follow.golden.js';
import type { GoldenScenario } from './scenario.js';
import { workingHoursScenarios } from './working-hours.golden.js';

export const goldenScenarios: readonly GoldenScenario[] = Object.freeze([
  ...dependencyTypeScenarios,
  ...editScenarios,
  ...followScenarios,
  ...conflictScenarios,
  ...constraintScenarios,
  ...calendarScenarios,
  ...workingHoursScenarios,
]);
