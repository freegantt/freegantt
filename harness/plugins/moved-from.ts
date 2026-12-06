// harness/plugins/ — written as if by a third party: everything below comes from 'freegantt'.
// Dogfoods the `entrySpan` half of `DecorationInput`: the library knows nothing about moves, so
// this plugin owns that idea and hands the library one generic span per moved Entry.

import { definePlugin } from 'freegantt';
import type { EntryId, Instant } from 'freegantt';

interface Dates {
  start: Instant;
  end: Instant;
}

/** Paints where a bar sat when the page loaded, in that Entry's own Lane, so a reader sees the move. */
export function movedFromOutline() {
  return definePlugin({
    id: 'demo.movedFromOutline',
    view(ctx) {
      const original = new Map<EntryId, Dates>();
      for (const entry of ctx.dataset.entries.all) {
        // A parent's dates roll up from its children, so only a leaf records a move of its own.
        if (!entry.hasChildren && entry.start !== undefined && entry.end !== undefined) {
          original.set(entry.id, { start: entry.start, end: entry.end });
        }
      }

      ctx.view.registerDecoration('underBars', ({ rows }) =>
        rows.flatMap((row) =>
          row.entryIds.flatMap((id) => {
            const was = original.get(id);
            const entry = ctx.dataset.entries.get(id);
            const moved = was !== undefined && (entry?.start !== was.start || entry?.end !== was.end);
            return moved
              ? [
                  {
                    kind: 'entrySpan' as const,
                    entryId: id,
                    start: was.start,
                    end: was.end,
                    class: 'demo-moved-from',
                  },
                ]
              : [];
          }),
        ),
      );
    },
  });
}
