// The table of a database. Only the rows near the screen are drawn, and a change draws only its own row again.
//
// It works like a spreadsheet: one cell is chosen with the arrow keys, and Enter or typing changes it. With a finger, a
// tap goes straight to changing it. Rows keep their place while one of them is being changed, whatever comes from the
// other device, and find their new place afterwards.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { GripVertical, Maximize2, Plus } from 'lucide-react';
import { NAME } from '../data/bases';
import { getItem } from '../data/library';
import type { BaseView, Field, Item } from '../data/types';
import { anchorOf, notify, type Anchor } from '../ui/bits';
import { addRow, change, redo, setField, setValue, undo } from './data';
import { pickUp, steady } from './drag';
import { FieldMenu, NewField } from './Fields';
import { filtered, fromText, madeFor, setting, valueOf } from './model';
import { isTyped, KINDS, Picker, Shown, spoken, TypeBox, writeTyped, type Way } from './Values';

const ROW = 40, SIDE = 34, WIDE = 280, USUAL = 170, LEAST = 90, NEW = 'new';
interface Spot { row: string; col: string }
interface Edit extends Spot { first?: string; keys?: boolean; anchor?: Anchor }
export interface ViewProps {
  base: Item; view: BaseView; fields: Field[]; shown: Field[]; rows: Item[]; reading: boolean; scroller: HTMLElement;
  /** Holds the order of the rows while one of them is being changed. */
  hold: (on: boolean) => void;
  onOpen: (row: Item) => void; onMenu: (row: Item, anchor: Anchor) => void;
}
const widthOf = (f: Field) => f.width ?? (f.id === NAME ? WIDE : f.kind === 'check' ? 110 : USUAL);

/** The part of a long list that is near the screen, in steps of 8 rows. */
function useNear(body: RefObject<HTMLElement | null>, scroller: HTMLElement, count: number) {
  const [near, setNear] = useState<[number, number]>([0, 24]);
  useLayoutEffect(() => {
    const look = () => {
      const s = scroller.getBoundingClientRect(), top = body.current!.getBoundingClientRect().top, extra = Math.max(400, s.height * 0.8);
      const from = Math.max(0, Math.floor((s.top - extra - top) / ROW / 8) * 8), to = Math.max(0, Math.min(count, Math.ceil((s.bottom + extra - top) / ROW / 8) * 8));
      setNear(n => n[0] === from && n[1] === to ? n : [from, to]);
    };
    look();
    const sized = new ResizeObserver(look);
    sized.observe(scroller); if (scroller.firstElementChild) sized.observe(scroller.firstElementChild);
    scroller.addEventListener('scroll', look, { passive: true });
    return () => { sized.disconnect(); scroller.removeEventListener('scroll', look); };
  }, [scroller, count, body]);
  return near;
}

