// interaction/ — gesture controllers as drafts: Drag, Resize, LinkCreate, Select (plans/01 §9). Touches the DOM.
// Never writes model/selection state on pointerdown; one transaction per gesture, at commit (I6).
export { attachEntryGestures } from './entry-gestures.js';
export { attachKeyboardEditing } from './keyboard-editing.js';
export { attachColumnGestures } from './column-gestures.js';
export type { EntryGestureContext, EntryGesture, DraftOptions, EntryHit } from '../view/index.js';
export type { ColumnGestureContext } from '../view/index.js';
export { createPointerGesture } from './pointer-gesture.js';
export type { PointerGestureCallbacks, PointerGestureController } from './pointer-gesture.js';
export { attachConnect } from './connect.js';
export { beginExternalDragStream } from './external-drag.js';
