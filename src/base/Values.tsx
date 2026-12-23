// How a detail looks, and the ways to change it: typing in place, picking a choice, or picking a day.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, CircleChevronDown, Hash, Link, Pencil, Plus, SquareCheck, Tags, Trash2, Type, type LucideIcon } from 'lucide-react';
import { choiceOf, detailText } from '../data/bases';
import { waiting } from '../data/db';
import { rowsIn } from '../data/library';
import type { Choice, Field, FieldKind, Item } from '../data/types';
import { IconButton, notify, Popover, type Anchor } from '../ui/bits';
import { removeChoice, setField, setValue } from './data';
import { addDays, addMonths, address, choicesIn, COLORS, dateOf, dayText, firstDay, monthDays, newChoice, readNumber, shortLink, today, valueOf, type Value } from './model';

export const KINDS: Record<FieldKind, { label: string; icon: LucideIcon }> = {
  text: { label: 'Text', icon: Type }, number: { label: 'Number', icon: Hash }, choice: { label: 'Choice', icon: CircleChevronDown }, choices: { label: 'Several choices', icon: Tags },
  date: { label: 'Date', icon: CalendarDays }, check: { label: 'Checkbox', icon: SquareCheck }, link: { label: 'Link', icon: Link },
};
export const fine = () => !matchMedia('(pointer: coarse)').matches;
/** These are typed right where they are shown. The others open a small window. */
export const isTyped = (kind: FieldKind) => kind === 'text' || kind === 'number' || kind === 'link';

/* ---------- showing ---------- */
export const Tag = ({ choice }: { choice: Choice }) => <span className="tag" data-color={choice.color}>{choice.name}</span>;
export function Shown({ row, field }: { row: Item; field: Field }) {
  const v = valueOf(row, field);
  if (field.kind === 'check') return <span className={`tick ${v ? 'on' : ''}`}><Check size={13} strokeWidth={3} /></span>;
  if (v === null) return null;
  switch (field.kind) {
    case 'choice': return <Tag choice={choiceOf(field, v)!} />;
    case 'choices': return <span className="tags">{(v as string[]).map(id => { const c = choiceOf(field, id); return c && <Tag key={id} choice={c} />; })}</span>;
    case 'date': return <span>{dayText(v as string)}</span>;
    case 'link': return <LinkShown text={v as string} />;
    default: return <span className="cut">{String(v)}</span>;
  }
}

function LinkShown({ text }: { text: string }) {
  const to = address(text), out = to?.startsWith('#') ? {} : { target: '_blank', rel: 'noopener' };
  return <><span className="cut linked">{shortLink(text)}</span>{to && <a className="go-link" href={to} {...out} aria-label={`Open ${shortLink(text)}`}><ArrowUpRight size={15} strokeWidth={1.75} /></a>}</>;
}

/* ---------- typing in place ---------- */
export type Way = 'enter' | 'tab' | 'back' | 'up' | 'down' | 'escape' | 'leave';
/**
 * Saves what is typed when it is left, and also when the app is closed or the cell goes away meanwhile. What comes from
 * another device never changes what is being typed.
 */
export function TypeBox({ value, first, label, placeholder, kind = 'text', className = '', onSave, onDone }: {
  value: string; first?: string; label: string; placeholder?: string; kind?: FieldKind; className?: string; onSave: (text: string) => void; onDone?: (way: Way) => void;
}) {
  const ref = useRef<HTMLInputElement>(null), had = useRef(value.trim()), over = useRef(false), write = useRef(onSave), keep = useRef(() => {});
  write.current = onSave;
  useLayoutEffect(() => {
    const el = ref.current!, k = keep.current = () => { const now = el.value.trim(); if (over.current || now === had.current) return; had.current = now; write.current(now); };
    const hidden = () => { if (document.visibilityState === 'hidden') k(); };
    if (onDone) { el.focus({ preventScroll: true }); if (first === undefined) el.setSelectionRange(el.value.length, el.value.length); }
    waiting.add(k); addEventListener('pagehide', k); document.addEventListener('visibilitychange', hidden);
    return () => { waiting.delete(k); removeEventListener('pagehide', k); document.removeEventListener('visibilitychange', hidden); k(); };
  }, []);
  // One that stays on the screen follows the other device, unless it is being typed in.
  useEffect(() => { const el = ref.current!; if (!onDone && document.activeElement !== el) { el.value = value; had.current = value.trim(); } }, [value]);
  const done = (way: Way) => {
    if (way === 'escape') over.current = true; else keep.current();
    if (onDone) { onDone(way); return; }
    if (way === 'escape') { ref.current!.value = had.current; over.current = false; }
    if (way !== 'leave') ref.current!.blur();
  };
  return <input ref={ref} className={`type-box ${className}`} defaultValue={first ?? value} aria-label={label} placeholder={placeholder} enterKeyHint={onDone ? 'next' : 'done'} autoComplete="off"
    {...(kind === 'number' && { inputMode: 'decimal' as const })} {...(kind === 'link' && { inputMode: 'url' as const, autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false })}
    onBlur={() => done('leave')}
    onKeyDown={e => {
      if (e.nativeEvent.isComposing) return;
      const way: Way | null = e.key === 'Enter' ? 'enter' : e.key === 'Escape' ? 'escape' : e.key === 'Tab' ? e.shiftKey ? 'back' : 'tab' : onDone && e.key === 'ArrowUp' ? 'up' : onDone && e.key === 'ArrowDown' ? 'down' : null;
      e.stopPropagation();
      if (!way || (!onDone && (way === 'tab' || way === 'back'))) return;
      e.preventDefault(); done(way);
    }} />;
}
/** Saves typed text as a value of a field. */
export function writeTyped(base: string, row: Item, field: Field, text: string) {
  if (field.kind !== 'number') { setValue(base, row, field, text || null); return; }
  const n = text ? readNumber(text) : null;
  if (text && n === null) notify(`"${text}" is not a number, so it was not saved.`); else setValue(base, row, field, n);
}

