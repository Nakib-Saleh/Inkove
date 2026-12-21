// Handwriting that was copied. Notebooks and typed pages share it, so ink can be copied from one to the other.
import { useSyncExternalStore } from 'react';
import type { Ink } from './ink';

let held: Ink[] = [];
const listeners = new Set<() => void>();
export const clip = () => held;
export function setClip(inks: Ink[]) { held = inks; listeners.forEach(f => f()); }
export const onClip = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useClip = () => useSyncExternalStore(onClip, clip);
