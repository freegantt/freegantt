// #333: a thrown code and a report code are two vocabularies, and a few faults speak both. A
// `beforeChange` veto throws `MutationCancelledError` and raises a report; the cell editor reads no
// value back and does the same. Each pair must use one spelling, or a consumer who switches on
// `error.code` and on `report.code` writes two different cases for one fault.
//
// `error-report.ts` documented that match and nothing checked it (#259). Both unions are closed now,
// so the overlap is computable. `Record<Extract<…>, true>` makes TypeScript name every shared code
// exactly once: a third code added to one union that happens to spell a member of the other fails
// here until someone writes it down on purpose. A near-miss spelling is the case this catches —
// `'unreadable-cell-value'` beside `'unreadable-value'` would drop out of `Extract` and break the
// literal, rather than shipping as two names for one fault.
import { describe, expect, it } from 'vitest';
import {
  DuplicateEntryIdError,
  InvalidDragEventError,
  InvalidDurationError,
  SiblingIndexOutOfRangeError,
} from './errors.js';
import type { BuiltInThrownCode } from './errors.js';
import type { BuiltInReportCode } from './error-report.js';
import { entryId } from './ids.js';

const SHARED_CODES: Record<Extract<BuiltInThrownCode, BuiltInReportCode>, true> = {
  'mutation-cancelled': true,
  'unreadable-value': true,
};

describe('the thrown and report vocabularies (#333)', () => {
  it('share exactly the two codes whose fault both throws and reports', () => {
    expect(Object.keys(SHARED_CODES).sort()).toEqual(['mutation-cancelled', 'unreadable-value']);
  });
});

describe('SiblingIndexOutOfRangeError', () => {
  it('names the caller, the entry, the index and the legal range', () => {
    const error = new SiblingIndexOutOfRangeError(entryId('t7'), 9, 3, 'entries.update');

    expect(error.code).toBe('sibling-index-out-of-range');
    expect(error.entryId).toBe(entryId('t7'));
    expect(error.siblingIndex).toBe(9);
    expect(error.lastIndex).toBe(3);
    expect(error.operation).toBe('entries.update');
    expect(error.message).toBe(
      'entries.update: sibling index out of range for "t7": 9, last is 3. Give a whole number from 0 to 3.',
    );
  });
});

describe('DuplicateEntryIdError', () => {
  it("names the delta and the id for kind 'upsert-and-remove'", () => {
    const error = new DuplicateEntryIdError(entryId('t7'), 'entries.syncChanges', 'upsert-and-remove');

    expect(error.message).toBe(
      'entries.syncChanges: the delta both upserts and removes id "t7". Name each id in one list only.',
    );
  });
});

describe('InvalidDragEventError', () => {
  it('names the caller and the event type it got', () => {
    const error = new InvalidDragEventError('beginExternalDrag', 'pointerup');

    expect(error.code).toBe('invalid-drag-event');
    expect(error.operation).toBe('beginExternalDrag');
    expect(error.eventType).toBe('pointerup');
    expect(error.message).toBe(
      'beginExternalDrag: the event is a "pointerup". Pass the "pointerdown" event that starts the drag, from inside its listener.',
    );
  });
});

describe('InvalidDurationError', () => {
  it('names the caller and the duration it got', () => {
    const duration = { value: 1.5, unit: 'day' } as const;
    const error = new InvalidDurationError('beginExternalDrag', duration);

    expect(error.code).toBe('invalid-duration');
    expect(error.operation).toBe('beginExternalDrag');
    expect(error.duration).toBe(duration);
    expect(error.message).toBe(
      'beginExternalDrag: the duration is 1.5 day. Use a unit Gantt knows and a value of 0 or more. A day or larger unit takes a whole number.',
    );
  });
});
