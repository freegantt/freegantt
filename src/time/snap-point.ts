// time/ — where one point lands under any snap, a step snap included.

import type { Instant } from '../model/index.js';
import { isStepSnap, snapInstant } from './snap.js';
import type { SnapUnit } from './snap.js';
import { createZonedTime } from './zoned-time.js';

/** Where a point with no Entry lands in `zone`: the Cursor line and the start of a dropped Entry. A
 *  step snap lands it through its own `land`, and leaves it where it is when it has none. Any other
 *  snap lands it as `snapInstant` does. */
export function snapPoint(zone: string, at: Instant, snap: SnapUnit): Instant {
  if (isStepSnap(snap)) return snap.land?.(at, createZonedTime(zone)) ?? at;
  return snapInstant(zone, at, snap);
}
