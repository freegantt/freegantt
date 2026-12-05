import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginExternalDragStream } from './external-drag.js';
import { LONG_PRESS_MS } from './pointer-gesture.js';
import type { ClientPoint, Instant } from '../model/index.js';
import type { ExternalDrop, ExternalDragContext, ExternalDragSession } from '../view/index.js';

const DROP: ExternalDrop = {
  place: { parentId: undefined, siblingIndex: 0 },
  start: 1 as Instant,
  end: 2 as Instant,
};

function pointer(type: string, init: PointerEventInit = {}): PointerEvent {
  return new PointerEvent(type, {
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    bubbles: true,
    cancelable: true,
    ...init,
  });
}

function setup(...given: [] | [ExternalDrop | undefined]) {
  const answer = given.length === 0 ? DROP : given[0];
  const calls: string[] = [];
  const previews: { at: ClientPoint; suspendSnap: boolean | undefined }[] = [];
  const session: ExternalDragSession = {
    preview: (at, options) => {
      calls.push('preview');
      previews.push({ at, suspendSnap: options?.suspendSnap });
    },
    commit: () => {
      calls.push('commit');
      return answer;
    },
    cancel: () => {
      calls.push('cancel');
    },
  };
  const container = document.createElement('div');
  const captureTarget = document.createElement('div');
  container.append(captureTarget);
  const setCapture = vi.fn();
  captureTarget.setPointerCapture = setCapture;
  captureTarget.releasePointerCapture = vi.fn();
  document.body.append(container);
  const ctx: ExternalDragContext = {
    captureTarget,
    container,
    session: () => {
      calls.push('session');
      return session;
    },
  };
  const begin = (init: PointerEventInit = {}) =>
    beginExternalDragStream(ctx, {
      event: pointer('pointerdown', { clientX: 0, clientY: 0, ...init }),
      duration: { value: 2, unit: 'day' },
    });
  return { calls, previews, setCapture, begin, captureTarget };
}

const fire = (event: Event): void => {
  document.dispatchEvent(event);
};

