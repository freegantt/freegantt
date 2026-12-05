import { describe, expect, it } from 'vitest';
import { barId, entryId, rowId } from '../model/index.js';
import type { Instant } from '../model/index.js';
import type { HitResult } from '../render/backend.js';
import { hitAt, isEmptyTimeline } from './gantt-hit.js';
import type { GanttHitPorts } from './gantt-hit.js';
import type { PaneName } from './pane-layout.js';

const instantOf = (x: number) => x as unknown as Instant;

/** Fake geometry: the timeline pane holds x >= 100, the grid pane x < 100, the rows are 32 px tall
 *  below a 40 px header, and content x is client x minus 100. */
function ports(overrides: Partial<GanttHitPorts> = {}): GanttHitPorts {
  const paneOfX = (x: number): PaneName | undefined =>
    x < 0 || x > 500 ? undefined : x < 100 ? 'grid' : 'timeline';
  return {
    paneUnder: (at) => paneOfX(at.x),
    paneBoxHolds: (pane, at) => paneOfX(at.x) === pane,
    contentXAtClientX: (x) => x - 100,
    contentYAtClientY: (y) => y - 40,
    rowAtY: (y) => (y >= 0 && y < 64 ? { rowId: rowId(y < 32 ? 'r0' : 'r1') } : undefined),
    instantForX: instantOf,
    backendHit: () => null,
    ...overrides,
  };
}

describe('hitAt', () => {
  it('answers nothing outside both panes', () => {
    expect(hitAt({ x: 900, y: 50 }, ports())).toBeUndefined();
  });

  it('answers nothing when the point lies in a pane element but outside its visible box', () => {
    expect(hitAt({ x: 200, y: 50 }, ports({ paneBoxHolds: () => false }))).toBeUndefined();
  });

  it('answers nothing when a popup is on top of the point', () => {
    expect(hitAt({ x: 200, y: 50 }, ports({ paneUnder: () => undefined }))).toBeUndefined();
  });

  it('names the pane, the row and the exact instant on empty timeline', () => {
    expect(hitAt({ x: 250, y: 50 }, ports())).toEqual({
      pane: 'timeline',
      rowId: rowId('r0'),
      instant: instantOf(150),
    });
  });

  it('names the Lane when the row holds Lanes', () => {
    const lanes = ports({ rowAtY: () => ({ rowId: rowId('r0'), lane: 1 }) });
    expect(hitAt({ x: 250, y: 50 }, lanes)?.lane).toBe(1);
  });

  it.each<[string, HitResult]>([
    ['a bar', { kind: 'bar', barId: barId(entryId('e1')) }],
    ['a resize handle', { kind: 'bar', barId: barId(entryId('e1')), edge: 'end' }],
    ['a port', { kind: 'bar', barId: barId(entryId('e1')), port: 'start' }],
  ])('names the entry on %s', (_name, backend) => {
    const hit = hitAt({ x: 250, y: 50 }, ports({ backendHit: () => backend }));
    expect(hit?.entryId).toBe(entryId('e1'));
  });

  it('names the connector on a connector', () => {
    const hit = hitAt(
      { x: 250, y: 50 },
      ports({ backendHit: () => ({ kind: 'connector', connectorId: 'c:1' }) }),
    );
    expect(hit?.connectorId).toBe('c:1');
    expect(hit?.entryId).toBeUndefined();
  });

  it('names an instant and no row over the header band', () => {
    expect(hitAt({ x: 250, y: 10 }, ports())).toEqual({ pane: 'timeline', instant: instantOf(150) });
  });

  it('names no row past the last row', () => {
    expect(hitAt({ x: 250, y: 400 }, ports())?.rowId).toBeUndefined();
  });

  it('names the row and no instant in the grid pane', () => {
    expect(hitAt({ x: 50, y: 80 }, ports())).toEqual({ pane: 'grid', rowId: rowId('r1') });
  });

  it('reads the pane from geometry when asked to skip the top element', () => {
    const covered = ports({ paneUnder: () => undefined });
    expect(hitAt({ x: 250, y: 50 }, covered)).toBeUndefined();
    expect(hitAt({ x: 250, y: 50 }, covered, { skipTopElementCheck: true })?.pane).toBe('timeline');
  });
});

describe('isEmptyTimeline', () => {
  it('is true only for a timeline hit with a row and no bar or connector', () => {
    const empty = hitAt({ x: 250, y: 50 }, ports());
    expect(isEmptyTimeline(empty)).toBe(true);
    expect(isEmptyTimeline(undefined)).toBe(false);
    expect(isEmptyTimeline(hitAt({ x: 50, y: 50 }, ports()))).toBe(false);
    expect(isEmptyTimeline(hitAt({ x: 250, y: 10 }, ports()))).toBe(false);
    expect(
      isEmptyTimeline(
        hitAt({ x: 250, y: 50 }, ports({ backendHit: () => ({ kind: 'bar', barId: barId(entryId('e1')) }) })),
      ),
    ).toBe(false);
    expect(
      isEmptyTimeline(
        hitAt({ x: 250, y: 50 }, ports({ backendHit: () => ({ kind: 'connector', connectorId: 'c' }) })),
      ),
    ).toBe(false);
  });
});
