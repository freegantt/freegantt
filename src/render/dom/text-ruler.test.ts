// render/dom — text-ruler.ts's own contract: canvas measureText when a 2d context exists, undefined
// (never a thrown error, never an invented number) when jsdom's canvas has none.

import { describe, expect, it } from 'vitest';
import {
  canvasMeasuresLike,
  createCeilingTextRuler,
  createProbeTextRuler,
  createTextRuler,
  fontOf,
} from './text-ruler.js';

describe('createTextRuler', () => {
  it('reads undefined with no 2d context, the stub environment this suite runs in (J1)', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const ruler = createTextRuler(() => fontOf(container));
    expect(ruler.widthOf('Discovery phase')).toBeUndefined();
    container.remove();
  });

  it('reads a number once a 2d context is available', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
    // A minimal stand-in for jsdom's own missing canvas backend, this test's only job.
    const stubGetContext = (kind: string): unknown => {
      if (kind !== '2d') return null;
      return { font: '', measureText: (text: string) => ({ width: text.length * 6 }) };
    };
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: stubGetContext,
      configurable: true,
    });
    try {
      const ruler = createTextRuler(() => fontOf(container));
      expect(ruler.widthOf('abc')).toBe(18);
    } finally {
      if (original) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', original);
      container.remove();
    }
  });
});

describe('canvasMeasuresLike', () => {
  it('says yes for plain text, and no once a style a canvas font cannot carry is set', () => {
    const label = document.createElement('span');
    document.body.append(label);
    expect(canvasMeasuresLike(label)).toBe(true);
    label.style.setProperty('letter-spacing', '1px');
    expect(canvasMeasuresLike(label)).toBe(false);
    label.remove();
  });
});

describe('createProbeTextRuler', () => {
  it('unmounts its probe before each measurement returns', () => {
    let mounted = 0;
    const label = document.createElement('span');
    const ruler = createProbeTextRuler(() => {
      mounted++;
      return { label, unmount: () => mounted-- };
    });
    ruler.widthOf('Phase 18');
    expect(mounted).toBe(0);
    expect(label.textContent).toBe('Phase 18');
  });

  it('reads undefined where nothing is laid out, never an invented 0', () => {
    const label = document.createElement('span');
    const ruler = createProbeTextRuler(() => ({ label, unmount: () => undefined }));
    expect(ruler.widthOf('Phase 18')).toBeUndefined();
  });
});

describe('createCeilingTextRuler', () => {
  it('adds one pixel to the sum of the character widths, and measures each character once', () => {
    const measured: string[] = [];
    const ruler = createCeilingTextRuler({
      widthOf: (text) => {
        measured.push(text);
        return text === ' ' ? 3 : 7;
      },
    });
    expect(ruler.widthOf('ab a')).toBe(7 + 7 + 3 + 7 + 1);
    expect(ruler.widthOf('ba')).toBe(7 + 7 + 1);
    expect(measured).toEqual(['a', 'b', ' ']);
  });

  it('measures a grapheme cluster as a whole, not as its code points', () => {
    const measured: string[] = [];
    const ruler = createCeilingTextRuler({
      widthOf: (text) => {
        measured.push(text);
        return text.length * 5;
      },
    });
    expect(ruler.widthOf('a\u2764\ufe0f')).toBe(5 + 10 + 1);
    expect(measured).toEqual(['a', '\u2764\ufe0f']);
  });

  it('adds the word spacing once for each space', () => {
    const ruler = createCeilingTextRuler({ widthOf: () => 4 }, () => 3);
    expect(ruler.widthOf('a b c')).toBe(5 * 4 + 2 * 3 + 1);
  });

  it('reads undefined when the word spacing has no px value, so the caller measures exactly', () => {
    const ruler = createCeilingTextRuler({ widthOf: () => 4 }, () => undefined);
    expect(ruler.widthOf('a b')).toBeUndefined();
  });

  it('reads undefined in a runtime with no grapheme segmenter', () => {
    const segmenter = Intl.Segmenter;
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true, writable: true });
    try {
      const ruler = createCeilingTextRuler({ widthOf: () => 4 });
      expect(ruler.widthOf('a b')).toBeUndefined();
    } finally {
      Object.defineProperty(Intl, 'Segmenter', { value: segmenter, configurable: true, writable: true });
    }
  });

  it('reads undefined when no character measures, never an invented 0', () => {
    const ruler = createCeilingTextRuler({ widthOf: () => undefined });
    expect(ruler.widthOf('Phase 18')).toBeUndefined();
  });
});
