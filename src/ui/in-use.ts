// Whether this screen is being used now, so that nothing opens by itself under a pen or while someone types.
import { sinceLifted } from '../ink/pen';

/** Someone who wrote or typed this short a time ago is still at it. After a touch, it only takes a moment to be done. */
const AT_IT = 15_000, TOUCH = 2500;
let typed = -1e9, touched = -1e9, held = false;

export function watchUse() {
  const quietly = { capture: true, passive: true }, key = () => { typed = performance.now(); }, touch = (on: boolean) => () => { held = on; touched = performance.now(); };
  addEventListener('keydown', key, quietly); addEventListener('input', key, quietly);   // a keyboard on the screen doesn't always give keys
  addEventListener('pointerdown', touch(true), quietly); addEventListener('pointerup', touch(false), quietly); addEventListener('pointercancel', touch(false), quietly);
}
export const inUse = () => held || sinceLifted() < AT_IT || performance.now() - typed < AT_IT || performance.now() - touched < TOUCH
  || !!document.querySelector('dialog[open], .popover, .pad');   // a window, a menu or a sketch is open
