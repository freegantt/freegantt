import { describe, expect, it, vi } from 'vitest';
import { createPointerGesture, crossesDragThreshold } from './pointer-gesture.js';
import type { DragAxis, PointerGestureCallbacks } from './pointer-gesture.js';

const DRAG_THRESHOLD_PX = 4;
const LONG_PRESS_MS = 400;

function mockPointerCapture(el: HTMLElement): {
  setCapture: ReturnType<typeof vi.fn>;
  releaseCapture: ReturnType<typeof vi.fn>;
} {
  const setCapture = vi.fn();
  const releaseCapture = vi.fn();
  el.setPointerCapture = setCapture;
  el.releasePointerCapture = releaseCapture;
  return { setCapture, releaseCapture };
}

function down(clientX: number, mods: Partial<PointerEventInit> = {}): PointerEvent {
  return new PointerEvent('pointerdown', { clientX, clientY: 0, pointerId: 1, ...mods });
}

function move(clientX: number, mods: Partial<PointerEventInit> = {}): PointerEvent {
  return new PointerEvent('pointermove', { clientX, clientY: 0, pointerId: 1, ...mods });
}

function up(clientX: number, mods: Partial<PointerEventInit> = {}): PointerEvent {
  return new PointerEvent('pointerup', { clientX, clientY: 0, pointerId: 1, ...mods });
}

function makeCallbacks(overrides: Partial<PointerGestureCallbacks> = {}): {
  callbacks: PointerGestureCallbacks;
  calls: string[];
  moveDeltas: readonly [number, number][];
  moveAxes: readonly DragAxis[];
  commitAxes: readonly DragAxis[];
} {
  const calls: string[] = [];
  const moveDeltas: [number, number][] = [];
  const moveAxes: DragAxis[] = [];
  const commitAxes: DragAxis[] = [];
  const callbacks: PointerGestureCallbacks = {
    start: () => {
      calls.push('start');
      return true;
    },
    move: (_e, dxPx, dyPx, axis) => {
      calls.push('move');
      moveDeltas.push([dxPx, dyPx]);
      moveAxes.push(axis);
    },
    commit: (_e, _dxPx, _dyPx, axis) => {
      calls.push('commit');
      commitAxes.push(axis);
    },
    cancel: () => calls.push('cancel'),
    ...overrides,
  };
  return { callbacks, calls, moveDeltas, moveAxes, commitAxes };
}

describe('crossesDragThreshold', () => {
  it('is false under 4 px and true at 4 px', () => {
    expect(crossesDragThreshold(3, 0)).toBe(false);
    expect(crossesDragThreshold(0, -3)).toBe(false);
    expect(crossesDragThreshold(4, 0)).toBe(true);
    expect(crossesDragThreshold(0, 4)).toBe(true);
  });

  it('reads the straight-line distance', () => {
    expect(crossesDragThreshold(3, 3)).toBe(true); // about 4.24 px
    expect(crossesDragThreshold(2, 2)).toBe(false); // about 2.83 px
  });
});

describe('createPointerGesture — mouse/pen threshold (D-S3-5)', () => {
  it('does not arm below the drag threshold', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX - 1, { pointerType: 'mouse' }));

    expect(calls).toEqual([]);
  });

  it('arms once movement crosses the drag threshold, then reports commit on pointerup', () => {
    const pane = document.createElement('div');
    const { setCapture, releaseCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    expect(calls).toEqual(['start', 'move']);
    expect(setCapture).toHaveBeenCalledWith(1);

    const wasDrag = drag.up(up(DRAG_THRESHOLD_PX + 5, { pointerType: 'mouse' }));
    expect(wasDrag).toBe(true);
    expect(calls).toEqual(['start', 'move', 'commit']);
    expect(releaseCapture).toHaveBeenCalledWith(1);
  });

  it('a pointerup before the threshold arms reports no drag and calls no callback', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    const wasDrag = drag.up(up(1, { pointerType: 'mouse' }));

    expect(wasDrag).toBe(false);
    expect(calls).toEqual([]);
  });

  it('start() returning false refuses arming — no capture taken, no move/commit follow', () => {
    const pane = document.createElement('div');
    const { setCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks({ start: () => false });
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    const wasDrag = drag.up(up(DRAG_THRESHOLD_PX + 5, { pointerType: 'mouse' }));

    expect(wasDrag).toBe(false);
    expect(calls).toEqual([]);
    expect(setCapture).not.toHaveBeenCalled();
  });
});

