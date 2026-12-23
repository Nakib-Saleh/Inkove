// Whether the pen is writing, for work that should wait until it pauses, such as drawing slides
// that are off the screen or sending large changes to another device.
let down = false, lifted = -1e9;
export function setPenDown(on: boolean) {
  if (down && !on) lifted = performance.now();
  down = on;
}
export const penIsDown = () => down;
// Safari says for every touch whether it is a pen, and Chrome gives no touches for a pen at all. Only believed once a pen was seen.
let tells = false;
/** Which touches are on the screen, and whether one of them is the pen. Null when the browser doesn't tell. */
export function onGlass(e: TouchEvent): { fingers: number; pen: boolean | null } {
  let pens = 0;
  for (const t of e.touches) if ((t as Touch & { touchType?: string }).touchType === 'stylus') pens++;
  tells ||= pens > 0;
  return { fingers: e.touches.length - pens, pen: tells ? pens > 0 : null };
}
/** Milliseconds since the pen last lifted, or 0 while it is down. */
export const sinceLifted = () => down ? 0 : performance.now() - lifted;
/** Waits until the pen has been up for `ms`, or `most` has passed. */
export async function penPause(ms: number, most = Infinity) {
  const end = performance.now() + most;
  while ((down || performance.now() - lifted < ms) && performance.now() < end) await new Promise(r => setTimeout(r, 40));
}
