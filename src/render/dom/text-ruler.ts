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

/** Whether `cluster` is a space that `word-spacing` widens. */
function isWordSeparator(cluster: string): boolean {
  return cluster === ' ' || cluster === '\u00a0';
}

/** Whether `text` is printable ASCII, where each character is one grapheme cluster. */
function isPlainText(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

/** The grapheme clusters of `text`, or `undefined` when this runtime cannot split them. */
function createClusterSplitter(): ((text: string) => Iterable<string>) | undefined {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return undefined;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return (text) => {
    if (isPlainText(text)) return text;
    return Array.from(segmenter.segment(text), (part) => part.segment);
  };
}

/** A width that is never less than the width `clusterRuler` gives the whole text, for a fraction of
 *  the cost. It adds the width of each grapheme cluster, and each distinct cluster measures once. A
 *  text of any length then costs no layout read once its clusters are known. A cluster measures as
 *  a whole, because a variation selector or a joiner widens the glyph before it. Kerning and
 *  ligatures only narrow a whole text. One pixel more covers a ruler that rounds each cluster to
 *  whole pixels. `clusterRuler` must measure a lone space at its painted width.
 *
 *  `wordSpacingPx` is the label's `word-spacing`. A lone space does not carry it, so each word
 *  separator in the text adds it. It reads `undefined` when the spacing has no px value. The ruler
 *  then reads `undefined` too, and the caller measures the text exactly. The same holds for a
 *  runtime that cannot split grapheme clusters. */
export function createCeilingTextRuler(
  clusterRuler: TextRuler,
  wordSpacingPx: () => number | undefined = () => 0,
): TextRuler {
  const widthByCluster = new Map<string, number | undefined>();
  const splitClusters = createClusterSplitter();
  return {
    widthOf(text) {
      if (splitClusters === undefined) return undefined;
      const spacing = wordSpacingPx();
      if (spacing === undefined) return undefined;
      let sum: number | undefined;
      for (const cluster of splitClusters(text)) {
        let width = widthByCluster.get(cluster);
        if (!widthByCluster.has(cluster)) {
          width = clusterRuler.widthOf(cluster);
          widthByCluster.set(cluster, width);
        }
        // A cluster that paints nothing alone, such as a joiner, adds nothing.
        if (width === undefined) continue;
        sum = (sum ?? 0) + width + (isWordSeparator(cluster) ? spacing : 0);
      }
      return sum === undefined ? undefined : sum + 1;
    },
  };
}
