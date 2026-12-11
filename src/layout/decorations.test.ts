import { describe, expect, it, vi } from 'vitest';
import { entryId, rowId } from '../model/index.js';
import type { Instant, TimeSpan } from '../model/index.js';
import { addDays, createTimeScale, instant } from '../time/index.js';
import { DecorationRunner } from './decorations.js';
import type { RegisteredDecorationProvider, RunDecorationsInput } from './decorations.js';
import type { DecorationContext, DecorationProvider } from './decoration.js';
import type { FrameRow } from './frame-row.js';

const ZONE = 'UTC';
const start = instant('2026-06-15T00:00:00Z'); // Monday
const end = instant('2026-06-22T00:00:00Z');
const span: TimeSpan = { start, end };
const scale = createTimeScale({ timeZone: ZONE, range: { start, end }, pxPerMs: 0.001 });
const xForInstant = (at: Parameters<typeof scale.xForInstant>[0]): number => scale.xForInstant(at);
const dayEnd = addDays(ZONE, start, 1);

const row: FrameRow = {
  id: rowId('row-1'),
  kind: 'entry',
  index: 0,
  top: 0,
  height: 32,
  depth: 0,
  expandable: false,
  expanded: false,
  gridCells: [],
  entryIds: [],
};

function baseInput(providers: readonly RegisteredDecorationProvider[]): RunDecorationsInput {
  return {
    providers,
    span,
    rows: [row],
    timeZone: ZONE,
    tickUnit: 'day',
    tickIncrement: 1,
    xForInstant,
    datasetRevision: 0,
    entryBandsOf: () => [],
  };
}