export function Table({ base, view, fields, shown, rows, reading, scroller, hold, onOpen, onMenu }: ViewProps) {
  const cols = useMemo(() => [fields[0], ...shown], [fields, shown]);
  const root = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), adding = useRef<HTMLInputElement>(null);
  const [sel, setSel] = useState<Spot | null>(null), [edit, setEditing] = useState<Edit | null>(null), [draft, setDraft] = useState(false);
  const [menu, setMenu] = useState<{ field: Field; anchor: Anchor } | null>(null), [more, setMore] = useState<Anchor | null>(null), [drop, setDrop] = useState<number | null>(null);
  const near = useNear(body, scroller, rows.length);
  const setEdit = (e: Edit | null) => { hold(!!e); setEditing(e); };
  const small = scroller.clientWidth < 620, widths = cols.map((f, i) => i || !small ? widthOf(f) : Math.min(180, widthOf(f))), total = SIDE + widths.reduce((a, b) => a + b, 0) + (reading ? 0 : 44);
  const template = (w: number[]) => `${SIDE + w[0]}px ${w.slice(1).map(x => `${x}px`).join(' ')} ${reading ? '' : '44px'}`;

  /** Scrolls so that a cell can be seen, clear of the heading and of the names on the left. */
  const reveal = (row: string, col: string) => {
    const i = row === NEW ? rows.length : rows.findIndex(r => r.id === row), c = cols.findIndex(f => f.id === col), at = body.current!.getBoundingClientRect(), s = scroller.getBoundingClientRect();
    const top = at.top + i * ROW, floor = Math.min(s.bottom, (visualViewport?.height ?? innerHeight) + (visualViewport?.offsetTop ?? 0)) - 12, up = top - s.top - 48, down = top + ROW - floor;
    if (up < 0) scroller.scrollTop += up; else if (down > 0) scroller.scrollTop += down;
    const side = root.current!.closest<HTMLElement>('.base-wide') ?? scroller;
    if (c < 1) { if (c === 0 && side.scrollLeft) side.scrollLeft = 0; return; }
    const r = side.getBoundingClientRect(), left = at.left + SIDE + widths.slice(0, c).reduce((a, b) => a + b, 0), over = left + widths[c] - r.right + 12, under = left - r.left - SIDE - widths[0];
    if (under < 0) side.scrollLeft += under; else if (over > 0) side.scrollLeft += over;
  };
  const choose = (row: string, col: string) => { setSel({ row, col }); reveal(row, col); };
  const back = () => root.current?.focus({ preventScroll: true });
  const cellAt = (s: Spot) => root.current?.querySelector(`[data-row="${s.row}"] [data-col="${s.col}"]`);

  /** Starts changing a cell. It has to happen at once, because iPadOS only opens the keyboard while the tap is handled. */
  const start = (row: Item, field: Field, first?: string, keys = first !== undefined) => {
    const spot = { row: row.id, col: field.id };
    if (field.kind === 'check') { setSel(spot); setValue(base.id, row, field, valueOf(row, field) ? null : true); return; }
    if (!isTyped(field.kind)) reveal(row.id, field.id);
    const cell = cellAt(spot);
    flushSync(() => { setDraft(false); setSel(spot); setEdit({ ...spot, first, keys, ...(!isTyped(field.kind) && cell && { anchor: anchorOf(cell) }) }); });
  };
  const openDraft = () => { flushSync(() => { setEdit(null); setSel(null); setDraft(true); }); adding.current?.focus({ preventScroll: true }); reveal(NEW, NAME); };
  /** Leaves a cell that was typed in, and goes on in the way that was asked. */
  const typed = (at: Edit, way: Way) => {
    if (way === 'leave') { setEditing(e => { if (e?.row !== at.row || e.col !== at.col) return e; hold(false); return null; }); return; }
    setEdit(null); back();
    const i = rows.findIndex(r => r.id === at.row), c = cols.findIndex(f => f.id === at.col);
    if (way === 'enter' && c === 0 && i === rows.length - 1) { openDraft(); return; }
    go(way === 'enter' || way === 'down' ? 1 : way === 'up' ? -1 : 0, way === 'tab' ? 1 : way === 'back' ? -1 : 0, i, c);
  };
  /** Chooses another cell. Sideways it goes on in the next row. */
  const go = (dr: number, dc: number, i: number, c: number) => {
    let r = i + dr, x = c + dc;
    if (x >= cols.length) { if (r < rows.length - 1) { x = 0; r++; } else x = cols.length - 1; } else if (x < 0) { if (r > 0) { x = cols.length - 1; r--; } else x = 0; }
    r = Math.max(0, Math.min(rows.length - 1, r));
    if (rows[r]) choose(rows[r].id, cols[x].id);
  };
  const add = (title: string, then?: 'edit') => {
    const row = addRow(base.id, { ...madeFor(fields, view.filter), title });
    if (!filtered([row], fields, view.filter).length) notify('Added, but the filter of this view hides it.');
    if (then && cols[1]) { setDraft(false); setSel({ row: row.id, col: cols[1].id }); back(); }
    else requestAnimationFrame(() => { if (adding.current) reveal(NEW, NAME); });
    return row;
  };

  const key = (e: React.KeyboardEvent) => {
    if (e.target !== root.current || e.nativeEvent.isComposing) return;
    const command = e.ctrlKey || e.metaKey, k = e.key;
    if (command && k.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(base.id); return; }
    if (command && k.toLowerCase() === 'y') { e.preventDefault(); redo(base.id); return; }
    const i = sel ? rows.findIndex(r => r.id === sel.row) : -1, c = sel ? cols.findIndex(f => f.id === sel.col) : -1, row = rows[i], field = cols[c];
    const arrow = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[k];
    if (!row || !field) { if (arrow && rows.length) { e.preventDefault(); choose(rows[Math.min(rows.length - 1, near[0] ? near[0] + 10 : 0)].id, NAME); } return; }
    if (arrow) {
      e.preventDefault();
      if (command) choose(rows[arrow[0] < 0 ? 0 : arrow[0] ? rows.length - 1 : i].id, cols[arrow[1] < 0 ? 0 : arrow[1] ? cols.length - 1 : c].id);
      else if (arrow[1] && (c + arrow[1] < 0 || c + arrow[1] >= cols.length)) return; else go(...arrow, i, c);
      return;
    }
    if (k === 'Tab') { if ((e.shiftKey && !i && !c) || (!e.shiftKey && i === rows.length - 1 && c === cols.length - 1)) return; e.preventDefault(); go(0, e.shiftKey ? -1 : 1, i, c); return; }
    if (k === 'Escape') { setSel(null); return; }
    if (k === 'Enter' && command) { e.preventDefault(); onOpen(row); return; }
    if (reading) { if (k === 'Enter' && !c) onOpen(row); return; }
    if (k === 'Enter' || k === 'F2' || (k === ' ' && field.kind === 'check')) { e.preventDefault(); start(row, field, undefined, true); return; }
    if ((k === 'Delete' || k === 'Backspace')) { e.preventDefault(); if (c) setValue(base.id, row, field, null); return; }
    // Any other letter starts a new value.
    if (!command && !e.altKey && [...k].length === 1 && field.kind !== 'check') { e.preventDefault(); start(row, field, k === ' ' ? undefined : k, true); }
  };
  const chosen = () => { const row = sel && getItem(sel.row), field = sel && cols.find(f => f.id === sel.col); return row && field && !edit ? { row, field } : null; };
  const click = (e: React.MouseEvent) => {
    const t = e.target as Element, cell = t.closest<HTMLElement>('[data-col]'), row = rows.find(r => r.id === cell?.closest<HTMLElement>('[data-row]')?.dataset.row), field = cols.find(f => f.id === cell?.dataset.col);
    if (!row || !field || t.closest('button, a, input')) return;
    if (reading) { if (field.id === NAME) onOpen(row); return; }
    if (edit?.row === row.id && edit.col === field.id) return;
    if (field.kind === 'check') back();
    start(row, field);
  };

  /* ---------- columns ---------- */
  const resize = (e: React.PointerEvent, i: number) => {
    e.stopPropagation(); e.preventDefault();
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, was = widths[i], now = [...widths], stop = new AbortController(), { signal } = stop;
    el.setPointerCapture(e.pointerId); el.classList.add('on');
    // Only one style changes while it is dragged, and nothing is drawn again.
    const show = () => { root.current!.style.setProperty('--cols', template(now)); root.current!.style.setProperty('--w', `${total - was + now[i]}px`); };
    el.addEventListener('pointermove', m => { now[i] = Math.max(LEAST, Math.min(900, Math.round(was + m.clientX - x0))); show(); }, { signal });
    const end = (keep: boolean) => { stop.abort(); el.classList.remove('on'); if (keep && now[i] !== was) setField(base.id, cols[i], { width: now[i] }); else { now[i] = was; show(); } };
    el.addEventListener('pointerup', () => end(true), { signal }); el.addEventListener('pointercancel', () => end(false), { signal });
  };
  const moveField = (e: React.PointerEvent, field: Field) => {
    const cell = e.currentTarget as HTMLElement, heads = () => [...root.current!.querySelectorAll<HTMLElement>('.base-head [data-head]')];
    let to = -1;
    pickUp(e, cell, [root.current!.closest<HTMLElement>('.base-wide') ?? scroller], {
      move: x => { const list = heads(); to = list.findIndex(h => { const r = h.getBoundingClientRect(); return x < r.left + r.width / 2; }); if (to < 0) to = list.length; setDrop(Math.max(1, to)); },
      end: dropped => {
        setDrop(null);
        const from = cols.indexOf(field), at = Math.max(1, to);
        if (!dropped || to < 0 || at === from || at === from + 1) return;
        const rest = shown.filter(f => f !== field), i = at - 1 - (at > from ? 1 : 0), a = rest[i - 1], b = rest[i];
        setField(base.id, field, { order: a && b ? (a.order + b.order) / 2 : a ? a.order + 1 : b.order - 1 });
      },
    });
  };

  const latest = useRef({ typed, onMenu, onOpen }); latest.current = { typed, onMenu, onOpen };
  const onTyped = useCallback((at: Edit, way: Way) => latest.current.typed(at, way), []), menuFor = useCallback((r: Item, a: Anchor) => latest.current.onMenu(r, a), []), openRow = useCallback((r: Item) => latest.current.onOpen(r), []);
  useEffect(() => () => hold(false), []);
  // The rows stay in one order in the page and are only moved with their style: moving the one that is typed in would close the keyboard.
  const drawn = rows.slice(near[0], near[1]).map((r, i) => ({ r, i: i + near[0] })), now = edit?.row ?? sel?.row, kept = now && !drawn.some(d => d.r.id === now) ? rows.findIndex(r => r.id === now) : -1;
  if (kept >= 0) drawn.push({ r: rows[kept], i: kept });
  drawn.sort((a, b) => a.r.id < b.r.id ? -1 : 1);
  const field = edit && cols.find(f => f.id === edit.col), picked = edit?.anchor && rows.find(r => r.id === edit.row);
  return (
    <div ref={root} className="base-table" role="grid" aria-label={view.name} aria-rowcount={rows.length + 1} aria-colcount={cols.length} tabIndex={0} style={{ '--cols': template(widths), '--w': `${total}px` } as React.CSSProperties}
      onKeyDown={key} onClick={click}
      onBlur={e => { if (e.target === root.current && !edit && !root.current.contains(e.relatedTarget)) setSel(null); }}
      onContextMenu={e => { const id = (e.target as Element).closest<HTMLElement>('[data-row]')?.dataset.row, row = rows.find(r => r.id === id); if (row && !reading && !(e.target as Element).closest('input')) { e.preventDefault(); onMenu(row, { x: e.clientX, y: e.clientY, w: 0, h: 0 }); } }}
      onCopy={e => { const at = chosen(); if (e.target !== root.current || !at) return; e.preventDefault(); e.clipboardData.setData('text/plain', at.field.kind === 'date' ? String(valueOf(at.row, at.field) ?? '') : spokenOr(at.row, at.field)); }}
      onPaste={e => {
        const at = chosen(), text = e.clipboardData.getData('text/plain').trim();
        if (e.target !== root.current || !at || reading) return;
        e.preventDefault(); e.stopPropagation();
        const v = fromText(text.replace(/\s*\n\s*/g, ' '), at.field.kind, name => at.field.choices?.find(c => c.name.toLowerCase() === name.toLowerCase())?.id);
        if (v !== undefined) change(base.id, [[at.row.id, setting(at.field, v) as Record<string, unknown>]]);
      }}>
      <div className="base-row base-head" role="row" ref={steady}>
        {cols.map((f, i) => { const { icon: Icon } = KINDS[f.kind]; return (
          <div key={f.id} role="columnheader" data-head={f.id} className={`${i ? 'base-hold' : 'c0'} ${drop === i ? 'drop-on' : ''} ${drop === cols.length && i === cols.length - 1 ? 'drop-end' : ''}`} onPointerDown={i && !reading ? e => moveField(e, f) : undefined}>
            <button disabled={reading} aria-label={`Column ${f.name}`} onClick={e => setMenu(menu ? null : { field: f, anchor: anchorOf(e.currentTarget) })}><Icon size={15} strokeWidth={1.75} /><span>{f.name}</span></button>
            {!reading && <i className="base-wider" aria-hidden onPointerDown={e => resize(e, i)} />}
          </div>); })}
        {!reading && <button className="base-more" aria-label="Add a column" title="Add a column" onClick={e => setMore(more ? null : anchorOf(e.currentTarget))}><Plus size={17} strokeWidth={1.75} /></button>}
      </div>
      <div ref={body} className="base-rows" role="rowgroup" style={{ height: rows.length * ROW }}>
        {drawn.map(({ r, i }) => <Row key={r.id} base={base.id} row={r} index={i} cols={cols} reading={reading} sel={sel?.row === r.id ? sel.col : null} edit={edit?.row === r.id ? edit : null} onTyped={onTyped} onMenu={menuFor} onOpen={openRow} />)}
      </div>
      {!reading && <div className={`base-row base-new ${draft ? 'open' : ''}`} role="row">
        {draft ? <div className="c0"><input ref={adding} className="type-box" aria-label="Name of the new page" placeholder="Name, then Enter for the next one" autoComplete="off" enterKeyHint="next"
          onBlur={e => { const t = e.target.value.trim(); if (t) add(t); setDraft(false); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            e.stopPropagation();
            const box = e.currentTarget, t = box.value.trim();
            if (e.key === 'Enter') { e.preventDefault(); if (t) { box.value = ''; add(t); } else { setDraft(false); back(); } }
            else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); box.value = ''; add(t, 'edit'); }
            else if (e.key === 'Escape') { e.preventDefault(); box.value = ''; setDraft(false); back(); }
            else if (e.key === 'ArrowUp' && rows.length) { e.preventDefault(); if (t) { box.value = ''; add(t); } setDraft(false); back(); choose(rows[rows.length - 1].id, NAME); }
          }} /></div>
          : <button className="c0" onClick={openDraft}><Plus size={17} strokeWidth={1.75} /><span>New</span></button>}
      </div>}
      {edit && field && picked && <Picker base={base.id} row={picked} field={field} first={edit.first} keys={edit.keys} anchor={edit.anchor!} onClose={() => { setEdit(null); back(); }} />}
      {menu && <FieldMenu base={base} view={view} field={fields.find(f => f.id === menu.field.id) ?? menu.field} shown={shown} anchor={menu.anchor} onClose={() => setMenu(null)} />}
      {more && <NewField base={base} anchor={more} onClose={() => setMore(null)} />}
    </div>
  );
}
const spokenOr = (row: Item, field: Field) => { const s = spoken(row, field); return s === 'empty' ? '' : s; };

