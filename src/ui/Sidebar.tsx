import { useState } from 'react';
import { ChevronRight, ChevronsLeft, Cloud, CloudOff, Ellipsis, FileUp, FolderPlus, Home, LayoutTemplate, NotebookPen, Search, Settings, SquarePen, Table2, Trash2, Zap } from 'lucide-react';
import { childrenOf, folderOf, trail, getItem, useShelf } from '../data/library';
import type { Item } from '../data/types';
import { link, useRoute } from '../route';
import { anchorOf, IconButton } from './bits';
import { ItemIcon, nameOf, newItem, routeOf, useItemMenu } from './items';
import { pickFiles } from './pdf';
import { connectNow, useSyncLine } from './SyncSettings';
import { openTemplates } from './ask-template';

function readOpen(): string[] { try { return JSON.parse(localStorage.getItem('open') ?? '[]') as string[]; } catch { return []; } }

export function Sidebar({ onClose, onSearch, onSettings, onPick }: { onClose: () => void; onSearch: () => void; onSettings: () => void; onPick: () => void }) {
  const all = useShelf(), route = useRoute(), openId = route.at === 'trash' ? null : route.id;
  const [open, setOpen] = useState(() => new Set(readOpen()));
  const menu = useItemMenu(openId);
  // New things go into the folder on screen, or next to the open notebook or page.
  const here = openId ? getItem(openId) : undefined, target = folderOf(here);
  const inside = new Set(here ? trail(here).map(f => f.id) : []);
  const toggle = (id: string, to: boolean) => {
    const next = new Set(open);
    if (to) next.add(id); else next.delete(id);
    setOpen(next);
    localStorage.setItem('open', JSON.stringify([...next]));
  };
  const rows = (parent: string | null, depth: number): React.ReactNode => childrenOf(all, parent).map((item: Item) => {
    const folder = item.kind === 'folder' || (item.kind === 'page' && childrenOf(all, item.id).length > 0), expanded = folder && open.has(item.id);
    return (
      <li key={item.id}>
        <div className={`tree-row ${item.id === openId ? 'on' : ''} ${!expanded && inside.has(item.id) ? 'holds' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}>
          {folder
            ? <button className="twist" aria-label={expanded ? `Close ${nameOf(item)}` : `Open ${nameOf(item)}`} aria-expanded={expanded} onClick={() => toggle(item.id, !expanded)}><ChevronRight size={15} /></button>
            : <span className="twist" />}
          <a href={link(routeOf(item))} onClick={onPick} aria-current={item.id === openId ? 'page' : undefined}>
            <ItemIcon item={item} /><span>{nameOf(item)}</span>
          </a>
          <IconButton icon={Ellipsis} size={17} label={`Actions for ${nameOf(item)}`} className="more" onClick={e => menu.open(item, anchorOf(e.currentTarget))} />
        </div>
        {expanded && <ul>{rows(item.id, depth + 1)}</ul>}
      </li>
    );
  });
  const list = rows(null, 0) as React.ReactNode[], sync = useSyncLine();
  return (
    <nav className="sidebar" aria-label="Library">
      <header><strong>Inkove</strong><IconButton icon={ChevronsLeft} label="Hide sidebar" onClick={onClose} /></header>
      <button className="side" onClick={onSearch}><Search size={17} strokeWidth={1.75} />Search</button>
      <a className={`side ${route.at === 'folder' && !route.id ? 'on' : ''}`} href="#/" onClick={onPick}><Home size={17} strokeWidth={1.75} />All notes</a>
      <div className="side-pair"><button className="side" onClick={() => { void newItem('page', target); onPick(); }}><SquarePen size={17} strokeWidth={1.75} />New page</button>
        <IconButton icon={LayoutTemplate} size={17} label="New from template" onClick={() => { openTemplates({ parent: target }); onPick(); }} /></div>
      <button className="side" onClick={() => { void newItem('notebook', target); onPick(); }}><NotebookPen size={17} strokeWidth={1.75} />New notebook</button>
      <button className="side" onClick={() => { void newItem('base', target); onPick(); }}><Table2 size={17} strokeWidth={1.75} />New database</button>
      <button className="side" onClick={() => { pickFiles(target); onPick(); }}><FileUp size={17} strokeWidth={1.75} />Import</button>
      <button className="side" onClick={() => void newItem('folder', target)}><FolderPlus size={17} strokeWidth={1.75} />New folder</button>
      <h2>Library</h2>
      <ul className="tree">{list.length ? list : <li className="hint">Your pages, notebooks and folders appear here.</li>}</ul>
      <footer>
        <a className={`side ${route.at === 'trash' ? 'on' : ''}`} href="#/trash" onClick={onPick}><Trash2 size={17} strokeWidth={1.75} />Trash</a>
        {sync && <div className="sync-row">
          <button className={`side sync-state ${sync.on ? '' : 'off'}`} onClick={onSettings}>{sync.on ? <Cloud size={17} strokeWidth={1.75} /> : <CloudOff size={17} strokeWidth={1.75} />}<span>{sync.text}</span></button>
          {/* Fast sync: a tap connects now. */}
          {sync.fast && <button className={`fast-mark ${sync.fast.live ? 'live' : ''}`} aria-label={sync.fast.label} title={sync.fast.label} onClick={connectNow}><Zap size={15} strokeWidth={2} /></button>}
        </div>}
        <button className="side" onClick={onSettings}><Settings size={17} strokeWidth={1.75} />Settings and backup</button>
      </footer>
      {menu.element}
    </nav>
  );
}
