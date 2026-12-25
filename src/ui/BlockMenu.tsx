// The list of things you can add to a page, opened with / or with the plus button.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Code, FileText, Heading1, Heading2, Heading3, Image, List, ListOrdered, ListTodo, Minus, Quote, Radical, Sigma, Table, Type, Workflow, type LucideIcon } from 'lucide-react';
import { insertBlock, newTable, setCode, setHeading, setList, setQuote, setText, setToggle } from '../text/commands';
import type { Editing, Rect } from '../text/editor';
import { schema } from '../text/schema';

/** `turns` marks what an existing line can be turned into. */
/** A small Mermaid flowchart to start from. */
const STARTER = 'flowchart TD\n  A[Start] --> B{Decide}\n  B -->|Yes| C[Do it]\n  B -->|No| D[Leave it]';
export interface Choice { /** For lists where two things can have the same name, with `where` each of them is. */ id?: string; where?: string; label: string; hint: string; words: string; icon: LucideIcon; run: (e: Editing) => void; turns?: boolean }
export const choices = (addPage: () => void, addPicture: () => void): Choice[] => [
  { label: 'Text', hint: '', words: 'plain paragraph', icon: Type, turns: true, run: e => e.run(setText) },
  { label: 'Heading 1', hint: '#', words: 'h1 title big', icon: Heading1, turns: true, run: e => e.run(setHeading(1)) },
  { label: 'Heading 2', hint: '##', words: 'h2', icon: Heading2, turns: true, run: e => e.run(setHeading(2)) },
  { label: 'Heading 3', hint: '###', words: 'h3 small', icon: Heading3, turns: true, run: e => e.run(setHeading(3)) },
  { label: 'Bulleted list', hint: '-', words: 'bullet points ul', icon: List, turns: true, run: e => e.run(setList('bullet')) },
  { label: 'Numbered list', hint: '1.', words: 'ol order', icon: ListOrdered, turns: true, run: e => e.run(setList('number')) },
  { label: 'Checkbox', hint: '[]', words: 'todo to-do task check', icon: ListTodo, turns: true, run: e => e.run(setList('check')) },
  { label: 'Formula', hint: '$$', words: 'math equation block latex tex', icon: Sigma, run: e => e.addMathBlock() },
  { label: 'Formula in the text', hint: '$x$', words: 'math equation inline latex tex', icon: Radical, run: e => e.addMath() },
  { label: 'Table', hint: '', words: 'grid rows columns', icon: Table, run: e => e.run(insertBlock(newTable(), { inside: true })) },
  { label: 'Picture', hint: '', words: 'image photo', icon: Image, run: addPicture },
  { label: 'Page', hint: '', words: 'subpage inside', icon: FileText, run: addPage },
  { label: 'Toggle', hint: '', words: 'collapse hide details', icon: ChevronRight, turns: true, run: e => e.run(setToggle()) },
  { label: 'Toggle heading 1', hint: '', words: 'h1 collapse', icon: Heading1, turns: true, run: e => e.run(setToggle(1)) },
  { label: 'Toggle heading 2', hint: '', words: 'h2 collapse', icon: Heading2, turns: true, run: e => e.run(setToggle(2)) },
  { label: 'Toggle heading 3', hint: '', words: 'h3 collapse', icon: Heading3, turns: true, run: e => e.run(setToggle(3)) },
  { label: 'Code', hint: '```', words: 'program snippet', icon: Code, turns: true, run: e => e.run(setCode) },
  { label: 'Diagram', hint: '', words: 'mermaid chart flowchart graph sequence mindmap', icon: Workflow, run: e => e.run(insertBlock(schema.nodes.code_block.create({ lang: 'mermaid' }, schema.text(STARTER)), { inside: true })) },
  { label: 'Quote', hint: '>', words: 'blockquote', icon: Quote, turns: true, run: e => e.run(setQuote) },
  { label: 'Divider', hint: '---', words: 'line rule separator', icon: Minus, run: e => e.run(insertBlock(schema.nodes.divider.create())) },
];
export function matching(list: Choice[], text: string) {
  const want = text.toLowerCase().trim();
  const rank = (c: Choice) => c.label.toLowerCase().startsWith(want) ? 0 : c.words.split(' ').some(w => w.startsWith(want)) ? 1 : c.label.toLowerCase().includes(want) ? 2 : 3;
  return want ? list.map(c => ({ c, r: rank(c) })).filter(x => x.r < 3).sort((a, b) => a.r - b.r).map(x => x.c) : list;
}

export function BlockMenu({ rect, list, keys, onPick, onClose, label = 'Add to the page' }: { label?: string; rect: Rect; list: Choice[]; keys: (f: ((key: string) => boolean) | null) => void; onPick: (c: Choice) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [on, setOn] = useState(0), [at, setAt] = useState<{ left: number; top: number; max: number } | null>(null);
  const now = Math.min(on, list.length - 1), signature = list.map(c => c.id ?? c.label).join();
  useEffect(() => setOn(0), [signature]);
  useLayoutEffect(() => {
    // The on-screen keyboard covers part of the page, so only what is above it counts.
    const seen = visualViewport ?? { height: innerHeight, offsetTop: 0 }, bottom = seen.height + seen.offsetTop - 8;
    const below = bottom - (rect.y + rect.h + 6), above = rect.y - 14 - seen.offsetTop, tall = Math.min(340, ref.current!.scrollHeight), down = below >= Math.min(tall, 220) || below >= above, max = Math.min(340, down ? below : above);
    setAt({ left: Math.max(8, Math.min(innerWidth - 296, rect.x)), top: down ? rect.y + rect.h + 6 : Math.max(8, rect.y - 6 - Math.min(tall, max)), max });
  }, [rect.x, rect.y, rect.h, list.length]);
  useEffect(() => { ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [now]);
  useLayoutEffect(() => {
    keys(key => {
      if (key === 'Escape') { onClose(); return true; }
      if (!list.length) return false;
      if (key === 'ArrowDown') setOn((now + 1) % list.length); else if (key === 'ArrowUp') setOn((now + list.length - 1) % list.length); else onPick(list[now]);
      return true;
    });
    return () => keys(null);
  });
  return createPortal(
    <div ref={ref} className="popover menu blocks" role="listbox" aria-label={label} style={at ? { left: at.left, top: at.top, maxHeight: at.max } : { visibility: 'hidden', left: 0, top: 0 }} onMouseDown={e => e.preventDefault()}>
      {list.map((c, i) => <button key={c.id ?? c.label} role="option" aria-selected={i === now} className={i === now ? 'on' : ''} onClick={() => onPick(c)}><c.icon size={18} strokeWidth={1.75} /><span>{c.label}</span>{c.where ? <small>{c.where}</small> : <kbd>{c.hint}</kbd>}</button>)}
      {!list.length && <p className="quiet">Nothing with that name.</p>}
    </div>, document.body);
}

/** The same list, opened by a button. It closes on a tap elsewhere. */
export function ButtonMenu({ anchor, list, onPick, onClose }: { anchor: Rect; list: Choice[]; onPick: (c: Choice) => void; onClose: () => void }) {
  const key = useRef<((k: string) => boolean) | null>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!(e.target instanceof Element && e.target.closest('.blocks, [aria-label="Add to the page"]'))) close.current(); };
    const press = (e: KeyboardEvent) => { if (['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(e.key) && key.current?.(e.key)) { e.preventDefault(); e.stopPropagation(); } };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', press, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', press, true); };
  }, []);
  return <BlockMenu rect={anchor} list={list} keys={f => { key.current = f; }} onPick={onPick} onClose={onClose} />;
}
