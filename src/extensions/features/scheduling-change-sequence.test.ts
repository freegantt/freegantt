import { describe, expect, it } from 'vitest';
import { Dataset } from '../../api/dataset.js';
import type { Duration, UpdatedRow } from '../../model/index.js';
import { entryDependencies } from './entry-dependencies.js';
import { scheduling } from './scheduling.js';

const day = (offset: number): number => Date.UTC(2026, 0, 1 + offset);
const days = (value: number): Duration => ({ value, unit: 'day' });

const dependency = (id: string, fromId: string, toId: string) => ({
  id,
  fromId,
  toId,
  type: 'FS' as const,
  lag: days(0),
});

const describeRow = (row: UpdatedRow): string =>
  'field' in row ? `${row.store}/${row.id}/${row.field}` : `${row.store}/${row.id}`;

/** Every Dataset `change` for four turns after `replaceAll`, as `origin: rows`, in firing order. */
async function sequenceAfterReplace(order: 'sourceFirst' | 'schedulingFirst'): Promise<string[]> {
  const dependencies = entryDependencies();
  const plugins = order === 'sourceFirst' ? [dependencies, scheduling()] : [scheduling(), dependencies];
  const dataset = new Dataset({
    entries: ['a', 'b', 'c'].map((id) => ({ id, name: id, start: day(0), end: day(1) })),
    timeZone: 'UTC',
    plugins,
  });
  await Promise.resolve();
  const sequence: string[] = [];
  dataset.on('change', ({ changeSet }) => {
    sequence.push(`${changeSet.origin}: ${changeSet.updated.map(describeRow).join(', ')}`);
  });

  dependencies.replaceAll([dependency('d1', 'a', 'b'), dependency('d2', 'b', 'c')]);
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
  return sequence;
}

describe('the Dataset change sequence after a Dependency replace', () => {
  const expected = [
    'sync: plugin:freegantt.entryDependencies/b, plugin:freegantt.entryDependencies/c',
    'sync: entries/a/float, entries/b/float',
    'sync: entries/b/start, entries/b/end, entries/c/start, entries/c/end',
    'sync: entries/a/float, entries/b/float',
  ];

  it('is the same with the Dependency source listed first', async () => {
    expect(await sequenceAfterReplace('sourceFirst')).toEqual(expected);
  });

  it('is the same with scheduling() listed first', async () => {
    expect(await sequenceAfterReplace('schedulingFirst')).toEqual(expected);
  });
});
