// Small building blocks shared by every screen: menus, dialogs and short messages.
import { lazy, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

export function IconButton({ icon: Icon, label, onClick, pressed, disabled, size = 20, className = '' }: {
  icon: LucideIcon; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; pressed?: boolean; disabled?: boolean; size?: number; className?: string;
}) {
  return (
    <button className={`icon ${className}`} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon size={size} strokeWidth={1.75} />
    </button>
  );
}

export type Anchor = { x: number; y: number; w: number; h: number };
export const anchorOf = (el: Element): Anchor => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/** `onClose` gets the tap elsewhere that closes it. That comes before the box that was typed in is left, which then never hears that it was. */
export function Popover({ anchor, onClose, children, className = '', label }: { anchor: Anchor; onClose: (tap?: PointerEvent) => void; children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!, edge = 8;
    const place = () => {
      const w = el.offsetWidth, h = el.offsetHeight, below = anchor.y + anchor.h + 6, above = anchor.y - h - 6, right = anchor.x + anchor.w + 6;
      const over = below + h > innerHeight - edge && above <= edge, beside = over && right + w <= innerWidth - edge;   // too tall for either: beside it, not over it
      setAt({
        left: beside ? right : Math.max(edge, Math.min(innerWidth - w - edge, anchor.x + anchor.w / 2 - Math.min(w / 2, 120))),
        top: below + h > innerHeight - edge && above > edge ? above : Math.max(edge, Math.min(innerHeight - h - edge, below)),
      });
    };
    place();
    const sized = new ResizeObserver(place);   // a menu can fold open
    sized.observe(el);
    return () => sized.disconnect();
  }, [anchor]);
  useEffect(() => {
    // Also closes when the pen touches the page, without swallowing that first stroke.
    // The button that opened it is left alone, because its own click closes the menu.
    const outside = (e: PointerEvent) => {
      const own = e.clientX >= anchor.x && e.clientX <= anchor.x + anchor.w && e.clientY >= anchor.y && e.clientY <= anchor.y + anchor.h;
      if (!own && !ref.current?.contains(e.target as Node)) close.current(e);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    const t = setTimeout(() => document.addEventListener('pointerdown', outside, true));
    document.addEventListener('keydown', key, true);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [anchor]);
  return createPortal(
    <div ref={ref} className={`popover ${className}`} role="dialog" aria-label={label} style={at ?? { opacity: 0, left: 0, top: 0 }}>{children}</div>, document.body);
}

export interface MenuItem { label: string; icon?: LucideIcon; run: () => void; danger?: boolean; disabled?: boolean; /** Why it is disabled. */ why?: string; /** Its whole name, when the menu shows a shorter one. */ name?: string; /** The one that is chosen now. */ on?: boolean }
export function Menu({ anchor, items, onClose, label = 'Actions', className = '' }: { anchor: Anchor; items: (MenuItem | null)[]; onClose: () => void; label?: string; className?: string }) {
  return (
    <Popover anchor={anchor} onClose={onClose} className={`menu ${className}`} label={label}>
      {items.map((m, i) => m
        ? <button key={m.label} aria-label={m.name} aria-pressed={m.on} disabled={m.disabled} className={m.danger ? 'danger' : ''} onClick={() => { onClose(); m.run(); }}>{m.icon && <m.icon size={17} strokeWidth={1.75} />}{m.why ? <span>{m.label}<small>{m.why}</small></span> : m.label}</button>
        : <hr key={i} />)}
    </Popover>
  );
}

export function Dialog({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return createPortal(
    <dialog ref={ref} className={className} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}
      onPointerDown={e => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body"><h2>{title}</h2>{children}</div>
    </dialog>, document.body);
}

/* ---------- messages and questions that any code can show ---------- */
/** `busy` stays until the next message, `problem` stays until it is closed. */
type Kind = 'busy' | 'problem';
interface Note { id: number; text: string; action?: { label: string; run: () => void }; kind?: Kind }
interface Ask { title: string; body?: string; action: string; danger?: boolean; input?: string; inputType?: string; no?: string; /** Another answer, besides `action` and not doing anything. */ or?: string; done: (answer: string | null) => void }
let shown: { note: Note | null; ask: Ask | null } = { note: null, ask: null };
const listeners = new Set<() => void>();
const set = (next: Partial<typeof shown>) => { shown = { ...shown, ...next }; listeners.forEach(f => f()); };
let timer = 0;

/** Shows a short message. Null takes the current one away. */
export function notify(text: string | null, action?: Note['action'], kind?: Kind) {
  clearTimeout(timer);
  if (text === null) { set({ note: null }); return; }
  const id = Date.now() + Math.random();
  set({ note: { id, text, action, kind } });
  if (!kind) timer = window.setTimeout(() => { if (shown.note?.id === id) set({ note: null }); }, action ? 7000 : 4000);
}
const ask = (a: Omit<Ask, 'done'>) => new Promise<string | null>(done => set({ ask: { ...a, done: v => { set({ ask: null }); done(v); } } }));
/** Asks a yes/no question. */
export const confirm = async (title: string, body: string, action: string) => (await ask({ title, body, action, danger: true })) !== null;
/** Asks which of two things to do: true for `yes`, false for `no`. */
export const choose = async (title: string, body: string, yes: string, no: string) => (await ask({ title, body, action: yes, no })) !== null;
/** Asks which of two things to do, or neither: then null. */
export const either = async (title: string, body: string, yes: string, or: string) => { const a = await ask({ title, body, action: yes, or }); return a === null ? null : a !== 'or'; };
/** Asks for a line of text. Gives null when cancelled. */
export const prompt = (title: string, value: string, action = 'Save', inputType = 'text') => ask({ title, action, input: value, inputType });

export function Overlays() {
  const { note, ask: a } = useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => shown);
  return <>
    {note && createPortal(
      <div className={`toast ${note.kind ?? ''}`} role="status">
        <span>{note.text}</span>
        {note.action && <button onClick={() => { note.action!.run(); set({ note: null }); }}>{note.action.label}</button>}
        {note.kind === 'problem' && <button onClick={() => set({ note: null })}>Close</button>}
      </div>, document.body)}
    {a && <Question key={a.title} ask={a} />}
  </>;
}
function Question({ ask: a }: { ask: Ask }) {
  const [value, setValue] = useState(a.input ?? '');
  return (
    <Dialog title={a.title} onClose={() => a.done(null)} className={a.or ? '' : 'small'}>
      <form onSubmit={e => { e.preventDefault(); a.done(value); }}>
        {a.body && <p>{a.body}</p>}
        {a.input !== undefined && <input autoFocus type={a.inputType} autoComplete="off" value={value} placeholder={a.inputType === 'password' ? 'Password' : 'Untitled'} aria-label={a.title} onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} />}
        <div className="row end">
          {a.or && <button type="button" className="plain danger other" onClick={() => a.done('or')}>{a.or}</button>}
          <button type="button" className="plain" onClick={() => a.done(null)}>{a.no ?? 'Cancel'}</button>
          <button type="submit" className={a.danger ? 'danger solid' : 'solid'}>{a.action}</button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * A part of the app that is only loaded when it is needed. After an update its file can be gone. Then a message says so,
 * and everything else stays on the screen.
 */
export const part = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) => lazy(() => load().catch((error: unknown) => { console.error(error); return { default: Gone as unknown as T }; }));
/**
 * Stands where a page or notebook will be while it opens. Most open at once, so nothing shows at first. A moment later
 * it says that it is opening, and when that takes very long it offers what helps then: opening Inkove again.
 */
export function Opening({ what }: { what: string }) {
  const [late, setLate] = useState(0);
  useEffect(() => { const a = setTimeout(() => setLate(1), 400), b = setTimeout(() => setLate(2), 8000); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  if (!late) return null;
  return <div className="opening" role="status">{late === 1 ? <p className="quiet">Opening…</p> : <>
    <p>This {what} is taking long to open. Your notes are safe.</p>
    <button className="solid" onClick={() => location.reload()}>Open Inkove again</button>
  </>}</div>;
}

/** `first` is where a tap asked for typed text: every tap gets the message. */
function Gone({ onClose, first }: { onClose?: () => void; first?: unknown }) {
  useEffect(() => {
    notify('This part could not be loaded. Reload Inkove and try again.', { label: 'Reload', run: () => location.reload() }, 'problem');
    (document.activeElement as HTMLElement | null)?.blur();   // a hidden field may be keeping the keyboard open for it
    onClose?.();
  }, [first]);
  return null;
}

/** "Today", "Yesterday" or a date. */
export function when(time: number) {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(time)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday'
    : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(days > 300 && { year: 'numeric' }) });
}
export const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
/** How long ago, in a few words: "just now", "5 min ago", "3 hours ago", "yesterday", "12 Dec". */
export function ago(time: number) {
  const m = Math.floor((Date.now() - time) / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 12 * 60) return count(Math.floor(m / 60), 'hour') + ' ago';
  const day = when(time);
  return day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
}
