---
status: accepted — ruled 2026-12-05 by the owner.
decided: `snap` takes one step with a unit: day, hour or minute. A working-time snap is opt-in. Only the app sets it.
open: none.
---

# Snap steps by a unit

## Decision

- `snap: { unit: 'day' | 'hour' | 'minute', increment }`, `'tick'` or `'none'`. This is unchanged.
- `snap: calendar.workingTimeSnap({ unit, increment })` snaps to working time.
- No preset turns on working-time snap.
- A drop on a day off moves to the next work start.

## Options rejected

- **One snap kind for each unit.** It gives three options for one idea.
- **Working-time snap by default.** An app without a calendar would see dates move.
