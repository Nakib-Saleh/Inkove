import { Ellipsis, FileUp, Folder as FolderIcon, FolderPlus, LayoutTemplate, NotebookPen, RotateCcw, SquarePen, Table2, Trash2 } from 'lucide-react';
import { baseOf, childrenOf, destroy, getItem, inTrash, restore, trail, useItems, useShelf, withContents } from '../data/library';
import type { Item } from '../data/types';
import { link } from '../route';
import { anchorOf, confirm, count, IconButton, notify, when } from './bits';
import { HomeScreenNote } from './HomeScreenNote';
import { ItemIcon, nameOf, newItem, routeOf, useItemMenu } from './items';
import { pickFiles } from './pdf';
import { openTemplates } from './ask-template';
import { BaseCover, Cover, PageCover } from './Thumb';

export function Trail({ item }: { item: Item }) {
  const path = trail(item);
  // What belongs to a template is under Templates, also on a narrow screen, so it's always clear what is being changed.
  if ((path[0] ?? item).template) return <><span className="keep"><button onClick={() => openTemplates({ parent: null })}>Templates</button><i>/</i></span>{path.map(f => <span key={f.id}><a href={link(routeOf(f))}>{nameOf(f)}</a><i>/</i></span>)}</>;
  return <>{[{ id: 'top', title: 'All notes', href: '#/' }, ...path.map(f => ({ id: f.id, title: nameOf(f), href: link(routeOf(f)) }))].map(f =>
    <span key={f.id}><a href={f.href}>{f.title}</a><i>/</i></span>)}</>;
}

export function Folder({ id }: { id: string | null }) {
  const all = useShelf(), folder = id ? getItem(id) : undefined, menu = useItemMenu(id);
  if (id && (!folder || inTrash(folder))) return <Missing />;
  const children = childrenOf(all, id), folders = children.filter(i => i.kind === 'folder'), notes = children.filter(i => i.kind !== 'folder');
  return (
    <div className="page">
      {folder && <p className="crumbs"><Trail item={folder} /></p>}
      <div className="title">
        <h1>{folder ? nameOf(folder) : 'All notes'}</h1>
        {folder && <IconButton icon={Ellipsis} label="Folder actions" onClick={e => menu.open(folder, anchorOf(e.currentTarget))} />}
        <span className="grow" />
        <button className="plain" onClick={() => void newItem('folder', id)}><FolderPlus size={17} strokeWidth={1.75} />New folder</button>
        <button className="plain" onClick={() => pickFiles(id)}><FileUp size={17} strokeWidth={1.75} />Import</button>
        <button className="plain" onClick={() => void newItem('notebook', id)}><NotebookPen size={17} strokeWidth={1.75} />New notebook</button>
        <button className="plain" onClick={() => void newItem('base', id)}><Table2 size={17} strokeWidth={1.75} />New database</button>
        <button className="solid" onClick={() => void newItem('page', id)}><SquarePen size={17} strokeWidth={1.75} />New page</button>
        <IconButton icon={LayoutTemplate} label="New from template" className="outlined" onClick={() => openTemplates({ parent: id })} />
      </div>
      {!folder && <HomeScreenNote hasNotes={all.length > 0} />}
      {folders.length > 0 && <ul className="folders">{folders.map(f => (
        <li key={f.id}>
          <a href={link(routeOf(f))}><FolderIcon size={19} strokeWidth={1.75} /><span>{nameOf(f)}</span><small>{childrenOf(all, f.id).length || ''}</small></a>
          <IconButton icon={Ellipsis} size={18} label={`Actions for ${nameOf(f)}`} onClick={e => menu.open(f, anchorOf(e.currentTarget))} />
        </li>))}</ul>}
      {notes.length > 0 && <ul className="books">{notes.map(n => (
        <li key={n.id}>
          <a href={link(routeOf(n))} aria-label={nameOf(n)}>{n.kind === 'page' ? <PageCover item={n} /> : n.kind === 'base' ? <BaseCover item={n} /> : <Cover notebook={n.id} changed={n.updated} />}</a>
          <div><p><strong>{nameOf(n)}</strong><small>{when(n.updated)}</small></p>
            <IconButton icon={Ellipsis} size={18} label={`Actions for ${nameOf(n)}`} onClick={e => menu.open(n, anchorOf(e.currentTarget))} /></div>
        </li>))}</ul>}
      {!children.length && <div className="empty">
        <p>{folder ? 'This folder is empty.' : 'Nothing here yet. Your notes stay on this device, and you don\'t need an account.'}</p>
        <div className="row">
          <button className="solid" onClick={() => void newItem('page', id)}><SquarePen size={17} strokeWidth={1.75} />Start a page</button>
          <button className="plain" onClick={() => void newItem('notebook', id)}><NotebookPen size={17} strokeWidth={1.75} />Start a notebook</button>
          <button className="plain" onClick={() => openTemplates({ parent: id })}><LayoutTemplate size={17} strokeWidth={1.75} />Start from a template</button>
        </div>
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
