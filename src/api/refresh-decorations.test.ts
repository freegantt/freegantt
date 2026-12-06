// api/ — `ctx.view.refreshDecorations()` through a real Gantt: the call a plugin makes when state
// that only its decoration provider reads has changed, such as a hovered day.

import { describe, expect, it, vi } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import type { ChromePlugin, PluginContext } from './index.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';

interface Mounted {
  container: HTMLElement;
  gantt: Gantt;
  view: PluginContext['view'];
  providerCalls: () => number;
  setClass: (name: string) => void;
}

function mount(): Mounted {
  const container = document.createElement('div');
  document.body.append(container);
  let view: PluginContext['view'] | undefined;
  let calls = 0;
  let className = 'cue-a';
  const plugin: ChromePlugin = {
    id: 'demo.cue',
    view(ctx) {
      view = ctx.view;
      ctx.view.registerDecoration('overBars', () => {
        calls += 1;
        return [
          {
            kind: 'rangeBand',
            start: sampleEntries[0]!.start!,
            end: sampleEntries[0]!.end!,
            class: className,
          },
        ];
      });
    },
  };
  const gantt = new Gantt({
    container,
    dataset: new Dataset({ entries: sampleEntries, timeZone: 'UTC' }),
    plugins: [plugin],
  });
  return {
    container,
    gantt,
    view: view!,
    providerCalls: () => calls,
    setClass: (name) => {
      className = name;
    },
  };
}

const nextFrame = (): Promise<unknown> => new Promise((resolve) => requestAnimationFrame(resolve));

describe('ctx.view.refreshDecorations', () => {
  it('paints again what a provider reads from changing state', async () => {
    const { container, gantt, view, setClass } = mount();
    expect(container.querySelector('.cue-a')).not.toBeNull();

    setClass('cue-b');
    view.refreshDecorations();
    await nextFrame();

    expect(container.querySelector('.cue-a')).toBeNull();
    expect(container.querySelector('.cue-b')).not.toBeNull();
    gantt.destroy();
  });

  it('gives one paint for many calls in one frame', async () => {
    const { gantt, view, providerCalls } = mount();
    const before = providerCalls();

    view.refreshDecorations();
    view.refreshDecorations();
    view.refreshDecorations();
    await nextFrame();

    expect(providerCalls()).toBe(before + 1);
    gantt.destroy();
  });

  it('does nothing and does not throw after the Gantt is destroyed', async () => {
    const { gantt, view, providerCalls } = mount();
    gantt.destroy();
    const before = providerCalls();

    expect(() => view.refreshDecorations()).not.toThrow();
    await nextFrame();

    expect(providerCalls()).toBe(before);
  });
});

describe('ctx.view refresh after destroy', () => {
  it('requests no frame after the Gantt is destroyed', () => {
    const { gantt, view } = mount();
    gantt.destroy();
    const requestFrame = vi.spyOn(globalThis, 'requestAnimationFrame');

    view.refreshDecorations();

    expect(requestFrame).not.toHaveBeenCalled();
    requestFrame.mockRestore();
  });
});
