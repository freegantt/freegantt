// render/dom — measures a bar label's width in CSS px, off a canvas 2D context set to the label's own
// font. A DOM measurement (an offscreen span, then read its layout box) would force a style
// recalculation per call; canvas `measureText` reads glyph metrics with no layout pass, which is what
// keeps a placement check affordable for every bar on every frame. A label's width does not change
// mid-drag (the text itself never changes), so `syncBars` reads this once per label and never
// mid-gesture.

export interface TextRuler {
  /** `undefined` when no 2d context is available (e.g. a DOM stub with no canvas backing). Every
   *  label falls back to `inside` then — a stub environment never invents pixels it cannot measure,
   *  and `inside` is the placement that needs no measurement to be a safe default. */
  widthOf(text: string): number | undefined;
}

/** The CSS `font` shorthand for an element's computed font. */
export function fontOf(element: Element): string {
  const computed = getComputedStyle(element);
  return `${computed.fontStyle} ${computed.fontWeight} ${computed.fontSize} ${computed.fontFamily}`;
}

/** Whether a canvas set to `fontOf(element)` measures the element's text as it paints. A canvas font
 *  carries style, weight, size and family only, so each other text style must hold its initial
 *  value. `tabular-nums` alone widens a short label with digits by a pixel or two. An empty value is a stub environment,
 *  which paints nothing. */
export function canvasMeasuresLike(element: Element): boolean {
  const computed = getComputedStyle(element);
  const initial = (value: string, ...values: string[]): boolean => value === '' || values.includes(value);
  return (
    initial(computed.fontVariantNumeric, 'normal') &&
    initial(computed.fontFeatureSettings, 'normal') &&
    initial(computed.fontVariationSettings, 'normal') &&
    initial(computed.fontVariantCaps, 'normal') &&
    initial(computed.fontStretch, 'normal', '100%') &&
    initial(computed.letterSpacing, 'normal', '0px') &&
    initial(computed.wordSpacing, 'normal', '0px') &&
    initial(computed.textTransform, 'none')
  );
}

/** Measures in the DOM, for text whose style a canvas cannot carry. `mountProbe` mounts an element
 *  that paints its text like the label, with no padding or border of its own, and returns it. The
 *  probe is gone before `widthOf` returns: a probe left mounted is a bar to every other reader of the
 *  layer, and roving focus would give it the pane's tab stop. Each measurement reads layout, so a
 *  caller keeps this off a per-frame path. */
export function createProbeTextRuler(
  mountProbe: () => { label: HTMLElement; unmount: () => void },
): TextRuler {
  return {
    widthOf(text) {
      const probe = mountProbe();
      try {
        probe.label.textContent = text;
        const width = probe.label.offsetWidth;
        // A stub DOM lays nothing out. A real one rounds to whole pixels, so one more pixel keeps a
        // measured label from coming out short of the one that paints.
        return width > 0 ? width + 1 : undefined;
      } finally {
        probe.unmount();
      }
    },
  };
}

/** One ruler per backend instance (I2 — no module-level canvas shared across two Gantt instances).
 *  `readFont` runs once, on the first measurement, and its answer is kept: the label's font is the
 *  container's own cascade, not something a drag or a re-render changes. The first measurement
 *  comes from a paint, so the element the font is read off is in the document by then. An element
 *  outside the document has no computed font. */
export function createTextRuler(readFont: () => string): TextRuler {
  const context = document.createElement('canvas').getContext('2d');
  let fontRead = false;
  return {
    widthOf(text) {
      if (!context) return undefined;
      if (!fontRead) {
        context.font = readFont();
        fontRead = true;
      }
      return context.measureText(text).width;
    },
  };
}

/** A width that is never less than the width `charRuler` gives the whole text, for a fraction of the
 *  cost. It adds the width of each character, and each distinct character measures once. A text of
 *  any length then costs no layout read once its characters are known. Kerning and ligatures only
 *  narrow a whole text. One pixel more covers a ruler that rounds each character to whole pixels.
 *  `charRuler` must measure a lone space at its painted width. */
export function createCeilingTextRuler(charRuler: TextRuler): TextRuler {
  const widthByChar = new Map<string, number | undefined>();
  return {
    widthOf(text) {
      let sum: number | undefined;
      for (const char of text) {
        let width = widthByChar.get(char);
        if (!widthByChar.has(char)) {
          width = charRuler.widthOf(char);
          widthByChar.set(char, width);
        }
        // A character that paints nothing alone, such as a joiner, adds nothing.
        if (width !== undefined) sum = (sum ?? 0) + width;
      }
      return sum === undefined ? undefined : sum + 1;
    },
  };
}
