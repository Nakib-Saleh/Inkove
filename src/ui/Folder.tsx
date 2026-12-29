import { Suspense, useState } from 'react';
import { ArrowDownUp, ChevronDown, Cloud, Ellipsis, Folder as FolderIcon, FolderSync, LayoutGrid, LayoutTemplate, List, NotebookPen, Plus, RotateCcw, SquarePen, Trash2 } from 'lucide-react';
import { baseOf, childrenOf, destroy, getItem, inTrash, restore, trail, useItems, useRowsIn, useShelf, withContents } from '../data/library';
import type { Item } from '../data/types';
import { useHeld } from '../data/coming';
import { keep } from '../data/keep';
import { HERE } from '../data/room';
import { go, link } from '../route';
import { ago, anchorOf, confirm, count, IconButton, Menu, notify, part, when, type Anchor } from './bits';
import { holdMenu } from './hold';
import { HomeScreenNote } from './HomeScreenNote';
import { bookColor, ItemIcon, nameOf, newItem, NewMenu, routeOf, useItemMenu } from './items';
import { openTemplates } from './ask-template';
import { BaseCover, BookCover, Cover, PageCover } from './Thumb';
import { useLinkStatus, type LinkState } from '../folders/status';

/** The folders above. Long paths fold the middle into "…", so the name of what is open always shows whole. */
export function Trail({ item }: { item: Item }) {
  const path = trail(item), [folded, setFolded] = useState<Anchor | null>(null);
  // What belongs to a template is under Templates, also on a narrow screen, so it's always clear what is being changed.
  if ((path[0] ?? item).template) return <><span className="keep"><button onClick={() => openTemplates({ parent: null })}>Templates</button><i>/</i></span>{path.map(f => <span key={f.id}><a href={link(routeOf(f))}>{nameOf(f)}</a><i>/</i></span>)}</>;
  const hidden = path.length > 2 ? path.slice(0, -1) : [], shown = path.slice(hidden.length);
  return <>
    <span><a href="#/">All notes</a><i>/</i></span>
    {hidden.length > 0 && <span className="fold"><button aria-label="Folders above" title={hidden.map(nameOf).join(' / ')} onClick={e => setFolded(folded ? null : anchorOf(e.currentTarget))}>…</button><i>/</i></span>}
    {shown.map(f => <span key={f.id}><a href={link(routeOf(f))}>{nameOf(f)}</a><i>/</i></span>)}
    {folded && <Menu anchor={folded} label="Folders above" onClose={() => setFolded(null)} items={hidden.map(f => ({ label: nameOf(f), icon: FolderIcon, run: () => go(routeOf(f)) }))} />}
  </>;
}

type Sort = 'added' | 'edited' | 'name';
const SORTS: Record<Sort, string> = { added: 'Date added', edited: 'Last edited', name: 'Name' };
const sorted = (items: Item[], by: Sort) => by === 'added' ? items
  : [...items].sort(by === 'name' ? (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }) : (a, b) => b.updated - a.updated);
const readSort = (): Sort => { const s = localStorage.getItem('shelf-sort'); return s === 'edited' || s === 'name' ? s : 'added'; };

