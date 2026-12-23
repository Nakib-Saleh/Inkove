// The small windows for the columns of a database and for its views: names, kinds, order, sorting and filtering.
import { useState } from 'react';
import { ArrowDown, ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUp, ArrowUpAZ, CalendarDays, Check, Copy, Eye, EyeOff, ListFilter, Pencil, Plus, SquareKanban, Table2, Trash2, X, type LucideIcon } from 'lucide-react';
import { NAME, viewsOf } from '../data/bases';
import { rowsIn } from '../data/library';
import type { BaseView, Field, FieldKind, Item } from '../data/types';
import { IconButton, Popover, type Anchor } from '../ui/bits';
import { addField, addView, removeField, removeView, setField, setFields, setKind, setView, setViews } from './data';
import { ASKS, choicesIn, needsValue, TODAY, type Filter } from './model';
import { ChoiceEdit, KINDS, Tag, TypeBox } from './Values';

const Line = ({ icon: Icon, label, onClick, danger, disabled, on, also }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean; disabled?: boolean; on?: boolean; also?: string }) =>
  <button className={`line ${danger ? 'danger' : ''}`} disabled={disabled} aria-pressed={on} onClick={onClick}><Icon size={17} strokeWidth={1.75} /><span className="grow">{label}</span>{also && <small>{also}</small>}{on && <Check size={16} strokeWidth={2} />}</button>;
const Kinds = ({ now, onPick }: { now?: FieldKind; onPick: (k: FieldKind) => void }) => <>{(Object.keys(KINDS) as FieldKind[]).map(k => <Line key={k} icon={KINDS[k].icon} label={KINDS[k].label} on={k === now} onClick={() => onPick(k)} />)}</>;

export function NewField({ base, anchor, onClose, onMade }: { base: Item; anchor: Anchor; onClose: () => void; onMade?: (f: Field) => void }) {
  return <Popover anchor={anchor} onClose={onClose} className="base-pop" label="New column"><div className="pop-list"><h3>What will it hold?</h3>
    <Kinds onPick={k => { const f = addField(base, k, KINDS[k].label); onClose(); onMade?.(f); }} /></div></Popover>;
}

/** Without a view it is for the details of one page: the name, the kind and deleting. */
export function FieldMenu({ base, view, field, shown = [], anchor, onClose }: { base: Item; view?: BaseView; field: Field; shown?: Field[]; anchor: Anchor; onClose: () => void }) {
  const [at, setAt] = useState<'menu' | 'kind' | 'choices'>('menu'), [choice, setChoice] = useState<string | null>(null), own = field.id !== NAME, i = shown.findIndex(f => f.id === field.id);
  const run = (f: () => void) => () => { onClose(); f(); }, all = at === 'choices' ? choicesIn(field, rowsIn(base.id)) : [], editing = all.find(c => c.id === choice);
  const swap = (by: number) => { const other = shown[i + by]; setFields(base.id, [[field, { order: other.order }], [other, { order: field.order }]]); };
  const back = (label: string) => <div className="pop-head"><IconButton icon={ArrowLeft} size={18} label="Back" onClick={() => setAt('menu')} /><b>{label}</b></div>;
  const sort = (down: boolean) => { if (view) setView(base.id, view, { sort: [{ field: field.id, ...(down && { down: true as const }) }, ...(view.sort ?? []).filter(s => s.field !== field.id)] }); };
  const date = field.kind === 'date' || field.kind === 'number';
  return (
    <Popover anchor={anchor} onClose={onClose} className="base-pop" label={`Column ${field.name}`}>
      {editing ? <ChoiceEdit base={base.id} field={field} choice={editing} all={all} onBack={() => setChoice(null)} />
        : at === 'kind' ? <>{back('Kind')}<div className="pop-list"><Kinds now={field.kind} onPick={k => { onClose(); setKind(base, field, k); }} /></div></>
        : at === 'choices' ? <>{back('Choices')}<div className="pop-list">{all.map(c => <button key={c.id} className="line" aria-label={`Change ${c.name}`} onClick={() => setChoice(c.id)}><Tag choice={c} /><span className="grow" /><Pencil size={15} strokeWidth={1.75} /></button>)}{!all.length && <p className="quiet">None yet. Make them while filling in a page.</p>}</div></>
        : <>
          <TypeBox value={field.name} label="Name of the column" className="find" onSave={name => { if (name) setField(base.id, field, { name }); }} />
          <div className="pop-list">
            {own && <Line icon={KINDS[field.kind].icon} label="Kind" also={KINDS[field.kind].label} onClick={() => setAt('kind')} />}
            {(field.kind === 'choice' || field.kind === 'choices') && <Line icon={Pencil} label="Choices" also={String(field.choices?.length ?? 0)} onClick={() => setAt('choices')} />}
            {view && <><hr />
              <Line icon={ArrowUpAZ} label={date ? field.kind === 'date' ? 'Sort: earliest first' : 'Sort: smallest first' : field.kind === 'text' || field.kind === 'link' ? 'Sort A to Z' : 'Sort in order'} onClick={run(() => sort(false))} />
              <Line icon={ArrowDownAZ} label={date ? field.kind === 'date' ? 'Sort: latest first' : 'Sort: largest first' : field.kind === 'text' || field.kind === 'link' ? 'Sort Z to A' : 'Sort in reverse'} onClick={run(() => sort(true))} />
              <Line icon={ListFilter} label="Filter by this" onClick={run(() => setView(base.id, view, { filter: [...view.filter ?? [], { field: field.id, is: ASKS[field.kind][0][0] }] }))} />
            </>}
            {own && view && <><hr />
              <Line icon={ArrowLeft} label="Move left" disabled={i < 1} onClick={run(() => swap(-1))} />
              <Line icon={ArrowRight} label="Move right" disabled={i < 0 || i === shown.length - 1} onClick={run(() => swap(1))} />
              <Line icon={EyeOff} label="Hide in this view" onClick={run(() => setView(base.id, view, { hidden: [...view.hidden ?? [], field.id] }))} />
            </>}
            {own && <><hr /><Line icon={Trash2} label="Delete column" danger onClick={run(() => removeField(base.id, field))} /></>}
          </div>
        </>}
    </Popover>
  );
}