/* ---------- picking ---------- */
/** The window for a choice, several choices or a day. */
export function Picker({ base, row, field, first, keys, anchor, onClose }: { base: string; row: Item; field: Field; first?: string; keys?: boolean; anchor: Anchor; onClose: () => void }) {
  const typed = useRef('');
  // Safari's own calendar for the date box has no Enter, so a whole date in it is also kept by a tap elsewhere.
  const leave = (tap?: PointerEvent) => { if (tap && WHOLE.test(typed.current)) setValue(base, row, field, typed.current); onClose(); };
  if (field.kind === 'date') return <Popover anchor={anchor} onClose={leave} className="base-pop day-pop" label={field.name}><DayPicker keys={keys} value={valueOf(row, field) as string | null} onType={v => { typed.current = v; }} onPick={v => { setValue(base, row, field, v); onClose(); }} /></Popover>;
  return <Popover anchor={anchor} onClose={onClose} className="base-pop" label={field.name}>
    <ChoicePicker base={base} field={field} first={first} keys={keys} value={valueOf(row, field)} onPick={v => { setValue(base, row, field, v); if (field.kind === 'choice') onClose(); }} />
  </Popover>;
}

export function ChoicePicker({ base, field, value, first = '', keys, onPick }: { base: string; field: Field; value: Value; first?: string; keys?: boolean; onPick: (v: Value) => void }) {
  const [text, setText] = useState(first), [on, setOn] = useState(0), [change, setChange] = useState<string | null>(null), several = field.kind === 'choices', input = useRef<HTMLInputElement>(null);
  const all = useMemo(() => choicesIn(field, rowsIn(base)), [field, base]), want = text.trim().toLowerCase(), list = want ? all.filter(c => c.name.toLowerCase().includes(want)) : all;
  const now = Array.isArray(value) ? value : value === null ? [] : [String(value)], fresh = !!want && !all.some(c => c.name.toLowerCase() === want);
  // On a tablet the keyboard would cover the choices, so it only comes when the box is tapped, or when this was opened with a keyboard.
  useEffect(() => { if (change === null && (fine() || first || keys)) input.current?.focus({ preventScroll: true }); }, [change]);
  const pick = (c: Choice) => { setText(''); setOn(0); onPick(several ? now.includes(c.id) ? now.filter(x => x !== c.id) : [...now, c.id] : now[0] === c.id ? null : c.id); };
  const make = () => { const c = newChoice(text.trim().slice(0, 80), all); setField(base, field, { choices: [...all, c] }); pick(c); };
  const editing = all.find(c => c.id === change);
  if (editing) return <ChoiceEdit base={base} field={field} choice={editing} all={all} onBack={() => setChange(null)} />;
  return <>
    <input ref={input} className="find" aria-label="Find or make a choice" placeholder="Find or make a choice" value={text} autoComplete="off" onChange={e => { setText(e.target.value); setOn(0); }}
      onKeyDown={e => {
        const size = list.length + (fresh ? 1 : 0);
        if (e.key === 'ArrowDown') setOn((on + 1) % Math.max(1, size)); else if (e.key === 'ArrowUp') setOn((on + size - 1) % Math.max(1, size));
        else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { if (list[on]) pick(list[on]); else if (fresh) make(); }
        else if (e.key === 'Backspace' && !text && now.length) onPick(several ? now.slice(0, -1) : null);
        else return;
        e.preventDefault();
      }} />
    <div className="pop-list" role="listbox" aria-label={field.name} aria-multiselectable={several}>
      {list.map((c, i) => <div key={c.id} className={`pick ${i === on && (want || keys || fine()) ? 'on' : ''}`}>
        <button role="option" aria-selected={now.includes(c.id)} aria-label={c.name} onClick={() => pick(c)}><Tag choice={c} /><span className="grow" />{now.includes(c.id) && <Check size={16} strokeWidth={2} />}</button>
        <IconButton icon={Pencil} size={15} label={`Change ${c.name}`} onClick={() => setChange(c.id)} />
      </div>)}
      {fresh && <button className={`pick make ${on >= list.length ? 'on' : ''}`} onClick={make}><Plus size={16} strokeWidth={1.75} />Make<Tag choice={{ id: '', name: text.trim(), color: newChoice('', all).color }} /></button>}
      {!list.length && !fresh && <p className="quiet">Type a name to make the first choice.</p>}
    </div>
  </>;
}
const COLOR_NAMES = Object.fromEntries(COLORS.map(c => [c, c[0].toUpperCase() + c.slice(1)]));
export function ChoiceEdit({ base, field, choice, all, onBack }: { base: string; field: Field; choice: Choice; all: Choice[]; onBack: () => void }) {
  const set = (now: Partial<Choice>) => setField(base, field, { choices: all.map(c => c.id === choice.id ? { ...c, ...now } : c) });
  return <div className="choice-edit">
    <div className="pop-head"><IconButton icon={ArrowLeft} size={18} label="Back to the choices" onClick={onBack} /><TypeBox key={choice.id} value={choice.name} label="Name of the choice" onSave={name => { if (name) set({ name }); }} /></div>
    <div className="colors" role="group" aria-label="Colour">{COLORS.map(c => <button key={c} data-color={c} aria-label={COLOR_NAMES[c]} aria-pressed={choice.color === c} onClick={() => set({ color: c })} />)}</div>
    <button className="line danger" onClick={() => { onBack(); removeChoice(base, { ...field, choices: all }, choice.id); }}><Trash2 size={17} strokeWidth={1.75} />Delete this choice</button>
  </div>;
}

