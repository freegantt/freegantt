---
status: accepted — ruled 2026-12-05 by the owner. Follows [ADR 0044](0044-row-height-is-a-resolver.md).
decided: The browser measures each Lane's label. Lane height = max(`--fg-lane-height`, label height + padding). The app sets no height.
open: none.
---

# The browser measures lane height

## Decision

- A hidden copy of the label has the bar style class and the bar width.
- A label wraps to 2 lines by default. An app can raise this limit.
- A row is measured again when its label, bar width, fonts or CSS change, or when it comes near the view.
- A far row keeps its last height after zoom.
- The top visible row stays in place. The fast-scroll test decides if this stays.
- `RowHeightContext.laneHeight` gives the measured value.

## Options rejected

- **A `laneHeight` callback.** The app cannot know how the text wraps.