/* ---------- what a view shows ---------- */
interface Panel { base: Item; view: BaseView; fields: Field[]; anchor: Anchor; onClose: () => void }
const Pick = ({ fields, value, label, onPick }: { fields: Field[]; value: string; label: string; onPick: (id: string) => void }) =>
  <select aria-label={label} value={value} onChange={e => onPick(e.target.value)}>{fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>;

export function SortPanel({ base, view, fields, anchor, onClose }: Panel) {
  const sort = view.sort ?? [], set = (s: typeof sort) => setView(base.id, view, { sort: s }), left = fields.filter(f => !sort.some(s => s.field === f.id));
  return <Popover anchor={anchor} onClose={onClose} className="base-pop wide" label="Sort">
    <h3>Sort</h3>
    {sort.map((s, i) => fields.some(f => f.id === s.field) && <div className="rule" key={s.field}>
      <Pick label="Sort by" fields={fields.filter(f => f.id === s.field || left.includes(f))} value={s.field} onPick={field => set(sort.map((x, j) => j === i ? { ...x, field } : x))} />
      <select aria-label="Direction" value={s.down ? 'down' : 'up'} onChange={e => set(sort.map((x, j) => j === i ? { field: x.field, ...(e.target.value === 'down' && { down: true as const }) } : x))}><option value="up">Up</option><option value="down">Down</option></select>
      <IconButton icon={X} size={17} label="Take this sorting away" onClick={() => set(sort.filter((_, j) => j !== i))} />
    </div>)}
    {!sort.length && <p className="quiet">Pages are in the order they were added.</p>}
    {left.length > 0 && <button className="line" onClick={() => set([...sort, { field: (left.find(f => f.kind === 'date') ?? left[0]).id }])}><Plus size={17} strokeWidth={1.75} />Add a sorting</button>}
  </Popover>;
}

export function FilterPanel({ base, view, fields, anchor, onClose }: Panel) {
  const list = view.filter ?? [], set = (f: Filter[]) => setView(base.id, view, { filter: f }), put = (i: number, f: Filter) => set(list.map((x, j) => j === i ? f : x));
  return <Popover anchor={anchor} onClose={onClose} className="base-pop wide" label="Filter">
    <h3>Filter</h3>
    {list.map((f, i) => {
      const field = fields.find(x => x.id === f.field);
      if (!field) return null;
      const asks = ASKS[field.kind], day = field.kind === 'date' && f.value !== TODAY;
      return <div className="rule" key={i}>
        <Pick label="Filter by" fields={fields} value={f.field} onPick={id => put(i, { field: id, is: ASKS[fields.find(x => x.id === id)!.kind][0][0] })} />
        <select aria-label="How" value={f.is} onChange={e => put(i, { ...f, is: e.target.value as Filter['is'] })}>{asks.map(([is, say]) => <option key={is} value={is}>{say}</option>)}</select>
        {needsValue(f) && (field.kind === 'choice' || field.kind === 'choices' ? <select aria-label="Choice" value={String(f.value ?? '')} onChange={e => put(i, { ...f, value: e.target.value })}><option value="" disabled>Pick one</option>{choicesIn(field, rowsIn(base.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          : field.kind === 'date' ? <><select aria-label="Day" value={day ? 'day' : TODAY} onChange={e => put(i, { ...f, value: e.target.value === TODAY ? TODAY : '' })}><option value={TODAY}>today</option><option value="day">a day</option></select>
            {day && <input className="find" type="date" aria-label="Date" value={String(f.value ?? '')} onChange={e => put(i, { ...f, value: e.target.value })} />}</>
          : <TypeBox key={`${i}${f.field}`} value={String(f.value ?? '')} kind={field.kind} label="Value" placeholder="Value" className="find" onSave={t => put(i, { ...f, value: field.kind === 'number' ? t === '' || isNaN(Number(t)) ? '' : Number(t) : t })} />)}
        <IconButton icon={X} size={17} label="Take this filter away" onClick={() => set(list.filter((_, j) => j !== i))} />
      </div>;
    })}
    {!list.length && <p className="quiet">Show only the pages you need, for example what is not done yet.</p>}
    <button className="line" onClick={() => { const f = fields.find(x => x.kind === 'choice') ?? fields[0]; set([...list, { field: f.id, is: ASKS[f.kind][0][0] }]); }}><Plus size={17} strokeWidth={1.75} />Add a filter</button>
  </Popover>;
}

/** Which details a view shows. */
export function ColumnsPanel({ base, view, fields, anchor, onClose }: Panel) {
  const hidden = new Set(view.hidden), [adding, setAdding] = useState(false);
  if (adding) return <NewField base={base} anchor={anchor} onClose={onClose} />;
  return <Popover anchor={anchor} onClose={onClose} className="base-pop" label={view.kind === 'table' ? 'Columns' : 'Show on cards'}>
    <div className="pop-list"><h3>{view.kind === 'table' ? 'Columns' : 'Show on cards'}</h3>
      {fields.slice(1).map(f => { const Icon = KINDS[f.kind].icon, on = !hidden.has(f.id); return <button key={f.id} className={`line ${on ? '' : 'off'}`} role="switch" aria-checked={on} aria-label={f.name} onClick={() => setView(base.id, view, { hidden: on ? [...hidden, f.id] : [...hidden].filter(x => x !== f.id) })}><Icon size={17} strokeWidth={1.75} /><span className="grow cut">{f.name}</span>{on ? <Eye size={17} strokeWidth={1.75} /> : <EyeOff size={17} strokeWidth={1.75} />}</button>; })}
      <hr /><Line icon={Plus} label="New column" onClick={() => setAdding(true)} />
    </div>
  </Popover>;
}

/* ---------- views ---------- */
export const VIEWS: Record<BaseView['kind'], { label: string; icon: LucideIcon; by?: FieldKind }> = { table: { label: 'Table', icon: Table2 }, board: { label: 'Board', icon: SquareKanban, by: 'choice' }, calendar: { label: 'Calendar', icon: CalendarDays, by: 'date' } };
export function NewView({ base, anchor, onClose, onMade }: { base: Item; anchor: Anchor; onClose: () => void; onMade: (id: string) => void }) {
  return <Popover anchor={anchor} onClose={onClose} className="base-pop" label="New view"><div className="pop-list"><h3>Another way to look at it</h3>
    {(Object.keys(VIEWS) as BaseView['kind'][]).map(k => <Line key={k} icon={VIEWS[k].icon} label={VIEWS[k].label} onClick={() => { const v = addView(base, k); onClose(); onMade(v.id); }} />)}</div></Popover>;
}
/** The field that a board or calendar goes by: the one that was picked, or else the first that fits. */
export const byOf = (view: BaseView, fields: Field[]) => { const kind = VIEWS[view.kind].by, fit = fields.filter(f => f.kind === kind && f.id !== NAME); return fit.find(f => f.id === view.by) ?? fit[0]; };
export function ViewMenu({ base, view, fields, anchor, onClose, onGo }: Panel & { onGo: (id: string) => void }) {
  const views = viewsOf(base), i = views.findIndex(v => v.id === view.id), kind = VIEWS[view.kind].by, fit = fields.filter(f => f.kind === kind && f.id !== NAME), run = (f: () => void) => () => { onClose(); f(); };
  const swap = (by: number) => { const other = views[i + by]; setViews(base.id, [[view, { order: other.order }], [other, { order: view.order }]]); };
  return <Popover anchor={anchor} onClose={onClose} className="base-pop" label={`View ${view.name}`}>
    <TypeBox value={view.name} label="Name of the view" className="find" onSave={name => { if (name) setView(base.id, view, { name }); }} />
    <div className="pop-list">
      {kind && fit.length > 0 && <><h3>{view.kind === 'board' ? 'Columns come from' : 'Days come from'}</h3>{fit.map(f => <Line key={f.id} icon={KINDS[f.kind].icon} label={f.name} on={byOf(view, fields)?.id === f.id} onClick={() => setView(base.id, view, { by: f.id })} />)}</>}
      <hr />
      <Line icon={ArrowUp} label="Move earlier" disabled={i < 1} onClick={run(() => swap(-1))} />
      <Line icon={ArrowDown} label="Move later" disabled={i === views.length - 1} onClick={run(() => swap(1))} />
      <Line icon={Copy} label="Duplicate view" onClick={run(() => { const { id: _, order: __, ...rest } = view; onGo(addView(base, view.kind, { ...rest, name: view.name }).id); })} />
      <Line icon={Trash2} label="Delete view" danger disabled={views.length < 2} onClick={run(() => { onGo(views[i ? i - 1 : 1].id); removeView(base.id, view); })} />
    </div>
  </Popover>;
}
