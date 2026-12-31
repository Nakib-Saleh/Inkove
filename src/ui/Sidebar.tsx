import { useRef, useState } from 'react';
import { ChevronRight, ChevronsLeft, Cloud, CloudOff, Ellipsis, Home, Plus, Search, Settings, SquarePen, Trash2, Zap } from 'lucide-react';
import { childrenOf, folderOf, trail, getItem, useShelf } from '../data/library';
import type { Item } from '../data/types';
import { link, useRoute } from '../route';
import { anchorOf, IconButton, type Anchor } from './bits';
import { holdMenu } from './hold';
import { ItemIcon, nameOf, newItem, NewMenu, routeOf, useItemMenu } from './items';
import { connectNow, useSyncLine } from './sync-line';

const FOLD_MS = 160;   // as long as the animation in styles.css

function readOpen(): string[] { try { return JSON.parse(localStorage.getItem('open') ?? '[]') as string[]; } catch { return []; } }

export function Sidebar({ onClose, onSearch, onSettings, onPick }: { onClose: () => void; onSearch: () => void; onSettings: () => void; onPick: () => void }) {
  const all = useShelf(), route = useRoute(), openId = route.at === 'trash' ? null : route.id;
  const [open, setOpen] = useState(() => new Set(readOpen())), [folding, setFolding] = useState<string | null>(null), timer = useRef(0);
  const menu = useItemMenu(openId), [adding, setAdding] = useState<{ anchor: Anchor; target: string | null } | null>(null);
  // New things go into the folder on screen, or next to the open notebook or page.
  const here = openId ? getItem(openId) : undefined, target = folderOf(here);
  const inside = new Set(here ? trail(here).map(f => f.id) : []);
  const toggle = (id: string, to: boolean) => {
    const next = new Set(open);
    if (to) next.add(id); else next.delete(id);
    setOpen(next);
    setFolding(id); clearTimeout(timer.current); timer.current = window.setTimeout(() => setFolding(null), FOLD_MS);
    localStorage.setItem('open', JSON.stringify([...next]));
  };
  const add = (to: string | null, anchor: Anchor) => setAdding(a => a && a.target === to ? null : { anchor, target: to });
  const row = (item: Item, depth: number, pinned = false): React.ReactNode => {
    const folder = !pinned && (item.kind === 'folder' || (item.kind === 'page' && childrenOf(all, item.id).length > 0)), expanded = folder && open.has(item.id);
    const holds = item.kind === 'folder' || item.kind === 'page', name = nameOf(item);
    return (
      <li key={item.id}>
        <div className={`tree-row ${item.id === openId ? 'on' : ''} ${item.id === menu.at ? 'menu-open' : ''} ${!expanded && !pinned && inside.has(item.id) ? 'holds' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}
          {...holdMenu(at => menu.open(item, at))}>
          {folder
            ? <button className="twist" aria-label={expanded ? `Close ${name}` : `Open ${name}`} aria-expanded={expanded} onClick={() => toggle(item.id, !expanded)}><ChevronRight size={15} /></button>
            : <span className="twist" />}
          <a href={link(routeOf(item))} onClick={onPick} aria-current={item.id === openId ? 'page' : undefined}>
            <ItemIcon item={item} /><span>{name}</span>
          </a>
          <IconButton icon={Ellipsis} size={17} label={`Actions for ${name}`} className="more" onClick={e => menu.open(item, anchorOf(e.currentTarget))} />
          {holds && !pinned && <IconButton icon={Plus} size={17} label={`Add inside ${name}`} className="more" onClick={e => add(item.id, anchorOf(e.currentTarget))} />}
        </div>
        {(expanded || (folder && folding === item.id)) && <ul className={folding !== item.id ? undefined : expanded ? 'unfolds' : 'folds'}>{childrenOf(all, item.id).map(c => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  const list = childrenOf(all, null).map(i => row(i, 0)), sync = useSyncLine();
  const pins = all.filter(i => i.pinned && !i.trashed && !i.template).sort((a, b) => (a.pinned ?? 0) - (b.pinned ?? 0));
  return (
    <nav className="sidebar" aria-label="Library">
      <header>
        <strong>Inkove</strong>
        <IconButton icon={SquarePen} size={18} label="New page" onClick={() => { void newItem('page', target); onPick(); }} />
        <IconButton icon={ChevronsLeft} size={19} label="Hide sidebar" onClick={onClose} />
      </header>
      <button className="side" onClick={onSearch}><Search size={17} strokeWidth={1.75} />Search</button>
      <a className={`side ${route.at === 'folder' && !route.id ? 'on' : ''}`} href="#/" onClick={onPick}><Home size={17} strokeWidth={1.75} />All notes</a>
      <button className="side new-button" aria-expanded={!!adding && adding.target === target} onClick={e => add(target, anchorOf(e.currentTarget))}><Plus size={17} strokeWidth={1.75} />New</button>
      {pins.length > 0 && <><h2>Pinned</h2><ul className="tree pins">{pins.map(i => row(i, 0, true))}</ul></>}
      <h2>Library</h2>
      <ul className="tree">{list.length ? list : <li className="hint">Your pages, notebooks and folders appear here.</li>}</ul>
      <footer>
        <a className={`side ${route.at === 'trash' ? 'on' : ''}`} href="#/trash" onClick={onPick}><Trash2 size={17} strokeWidth={1.75} />Trash</a>
        <button className="side" onClick={onSettings}><Settings size={17} strokeWidth={1.75} />Settings and backup</button>
        {sync && <div className="sync-row">
          <button className={`side sync-state ${sync.on ? '' : 'off'}`} onClick={onSettings}>{sync.on ? <Cloud size={15} strokeWidth={1.75} /> : <CloudOff size={15} strokeWidth={1.75} />}<span>{sync.text}</span></button>
          {/* Fast sync: a tap connects now. */}
          {sync.fast && <button className={`fast-mark ${sync.fast.live ? 'live' : ''}`} aria-label={sync.fast.label} title={sync.fast.label} onClick={connectNow}><Zap size={14} strokeWidth={2} /></button>}
        </div>}
      </footer>
      {adding && <NewMenu anchor={adding.anchor} target={adding.target} onClose={() => setAdding(null)} onPick={onPick} />}
      {menu.element}
    </nav>
  );
}
