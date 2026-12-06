// layout/ owns row geometry (plans/01 §4, D-C). `computeFrame` needs O(log n) "top of row i" and "row
// at offset y" for virtualization, ready for row heights that vary in a future slice, so the index
// sits behind an interface from S1 rather than being inlined as an array walk. `PrefixSumHeightIndex`
// is the S1 implementation; an O(log n) structure replaces it in S6 only if the measured spike says so
// (D2).

export interface RowHeightIndex {
  topAt(index: number): number;
  indexAtY(y: number): number;
  readonly totalHeight: number;
  invalidateFrom(index: number): void;
  /** Re-reads the named rows only. Every row below them moves, but keeps its own cached height. */
  invalidateRows(indexes: readonly number[]): void;
}

/** Prefix sums computed lazily and cached; `invalidateFrom` discards the cached suffix so the next
 * read recomputes only what changed instead of the whole index. `invalidateRows` discards the step
 * of the named rows only, so a change in one row does not ask every row below it for its height again.
 * Each step is the whole vertical room one row takes: its own height plus its Row detail. */
export class PrefixSumHeightIndex implements RowHeightIndex {
  readonly #count: number;
  readonly #getStep: (index: number) => number;
  readonly #tops: number[];
  /** The step of each row read so far. A row named by `invalidateRows` holds `undefined` until the next read. */
  readonly #steps: (number | undefined)[];
  #validUpTo: number;
  #stepsValidUpTo: number;

  constructor(count: number, getStep: (index: number) => number) {
    this.#count = count;
    this.#getStep = getStep;
    this.#tops = new Array<number>(count + 1).fill(0);
    this.#steps = new Array<number | undefined>(count).fill(undefined);
    this.#validUpTo = 0;
    this.#stepsValidUpTo = 0;
  }

  #stepAt(index: number): number {
    const cached = index < this.#stepsValidUpTo ? this.#steps[index] : undefined;
    if (cached !== undefined) return cached;
    const step = this.#getStep(index);
    this.#steps[index] = step;
    return step;
  }

  #ensure(uptoIndex: number): void {
    for (let i = this.#validUpTo; i < uptoIndex; i++) {
      this.#tops[i + 1] = this.#tops[i]! + this.#stepAt(i);
    }
    if (uptoIndex > this.#validUpTo) this.#validUpTo = uptoIndex;
    if (uptoIndex > this.#stepsValidUpTo) this.#stepsValidUpTo = uptoIndex;
  }

  topAt(index: number): number {
    this.#ensure(index);
    return this.#tops[index]!;
  }

  get totalHeight(): number {
    this.#ensure(this.#count);
    return this.#tops[this.#count]!;
  }

  indexAtY(y: number): number {
    if (this.#count === 0 || y <= 0) return 0;
    this.#ensure(this.#count);
    let lo = 0;
    let hi = this.#count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.#tops[mid]! <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  invalidateFrom(index: number): void {
    const clamped = Math.max(0, index);
    if (clamped < this.#validUpTo) this.#validUpTo = clamped;
    if (clamped < this.#stepsValidUpTo) this.#stepsValidUpTo = clamped;
  }

  invalidateRows(indexes: readonly number[]): void {
    for (const index of indexes) {
      if (!Number.isInteger(index) || index < 0 || index >= this.#count) continue;
      this.#steps[index] = undefined;
      if (index < this.#validUpTo) this.#validUpTo = index;
    }
  }
}