describe('createPointerGesture — a pointer the browser no longer tracks', () => {
  it('ends the gesture and cancels when the capture throws on a mouse arm', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    pane.setPointerCapture = () => {
      throw new DOMException('no such pointer', 'NotFoundError');
    };
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    expect(() => drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }))).not.toThrow();
    drag.move(move(DRAG_THRESHOLD_PX + 9, { pointerType: 'mouse' }));

    expect(calls).toEqual(['start', 'cancel']);
  });

  it('ends the gesture and cancels when the capture throws on a touch long-press', () => {
    vi.useFakeTimers();
    try {
      const pane = document.createElement('div');
      pane.setPointerCapture = () => {
        throw new DOMException('no such pointer', 'NotFoundError');
      };
      pane.releasePointerCapture = vi.fn();
      const { callbacks, calls } = makeCallbacks();
      const drag = createPointerGesture(pane, callbacks);

      drag.down(down(0, { pointerType: 'touch' }));
      expect(() => vi.advanceTimersByTime(LONG_PRESS_MS)).not.toThrow();

      expect(calls).toEqual(['start', 'cancel']);
      expect(drag.up(up(0, { pointerType: 'touch' }))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createPointerGesture — arms on travel over either axis (#425)', () => {
  it('a pure vertical move past the threshold arms and reports dyPx', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls, moveDeltas } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    drag.move(
      new PointerEvent('pointermove', { clientX: 0, clientY: 5, pointerId: 1, pointerType: 'mouse' }),
    );

    expect(calls).toEqual(['start', 'move']);
    expect(moveDeltas).toEqual([[0, 5]]);
  });

  it('a 3px diagonal move (hypot below the threshold) does not arm', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    // hypot(2, 2) ≈ 2.83, under the 4px threshold.
    drag.move(
      new PointerEvent('pointermove', { clientX: 2, clientY: 2, pointerId: 1, pointerType: 'mouse' }),
    );

    expect(calls).toEqual([]);
  });

  it('a diagonal move whose hypot crosses the threshold arms', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls, moveDeltas } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    // hypot(3, 3) ≈ 4.24, over the 4px threshold.
    drag.move(
      new PointerEvent('pointermove', { clientX: 3, clientY: 3, pointerId: 1, pointerType: 'mouse' }),
    );

    expect(calls).toEqual(['start', 'move']);
    expect(moveDeltas).toEqual([[3, 3]]);
  });
});

