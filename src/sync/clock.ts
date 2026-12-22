// Which device this is, and a clock for changes that always counts up, even when two changes come in
// the same millisecond or the device's own clock is a little behind another's.
import { newId } from '../data/types';

function kept(key: string, make: () => string) {
  try {
    let v = localStorage.getItem(key);
    if (!v) { v = make(); localStorage.setItem(key, v); }
    return v;
  } catch { return make(); }
}
/** Made once per device and browser. Two tabs on one device share it. */
export const device = kept('device-id', () => newId().replace(/-/g, '').slice(0, 10));

/** A name for this device that people recognise, such as "iPad". */
export function deviceName(): string {
  try { const own = localStorage.getItem('device-name'); if (own) return own; } catch { /* fall through */ }
  const ua = navigator.userAgent;
  if (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows laptop';
  if (/Mac/.test(ua)) return 'Mac';
  return 'This device';
}
export const setDeviceName = (name: string) => { try { if (name.trim()) localStorage.setItem('device-name', name.trim()); else localStorage.removeItem('device-name'); } catch { /* not kept */ } };

let last = 0, count = 0;
const stamp = (ms: number, n: number) => `${ms.toString(36).padStart(9, '0')}${n.toString(36).padStart(4, '0')}.${device}`;
/** A new time for a change, later than every time this device has made or seen. */
export function tick(): string {
  const now = Date.now();
  if (now > last) { last = now; count = 0; } else count++;
  return stamp(last, count);
}
/** Takes note of a time from another device, so that changes made here afterwards count as later. */
export function see(clock: string) {
  const ms = parseInt(clock.slice(0, 9), 36), n = parseInt(clock.slice(9, 13), 36);
  if (ms > last || (ms === last && n > count)) { last = ms; count = n; }
}
/** The device that made a change. */
export const madeBy = (clock: string) => clock.slice(14);
