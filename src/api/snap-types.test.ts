import { describe, expect, it } from 'vitest';
import type { SnapEdge, SnapSetting, SnapSpan, SnapUnit, StepSnap, TickStep } from './index.js';

const step: StepSnap = { stepsTo: () => 0, shift: (date: SnapEdge) => date.at };

describe('StepSnap', () => {
  it('assigns to SnapSetting and SnapUnit', () => {
    const setting: SnapSetting = step;
    const unit: SnapUnit = step;
    expect([setting, unit]).toEqual([step, step]);
  });

  it('is not a TickStep', () => {
    // @ts-expect-error a step snap has no unit or increment
    const tick: TickStep = step;
    expect(tick).toBe(step);
  });

  it('may follow a whole span and land a point', () => {
    const full: StepSnap = {
      ...step,
      follow: (span: SnapSpan) => span,
      land: (at) => at,
    };
    expect(typeof full.follow).toBe('function');
  });
});