export function Folder({ id }: { id: string | null }) {
  const all = useShelf(), folder = id ? getItem(id) : undefined, menu = useItemMenu(id);
  const [sort, setSort] = useState(readSort), [list, setList] = useState(() => localStorage.getItem('shelf-view') === 'list');
  const [adding, setAdding] = useState<Anchor | null>(null), [sorting, setSorting] = useState<Anchor | null>(null);
  if (id && (!folder || inTrash(folder))) return <Missing />;
  const children = childrenOf(all, id), shelf = [...sorted(children.filter(i => i.kind === 'folder'), sort), ...sorted(children.filter(i => i.kind !== 'folder'), sort)];
  // On the home screen, what was open last, to go back to it in one tap.
  const notes = folder ? [] : all.filter(i => i.kind !== 'folder' && !i.trashed && !i.template), recent = notes.length > 8 ? [...notes].sort((a, b) => b.updated - a.updated).slice(0, 8) : [];
  const open = (item: Item, at: Anchor) => menu.open(item, at), view = (to: boolean) => { setList(to); keep('shelf-view', to ? 'list' : 'grid'); };
  return (
    <div className="page">
      {folder && <p className="crumbs"><Trail item={folder} /></p>}
      <div className="title">
        <h1>{folder ? nameOf(folder) : 'All notes'}</h1>
        {folder && <IconButton icon={Ellipsis} label="Folder actions" onClick={e => menu.open(folder, anchorOf(e.currentTarget))} />}
        {folder?.linked && <LinkChip item={folder} />}
        <span className="grow" />
        {children.length > 1 && <button className="plain sort-button" aria-label={`Sort by: ${SORTS[sort]}`} aria-expanded={!!sorting} onClick={e => setSorting(sorting ? null : anchorOf(e.currentTarget))}><ArrowDownUp size={16} strokeWidth={1.75} /><span>{SORTS[sort]}</span></button>}
        {children.length > 0 && <div className="choice view-choice">
          <button aria-label="Show as grid" title="Grid" aria-pressed={!list} onClick={() => view(false)}><LayoutGrid size={17} strokeWidth={1.75} /></button>
          <button aria-label="Show as list" title="List" aria-pressed={list} onClick={() => view(true)}><List size={17} strokeWidth={1.75} /></button>
        </div>}
        <button className="solid" aria-expanded={!!adding} onClick={e => setAdding(adding ? null : anchorOf(e.currentTarget))}><Plus size={17} strokeWidth={2} />New<ChevronDown size={15} strokeWidth={2} /></button>
      </div>
      {!folder && <HomeScreenNote hasNotes={all.length > 0} />}
      {recent.length > 0 && <section className="recent" aria-label="Recent">
        <h2>Recent</h2>
        <ul>{recent.map(n => <li key={n.id}><a href={link(routeOf(n))} {...holdMenu(at => open(n, at))}><ItemIcon item={n} size={20} /><strong>{nameOf(n)}</strong><small>Edited {ago(n.updated)}</small></a></li>)}</ul>
        <h2>Library</h2>
      </section>}
      {shelf.length > 0 && (list
        ? <ul className="shelf-list">{shelf.map(n => <Row key={n.id} item={n} all={all} onMenu={open} />)}</ul>
        : <ul className="shelf-grid">{shelf.map(n => <Card key={n.id} item={n} all={all} onMenu={open} />)}</ul>)}
      {!children.length && <Empty id={id} folder={!!folder} />}
      {adding && <NewMenu anchor={adding} target={id} onClose={() => setAdding(null)} />}
      {sorting && <Menu anchor={sorting} label="Sort by" onClose={() => setSorting(null)}
        items={(Object.keys(SORTS) as Sort[]).map(s => ({ label: SORTS[s], on: s === sort, run: () => { setSort(s); keep('shelf-sort', s); } }))} />}
      {menu.element}
    </div>
  );
}

const FolderLink = part(() => import('./FolderLink'));
const CHIP: Partial<Record<LinkState, string>> = { working: 'Updating…', paused: 'Waiting for you', asking: 'Needs your OK', lost: 'Folder missing', denied: 'No permission', big: 'Too many files', failed: 'Not working', elsewhere: 'Open in another tab' };
/** Shows that the folder is linked to one on a computer, where AI tools work on its notes, and how that is going. */
function LinkChip({ item }: { item: Item }) {
  const status = useLinkStatus(item.id), [open, setOpen] = useState(false), problem = status && CHIP[status.state];
  return <>
    <button className={`link-chip ${status?.state ?? 'away'}`} title={`Linked to the folder "${item.linked}"${status ? ' on this computer' : ' on a computer'}, where AI tools can work on these notes`} onClick={() => setOpen(true)}>
      <FolderSync size={15} strokeWidth={1.9} /><span>{problem || `Linked to ${item.linked}`}</span>
    </button>
    {open && <Suspense fallback={null}><FolderLink id={item.id} onClose={() => setOpen(false)} /></Suspense>}
  </>;
}

/** How much is in it, for the line under its name. */
function useSize(item: Item, all: Item[]) {
  const rows = useRowsIn(item.id), [pages, setPages] = useState(0);
  const size = item.kind === 'folder' ? count(childrenOf(all, item.id).length, 'item') : item.kind === 'base' ? count(rows.filter(r => !r.trashed).length, 'row') : item.kind === 'notebook' && pages ? count(pages, 'page') : '';
  return [size, setPages] as const;
}

/** A small cloud on what is not on this device as a whole. */
function Away({ item }: { item: Item }) {
  return useHeld(item.id)?.[1] ? <Cloud className="is-away" size={14} strokeWidth={2} role="img" aria-label={`Not all of it is on ${HERE}`} /> : null;
}

function Card({ item, all, onMenu }: { item: Item; all: Item[]; onMenu: (item: Item, at: Anchor) => void }) {
  const [size, setPages] = useSize(item, all), name = nameOf(item);
  return (
    <li className={item.kind === 'folder' ? 'is-folder' : undefined}>
      <a className="stage" href={link(routeOf(item))} aria-label={name} {...holdMenu(at => onMenu(item, at))}>
        {item.kind === 'folder' ? <span className="folder-tile"><FolderIcon size={22} strokeWidth={1.5} /></span>
          : item.kind === 'page' ? <PageCover item={item} /> : item.kind === 'base' ? <BaseCover item={item} />
          : bookColor(item) ? <BookCover item={item} onPages={setPages} /> : <Cover notebook={item.id} changed={item.updated} onPages={setPages} />}
      </a>
      <button className="caption" aria-label={`Actions for ${name}`} onClick={e => onMenu(item, anchorOf(e.currentTarget))}><strong>{name}</strong><ChevronDown size={14} strokeWidth={2} /></button>
      <small className="about">{item.kind === 'folder' ? size : `${when(item.updated)}${size ? ` · ${size}` : ''}`}<Away item={item} /></small>
    </li>
  );
}

