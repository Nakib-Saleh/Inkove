// Handwriting that was copied. Notebooks and typed pages share it, so ink can be copied from one to the other.
import { useSyncExternalStore } from 'react';
import type { Ink } from './ink';

let held: Ink[] = [];
const listeners = new Set<() => void>();
export const clip = () => held;
/** Put on the system clipboard as well, so pasting knows that handwriting was copied last and not a picture. */
export const INK_MARK = 'Handwriting from Inkove';
export function setClip(inks: Ink[]) {
  held = inks; listeners.forEach(f => f());
  navigator.clipboard?.writeText(INK_MARK).catch(() => {});
}
/** What a paste holds: pictures, handwriting copied here, or something else. */
export function pasted(data: DataTransfer | null): { pictures: File[]; ink: boolean } {
  const text = data?.getData('text/plain') ?? '', pictures = [...data?.files ?? []].filter(f => f.type.startsWith('image/'));
  return { pictures: text === INK_MARK ? [] : pictures, ink: held.length > 0 && (text === INK_MARK || (!pictures.length && !text)) };
}
/** A page of a notebook that was copied, to be shown on a typed page. Other programs get its address. */
let sheet: { book: string; page: string; text: string } | null = null;
export function copySheet(book: string, page: string, text: string) { sheet = { book, page, text }; return navigator.clipboard.writeText(text); }
export const pastedSheet = (data: DataTransfer | null) => sheet && data?.getData('text/plain').trim() === sheet.text ? sheet : null;
export const onClip = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useClip = () => useSyncExternalStore(onClip, clip);