describe('DecorationRunner', () => {
  it('runs a provider again after a commit, with the same window', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const providers = [{ layer: 'underBars' as const, provider }];

    runner.run({ ...baseInput(providers), datasetRevision: 0 });
    runner.run({ ...baseInput(providers), datasetRevision: 1 });

    expect(provider).toHaveBeenCalledTimes(2);
  });

  it('keeps the memo while the dataset revision holds', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const providers = [{ layer: 'underBars' as const, provider }];

    runner.run({ ...baseInput(providers), datasetRevision: 3 });
    runner.run({ ...baseInput(providers), datasetRevision: 3 });

    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('converts a rangeBand through the bound scale', () => {
    const runner = new DecorationRunner();
    const provider: DecorationProvider = () => [{ kind: 'rangeBand', start, end: dayEnd }];
    const result = runner.run(baseInput([{ layer: 'underBars', provider }]));
    expect(result.underBars).toEqual([
      { kind: 'rangeBand', x: xForInstant(start), width: xForInstant(dayEnd) },
    ]);
    expect(result.overBars).toEqual([]);
  });

  it('asks the providers again for a new provider list, and keeps the answer for the same list', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const providers = [{ layer: 'underBars' as const, provider }];

    runner.run(baseInput(providers));
    runner.run(baseInput(providers));
    expect(provider).toHaveBeenCalledTimes(1);

    runner.run(baseInput([...providers]));
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it('converts a rowSpan to pixels through the bound scale at two zoom levels', () => {
    const dayStart = addDays(ZONE, start, 1);
    const dayStop = addDays(ZONE, start, 3);
    const provider: DecorationProvider = () => [
      { kind: 'rowSpan', rowId: row.id, start: dayStart, end: dayStop, class: 'planned' },
    ];
    for (const pxPerMs of [0.001, 0.002]) {
      const zoomed = createTimeScale({ timeZone: ZONE, range: { start, end }, pxPerMs });
      const input = {
        ...baseInput([{ layer: 'overBars', provider }]),
        xForInstant: (at: Instant): number => zoomed.xForInstant(at),
      };
      const result = new DecorationRunner().run(input);
      const dayMs = 24 * 60 * 60 * 1000;
      expect(result.overBars).toEqual([
        { kind: 'rowSpan', rowId: row.id, x: dayMs * pxPerMs, width: 2 * dayMs * pxPerMs, class: 'planned' },
      ]);
    }
  });

  it('carries a rowSpan text to the resolved decoration', () => {
    const provider: DecorationProvider = () => [
      { kind: 'rowSpan', rowId: row.id, start, end: dayEnd, text: 'was 3 Sep' },
    ];
    const result = new DecorationRunner().run(baseInput([{ layer: 'underBars', provider }]));
    expect(result.underBars).toMatchObject([{ kind: 'rowSpan', text: 'was 3 Sep' }]);
  });

  it('gives a rowSpan whose end precedes its start no width', () => {
    const provider: DecorationProvider = () => [
      { kind: 'rowSpan', rowId: row.id, start: dayEnd, end: start },
    ];
    const result = new DecorationRunner().run(baseInput([{ layer: 'underBars', provider }]));
    expect(result.underBars).toMatchObject([{ kind: 'rowSpan', width: 0 }]);
  });

  it('a class on the input reaches the resolved decoration', () => {
    const runner = new DecorationRunner();
    const provider: DecorationProvider = () => [{ kind: 'rangeBand', start, end: dayEnd, class: 'weekend' }];
    const result = runner.run(baseInput([{ layer: 'underBars', provider }]));
    expect(result.underBars[0]).toMatchObject({ class: 'weekend' });
  });

  it('sorts providers into underBars and overBars, kept as separate lists', () => {
    const runner = new DecorationRunner();
    const under: DecorationProvider = () => [{ kind: 'rowStripe', rowId: row.id }];
    const over: DecorationProvider = () => [{ kind: 'rowStripe', rowId: row.id, class: 'flag' }];
    const result = runner.run(
      baseInput([
        { layer: 'underBars', provider: under },
        { layer: 'overBars', provider: over },
      ]),
    );
    expect(result.underBars).toEqual([{ kind: 'rowStripe', rowId: row.id }]);
    expect(result.overBars).toEqual([{ kind: 'rowStripe', rowId: row.id, class: 'flag' }]);
  });

  it('passes the DecorationContext a bound ZonedTime and the window span/rows', () => {
    const runner = new DecorationRunner();
    let seen: DecorationContext | undefined;
    const provider: DecorationProvider = (ctx) => {
      seen = ctx;
      return [];
    };
    runner.run(baseInput([{ layer: 'underBars', provider }]));
    expect(seen?.span).toEqual(span);
    expect(seen?.rows).toEqual([row]);
    expect(seen?.time.zone).toBe(ZONE);
    expect(seen?.time.dayOfWeek(start)).toBe(1);
    expect(seen?.tickUnit).toBe('day');
    expect(seen?.tickIncrement).toBe(1);
  });

  it('recomputes when the tick step changes, with the same span, rows and scale', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>((ctx) =>
      ctx.tickUnit === 'day' ? [{ kind: 'rangeBand', start, end: dayEnd }] : [],
    );
    const providers: readonly RegisteredDecorationProvider[] = [{ layer: 'underBars', provider }];
    runner.run(baseInput(providers));
    const atWeek = runner.run({ ...baseInput(providers), tickUnit: 'week' });
    expect(provider).toHaveBeenCalledTimes(2);
    expect(atWeek.underBars).toEqual([]);
  });

  it('recomputes when only the tick increment changes', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const providers: readonly RegisteredDecorationProvider[] = [{ layer: 'underBars', provider }];
    runner.run(baseInput(providers));
    runner.run({ ...baseInput(providers), tickIncrement: 2 });
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it('runs each provider once per window, memoizing an unchanged window', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const input = baseInput([{ layer: 'underBars', provider }]);
    runner.run(input);
    runner.run(input);
    runner.run({ ...input });
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('recomputes once the window (span) actually changes', () => {
    const runner = new DecorationRunner();
    const provider = vi.fn<DecorationProvider>(() => []);
    const providers: readonly RegisteredDecorationProvider[] = [{ layer: 'underBars', provider }];
    runner.run(baseInput(providers));
    const movedSpan: TimeSpan = { start: addDays(ZONE, start, 1), end: addDays(ZONE, end, 1) };
    runner.run({ ...baseInput(providers), span: movedSpan });
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it('returns an empty result with no registered providers, doing no work', () => {
    const runner = new DecorationRunner();
    const result = runner.run(baseInput([]));
    expect(result).toEqual({ underBars: [], overBars: [] });
  });

  it('recomputes when a same-count provider list swaps in a different provider', () => {
    const runner = new DecorationRunner();
    const first = vi.fn<DecorationProvider>(() => [{ kind: 'rangeBand', start, end: dayEnd, class: 'a' }]);
    const second = vi.fn<DecorationProvider>(() => [{ kind: 'rangeBand', start, end: dayEnd, class: 'b' }]);
    runner.run(baseInput([{ layer: 'underBars', provider: first }]));
    const result = runner.run(baseInput([{ layer: 'underBars', provider: second }]));
    expect(second).toHaveBeenCalledTimes(1);
    expect(result.underBars).toEqual([
      { kind: 'rangeBand', x: xForInstant(start), width: xForInstant(dayEnd), class: 'b' },
    ]);
  });

  it('recomputes once the bound scale changes, even with the same span and row set', () => {
    const runner = new DecorationRunner();
    const provider: DecorationProvider = () => [{ kind: 'rangeBand', start, end: dayEnd }];
    runner.run(baseInput([{ layer: 'underBars', provider }]));
    const rescaled = createTimeScale({ timeZone: ZONE, range: { start, end }, pxPerMs: 0.002 });
    const result = runner.run({
      ...baseInput([{ layer: 'underBars', provider }]),
      xForInstant: (at) => rescaled.xForInstant(at),
    });
    expect(result.underBars).toEqual([
      { kind: 'rangeBand', x: rescaled.xForInstant(start), width: rescaled.xForInstant(dayEnd) },
    ]);
  });

  describe('entrySpan', () => {
    const target = entryId('entry-1');
    const spanOfTarget: DecorationProvider = () => [
      { kind: 'entrySpan', entryId: target, start, end: dayEnd, class: 'was', text: 'was' },
    ];

    it("places an entrySpan in each band its Entry's Bar takes", () => {
      const bands = [
        { rowId: rowId('row-1'), top: 10, height: 30 },
        { rowId: rowId('row-2'), top: 96, height: 44 },
      ];
      const asked: string[] = [];
      const result = new DecorationRunner().run({
        ...baseInput([{ layer: 'underBars', provider: spanOfTarget }]),
        entryBandsOf: (id) => {
          asked.push(id);
          return bands;
        },
      });
      const x = xForInstant(start);
      const width = xForInstant(dayEnd) - x;
      expect(result.underBars).toEqual(
        bands.map((band) => ({
          kind: 'entrySpan',
          entryId: target,
          rowId: band.rowId,
          x,
          width,
          top: band.top,
          height: band.height,
          class: 'was',
          text: 'was',
        })),
      );
      expect(asked).toEqual([target]);
    });

    it('drops an entrySpan whose Entry no frame row holds', () => {
      const result = new DecorationRunner().run(baseInput([{ layer: 'overBars', provider: spanOfTarget }]));
      expect(result.overBars).toEqual([]);
    });

    it('reads the band again on a memo hit, so the span follows its Entry', () => {
      const runner = new DecorationRunner();
      const provider = vi.fn(spanOfTarget);
      const input = baseInput([{ layer: 'underBars', provider }]);
      const first = runner.run({ ...input, entryBandsOf: () => [{ rowId: row.id, top: 0, height: 30 }] });
      const second = runner.run({ ...input, entryBandsOf: () => [{ rowId: row.id, top: 46, height: 44 }] });
      expect(provider).toHaveBeenCalledTimes(1);
      expect(first.underBars[0]).toMatchObject({ top: 0, height: 30 });
      expect(second.underBars[0]).toMatchObject({ top: 46, height: 44 });
    });

    it('keeps the same result object on a memo hit when no provider returns an entrySpan', () => {
      const runner = new DecorationRunner();
      const input = baseInput([
        { layer: 'underBars', provider: () => [{ kind: 'rangeBand', start, end: dayEnd }] },
      ]);
      expect(runner.run(input)).toBe(runner.run(input));
    });

    it('gives an entrySpan whose end precedes its start no width', () => {
      const result = new DecorationRunner().run({
        ...baseInput([
          {
            layer: 'underBars',
            provider: () => [{ kind: 'entrySpan', entryId: target, start: dayEnd, end: start }],
          },
        ]),
        entryBandsOf: () => [{ rowId: row.id, top: 0, height: 30 }],
      });
      expect(result.underBars[0]).toMatchObject({ kind: 'entrySpan', width: 0 });
    });
  });
});
