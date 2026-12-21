// Small building blocks shared by every screen: menus, dialogs and short messages.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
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

export function Popover({ anchor, onClose, children, className = '', label }: { anchor: Anchor; onClose: () => void; children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!, w = el.offsetWidth, h = el.offsetHeight, edge = 8;
    const below = anchor.y + anchor.h + 6, above = anchor.y - h - 6;
    setAt({
      left: Math.max(edge, Math.min(innerWidth - w - edge, anchor.x + anchor.w / 2 - Math.min(w / 2, 120))),
      top: below + h > innerHeight - edge && above > edge ? above : Math.max(edge, Math.min(innerHeight - h - edge, below)),
    });
  }, [anchor]);
  useEffect(() => {
    // Also closes when the pen touches the page, without swallowing that first stroke.
    // The button that opened it is left alone, because its own click closes the menu.
    const outside = (e: PointerEvent) => {
      const own = e.clientX >= anchor.x && e.clientX <= anchor.x + anchor.w && e.clientY >= anchor.y && e.clientY <= anchor.y + anchor.h;
      if (!own && !ref.current?.contains(e.target as Node)) close.current();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    const t = setTimeout(() => document.addEventListener('pointerdown', outside, true));
    document.addEventListener('keydown', key, true);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [anchor]);
  return createPortal(
    <div ref={ref} className={`popover ${className}`} role="dialog" aria-label={label} style={at ? at : { visibility: 'hidden', left: 0, top: 0 }}>{children}</div>, document.body);
}

export interface MenuItem { label: string; icon: LucideIcon; run: () => void; danger?: boolean; disabled?: boolean }
export function Menu({ anchor, items, onClose }: { anchor: Anchor; items: (MenuItem | null)[]; onClose: () => void }) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="menu" label="Actions">
      {items.map((m, i) => m
        ? <button key={m.label} disabled={m.disabled} className={m.danger ? 'danger' : ''} onClick={() => { onClose(); m.run(); }}><m.icon size={17} strokeWidth={1.75} />{m.label}</button>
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
interface Note { id: number; text: string; action?: { label: string; run: () => void }; sticky?: boolean }
interface Ask { title: string; body?: string; action: string; danger?: boolean; input?: string; done: (answer: string | null) => void }
let shown: { note: Note | null; ask: Ask | null } = { note: null, ask: null };
const listeners = new Set<() => void>();
const set = (next: Partial<typeof shown>) => { shown = { ...shown, ...next }; listeners.forEach(f => f()); };
let timer = 0;

export function notify(text: string, action?: Note['action'], sticky = false) {
  clearTimeout(timer);
  const id = Date.now() + Math.random();
  set({ note: { id, text, action, sticky } });
  if (!sticky) timer = window.setTimeout(() => { if (shown.note?.id === id) set({ note: null }); }, action ? 7000 : 4000);
}
const ask = (a: Omit<Ask, 'done'>) => new Promise<string | null>(done => set({ ask: { ...a, done: v => { set({ ask: null }); done(v); } } }));
/** Asks a yes/no question. */
export const confirm = async (title: string, body: string, action: string) => (await ask({ title, body, action, danger: true })) !== null;
/** Asks for a line of text. Gives null when cancelled. */
export const prompt = (title: string, value: string, action = 'Save') => ask({ title, action, input: value });

export function Overlays() {
  const { note, ask: a } = useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => shown);
  return <>
    {note && createPortal(
      <div className={`toast ${note.sticky ? 'problem' : ''}`} role="status">
        <span>{note.text}</span>
        {note.action && <button onClick={() => { note.action!.run(); set({ note: null }); }}>{note.action.label}</button>}
        {note.sticky && <button onClick={() => set({ note: null })}>Close</button>}
      </div>, document.body)}
    {a && <Question key={a.title} ask={a} />}
  </>;
}
function Question({ ask: a }: { ask: Ask }) {
  const [value, setValue] = useState(a.input ?? '');
  return (
    <Dialog title={a.title} onClose={() => a.done(null)} className="small">
      <form onSubmit={e => { e.preventDefault(); a.done(value); }}>
        {a.body && <p>{a.body}</p>}
        {a.input !== undefined && <input autoFocus value={value} placeholder="Untitled" aria-label={a.title} onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} />}
        <div className="row end">
          <button type="button" className="plain" onClick={() => a.done(null)}>Cancel</button>
          <button type="submit" className={a.danger ? 'danger solid' : 'solid'}>{a.action}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** "Today", "Yesterday" or a date. */
export function when(time: number) {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(time)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday'
    : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(days > 300 && { year: 'numeric' }) });
}
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
