// Which pages link to an item: "Linked from". It is worked out from the short records that every page has
// for searching, kept in memory, and follows changes made here, in other tabs and on other devices.
import { penIsDown } from '../ink/pen';
import { onRemote } from '../sync/events';
import { plainMath } from '../text/plain';
import { boxesOn, database, onLocalChange, pagesOf, reading, save } from './db';
import { onOtherTab } from './docs';
import { getItem } from './library';
import { changeLinks, linksOf, runsIn, targetOf } from './links';
import type { BoxRec, DocJson, TextRec } from './types';
import { shownMark, windowOf } from './window-id';

/** What each page links to. */
const links = new Map<string, string[]>();
/** What each box of typed text on a notebook page links to. Read from the boxes themselves, as there are few with links. */
const boxes = new Map<string, { page: string; to: string[] }>();
const listeners = new Set<(to: Set<string>) => void>(), waiting = new Set<string>(), waitingBoxes = new Set<string>();
let ready: Promise<void> | undefined, timer: ReturnType<typeof setTimeout> | undefined, hears = false;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Runs `f` with the items whose list may have changed, soon after a page that links to them did. */
export function onLinks(f: (to: Set<string>) => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** Reads again what these pages link to. */
async function look() {
  clearTimeout(timer);
  const ids = [...waiting], some = [...waitingBoxes], db = await database(), to = new Set<string>();
  waiting.clear(); waitingBoxes.clear();
  await Promise.all(some.map(async id => {
    boxes.get(id)?.to.forEach(x => to.add(x));
    boxes.delete(id);
    const box = await db.get('boxes', id);
    if (box) note(box);
    boxes.get(id)?.to.forEach(x => to.add(x));
  }));
  await Promise.all(ids.map(async id => {
    const now = (await db.get('texts', id))?.links ?? [];
    for (const x of [...links.get(id) ?? [], ...now]) to.add(x);
    if (now.length) links.set(id, now); else links.delete(id);
  }));
  if (to.size) listeners.forEach(f => f(to));
}
function note(b: BoxRec) { const to = linksOf(b.doc); if (to.length) boxes.set(b.id, { page: b.page, to }); }
/** While you type, the page is saved again and again: it is looked at once, when that pauses. */
function again(ids: string[], some: string[] = []) { if (!ids.length && !some.length) return; ids.forEach(id => waiting.add(id)); some.forEach(id => waitingBoxes.add(id)); clearTimeout(timer); timer = setTimeout(() => void look(), 900); }

function hear() {
  if (hears) return;
  hears = true;
  const of = (keys: string[], kind: string) => keys.filter(k => k.startsWith(kind)).map(k => k.slice(2));
  onLocalChange(keys => again(of(keys, 'd/'), of(keys, 'b/')));
  onRemote(a => again([...a.docs.map(d => d.id), ...a.docsGone], [...a.boxes, ...a.boxesGone].map(b => b.id)));
  onOtherTab(id => again([id]));
}
async function start() {
  hear();
  const db = await database(), old: string[] = [];
  for (let from: IDBKeyRange | null = null, part: TextRec[]; (part = await db.getAll('texts', from, 100)).length; from = IDBKeyRange.lowerBound(part[part.length - 1].id, true))
    for (const t of part) if (!t.links) old.push(t.id); else if (t.links.length) links.set(t.id, t.links);
  for (let from: IDBKeyRange | null = null, part: BoxRec[]; (part = await db.getAll('boxes', from, 100)).length; from = IDBKeyRange.lowerBound(part[part.length - 1].id, true)) part.forEach(note);
  if (old.length) void fill(old);
}
/** Pages saved before links were noted: done once, one page at a time, and never while the pen is down. */
async function fill(ids: string[]) {
  for (const id of ids) {
    do await wait(penIsDown() ? 500 : 30); while (penIsDown());
    let found = false;
    const ok = await save(['docs', 'texts'], tx => {
      void tx.objectStore('texts').get(id).then(async t => {
        if (!t || t.links) return;
        const doc = await tx.objectStore('docs').get(id), to = doc ? linksOf(doc.doc) : [];
        found = to.length > 0;
        void tx.objectStore('texts').put({ ...t, links: to });
      });
    }, true);
    if (!ok) return;
    if (found) again([id]);
  }
}

/** The slides and cards on whiteboards: which page of a notebook, or which item. Read when they are asked for, as there are few. */
async function onBoards() {
  const all = (await reading(db => db.getAllFromIndex('strokes', 'src'))).filter(s => s.show), db = await database(), home = new Map<string, string | undefined>();
  for (const { page } of all) if (!home.has(page)) home.set(page, (await db.get('pages', page))?.notebook);
  return all.flatMap(s => { const to = targetOf(s.link), board = home.get(s.page); return to && board ? [{ board, page: s.show === 'card' ? undefined : to.page, card: s.show === 'card' ? to.id : undefined }] : []; });
}

/** The pages and notebooks that link to an item or to a page of a notebook, and the whiteboards that show it. Some of them may be in the trash. */
export async function linkedFrom(id: string): Promise<string[]> {
  await (ready ??= start().catch((error: unknown) => { ready = undefined; throw error; }));
  if (waiting.size || waitingBoxes.size) await look();
  const db = await database(), pages = new Set([...boxes.values()].filter(b => b.to.includes(id)).map(b => b.page)), from = new Set([...links].filter(([, to]) => to.includes(id)).map(([p]) => p));
  // A window shows its page also after that moved to another notebook.
  const own = getItem(id)?.kind === 'notebook' ? (await pagesOf(id)).map(p => p.id) : [];
  for (const p of own) for (const [x, to] of links) if (to.includes(shownMark(p))) from.add(x);
  for (const { board, page, card } of await onBoards()) if (card === id || (page && (page === id || shownMark(page) === id || own.includes(page)))) from.add(board);
  for (const p of pages) { const page = await db.get('pages', p); if (page) from.add(page.notebook); }
  from.delete(id);
  return [...from];
}

/** `page` is the page of a notebook that it stands on. */
export interface Line { before: string; name: string; after: string; page?: string }
const words = (list: DocJson[]) => list.map(n => n.text ?? (n.type === 'math' ? plainMath(String(n.attrs?.tex ?? '')) : ' ')).join('').replace(/\s+/g, ' ');
const short = (s: string, most: number, end: boolean) => s.length <= most ? s : end ? `…${s.slice(-most).replace(/^\S*\s/, '')}` : `${s.slice(0, most).replace(/\s\S*$/, '')}…`;
/** The lines of a page that link to an item, with the names that things have now. A page that only holds the item inside it gives none. */
export async function linesTo(from: string, id: string): Promise<Line[]> {
  const db = await database(), out: Line[] = [], order = getItem(id)?.kind === 'notebook' ? (await pagesOf(id)).map(p => p.id) : [];
  let page: string | undefined;
  const read = (n: DocJson) => {
    const win = n.type === 'page' && windowOf(n.attrs?.id), at = win ? order.indexOf(win.page) : -1;
    if (win) { if (at >= 0 || shownMark(win.page) === id) out.push({ before: at < 0 ? '' : getItem(id)?.board ? 'Shows a place' : `Shows page ${at + 1}`, name: '', after: '' }); return; }
    if (n.type === 'page') { if (n.attrs?.id === id && getItem(id)?.parent !== from) out.push({ before: '', name: '', after: '' }); return; }
    const line = n.content ?? [];
    if (!line.some(c => c.marks)) { line.forEach(read); return; }
    const run = runsIn(line).find(r => r.target.id === id || r.target.page === id);
    if (run) out.push({ before: short(words(line.slice(0, run.from)), 70, true), name: words(line.slice(run.from, run.to)), after: short(words(line.slice(run.to)), 130, false), ...(page && { page }) });
  };
  const all = (doc: DocJson) => read(changeLinks(doc, r => { const text = getItem(r.target.id)?.title; return text ? { text, title: text, href: r.href } : null; }));
  if (getItem(from)?.kind === 'notebook') {
    const written = (await pagesOf(from)).map(p => p.id).filter(p => [...boxes.values()].some(b => b.page === p && b.to.includes(id)));
    for (const b of (await boxesOn(written)).sort((a, b) => written.indexOf(a.page) - written.indexOf(b.page) || a.y - b.y)) if (boxes.get(b.id)?.to.includes(id)) { page = b.page; all(b.doc); }
    const slides = new Set<number>();
    for (const b of getItem(from)!.board ? await onBoards() : []) if (b.board === from) {
      const at = b.page ? order.indexOf(b.page) : -1;
      if (b.card === id) { if (!out.some(l => l.before === 'As a card')) out.push({ before: 'As a card', name: '', after: '' }); }
      else if (at >= 0) slides.add(at + 1);
      else if (b.page && (b.page === id || shownMark(b.page) === id) && !out.length) out.push({ before: '', name: '', after: '' });
    }
    if (slides.size) out.push({ before: `Shows page${slides.size > 1 ? 's' : ''} ${[...slides].sort((a, b) => a - b).join(', ')}`, name: '', after: '' });
    return out;
  }
  const doc = (await db.get('docs', from))?.doc;
  if (doc) all(doc);
  return out;
}