const settled = async (promise: Promise<unknown>): Promise<unknown> =>
  Promise.race([promise, Promise.resolve('pending')]);

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('beginExternalDragStream', () => {
  it('arms a mouse drag past the threshold and previews each move', () => {
    const { calls, previews, setCapture, begin } = setup();
    begin();

    fire(pointer('pointermove', { clientX: 2, clientY: 0 }));
    expect(calls).toEqual([]);
    fire(pointer('pointermove', { clientX: 30, clientY: 40, altKey: true }));

    expect(calls).toEqual(['session', 'preview']);
    expect(setCapture).toHaveBeenCalledWith(1);
    expect(previews[0]).toEqual({ at: { x: 30, y: 40 }, suspendSnap: true });
  });

  it('arms a touch drag only after the long press', () => {
    vi.useFakeTimers();
    const { calls, begin } = setup();
    begin({ pointerType: 'touch' });

    fire(pointer('pointermove', { pointerType: 'touch', clientX: 50, clientY: 50 }));
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    fire(pointer('pointermove', { pointerType: 'touch', clientX: 60, clientY: 50 }));

    expect(calls).toEqual(['session', 'preview']);
  });

  it('settles dropped with the drop on a release after the drag armed', async () => {
    const { calls, begin } = setup();
    const drag = begin();

    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));
    fire(pointer('pointerup', { clientX: 31, clientY: 0, buttons: 0 }));

    await expect(drag.dropped).resolves.toBe(DROP);
    expect(calls).toEqual(['session', 'preview', 'commit']);
  });

  it('settles dropped with undefined when the session answers no drop', async () => {
    const { begin } = setup(undefined);
    const drag = begin();

    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));
    fire(pointer('pointerup', { clientX: 31, clientY: 0, buttons: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
  });

  it('settles undefined when the press ends before the drag armed', async () => {
    const { calls, begin } = setup();
    const drag = begin();

    fire(pointer('pointerup', { clientX: 1, clientY: 0, buttons: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('settles undefined on a move with no button held before the drag armed', async () => {
    const { calls, begin } = setup();
    const drag = begin();

    fire(pointer('pointermove', { clientX: 30, clientY: 0, buttons: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('ignores the events of another pointer', async () => {
    const { calls, begin } = setup();
    const drag = begin();

    fire(pointer('pointermove', { pointerId: 2, clientX: 30, clientY: 0 }));
    fire(pointer('pointerup', { pointerId: 2, buttons: 0 }));

    expect(calls).toEqual([]);
    expect(await settled(drag.dropped)).toBe('pending');
    drag.cancel();
  });

  it('stops the Escape key when the drag was armed', async () => {
    const { calls, begin } = setup();
    const drag = begin();
    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);

    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(key);

    expect(reached).not.toHaveBeenCalled();
    expect(key.defaultPrevented).toBe(true);
    expect(calls).toContain('cancel');
    await expect(drag.dropped).resolves.toBeUndefined();
  });

  it('lets the Escape key through when the drag never armed, and ends the drag', async () => {
    const { begin } = setup();
    const drag = begin();
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);

    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(key);

    expect(reached).toHaveBeenCalledTimes(1);
    expect(key.defaultPrevented).toBe(false);
    await expect(drag.dropped).resolves.toBeUndefined();
  });

  it('settles undefined on a pointercancel', async () => {
    const { calls, begin } = setup();
    const drag = begin();
    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));

    fire(pointer('pointercancel', { buttons: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls).toEqual(['session', 'preview', 'cancel']);
  });

  it('cancels twice without harm and stops reading the pointer', async () => {
    const { calls, begin } = setup();
    const drag = begin();
    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));

    drag.cancel();
    drag.cancel();
    fire(pointer('pointermove', { clientX: 60, clientY: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls.filter((call) => call === 'cancel')).toHaveLength(1);
    expect(calls.filter((call) => call === 'preview')).toHaveLength(1);
  });

  it('starts nothing for a non-primary button', async () => {
    const { calls, begin } = setup();
    const drag = begin({ button: 2, buttons: 2 });

    fire(pointer('pointermove', { button: 2, buttons: 2, clientX: 30, clientY: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('ends the drag when the browser no longer tracks the pointer', async () => {
    const { calls, begin, setCapture } = setup();
    setCapture.mockImplementation(() => {
      throw new DOMException('no such pointer', 'NotFoundError');
    });
    const drag = begin();

    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));

    await expect(drag.dropped).resolves.toBeUndefined();
    expect(calls).toEqual(['session', 'cancel']);
  });

  it('keeps the page from scrolling on a touchmove once armed', () => {
    const { begin } = setup();
    begin();
    const early = new Event('touchmove', { cancelable: true });
    fire(early);
    fire(pointer('pointermove', { clientX: 30, clientY: 0 }));
    const late = new Event('touchmove', { cancelable: true });
    fire(late);

    expect(early.defaultPrevented).toBe(false);
    expect(late.defaultPrevented).toBe(true);
  });

  it('keeps an armed release inside the Gantt from its own click handling', () => {
    const { begin, captureTarget } = setup();
    begin();
    const reached = vi.fn();
    captureTarget.addEventListener('pointerup', reached);
    const moved = vi.fn();
    captureTarget.addEventListener('pointermove', moved);

    captureTarget.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 0 }));
    captureTarget.dispatchEvent(pointer('pointerup', { clientX: 31, clientY: 0, buttons: 0 }));

    expect(moved).not.toHaveBeenCalled();
    expect(reached).not.toHaveBeenCalled();
  });

  it('leaves a release outside the Gantt to the app', () => {
    const { begin } = setup();
    begin();
    const outside = document.createElement('p');
    document.body.append(outside);
    const reached = vi.fn();
    outside.addEventListener('pointerup', reached);

    outside.dispatchEvent(pointer('pointerup', { buttons: 0 }));

    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('keeps the release that follows an Escape from the Gantt, once', () => {
    const { begin, captureTarget } = setup();
    begin();
    captureTarget.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 0 }));
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    const reached = vi.fn();
    captureTarget.addEventListener('pointerup', reached);

    captureTarget.dispatchEvent(pointer('pointerup', { buttons: 0 }));
    captureTarget.dispatchEvent(pointer('pointerup', { buttons: 0 }));

    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('stops holding back a release once the next press starts', () => {
    const { begin, captureTarget } = setup();
    begin().cancel();
    const reached = vi.fn();
    captureTarget.addEventListener('pointerup', reached);

    captureTarget.dispatchEvent(pointer('pointerdown', { pointerId: 1 }));
    captureTarget.dispatchEvent(pointer('pointerup', { buttons: 0 }));

    expect(reached).toHaveBeenCalledTimes(1);
  });
});
