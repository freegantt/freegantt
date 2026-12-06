// interaction/ — the pointer stream behind `Gantt.beginExternalDrag`. The press starts on the app's own
// element, so the Gantt's panes never see it: this file listens on the document for the rest of the
// gesture, and hands every answer about dates and rows to the `ExternalDragSession` it drives.

import { createPointerGesture, isPrimaryButton } from './pointer-gesture.js';
import type { ClientPoint } from '../model/index.js';
import type {
  ExternalDrag,
  ExternalDragContext,
  ExternalDragOptions,
  ExternalDragSession,
  ExternalDrop,
} from '../view/index.js';

const pointOf = (e: PointerEvent): ClientPoint => ({ x: e.clientX, y: e.clientY });

/** Starts one external drag from the app's own `pointerdown`. The drag ends once: on a release, on
 *  Escape, on a `pointercancel`, or on `cancel()`. */
export function beginExternalDragStream(
  ctx: ExternalDragContext,
  options: ExternalDragOptions,
): ExternalDrag {
  const { event } = options;
  let settle!: (drop: ExternalDrop | undefined) => void;
  const dropped = new Promise<ExternalDrop | undefined>((resolve) => {
    settle = resolve;
  });
  if (!isPrimaryButton(event)) {
    settle(undefined);
    return { dropped, cancel: () => undefined };
  }

  const doc = ctx.captureTarget.ownerDocument;
  const win = doc.defaultView ?? window;
  let session: ExternalDragSession | undefined;
  let armed = false;
  let ended = false;
  let released = false;

  function end(drop: ExternalDrop | undefined): void {
    if (ended) return;
    ended = true;
    doc.removeEventListener('pointermove', onPointerMove, true);
    doc.removeEventListener('pointerup', onPointerUp, true);
    doc.removeEventListener('pointercancel', onPointerCancel, true);
    doc.removeEventListener('touchmove', onTouchMove, true);
    win.removeEventListener('keydown', onKeyDown, true);
    gesture.detach();
    session?.cancel();
    session = undefined;
    if (!released) holdBackRelease();
    settle(drop);
  }

  /** The press is the app's, so a move or release inside the Gantt must not reach its click path. That
   *  path would select, or clear the Selection, for a press it never saw begin. */
  function keepFromGantt(e: Event): void {
    if (e.target instanceof Node && ctx.container.contains(e.target)) e.stopPropagation();
  }

  /** The drag ended with the button still down. The release that follows is the app's, so the Gantt
   *  never sees it. The next press ends this hold, in case the release never came. */
  function holdBackRelease(): void {
    const onRelease = (e: PointerEvent): void => {
      if (e.pointerId !== event.pointerId) return;
      keepFromGantt(e);
      stopHolding();
    };
    const stopHolding = (): void => {
      doc.removeEventListener('pointerup', onRelease, true);
      doc.removeEventListener('pointercancel', stopHolding, true);
      doc.removeEventListener('pointerdown', stopHolding, true);
    };
    doc.addEventListener('pointerup', onRelease, true);
    doc.addEventListener('pointercancel', stopHolding, true);
    doc.addEventListener('pointerdown', stopHolding, true);
  }

  const gesture = createPointerGesture(
    ctx.captureTarget,
    {
      start: () => {
        session = ctx.session({
          duration: options.duration,
          ...(options.label === undefined ? {} : { label: options.label }),
          ...(options.snap === undefined ? {} : { snap: options.snap }),
        });
        armed = true;
        return true;
      },
      move: (e) => session?.preview(pointOf(e), { suspendSnap: e.altKey }),
      commit: (e) => {
        const drop = session?.commit(pointOf(e), { suspendSnap: e.altKey });
        session = undefined;
        end(drop);
      },
      cancel: () => end(undefined),
    },
    { arm: 'xy' },
  );

  function onPointerMove(e: PointerEvent): void {
    if (e.pointerId !== event.pointerId) return;
    // No button held before the drag armed: the release happened where no event reached the page.
    if (!armed && e.buttons === 0) {
      end(undefined);
      return;
    }
    gesture.move(e);
    if (armed) keepFromGantt(e);
  }

  function onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== event.pointerId) return;
    released = true;
    keepFromGantt(e);
    if (!gesture.up(e)) end(undefined);
  }

  function onPointerCancel(e: PointerEvent): void {
    if (e.pointerId !== event.pointerId) return;
    released = true;
    gesture.pointercancel(e);
    end(undefined);
  }

  // A touch drag that armed must not also scroll the page under the finger.
  function onTouchMove(e: Event): void {
    if (armed && e.cancelable) e.preventDefault();
  }

  // Window capture runs before the Gantt's own keydown listeners, so an armed Escape never reaches the
  // Selection clear.
  function onKeyDown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    if (gesture.escape()) {
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    end(undefined);
  }

  doc.addEventListener('pointermove', onPointerMove, true);
  doc.addEventListener('pointerup', onPointerUp, true);
  doc.addEventListener('pointercancel', onPointerCancel, true);
  doc.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  win.addEventListener('keydown', onKeyDown, true);
  gesture.down(event);

  return { dropped, cancel: () => end(undefined) };
}
