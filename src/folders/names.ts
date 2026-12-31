// Where each note goes in a linked folder. A page is `Name.md` with its own things in `Name/`, a notebook is
// `Name.notebook.md` with pictures of its pages in `Name.notebook/`, a whiteboard the same with `.whiteboard`, a database is `Name.database.md`, and a folder is a folder.
// Names stay the same from one look to the next, so a file is not renamed because a note with the same name came or went.
import type { Item } from '../data/types';

export type Kind = 'folder' | 'page' | 'notebook' | 'board' | 'base';
export const kindOfItem = (i: Item): Kind => i.board ? 'board' : i.kind;
/** One note and where it is written. `dir` is the folder for what is inside it or belongs to it. */
export interface Planned { item: Item; kind: Kind; stem: string; file: string | null; dir: string }

/** The two files that tell an AI how the folder works. */
export const GUIDES = ['AGENTS.md', 'CLAUDE.md'];
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
/** A name that every computer accepts for a file: without the signs Windows forbids, not too long, and not ending like a notebook. */
export function safeName(title: string) {
  let name = (title || 'Untitled').replace(/[\\/:*?"<>|\n\r\t]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '').slice(0, 100).trim();
  name = name.replace(/\.(notebook|whiteboard|database)$/i, ' $1');
  if (!name) name = 'Untitled';
  return RESERVED.test(name) ? `${name} note` : name;
}

/** What a file in a linked folder is, from its path alone. */
export type FileKind = 'guide' | 'page' | 'notebook' | 'board' | 'base' | 'pdf' | 'picture' | 'shown' | 'other';
export function kindOf(path: string): FileKind {
  const parts = path.split('/'), name = parts[parts.length - 1].toLowerCase();
  if (parts.length === 1 && GUIDES.some(g => g.toLowerCase() === name)) return 'guide';
  if (parts.slice(0, -1).some(p => /\.(notebook|whiteboard)$/i.test(p))) return 'shown';   // pictures of notebook pages and whiteboards
  if (name.endsWith('.notebook.md')) return 'notebook';
  if (name.endsWith('.whiteboard.md')) return 'board';
  if (name.endsWith('.database.md')) return 'base';
  if (name.endsWith('.md')) return 'page';
  if (name.endsWith('.pdf')) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/.test(name)) return 'picture';
  return 'other';
}
/** The name of a note from its file: `Week 3.notebook.md` is "Week 3". */
export const stemOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.(notebook|whiteboard|database)\.md$/i, '').replace(/\.(md|pdf)$/i, '');
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
/** A path inside the folder, as a link from a file in `from` (a folder path ending in / or empty). */
export function relative(from: string, to: string) {
  const a = from.split('/').filter(Boolean), b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return encodeURI([...a.slice(same).map(() => '..'), ...b.slice(same)].join('/')).replace(/[#?]/g, encodeURIComponent);
}

const fileFor = (kind: Kind, dir: string, stem: string) => kind === 'page' ? `${dir}${stem}.md` : kind === 'notebook' ? `${dir}${stem}.notebook.md` : kind === 'board' ? `${dir}${stem}.whiteboard.md` : kind === 'base' ? `${dir}${stem}.database.md` : null;
const dirFor = (kind: Kind, dir: string, stem: string) => kind === 'notebook' ? `${dir}${stem}.notebook/` : kind === 'board' ? `${dir}${stem}.whiteboard/` : `${dir}${stem}/`;

/**
 * Where everything inside `root` goes. `children` lists what is in an item; `before` gives the name each item had last
 * time, kept when it still fits; `taken` gives the names of files in a folder that are not Inkove's, in small letters.
 * Items that are hidden from AI, and what is inside them, are left out. Rows of databases are in their table.
 */
export function plan(root: Item, children: (id: string) => Item[], before: (id: string) => string | undefined, taken: (dir: string) => Set<string> = () => new Set()): Planned[] {
  const out: Planned[] = [];
  const walk = (parent: Item, dir: string) => {
    const used = new Set<string>(), others = taken(dir);
    if (!dir) GUIDES.forEach(g => used.add(g.replace(/\.md$/, '').toLowerCase()));
    // A folder that is linked itself keeps its notes in its own folder on the computer.
    const list = children(parent.id).filter(i => !i.noAi && !i.trashed && !i.template && !(i.kind === 'folder' && i.linked));
    // Those that had a name keep it first, so that a new note with the same name gets the number.
    const order = [...list.filter(i => before(i.id) !== undefined), ...list.filter(i => before(i.id) === undefined)];
    for (const item of order) {
      const kind = kindOfItem(item), want = safeName(item.title), was = before(item.id);
      const free = (stem: string) => !used.has(stem.toLowerCase()) && !others.has(fileFor(kind, '', stem)?.toLowerCase() ?? '');
      // The number it had stays; small and capital letters follow the name.
      const kept = was === undefined ? null : new RegExp(`^${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\d+)?$`, 'i').exec(was), again = kept && `${want}${kept[1] ?? ''}`;
      let stem = again && free(again) ? again : want;
      for (let n = 2; !free(stem); n++) stem = `${want} ${n}`;
      used.add(stem.toLowerCase());
      // A notebook's pictures are in `Name.notebook/`, so a page called "Name.notebook" would clash: safeName prevents that.
      const p: Planned = { item, kind, stem, file: fileFor(kind, dir, stem), dir: dirFor(kind, dir, stem) };
      out.push(p);
      if (kind === 'folder' || kind === 'page') walk(item, p.dir);
    }
  };
  walk(root, '');
  return out;
}
