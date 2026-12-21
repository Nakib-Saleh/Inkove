// Brings what was written on the three trial pages into the library, once. Only the Wi-Fi address had them.
// This file can go once Phase 4 is online.
import { openDB } from 'idb';
import { recordFor, textFor } from './docs';
import { addPages } from './library';
import { newId, type DocJson, type InkStyle, type Item, type Jot } from './types';

const NAMES: Record<InkStyle, string> = { page: 'In the page (trial)', beside: 'Beside it (trial)', popup: 'Pop-up (trial)' };
export async function bringTrialPages() {
  if (localStorage.getItem('trial-moved') || !(await indexedDB.databases()).some(d => d.name === 'inkove-try')) return;
  const db = await openDB('inkove-try', 1), made: Parameters<typeof addPages>[0] = [], now = Date.now();
  for (const [i, ink] of (Object.keys(NAMES) as InkStyle[]).entries()) {
    const old = await db.get('pages', ink) as { doc: DocJson; jots: Jot[] } | undefined;
    if (!old) continue;
    const item: Item = { id: newId(), kind: 'page', parent: null, title: NAMES[ink], order: now + i, created: now, updated: now, trashed: null, ink };
    made.push({ item, doc: recordFor(item.id, old.doc, old.jots), text: textFor(item.id, old.doc) });
  }
  db.close();
  if (!made.length || await addPages(made, [])) localStorage.setItem('trial-moved', 'yes');
}
