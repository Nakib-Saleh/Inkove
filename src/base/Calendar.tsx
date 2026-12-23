// The calendar of a database: a month with the pages on their days. Drag one to another day, or tap a day to add one.
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { choiceOf, dateText } from '../data/bases';
import type { Field, Item } from '../data/types';
import { anchorOf, IconButton, notify, Popover, type Anchor } from '../ui/bits';
import { addField, addRow, setValue } from './data';
import { pickUp, steady } from './drag';
import { byOf } from './Fields';
import { addMonths, filtered, madeFor, monthDays, setting, today, valueOf } from './model';
import type { ViewProps } from './Table';
import { fine, monthName, weekNames } from './Values';

const MOST = 3, NEVER = '';
export function Calendar({ base, view, fields, shown, rows, reading, scroller, onOpen }: ViewProps) {
  const by = byOf(view, fields), [month, setMonth] = useState(today), [day, setDay] = useState<{ day: string; anchor: Anchor } | null>(null), root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const days = useMemo(() => monthDays(month), [month]), now = today(), colour = shown.find(f => f.kind === 'choice');
  const on = useMemo(() => { const out = new Map<string, Item[]>(); if (by) for (const r of rows) { const d = (valueOf(r, by) as string | null) ?? NEVER, l = out.get(d); if (l) l.push(r); else out.set(d, [r]); } return out; }, [rows, by]);
  if (!by) return <div className="base-need"><p>A calendar needs a column with dates.</p>{!reading && <button className="plain" onClick={() => addField(base, 'date', 'Date')}><Plus size={17} strokeWidth={1.75} />Add one</button>}</div>;
  const take = (e: React.PointerEvent, row: Item) => {
    if (reading) return;
    const pop = (e.currentTarget as Element).closest<HTMLElement>('.popover');
    let to: HTMLElement | null = null;
    const over = (el: HTMLElement | null) => { if (el === to) return; to?.classList.remove('drop-on'); el?.classList.add('drop-on'); to = el; };
    pickUp(e, e.currentTarget as HTMLElement, [scroller], {
      start: () => { if (pop) pop.style.visibility = 'hidden'; },   // out of the way of the days
      move: (x, y) => over(document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-day]') ?? null),
      end: dropped => { const at = to?.dataset.day; over(null); if (pop) setDay(null); if (dropped && at) setValue(base.id, row, by, at); },
    });
  };
  const open = (d: string, el: Element) => {
    if (reading && !on.get(d)?.length) return;
    flushSync(() => setDay({ day: d, anchor: anchorOf(el) }));
    if (d !== NEVER && (fine() || !on.get(d)?.length)) input.current?.focus({ preventScroll: true });
  };
  const add = (d: string, title: string) => {
    const row = addRow(base.id, { ...madeFor(fields, view.filter), title, ...setting(by, d) });
    if (!filtered([row], fields, view.filter).length) notify('Added, but the filter of this view hides it.');
  };
  const keep = () => { const el = input.current, t = el?.value.trim(); if (day?.day && t) { el!.value = ''; add(day.day, t); } };
  const chip = (r: Item) => <Chip key={r.id} row={r} colour={colour} onTake={take} onOpen={onOpen} />, never = on.get(NEVER) ?? [], list = day ? on.get(day.day) ?? [] : [];
  return (
    <div className="base-calendar" ref={el => { root.current = el; return steady(el); }}>
      <div className="base-month"><b aria-live="polite">{monthName(month)}</b><span className="grow" />
        {never.length > 0 && <button className="line-button undated" onClick={e => { if (day) setDay(null); else open(NEVER, e.currentTarget); }}>{never.length} without a date</button>}
        <IconButton icon={ChevronLeft} size={19} label="Previous month" onClick={() => setMonth(addMonths(month, -1))} /><button className="line-button" onClick={() => setMonth(today())}>Today</button><IconButton icon={ChevronRight} size={19} label="Next month" onClick={() => setMonth(addMonths(month, 1))} />
      </div>
      <div className="base-week" aria-hidden>{weekNames().map(d => <i key={d}>{d}</i>)}</div>
      <div className="base-days">
        {days.map(d => { const its = on.get(d) ?? [], part = its.length > MOST ? its.slice(0, MOST - 1) : its; return (
          <div key={d} data-day={d} role="button" tabIndex={-1} aria-label={`${dateText(d, true)}, ${its.length || 'nothing'}`} className={`base-day ${d.slice(0, 7) === month.slice(0, 7) ? '' : 'out'} ${d === now ? 'now' : ''}`}
            onClick={e => { if (!(e.target as Element).closest('.base-chip')) open(d, e.currentTarget); }}>
            <b>{Number(d.slice(8))}</b>{part.map(chip)}{its.length > part.length && <small>{its.length - part.length} more</small>}
          </div>); })}
      </div>
      {day && <Popover anchor={day.anchor} onClose={tap => { if (tap) keep(); setDay(null); }} className="base-pop day-list" label={day.day ? dateText(day.day, true) : 'Without a date'}>
        <h3>{day.day ? dateText(day.day, true) : 'Without a date'}</h3>
        {!day.day && !reading && <p className="quiet">Drag one to its day.</p>}
        {list.length > 0 && <div className="pop-list" ref={steady}>{list.slice(0, 200).map(chip)}</div>}
        {day.day && !reading && <input ref={input} className="find" aria-label="Name of the new page" placeholder="New page on this day" autoComplete="off" enterKeyHint="done"
          onBlur={keep}
          onKeyDown={e => { const t = e.currentTarget.value.trim(); if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; e.preventDefault(); if (t) { e.currentTarget.value = ''; add(day.day, t); } else setDay(null); }} />}
      </Popover>}
    </div>
  );
}
function Chip({ row, colour, onTake, onOpen }: { row: Item; colour?: Field; onTake: (e: React.PointerEvent, r: Item) => void; onOpen: (r: Item) => void }) {
  const choice = colour && choiceOf(colour, valueOf(row, colour)), name = row.title || 'Untitled';
  return <div className="base-chip base-hold" data-color={choice ? choice.color : 'grey'} role="link" tabIndex={0} title={choice ? `${name} (${choice.name})` : name} onPointerDown={e => onTake(e, row)} onClick={() => onOpen(row)} onKeyDown={e => { if (e.key === 'Enter') onOpen(row); }}><span className="cut">{name}</span></div>;
}
