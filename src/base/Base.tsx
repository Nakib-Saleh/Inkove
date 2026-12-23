// A database as it is shown on its own and inside a page: its views, and the bar above them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Copy, Eye, ListFilter, Maximize2, Plus, Trash2 } from 'lucide-react';
import { fieldsOf, nameField, viewsOf } from '../data/bases';
import { keep } from '../data/keep';
import { duplicate, useRowsIn } from '../data/library';
import type { BaseView, Field, Item } from '../data/types';
import { anchorOf, IconButton, Menu, type Anchor } from '../ui/bits';
import { openRow } from '../route';
import { Board } from './Board';
import { Calendar } from './Calendar';
import { addRow, addView, removeRow } from './data';
import { byOf, ColumnsPanel, FilterPanel, NewView, SortPanel, ViewMenu, VIEWS } from './Fields';
import { filtered, madeFor, sorted, works } from './model';
import { Table, type ViewProps } from './Table';

const FEW = 20;
/** The rows of a view in their order. While `held`, every row stays where it is: only what is in it changes. */
function useShown(base: Item, view: BaseView | undefined, fields: Field[], held: boolean) {
  const all = useRowsIn(base.id), order = useRef<string[]>([]);
  const rows = useMemo(() => all.filter(r => r.kind === 'page' && !r.trashed && !r.template), [all]);
  const now = useMemo(() => {
    if (held) {
      const by = new Map(rows.map(r => [r.id, r])), was = new Set(order.current);
      return [...order.current.flatMap(id => by.get(id) ?? []), ...sorted(filtered(rows.filter(r => !was.has(r.id)), fields, view?.filter), fields, view?.sort)];
    }
    return sorted(filtered(rows, fields, view?.filter), fields, view?.sort);
  }, [rows, fields, view?.filter, view?.sort, held]);
  order.current = useMemo(() => now.map(r => r.id), [now]);
  return { rows: now, all: rows.length };
}

export function Base({ base, small = false, reading, scroller }: { base: Item; small?: boolean; reading: boolean; scroller: HTMLElement }) {
  const views = useMemo(() => viewsOf(base), [base]), place = `view:${base.id}`, [at, setAt] = useState(() => localStorage.getItem(place)), view = views.find(v => v.id === at) ?? views[0];
  const fields = useMemo(() => [nameField(base), ...fieldsOf(base)], [base]), shown = useMemo(() => fields.slice(1).filter(f => !view?.hidden?.includes(f.id)), [fields, view?.hidden]);
  const [held, setHeld] = useState(false), timer = useRef(0), [panel, setPanel] = useState<{ what: 'sort' | 'filter' | 'columns' | 'view' | 'new'; anchor: Anchor } | null>(null), [menu, setMenu] = useState<{ row: Item; anchor: Anchor } | null>(null), [full, setFull] = useState(false);
  const { rows, all } = useShown(base, view, fields, held);
  // Rows find their new place a moment after a cell is left, so that the tap that left it still lands on the row it was meant for.
  const hold = useCallback((on: boolean) => { clearTimeout(timer.current); if (on) setHeld(true); else timer.current = window.setTimeout(() => setHeld(false), 260); }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (id: string) => { keep(place, id); setAt(id); };
  const open = useCallback((row: Item) => openRow(row.id), []), menuFor = useCallback((row: Item, anchor: Anchor) => setMenu(m => m?.row.id === row.id ? null : { row, anchor }), []);
  const toggle = (what: NonNullable<typeof panel>['what']) => (e: React.MouseEvent<HTMLElement>) => { const anchor = anchorOf(e.currentTarget); setPanel(p => p?.what === what ? null : { what, anchor }); };
  if (!view) return <div className="base-need"><p>This database has no views.</p>{!reading && <button className="plain" onClick={() => go(addView(base, 'table').id)}><Plus size={17} strokeWidth={1.75} />Add a table</button>}</div>;
  const filters = view.filter?.filter(f => works(f, fields.find(x => x.id === f.field))).length ?? 0, sorts = view.sort?.filter(s => fields.some(f => f.id === s.field)).length ?? 0;
  const cut = small && !full && view.kind === 'table' && rows.length > FEW + 5, by = byOf(view, fields);
  const props: ViewProps = { base, view, fields, shown, rows: cut ? rows.slice(0, FEW) : rows, reading, scroller, hold, onOpen: open, onMenu: menuFor };
  const close = () => setPanel(null), about = panel && { base, view, fields, anchor: panel.anchor, onClose: close };
  const body = view.kind === 'board' ? <Board {...props} few={small ? 10 : undefined} /> : view.kind === 'calendar' ? <Calendar {...props} /> : <Table key={view.id} {...props} />;
  return <>
    <div className="base-bar">
      <div className="base-tabs" role="tablist" aria-label="Views">
        {views.map(v => { const Icon = VIEWS[v.kind].icon, on = v === view; return <button key={v.id} role="tab" aria-selected={on} title={on && !reading ? `Change ${v.name}` : undefined} onClick={e => { if (!on) go(v.id); else if (!reading) toggle('view')(e); }}><Icon size={16} strokeWidth={1.75} />{v.name}</button>; })}
        {!reading && <IconButton icon={Plus} size={17} label="Add a view" onClick={toggle('new')} />}
      </div>
      <span className="grow" />
      {!reading && <div className="base-tools">
        <Tool icon={ListFilter} label="Filter" count={filters} onClick={toggle('filter')} />
        <Tool icon={ArrowUpDown} label="Sort" count={sorts} onClick={toggle('sort')} />
        <Tool icon={Eye} label={view.kind === 'table' ? 'Columns' : 'Show on cards'} count={0} onClick={toggle('columns')} />
        <button className="solid" onClick={() => open(addRow(base.id, madeFor(fields, view.filter)))}><Plus size={17} strokeWidth={1.75} />New</button>
      </div>}
    </div>
    {small ? <div className="base-wide">{body}</div> : body}
    {cut && <button className="base-all" onClick={() => setFull(true)}>Show all {rows.length}</button>}
    {!rows.length && all > 0 && <p className="quiet base-hint">The filter of this view hides all {all === 1 ? 'pages. There is 1.' : `${all} pages.`}</p>}
    {about && panel!.what === 'view' && <ViewMenu {...about} onGo={go} />}
    {about && panel!.what === 'new' && <NewView base={base} anchor={about.anchor} onClose={close} onMade={go} />}
    {about && panel!.what === 'sort' && <SortPanel {...about} />}
    {about && panel!.what === 'filter' && <FilterPanel {...about} />}
    {about && panel!.what === 'columns' && <ColumnsPanel {...about} fields={view.kind === 'board' ? fields.filter(f => f !== by) : fields} />}
    {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
      { label: 'Open', icon: Maximize2, run: () => open(menu.row) }, { label: 'Duplicate', icon: Copy, run: () => void duplicate(menu.row.id) }, null,
      { label: 'Move to trash', icon: Trash2, danger: true, run: () => removeRow(base.id, menu.row) },
    ]} />}
  </>;
}
function Tool({ icon: Icon, label, count, onClick }: { icon: typeof Plus; label: string; count: number; onClick: (e: React.MouseEvent<HTMLElement>) => void }) {
  return <button className={`icon base-tool ${count ? 'on' : ''}`} aria-label={count ? `${label} (${count})` : label} title={label} onClick={onClick}><Icon size={18} strokeWidth={1.75} />{count > 0 && <small>{count}</small>}</button>;
}
