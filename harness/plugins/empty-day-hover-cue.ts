// harness/plugins/ — written as a third party would: everything below comes from 'freegantt'.
// The plugin draws a dashed one-day cell under the mouse on an empty day. It tells the user that a
// click there can add something. `ctx.gantt.hitTest` names the day, and `ctx.view.refreshDecorations`
// repaints the cue when the day changes. A bar, a touch and a point outside the timeline show no cue.
import { definePlugin } from 'freegantt';
import type { Instant, RowId } from 'freegantt';

interface HoveredDay {
  readonly rowId: RowId;
  readonly start: Instant;
  readonly end: Instant;
}

export function emptyDayHoverCue(options: { className: string; offersAdd: (rowId: RowId) => boolean }) {
  return definePlugin({
    id: 'demo.emptyDayHoverCue',
    view(ctx) {
      let hovered: HoveredDay | undefined;
      let pending: { x: number; y: number; isTouch: boolean } | undefined;
      let frame: number | undefined;

      const show = (next: HoveredDay | undefined): void => {
        if (next?.rowId === hovered?.rowId && next?.start === hovered?.start) return;
        hovered = next;
        ctx.view.refreshDecorations();
      };

      const dayUnderPoint = (point: { x: number; y: number; isTouch: boolean }): HoveredDay | undefined => {
        if (point.isTouch) return undefined;
        const hit = ctx.gantt.hitTest(point.x, point.y);
        if (hit?.pane !== 'timeline' || hit.rowId === undefined || hit.instant === undefined)
          return undefined;
        if (hit.entryId !== undefined || hit.connectorId !== undefined) return undefined;
        if (!options.offersAdd(hit.rowId)) return undefined;
        const start = ctx.dataset.time.startOf(hit.instant, 'day');
        return { rowId: hit.rowId, start, end: ctx.dataset.time.addDays(start, 1) };
      };

      // One hit test per animation frame, however many pointer events came in.
      const settle = (): void => {
        frame = undefined;
        if (pending !== undefined) show(dayUnderPoint(pending));
      };

      ctx.view.onDomEvent('pointermove', (event) => {
        pending = { x: event.clientX, y: event.clientY, isTouch: event.pointerType === 'touch' };
        frame ??= requestAnimationFrame(settle);
      });
      ctx.view.onDomEvent('pointerout', (event) => {
        const leftTheGantt =
          !(event.relatedTarget instanceof Node) || !ctx.view.dom.owns(event.relatedTarget);
        if (!leftTheGantt) return;
        pending = undefined;
        show(undefined);
      });
      ctx.disposables.add(() => {
        if (frame !== undefined) cancelAnimationFrame(frame);
      });

      ctx.view.registerDecoration('overBars', () =>
        hovered === undefined
          ? []
          : [
              {
                kind: 'rowSpan',
                rowId: hovered.rowId,
                start: hovered.start,
                end: hovered.end,
                class: options.className,
              },
            ],
      );
    },
  });
}
