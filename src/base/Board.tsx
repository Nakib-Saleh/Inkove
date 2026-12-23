// The board of a database: a column for each choice, and cards that are dragged from one to another.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Ellipsis, Plus } from 'lucide-react';
import type { Choice, Field, Item } from '../data/types';
import { anchorOf, IconButton, notify, type Anchor } from '../ui/bits';
import { addField, addRow, change } from './data';
import { carrying, pickUp, steady } from './drag';
import { byOf } from './Fields';
import { choicesIn, filtered, madeFor, newChoice, setting, valueOf } from './model';
import type { ViewProps } from './Table';
import { setField } from './data';
import { Shown, Tag } from './Values';

const PART = 20, NONE = 'none';
interface Drop { col: string; before: string | null }

export function Board({ base, view, fields, shown, rows, reading, scroller, onOpen, onMenu, few }: ViewProps & { few?: number }) {
  const by = byOf(view, fields), root = useRef<HTMLDivElement>(null), [drop, setDrop] = useState<Drop | null>(null), [adding, setAdding] = useState<string | null>(null);
  const choices = useMemo(() => by ? choicesIn(by, rows) : [], [by, rows]), details = useMemo(() => shown.filter(f => f.id !== by?.id), [shown, by]);
  const groups = useMemo(() => {
    const out = new Map<string, Item[]>([...choices.map(c => [c.id, []] as [string, Item[]]), [NONE, []]]);
    if (by) for (const r of rows) out.get((valueOf(r, by) as string | null) ?? NONE)!.push(r);
    return out;
  }, [rows, by, choices]);
  const pick = (e: React.PointerEvent, row: Item) => {
    if (reading || !by || (e.target as Element).closest('button, a, input')) return;
    let to: Drop | null = null;
    pickUp(e, e.currentTarget as HTMLElement, [scroller, root.current!.closest<HTMLElement>('.base-wide')], {
      move: (x, y) => {
        const cols = [...root.current!.querySelectorAll<HTMLElement>('[data-group]')];
        const col = cols.find(c => { const r = c.getBoundingClientRect(); return x < r.right + 6; }) ?? cols[cols.length - 1];
        const card = [...col.querySelectorAll<HTMLElement>('[data-row]')].find(c => { const r = c.getBoundingClientRect(); return c.dataset.row !== row.id && y < r.top + r.height / 2; });
        const next = { col: col.dataset.group!, before: view.sort?.length ? null : card?.dataset.row ?? null };
        if (to?.col !== next.col || to.before !== next.before) setDrop(to = next);
      },
      end: dropped => {
        setDrop(null);
        const list = to && groups.get(to.col);
        if (!dropped || !to || !list) return;
        const now: Record<string, unknown> = setting(by, to.col === NONE ? null : to.col), rest = list.filter(r => r.id !== row.id), at = to.before ? rest.findIndex(r => r.id === to!.before) : rest.length, a = rest[at - 1], b = rest[at];
        const was = list.findIndex(r => r.id === row.id);
        // Without a sorting, the cards stay in the order they are put in.
        if (!view.sort?.length && was !== at && (a || b)) now.order = a && b ? (a.order + b.order) / 2 : a ? a.order + 1 : b.order - 1;
        change(base.id, [[row.id, now]]);
      },
    });
  };
  const latest = useRef({ pick, onOpen, onMenu }); latest.current = { pick, onOpen, onMenu };
  const take = useCallback((e: React.PointerEvent, r: Item) => latest.current.pick(e, r), []), open = useCallback((r: Item) => latest.current.onOpen(r), []), menu = useCallback((r: Item, a: Anchor) => latest.current.onMenu(r, a), []);
  if (!by) return <div className="base-need"><p>A board needs a column with choices, such as a status.</p>{!reading && <button className="plain" onClick={() => addField(base, 'choice', 'Status')}><Plus size={17} strokeWidth={1.75} />Add one</button>}</div>;
  const add = (col: string, title: string) => {
    const row = addRow(base.id, { ...madeFor(fields, view.filter), title, ...(col !== NONE && setting(by, col)) });
    if (!filtered([row], fields, view.filter).length) notify('Added, but the filter of this view hides it.');
  };
  return (
    <div className="base-board" ref={el => { root.current = el; return steady(el); }}>
      {[...choices, null].map(c => { const id = c?.id ?? NONE; return <Column key={id} id={id} choice={c} by={by} rows={groups.get(id)!} details={details} reading={reading} scroller={scroller} few={few} drop={drop?.col === id ? drop : null}
        adding={adding === id} onAdding={on => flushSync(() => setAdding(on ? id : null))} onAdd={title => add(id, title)} onTake={take} onOpen={open} onMenu={menu} />; })}
      {!reading && <NewColumn onAdd={name => setField(base.id, by, { choices: [...choices, newChoice(name, choices)] })} />}
    </div>
  );
}

