// Whether the pen is writing, for work that should wait until it pauses, such as drawing slides
// that are off the screen or sending large changes to another device.
let down = false, lifted = -1e9;
export function setPenDown(on: boolean) {
  if (down && !on) lifted = performance.now();
  down = on;
}
export const penIsDown = () => down;
/** Milliseconds since the pen last lifted, or 0 while it is down. */
export const sinceLifted = () => down ? 0 : performance.now() - lifted;
/** Waits until the pen has been up for `ms`, or `most` has passed. */
export async function penPause(ms: number, most = Infinity) {
  const end = performance.now() + most;
  while ((down || performance.now() - lifted < ms) && performance.now() < end) await new Promise(r => setTimeout(r, 40));
}
