---
status: accepted — ruled 2026-12-05 by the owner. Amends [ADR 0043](0043-a-lane-is-a-band-inside-a-row.md).
decided: `lanes.height: 'fitLabels'` lets each Lane grow to fit its tallest wrapping Bar label. The library measures the painted label; the consumer never sizes a Lane.
open: none.
---

# A Lane's height fits its labels

A Lane is `--fg-lane-height` tall by default (ADR 0043). With `lanes: { laneCount, laneOf, height: 'fitLabels' }` and `barLabels: { policy: 'inside', wrap: true }`, a label wraps to at most `--fg-bar-label-max-lines` lines, and only its own Lane grows to fit it. The library reads the painted label with a `ResizeObserver`, so fonts and theme CSS count, and the consumer never sizes a Lane. A Row grows only when its labels paint, so Rows in view can move on a scroll up, a sideways pan or a zoom; we accept those jumps, as AG Grid and MUI X do, and track a fix in #719. An explicit `rowHeight` still wins, and nothing changes for a Gantt that does not set `height`. Rejected: canvas text measuring (it does not see CSS), a consumer height function (it makes the consumer size things), and a new label policy value (it widens a released union).
