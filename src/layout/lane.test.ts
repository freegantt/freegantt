import { describe, expect, it } from 'vitest';
import { laneAtY, laneBandsOf, laneCountOf, laneRowHeight, uniformLaneStack } from './lane.js';
import type { LaneGeometry, LaneLayout } from './lane.js';
import type { Entry } from '../model/index.js';

const geometry: LaneGeometry = { heightPx: 30, gapPx: 6, paddingPx: 10 };
const entry = {} as Entry;
const layoutOf = (count: number): LaneLayout => ({
  rule: { laneCount: () => count, laneOf: () => 0 },
  geometry,
});

describe('lane geometry', () => {
  it('gives a row with one Lane 50 px and a row with two Lanes 86 px', () => {
    expect(laneRowHeight(uniformLaneStack(1, geometry), geometry)).toBe(50);
    expect(laneRowHeight(uniformLaneStack(2, geometry), geometry)).toBe(86);
  });

  it('stacks Lanes from the padding when the row is exactly as tall as its Lanes', () => {
    expect(laneBandsOf(100, 86, uniformLaneStack(2, geometry))).toEqual([
      { top: 110, height: 30 },
      { top: 146, height: 30 },
    ]);
  });

  it('centres the stack in a row taller than its Lanes', () => {
    expect(laneBandsOf(0, 100, uniformLaneStack(1, geometry))).toEqual([{ top: 35, height: 30 }]);
  });

  it('a uniform stack keeps the token formula', () => {
    const stack = uniformLaneStack(3, geometry);
    expect(stack.count).toBe(3);
    expect(stack.height).toBe(3 * 30 + 2 * 6);
    expect([0, 1, 2].map((lane) => stack.heightOf(lane))).toEqual([30, 30, 30]);
    expect([0, 1, 2].map((lane) => stack.offsetOf(lane))).toEqual([0, 36, 72]);
    expect(laneRowHeight(stack, geometry)).toBe(2 * 10 + stack.height);
  });

  it.each([
    ['a fraction', 2.9, 2],
    ['zero', 0, 0],
    ['negative', -1, 0],
    ['not a number', Number.NaN, 0],
  ])('reads %s as a whole Lane count', (_label, answer, expected) => {
    expect(laneCountOf(layoutOf(answer), { entry, kind: 'entry', depth: 0 })).toBe(expected);
  });
});

describe('laneAtY', () => {
  const bands = laneBandsOf(0, 86, uniformLaneStack(2, geometry));

  it('picks the band that holds y', () => {
    expect(laneAtY(bands, 20)).toBe(0);
    expect(laneAtY(bands, 60)).toBe(1);
  });

  it('picks the nearer band in a gap between two Lanes, and the upper one on a tie', () => {
    expect(laneAtY(bands, 41)).toBe(0);
    expect(laneAtY(bands, 45)).toBe(1);
    expect(laneAtY(bands, 43)).toBe(0);
  });

  it('picks the first Lane in the top padding and the last Lane in the bottom padding', () => {
    expect(laneAtY(bands, 2)).toBe(0);
    expect(laneAtY(bands, 84)).toBe(1);
  });

  it('answers nothing for a Row with no Lanes', () => {
    expect(laneAtY([], 10)).toBeUndefined();
  });
});
