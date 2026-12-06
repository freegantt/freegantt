// api/ — `ctx.view.refreshConnectors()` through a real Gantt, called after `destroy()`.

import { describe, expect, it, vi } from 'vitest';
import { Dataset } from './dataset.js';
import { Gantt } from './gantt.js';
import type { ChromePlugin, PluginContext } from './index.js';
import { sampleEntries } from '../../fixtures/sample-dataset.js';

describe('ctx.view.refreshConnectors after destroy', () => {
  it('requests no frame after the Gantt is destroyed', () => {
    const container = document.createElement('div');
    document.body.append(container);
    let view: PluginContext['view'] | undefined;
    const plugin: ChromePlugin = {
      id: 'demo.connectors',
      view(ctx) {
        view = ctx.view;
        ctx.view.registerConnector(() => []);
      },
    };
    const gantt = new Gantt({
      container,
      dataset: new Dataset({ entries: sampleEntries, timeZone: 'UTC' }),
      plugins: [plugin],
    });
    gantt.destroy();
    const requestFrame = vi.spyOn(globalThis, 'requestAnimationFrame');

    view!.refreshConnectors();

    expect(requestFrame).not.toHaveBeenCalled();
    requestFrame.mockRestore();
  });
});
