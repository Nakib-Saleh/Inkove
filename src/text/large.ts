// Pinching open on a window or a sketch gives it the whole screen, and pinching closed on the pad puts it away again.
// Two fingers that only scroll keep scrolling: nothing is stopped until the fingers clearly move apart or together.
// iPadOS Safari zooms the whole page on a pinch unless its own gesture events are stopped, and on a laptop a pinch on the
// touchpad comes as a wheel with the control key. Both are only stopped over what can be opened.
const OPEN = 1.45, SHUT = 0.65, WHEEL = 40;

/** `grows`: wait for fingers that move apart, or else for fingers that come together. Returns how to stop watching. */
export function watchPinch(root: HTMLElement, find: (t: EventTarget | null) => HTMLElement | null, grows: boolean, then: (el: HTMLElement) => void) {
  // `done`: it acted already. The rest of the same movement is still a pinch, and must not zoom the whole page.
  let on: { el: HTMLElement; d: number; done?: boolean } | null = null, wheel = 0, wheelAt = 0;
  const apart = (e: TouchEvent) => { const [a, b] = e.touches; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
  const pen = (e: TouchEvent) => [...e.touches].some(t => (t as Touch & { touchType?: string }).touchType === 'stylus');
  const start = (e: TouchEvent) => {
    on = null;
    if (e.touches.length !== 2 || pen(e)) return;
    const a = find(e.touches[0].target), b = find(e.touches[1].target);
    if (a && a === b) on = { el: a, d: Math.max(20, apart(e)) };
  };
  const move = (e: TouchEvent) => {
    if (!on || e.touches.length !== 2) return;
    if (on.done) { if (e.cancelable) e.preventDefault(); return; }
    const k = apart(e) / on.d;
    if (Math.abs(k - 1) > 0.06 && e.cancelable) e.preventDefault();   // a pinch, not a scroll: nothing else may zoom or move
    if (grows ? k > OPEN : k < SHUT) { on.done = true; then(on.el); }
  };
  const end = (e: TouchEvent) => { if (e.touches.length < 2) on = null; };
  const gesture = (e: Event) => { if (find(e.target)) e.preventDefault(); };
  const wheeled = (e: WheelEvent) => {
    const el = e.ctrlKey ? find(e.target) : null;
    if (!el) return;
    e.preventDefault();
    if (e.timeStamp - wheelAt > 300) wheel = 0;
    wheelAt = e.timeStamp; wheel += grows ? -e.deltaY : e.deltaY;
    if (wheel >= WHEEL) { wheel = 0; then(el); }
  };
  const opts = { capture: true, passive: false };
  root.addEventListener('touchstart', start, opts); root.addEventListener('touchmove', move, opts);
  root.addEventListener('touchend', end, opts); root.addEventListener('touchcancel', end, opts);
  root.addEventListener('gesturestart', gesture, opts); root.addEventListener('gesturechange', gesture, opts);
  root.addEventListener('wheel', wheeled, opts);
  return () => {
    root.removeEventListener('touchstart', start, opts); root.removeEventListener('touchmove', move, opts);
    root.removeEventListener('touchend', end, opts); root.removeEventListener('touchcancel', end, opts);
    root.removeEventListener('gesturestart', gesture, opts); root.removeEventListener('gesturechange', gesture, opts);
    root.removeEventListener('wheel', wheeled, opts);
  };
}
