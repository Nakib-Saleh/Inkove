// Which pictures and PDFs this device holds is its own choice: how much room they may take, and which notes always keep theirs
// here. It is never synced. What follows from it is worked out in sync/space.ts.
import { checkSpace } from './coming';
import { keep } from './keep';

/** How many bytes pictures and PDFs may take on this device. Null: all of them are kept here. */
export const roomHere = () => { try { return Number(localStorage.getItem('room')) || null; } catch { return null; } };
export function setRoom(bytes: number | null) { if (bytes) keep('room', String(bytes)); else localStorage.removeItem('room'); checkSpace(); }

/** The notes and folders that always keep their pictures and PDFs here, with everything inside them. */
export const keptHere = () => { try { return new Set(JSON.parse(localStorage.getItem('kept-here') ?? '[]') as string[]); } catch { return new Set<string>(); } };
export function keepHere(ids: string[], on: boolean) {
  const all = keptHere();
  for (const id of ids) if (on) all.add(id); else all.delete(id);
  keep('kept-here', JSON.stringify([...all])); checkSpace();
}

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
/** This device, in a sentence. */
export const HERE = /iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1 ? 'this iPad' : /iPhone/.test(ua) ? 'this iPhone' : /Android/.test(ua) ? /Mobile/.test(ua) ? 'this phone' : 'this tablet' : 'this computer';
