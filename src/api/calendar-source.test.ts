import { describe, expect, it } from 'vitest';
import { Dataset } from './dataset.js';
import { definePlugin } from './define-plugin.js';
import type { CalendarSource } from './calendar-source.js';
import { calendar } from '../extensions/features/calendar.js';
import { entryDependencies } from '../extensions/features/entry-dependencies.js';
import { scheduling } from '../extensions/features/scheduling.js';
import { DuplicateSourceError } from '../model/index.js';
import type { Entry, PluginId } from '../model/index.js';

const office = calendar({ workdays: [1, 2, 3, 4, 5], hours: [{ from: '08:00', to: '17:00' }] });

const entries = [{ id: 'a', name: 'a', start: Date.UTC(2026, 11, 7), end: Date.UTC(2026, 11, 8) }];

const sourcePlugin = (id: PluginId, source: CalendarSource) => definePlugin({ id, calendarSource: source });

describe('a plugin that declares calendarSource', () => {
  it('gives every data() the installed calendar as ctx.calendarSource', () => {
    const seen: (CalendarSource | undefined)[] = [];
    const watcher = definePlugin({
      id: 'acme.watcher',
      data(ctx) {
        seen.push(ctx.calendarSource);
      },
    });

    const dataset = new Dataset({ timeZone: 'UTC', entries, plugins: [watcher, office] });
    const entry = dataset.entries.get('a') as Entry;

    expect(seen).toHaveLength(1);
    expect(seen[0]?.calendarOf(entry)).toBe(office);
  });

  it('installs the same in either list order', () => {
    const orders = [
      [scheduling(), entryDependencies(), office],
      [office, entryDependencies(), scheduling()],
    ];

    for (const plugins of orders) {
      const dataset = new Dataset({ timeZone: 'UTC', entries, plugins });
      expect(dataset.plugins.map((plugin) => plugin.id).sort()).toEqual([
        'freegantt.calendar',
        'freegantt.entryDependencies',
        'freegantt.scheduling',
      ]);
    }
  });

  it('throws DuplicateSourceError naming the key and both plugins when two declare it', () => {
    const source: CalendarSource = { calendarOf: () => undefined };
    const plugins = [sourcePlugin('acme.one', source), sourcePlugin('acme.two', source)];

    let error: unknown;
    try {
      new Dataset({ timeZone: 'UTC', entries, plugins });
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(DuplicateSourceError);
    expect((error as DuplicateSourceError).flag).toBe('calendarSource');
    expect((error as DuplicateSourceError).pluginIds).toEqual(['acme.one', 'acme.two']);
  });

  it('leaves ctx.calendarSource absent when no plugin declares one', () => {
    const seen: boolean[] = [];
    const plain = definePlugin({
      id: 'acme.plain',
      data(ctx) {
        seen.push('calendarSource' in ctx);
      },
    });

    new Dataset({ timeZone: 'UTC', entries, plugins: [plain] });

    expect(seen).toEqual([false]);
  });
});
