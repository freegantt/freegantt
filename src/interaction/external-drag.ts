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
    settle(drop);
  }

  const gesture = createPointerGesture(
    ctx.captureTarget,
    {
      start: () => {
        session = ctx.session({
          duration: options.duration,
          ...(options.label === undefined ? {} : { label: options.label }),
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
  }

  function onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== event.pointerId) return;
    if (!gesture.up(e)) end(undefined);
  }

  function onPointerCancel(e: PointerEvent): void {
    if (e.pointerId !== event.pointerId) return;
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