function Row({ item, all, onMenu }: { item: Item; all: Item[]; onMenu: (item: Item, at: Anchor) => void }) {
  const [size] = useSize(item, all), name = nameOf(item);
  return (
    <li {...holdMenu(at => onMenu(item, at))}>
      <a href={link(routeOf(item))}><ItemIcon item={item} size={18} /><span>{name}</span><Away item={item} /></a>
      <small>{size}</small><small>{item.kind === 'folder' ? '' : when(item.updated)}</small>
      <IconButton icon={Ellipsis} size={17} label={`Actions for ${name}`} className="more" onClick={e => onMenu(item, anchorOf(e.currentTarget))} />
    </li>
  );
}

/** Three big ways to start, under a small drawing. */
function Empty({ id, folder }: { id: string | null; folder: boolean }) {
  return (
    <div className="start">
      <svg viewBox="0 0 220 96" width="220" height="96" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <rect x="30" y="14" width="62" height="78" rx="4" /><path d="M42 32h38M42 44h38M42 56h26" />
        <rect x="116" y="8" width="62" height="84" rx="4" transform="rotate(6 147 50)" /><path d="M126 40c10-12 18 10 28-2s12 6 16 2" transform="rotate(6 147 50)" />
        <path d="M188 84l18-46 6 3-18 46-7 4z" /><path d="M204 44l6 3" />
      </svg>
      <p>{folder ? 'This folder is empty.' : 'Nothing here yet. Your notes stay on this device, and you don\'t need an account.'}</p>
      <div className="tiles">
        <button className="start-tile" aria-label="Start a page" onClick={() => void newItem('page', id)}><SquarePen size={24} strokeWidth={1.5} /><b>Start a page</b><small>Type, with headings, lists and formulas</small></button>
        <button className="start-tile" aria-label="Start a notebook" onClick={() => void newItem('notebook', id)}><NotebookPen size={24} strokeWidth={1.5} /><b>Start a notebook</b><small>Write by hand with the pen</small></button>
        <button className="start-tile" aria-label="Start from a template" onClick={() => openTemplates({ parent: id })}><LayoutTemplate size={24} strokeWidth={1.5} /><b>Start from a template</b><small>Lecture notes, planners and more</small></button>
      </div>
    </div>
  );
}

export function Missing() {
  return <div className="page"><div className="empty"><p>This is no longer in your library. It may be in the trash.</p><a className="button solid" href="#/">Go to all notes</a></div></div>;
}

export function Trash() {
  const gone = useItems().filter(i => i.trashed).sort((a, b) => b.trashed! - a.trashed!);
  const remove = async (items: Item[]) => {
    const inside = [...new Set(items.flatMap(i => withContents(i.id)))], books = inside.filter(i => i.kind === 'notebook').length, pages = inside.filter(i => i.kind === 'page').length, bases = inside.filter(i => i.kind === 'base').length;
    const what = items.length === 1 ? `"${nameOf(items[0])}"` : `all ${items.length} items`;
    const body = `${books + pages + bases ? `This permanently deletes ${[books && count(books, 'notebook'), bases && count(bases, 'database'), pages && count(pages, 'page')].filter(Boolean).join(' and ')} and everything written inside. ` : ''}You can't undo this.`;
    if (!await confirm(`Delete ${what} forever?`, body, 'Delete forever')) return;
    await destroy(items.map(i => i.id));
    notify('Deleted');
  };
  return (
    <div className="page">
      <div className="title"><h1>Trash</h1><span className="grow" />
        {gone.length > 0 && <button className="plain danger" onClick={() => void remove(gone)}><Trash2 size={17} strokeWidth={1.75} />Empty trash</button>}
      </div>
      {gone.length ? <ul className="rows">{gone.map(i => (
        <li key={i.id}>
          <ItemIcon item={i} size={19} />
          <span>{nameOf(i)}<small>{baseOf(i) && `In "${nameOf(baseOf(i)!)}". `}Deleted {when(i.trashed!).toLowerCase()}</small></span>
          <button className="plain" onClick={() => { restore(i.id); notify(`"${nameOf(i)}" restored`); }}><RotateCcw size={16} strokeWidth={1.75} />Restore</button>
          <IconButton icon={Trash2} size={18} label={`Delete ${nameOf(i)} forever`} onClick={() => void remove([i])} />
        </li>))}</ul>
        : <div className="empty"><p>The trash is empty. Deleted notes stay here until you remove them yourself.</p></div>}
    </div>
  );
}
