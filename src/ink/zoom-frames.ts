// Only in the trial: how long the frames of a zoom take on a real iPad. Numbers only, nothing of what is written, and only to the laptop that serves the trial.
import type { Board } from './board';

interface Inside { compose(zooming: boolean): void; view: { s: number }; tiles: Map<string, unknown>; W: number; H: number; dpr: number; raf: number }

export function watchZoom(board: Board) {
  if (navigator.maxTouchPoints < 2 || navigator.userAgent.includes('Headless')) return;
  const b = board as unknown as Inside, compose = b.compose, zooms: { from: number; to: number; frames: number[]; js: number[] }[] = [];
  let last = 0, timer = 0, now: (typeof zooms)[number] | null = null;
  const send = () => {
    const body = { zooms: zooms.splice(0), size: [b.W, b.H, b.dpr], squares: b.tiles.size, browser: navigator.userAgent };
    void fetch('/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  };
  b.compose = function (zooming) {
    const began = performance.now();
    compose.call(this, zooming);
    if (!zooming) return;
    if (!now || began - last > 250) { now = { from: b.view.s, to: 0, frames: [], js: [] }; zooms.push(now); if (zooms.length > 40) zooms.shift(); } else now.frames.push(Math.round(began - last));
    now.js.push(Math.round((performance.now() - began) * 10) / 10); now.to = b.view.s; last = began;
    clearTimeout(timer); timer = window.setTimeout(send, 3000);
  };
}
