---
status: accepted — ruled 2026-12-05 by the owner.
decided: The working calendar is a plugin. Core has no calendar rules. It covers workdays, hours, holidays and dated hours. Scheduling counts durations in working hours.
open: none.
---

# The working calendar is a plugin

## Decision

- `calendar({ workdays, hours, holidays, datedHours })`. Each part except `workdays` is optional.
- Dated hours replace one day's hours, for example 24 Dec 08:00–12:00. MS Project and Primavera P6 do the same.
- Overlapping hours throw an error when the plugin starts.
- `scheduling()` reads working hours from the calendar.

## Options rejected

- **Calendar in core.** Apps without a calendar would pay for one.
- **Whole-day holidays only.** Hour-based plans need part days.
