import { Ellipsis, FileUp, Folder as FolderIcon, FolderPlus, NotebookPen, RotateCcw, Trash2 } from 'lucide-react';
import { childrenOf, destroy, getItem, inTrash, restore, trail, useItems, withContents } from '../data/library';
import type { Item } from '../data/types';
import { link } from '../route';
import { anchorOf, confirm, count, IconButton, notify, when } from './bits';
import { HomeScreenNote } from './HomeScreenNote';
import { nameOf, newItem, routeOf, useItemMenu } from './items';
import { pickPdf } from './pdf';
import { Cover } from './Thumb';

export function Trail({ item }: { item: Item }) {
  return <>{[{ id: null, title: 'All notes' }, ...trail(item).map(f => ({ id: f.id, title: nameOf(f) }))].map(f =>
    <span key={f.id ?? 'top'}><a href={link({ at: 'folder', id: f.id })}>{f.title}</a><i>/</i></span>)}</>;
}

export function Folder({ id }: { id: string | null }) {
  const all = useItems(), folder = id ? getItem(id) : undefined, menu = useItemMenu(id);
  if (id && (!folder || inTrash(folder))) return <Missing />;
  const children = childrenOf(all, id), folders = children.filter(i => i.kind === 'folder'), notebooks = children.filter(i => i.kind === 'notebook');
  return (
    <div className="page">
      {folder && <p className="crumbs"><Trail item={folder} /></p>}
      <div className="title">
        <h1>{folder ? nameOf(folder) : 'All notes'}</h1>
        {folder && <IconButton icon={Ellipsis} label="Folder actions" onClick={e => menu.open(folder, anchorOf(e.currentTarget))} />}
        <span className="grow" />
        <button className="plain" onClick={() => void newItem('folder', id)}><FolderPlus size={17} strokeWidth={1.75} />New folder</button>
        <button className="plain" onClick={() => pickPdf(id)}><FileUp size={17} strokeWidth={1.75} />Add a PDF</button>
        <button className="solid" onClick={() => void newItem('notebook', id)}><NotebookPen size={17} strokeWidth={1.75} />New notebook</button>
      </div>
      {!folder && <HomeScreenNote hasNotes={all.length > 0} />}
      {folders.length > 0 && <ul className="folders">{folders.map(f => (
        <li key={f.id}>
          <a href={link(routeOf(f))}><FolderIcon size={19} strokeWidth={1.75} /><span>{nameOf(f)}</span><small>{childrenOf(all, f.id).length || ''}</small></a>
          <IconButton icon={Ellipsis} size={18} label={`Actions for ${nameOf(f)}`} onClick={e => menu.open(f, anchorOf(e.currentTarget))} />
        </li>))}</ul>}
      {notebooks.length > 0 && <ul className="books">{notebooks.map(n => (
        <li key={n.id}>
          <a href={link(routeOf(n))} aria-label={nameOf(n)}><Cover notebook={n.id} changed={n.updated} /></a>
          <div><p><strong>{nameOf(n)}</strong><small>{when(n.updated)}</small></p>
            <IconButton icon={Ellipsis} size={18} label={`Actions for ${nameOf(n)}`} onClick={e => menu.open(n, anchorOf(e.currentTarget))} /></div>
        </li>))}</ul>}
      {!children.length && <div className="empty">
        <p>{folder ? 'This folder is empty.' : 'Nothing here yet. Your notes stay on this device, and you don\'t need an account.'}</p>
        <button className="solid" onClick={() => void newItem('notebook', id)}><NotebookPen size={17} strokeWidth={1.75} />Start a notebook</button>
      </div>}
      {menu.element}
    </div>
  );
}

export function Missing() {
  return <div className="page"><div className="empty"><p>This is no longer in your library. It may be in the trash.</p><a className="button solid" href="#/">Go to all notes</a></div></div>;
}

export function Trash() {
  const gone = useItems().filter(i => i.trashed).sort((a, b) => b.trashed! - a.trashed!);
  const remove = async (items: Item[]) => {
    const books = new Set(items.flatMap(i => withContents(i.id)).filter(i => i.kind === 'notebook').map(i => i.id)).size;
    const what = items.length === 1 ? `"${nameOf(items[0])}"` : `all ${items.length} items`;
    const body = `${books ? `This permanently deletes ${count(books, 'notebook')} and everything written inside. ` : ''}You can't undo this.`;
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
          {i.kind === 'folder' ? <FolderIcon size={19} strokeWidth={1.75} /> : <NotebookPen size={19} strokeWidth={1.75} />}
          <span>{nameOf(i)}<small>Deleted {when(i.trashed!).toLowerCase()}</small></span>
          <button className="plain" onClick={() => { restore(i.id); notify(`"${nameOf(i)}" restored`); }}><RotateCcw size={16} strokeWidth={1.75} />Restore</button>
          <IconButton icon={Trash2} size={18} label={`Delete ${nameOf(i)} forever`} onClick={() => void remove([i])} />
        </li>))}</ul>
        : <div className="empty"><p>The trash is empty. Deleted notes stay here until you remove them yourself.</p></div>}
    </div>
  );
}
