// view/ — what a drag snaps to. One answer for a bar drag and an external drag, so the two can never
// disagree about the unit.

import type { SnapSetting, SnapUnit, ViewPreset } from '../layout/index.js';

/** The unit a drag snaps to. A `'tick'` snap resolves to the showing preset's own tick unit. Alt
 *  (`suspendSnap`) always wins and holds snapping off. Which setting arrives here, the Gantt's own or
 *  the preset's, is the shell's answer. */
export function resolveSnapUnit(
  snap: SnapSetting,
  preset: ViewPreset,
  suspendSnap: boolean | undefined,
): SnapUnit {
  if (suspendSnap) return 'none';
  if (snap === 'none') return 'none';
  if (snap === 'tick') return { unit: preset.tickUnit, increment: preset.tickIncrement };
  return snap;
}