const Row = memo(function Row({ base, row, index, cols, reading, sel, edit, onTyped, onMenu, onOpen }: {
  base: string; row: Item; index: number; cols: Field[]; reading: boolean; sel: string | null; edit: Edit | null;
  onTyped: (at: Edit, way: Way) => void; onMenu: (row: Item, a: Anchor) => void; onOpen: (row: Item) => void;
}) {
  return (
    <div className="base-row" role="row" aria-rowindex={index + 2} data-row={row.id} style={{ transform: `translateY(${index * ROW}px)` }}>
      {cols.map((f, i) => {
        const typing = edit?.col === f.id && isTyped(f.kind), on = sel === f.id;
        return <div key={f.id} role="gridcell" data-col={f.id} aria-selected={on} aria-label={`${f.name}: ${spoken(row, f)}`} className={`${i ? '' : 'c0'} k-${f.kind} ${on ? 'sel' : ''}`}>
          {!i && !reading && <button className="base-grip" aria-label={`Actions for ${row.title || 'Untitled'}`} tabIndex={-1} onClick={e => onMenu(row, anchorOf(e.currentTarget))}><GripVertical size={15} strokeWidth={1.75} /></button>}
          {typing ? <TypeBox value={String(valueOf(row, f) ?? '')} first={edit.first} kind={f.kind} label={f.name} onSave={text => writeTyped(base, row, f, text)} onDone={way => onTyped(edit, way)} />
            : i || row.title ? <Shown row={row} field={f} /> : <span className="cut none">Untitled</span>}
          {!i && !typing && <button className="base-open" aria-label={`Open ${row.title || 'Untitled'}`} title="Open" tabIndex={-1} onClick={() => onOpen(row)}><Maximize2 size={15} strokeWidth={1.75} /></button>}
        </div>;
      })}
    </div>
  );
});
