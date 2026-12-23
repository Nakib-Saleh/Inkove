// Two fingers tapping undo, three redo. Only a quick tap counts: all fingers land together, stay where they
// are and lift again. A resting hand, a pinch, a scroll or anything near the pen in time is never a tap.

const TOGETHER = 130;        // all fingers land within this many ms
const QUICK = 300;           // and are gone again after this many
const STILL = 9;             // px each may move
const BIG = 75;              // px: wider than a fingertip is a hand
const PEN = 600;             // ms after the pen in which touches are a resting hand
const WAIT = 110;            // ms to see whether the pen follows: then it was the hand landing before it

export interface Contact { pointerId: number; clientX: number; clientY: number; width: number; height: number; timeStamp: number }

export class Taps {
  private on = new Map<number, { x: number; y: number }>();
  private count = 0;
  private began = 0;
  private ok = false;
  private barred = false;
  private lastPen = -1e9;
  private waiting: { timer: ReturnType<typeof setTimeout>; fingers: number } | null = null;
  constructor(private tap: (fingers: number) => void) {}
  down(e: Contact) {
    if (!this.on.size) { this.ok = !this.barred && e.timeStamp - this.lastPen > PEN; this.barred = false; this.count = 0; this.began = e.timeStamp; }
    this.on.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.count++;
    if (this.count > 3 || e.timeStamp - this.began > TOGETHER || Math.max(e.width, e.height) > BIG) this.ok = false;
  }
  move(e: Contact) {
    const at = this.ok && this.on.get(e.pointerId);
    if (at && (Math.hypot(e.clientX - at.x, e.clientY - at.y) > STILL || Math.max(e.width, e.height) > BIG)) this.ok = false;
  }
  /** True when this ended a tap. */
  up(e: Contact, cancelled = false) {
    this.move(e);
    if (!this.on.delete(e.pointerId)) return false;
    if (cancelled) this.ok = false;
    if (this.on.size || !this.ok) return false;
    this.ok = false;
    if (this.count < 2 || e.timeStamp - this.began > QUICK) return false;
    this.finish();   // the tap before this one
    this.waiting = { fingers: this.count, timer: setTimeout(() => this.finish(), WAIT) };
    return true;
  }
  private finish() { const w = this.waiting; this.stop(); if (w) this.tap(w.fingers); }
  /** The touches now, or the next ones when there are none, are for something else. */
  no() { if (this.on.size) this.ok = false; else this.barred = true; }
  /** The pen is on the screen, or was just now. */
  pen(time: number) { this.lastPen = time; this.ok = false; this.stop(); }
  /** A tap with more fingers is still being waited for. */
  get busy() { return !!this.waiting; }
  stop() { if (this.waiting) clearTimeout(this.waiting.timer); this.waiting = null; }
}