function Column({ id, choice, by, rows, details, reading, scroller, few, drop, adding, onAdding, onAdd, onTake, onOpen, onMenu }: {
  id: string; choice: Choice | null; by: Field; rows: Item[]; details: Field[]; reading: boolean; scroller: HTMLElement; few?: number; drop: Drop | null; adding: boolean;
  onAdding: (on: boolean) => void; onAdd: (title: string) => void; onTake: (e: React.PointerEvent, r: Item) => void; onOpen: (r: Item) => void; onMenu: (r: Item, a: Anchor) => void;
}) {
  const [all, setAll] = useState(false), input = useRef<HTMLInputElement>(null), list = few && !all && rows.length > few + 3 ? rows.slice(0, few) : rows, parts = Array.from({ length: Math.ceil(list.length / PART) }, (_, i) => list.slice(i * PART, (i + 1) * PART));
  const name = choice?.name ?? `No ${by.name.toLowerCase()}`, open = () => { onAdding(true); input.current?.focus({ preventScroll: true }); input.current?.scrollIntoView({ block: 'nearest' }); };
  return (
    <section className={`base-group ${drop ? 'over' : ''}`} data-group={id} aria-label={name}>
      <h3>{choice ? <Tag choice={choice} /> : <span className="none">{name}</span>}<small>{rows.length || ''}</small><span className="grow" />{!reading && <IconButton icon={Plus} size={17} label={`New in ${name}`} onClick={open} />}</h3>
      {parts.map((p, i) => <Part key={i} rows={p} first={i === 0} scroller={scroller} details={details} reading={reading} before={drop?.before ?? null} onTake={onTake} onOpen={onOpen} onMenu={onMenu} />)}
      {drop && !drop.before && <i className="base-line" />}
      {list !== rows && <button className="base-all" onClick={() => setAll(true)}>Show all {rows.length}</button>}
      {!reading && (adding ? <input ref={input} className="type-box base-card-new" aria-label="Name of the new page" placeholder="Name, then Enter" autoComplete="off" enterKeyHint="next"
        onBlur={e => { const t = e.target.value.trim(); if (t) onAdd(t); onAdding(false); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          const box = e.currentTarget, t = box.value.trim();
          if (e.key === 'Enter') { e.preventDefault(); if (t) { box.value = ''; onAdd(t); requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest' })); } else box.blur(); }
          else if (e.key === 'Escape') { box.value = ''; box.blur(); }
        }} /> : <button className="base-add" onClick={open}><Plus size={17} strokeWidth={1.75} />New</button>)}
    </section>
  );
}
/** A few cards. They are only in the page while they are near the screen; otherwise there is room as tall as they were. */
const Part = memo(function Part({ rows, first, scroller, before, ...rest }: { rows: Item[]; first: boolean; scroller: HTMLElement; before: string | null; details: Field[]; reading: boolean; onTake: (e: React.PointerEvent, r: Item) => void; onOpen: (r: Item) => void; onMenu: (r: Item, a: Anchor) => void }) {
  const ref = useRef<HTMLDivElement>(null), [near, setNear] = useState(first), tall = useRef(0);
  useEffect(() => {
    const seen = new IntersectionObserver(es => { const on = es[es.length - 1].isIntersecting; if (!on && carrying) return; if (!on && ref.current?.childElementCount) tall.current = ref.current.offsetHeight; setNear(on); }, { root: scroller, rootMargin: '700px 400px' });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [scroller]);
  return <div ref={ref} className="base-cards" style={near ? undefined : { height: tall.current || rows.length * 74 }}>{near && rows.map(r => <Card key={r.id} row={r} drop={before === r.id} {...rest} />)}</div>;
}, (a, b) => a.rows.length === b.rows.length && a.rows.every((r, i) => r === b.rows[i]) && a.details === b.details && a.reading === b.reading && a.scroller === b.scroller && (a.before === b.before || !a.rows.some(r => r.id === a.before || r.id === b.before)));

const Card = memo(function Card({ row, details, reading, drop, onTake, onOpen, onMenu }: { row: Item; details: Field[]; reading: boolean; drop: boolean; onTake: (e: React.PointerEvent, r: Item) => void; onOpen: (r: Item) => void; onMenu: (r: Item, a: Anchor) => void }) {
  const name = row.title || 'Untitled', full = details.filter(f => valueOf(row, f) !== null);
  return <>
    {drop && <i className="base-line" />}
    <div className="base-card base-hold" data-row={row.id} role="link" tabIndex={0} aria-label={name} onPointerDown={e => onTake(e, row)} onContextMenu={e => { if (reading) return; e.preventDefault(); if (!carrying) onMenu(row, { x: e.clientX, y: e.clientY, w: 0, h: 0 }); }}
      onClick={e => { if (!(e.target as Element).closest('button, a')) onOpen(row); }} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(row); }}>
      <strong className={row.title ? '' : 'none'}>{name}</strong>
      {!reading && <IconButton icon={Ellipsis} size={17} label={`Actions for ${name}`} onClick={e => onMenu(row, anchorOf(e.currentTarget))} />}
      {full.map(f => <p key={f.id} title={f.name}><Shown row={row} field={f} />{f.kind === 'check' && <span className="cut">{f.name}</span>}</p>)}
    </div>
  </>;
});
function NewColumn({ onAdd }: { onAdd: (name: string) => void }) {
  const [on, setOn] = useState(false), input = useRef<HTMLInputElement>(null);
  if (!on) return <button className="base-add new-group" onClick={() => { flushSync(() => setOn(true)); input.current?.focus({ preventScroll: true }); }}><Plus size={17} strokeWidth={1.75} />New choice</button>;
  return <input ref={input} className="type-box new-group" aria-label="Name of the new choice" placeholder="Name" autoComplete="off" onBlur={e => { const t = e.target.value.trim(); if (t) onAdd(t); setOn(false); }}
    onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === 'Escape') e.currentTarget.value = ''; if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} />;
}
