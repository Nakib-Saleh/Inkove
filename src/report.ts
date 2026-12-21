// A test report for tuning the app on a real iPad. Only used by the version served from the laptop.
import { database } from './data/db';
import { timings } from './ink/surface';

const errors: string[] = [];
const note = (e: unknown) => { errors.push(String(e instanceof Error ? e.stack ?? e.message : e).slice(0, 600)); if (errors.length > 20) errors.shift(); };
export function watchErrors() {
  addEventListener('error', e => note(e.error ?? e.message));
  addEventListener('unhandledrejection', e => note(e.reason));
}
function spread(list: number[]) {
  const s = [...list].sort((a, b) => a - b), at = (q: number) => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))] * 10) / 10 : null;
  return { count: s.length, typical: at(0.5), worst5pct: at(0.95), worst: at(1) };
}
export async function sendReport(): Promise<string> {
  const db = await database(), store = await navigator.storage?.estimate?.();
  const body = {
    time: new Date().toISOString(), browser: navigator.userAgent, screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}`,
    homeScreen: matchMedia('(display-mode: standalone)').matches, protectedStorage: await navigator.storage?.persisted?.(),
    storage: store && { used: store.usage, limit: store.quota },
    saved: { items: await db.count('items'), pages: await db.count('pages'), strokes: await db.count('strokes') },
    inputDelayMs: spread(timings.delay), drawMs: spread(timings.draw), pageDrawSliceMs: spread(timings.render),
    strokes: timings.strokes, cutOff: timings.cancelled, repeatedPointsSkipped: timings.repeats,
    frames: timings.frames, slowFrames: timings.slowFrames, touches: timings.touches, errors,
  };
  try {
    const r = await fetch('/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(String(r.status));
    return 'Report sent to your laptop';
  } catch { return 'Could not reach the laptop. Check that the server is still running.'; }
}