const weekNames = (() => { let names: string[] | null = null; return () => names ??= Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + firstDay() + i).toLocaleDateString(undefined, { weekday: 'short' })); })();
export { weekNames };
export const monthName = (month: string) => dateOf(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
/** A date with all of its year typed. */
const WHOLE = /^[12]\d{3}-/;
export function DayPicker({ value, keys, onType, onPick }: { value: string | null; keys?: boolean; onType: (v: string) => void; onPick: (v: string | null) => void }) {
  const [month, setMonth] = useState(value ?? today()), now = today(), input = useRef<HTMLInputElement>(null), typed = useRef(value ?? '');
  useEffect(() => { if (fine() || keys) input.current?.focus({ preventScroll: true }); }, []);
  return <>
    {/* It can be typed too. The browser shows the parts in the order that is usual here. */}
    <input ref={input} className="find" type="date" aria-label="Date" defaultValue={value ?? ''} onChange={e => { onType(typed.current = e.target.value); if (WHOLE.test(typed.current)) setMonth(typed.current); }}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onPick(typed.current || null); } }} />
    <div className="day-head"><b>{monthName(month)}</b><IconButton icon={ChevronLeft} size={18} label="Previous month" onClick={() => setMonth(addMonths(month, -1))} /><IconButton icon={ChevronRight} size={18} label="Next month" onClick={() => setMonth(addMonths(month, 1))} /></div>
    <div className="days">{weekNames().map(d => <i key={d}>{d.slice(0, 2)}</i>)}{monthDays(month).map(d => <button key={d} aria-label={dateOf(d).toDateString()} aria-pressed={d === value} className={`${d.slice(0, 7) === month.slice(0, 7) ? '' : 'out'} ${d === now ? 'now' : ''}`} onClick={() => onPick(d)}>{Number(d.slice(8))}</button>)}</div>
    <div className="day-quick"><button onClick={() => onPick(now)}>Today</button><button onClick={() => onPick(addDays(now, 1))}>Tomorrow</button><button onClick={() => onPick(addDays(now, 7))}>In a week</button><button disabled={!value} onClick={() => onPick(null)}>Clear</button></div>
  </>;
}
export const spoken = (row: Item, field: Field) => field.kind === 'check' ? valueOf(row, field) ? 'ticked' : 'not ticked' : detailText(row, field) || 'empty';