describe('createPointerGesture — the drag axis locks at arm time (#425)', () => {
  it('a mostly-vertical arm locks the y axis, held through commit', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, moveAxes, commitAxes } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    drag.move(
      new PointerEvent('pointermove', { clientX: 1, clientY: 10, pointerId: 1, pointerType: 'mouse' }),
    );
    drag.up(up(1, { clientY: 10, pointerType: 'mouse' }));

    expect(moveAxes).toEqual(['y']);
    expect(commitAxes).toEqual(['y']);
  });

  it('a mostly-horizontal arm locks the x axis, held through commit', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, moveAxes, commitAxes } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    drag.move(
      new PointerEvent('pointermove', { clientX: 10, clientY: 1, pointerId: 1, pointerType: 'mouse' }),
    );
    drag.up(up(10, { clientY: 1, pointerType: 'mouse' }));

    expect(moveAxes).toEqual(['x']);
    expect(commitAxes).toEqual(['x']);
  });

  it('an equal-hypot tie at arm time locks the x axis', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, moveAxes } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    drag.move(
      new PointerEvent('pointermove', { clientX: 5, clientY: 5, pointerId: 1, pointerType: 'mouse' }),
    );

    expect(moveAxes).toEqual(['x']);
  });

  it('a drag that arms vertical then travels mostly horizontal stays locked to y', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, moveAxes, commitAxes } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

    drag.down(down(0, { clientY: 0, pointerType: 'mouse' }));
    // Arms mostly vertical: hypot(1, 10) crosses the threshold, |dy| > |dx|.
    drag.move(
      new PointerEvent('pointermove', { clientX: 1, clientY: 10, pointerId: 1, pointerType: 'mouse' }),
    );
    // Later travel goes mostly horizontal — the lock must not re-pick.
    drag.move(
      new PointerEvent('pointermove', { clientX: 80, clientY: 12, pointerId: 1, pointerType: 'mouse' }),
    );
    drag.up(up(80, { clientY: 12, pointerType: 'mouse' }));

    expect(moveAxes).toEqual(['y', 'y']);
    expect(commitAxes).toEqual(['y']);
  });

  it("a touch arm locks its axis off the long-press's own last-known position", () => {
    vi.useFakeTimers();
    try {
      const pane = document.createElement('div');
      mockPointerCapture(pane);
      const { callbacks, calls } = makeCallbacks();
      const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

      drag.down(down(0, { clientY: 0, pointerType: 'touch' }));
      drag.move(
        new PointerEvent('pointermove', { clientX: 0, clientY: 2, pointerId: 1, pointerType: 'touch' }),
      );
      vi.advanceTimersByTime(LONG_PRESS_MS);

      expect(calls).toEqual(['start']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a still long-press picks its axis off the first move that has travel', () => {
    vi.useFakeTimers();
    try {
      const pane = document.createElement('div');
      mockPointerCapture(pane);
      const { callbacks, moveAxes, commitAxes } = makeCallbacks();
      const drag = createPointerGesture(pane, callbacks, { arm: 'xy' });

      // The finger never moves before the long-press fires — `axisFor(0, 0)` would tie to `'x'`.
      drag.down(down(0, { clientY: 0, pointerType: 'touch' }));
      vi.advanceTimersByTime(LONG_PRESS_MS);

      drag.move(
        new PointerEvent('pointermove', { clientX: 0, clientY: 20, pointerId: 1, pointerType: 'touch' }),
      );
      drag.up(up(0, { clientY: 30, pointerType: 'touch' }));

      expect(moveAxes).toEqual(['y']);
      expect(commitAxes).toEqual(['y']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createPointerGesture — touch long-press (D-S3-21)', () => {
  it('a touch pointer does not arm on threshold crossing alone', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'touch' }));
    drag.move(move(DRAG_THRESHOLD_PX + 20, { pointerType: 'touch' }));

    expect(calls).toEqual([]);
  });

  it('arms after LONG_PRESS_MS holding still, at the last-known pointer position', () => {
    vi.useFakeTimers();
    try {
      const pane = document.createElement('div');
      const { setCapture } = mockPointerCapture(pane);
      const { callbacks, calls } = makeCallbacks();
      const drag = createPointerGesture(pane, callbacks);

      drag.down(down(10, { pointerType: 'touch' }));
      vi.advanceTimersByTime(LONG_PRESS_MS);

      expect(calls).toEqual(['start']);
      expect(setCapture).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a pointerup before the long-press timer fires cancels the timer — no late arming', () => {
    vi.useFakeTimers();
    try {
      const pane = document.createElement('div');
      mockPointerCapture(pane);
      const { callbacks, calls } = makeCallbacks();
      const drag = createPointerGesture(pane, callbacks);

      drag.down(down(0, { pointerType: 'touch' }));
      drag.up(up(0, { pointerType: 'touch' }));
      vi.advanceTimersByTime(LONG_PRESS_MS);

      expect(calls).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createPointerGesture — Escape and detach', () => {
  it('Escape mid-drag releases capture and reports cancel, not commit', () => {
    const pane = document.createElement('div');
    const { releaseCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    const wasCancelled = drag.escape();

    expect(wasCancelled).toBe(true);
    expect(calls).toEqual(['start', 'move', 'cancel']);
    expect(releaseCapture).toHaveBeenCalledWith(1);
  });

  it('Escape with no armed drag reports false and calls nothing', () => {
    const pane = document.createElement('div');
    mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    const wasCancelled = drag.escape();

    expect(wasCancelled).toBe(false);
    expect(calls).toEqual([]);
  });

  it('pointercancel mid-drag releases capture and reports cancel, not commit (B6)', () => {
    const pane = document.createElement('div');
    const { releaseCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    drag.pointercancel(new PointerEvent('pointercancel', { pointerId: 1 }));

    expect(calls).toEqual(['start', 'move', 'cancel']);
    expect(releaseCapture).toHaveBeenCalledWith(1);
  });

  it('pointercancel for an unrelated pointer id is a no-op', () => {
    const pane = document.createElement('div');
    const { releaseCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    drag.pointercancel(new PointerEvent('pointercancel', { pointerId: 2 }));

    expect(calls).toEqual(['start', 'move']);
    expect(releaseCapture).not.toHaveBeenCalled();
  });

  it('detach() releases capture without calling cancel', () => {
    const pane = document.createElement('div');
    const { releaseCapture } = mockPointerCapture(pane);
    const { callbacks, calls } = makeCallbacks();
    const drag = createPointerGesture(pane, callbacks);

    drag.down(down(0, { pointerType: 'mouse' }));
    drag.move(move(DRAG_THRESHOLD_PX + 1, { pointerType: 'mouse' }));
    drag.detach();

    expect(calls).toEqual(['start', 'move']);
    expect(releaseCapture).toHaveBeenCalledWith(1);
  });
});
