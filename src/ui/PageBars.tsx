// The small bars on a typed page: for selected text, formulas and tables, and the handle that moves blocks.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, BetweenHorizontalStart, BetweenVerticalStart, Bold, Code, Copy, CornerDownLeft, GripVertical, NotebookPen, Highlighter, Italic, Link, Maximize2, Repeat2, Sigma, Strikethrough, Trash2, Underline, type LucideIcon } from 'lucide-react';
import type { Command, Transaction } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable } from 'prosemirror-tables';
import { BlockSelection, blocksBetween, chosenBlocks } from '../text/block-choice';
import { blockAt, blockNear, blocksAcross, copyBlock, deleteBlock, dropAt, lineBelow, lineOf, moveBlock, select, shiftBlock, textOf, type Block, type Drop } from '../text/blocks';
import { alignColumn } from '../text/commands';
import type { Editing, EditorNow, PageEditor } from '../text/editor';
import { schema } from '../text/schema';
import { mathHtml } from '../text/views';
import { anchorOf, IconButton, Menu, type Anchor } from './bits';
import { useSendItems } from './Desk';
import type { StrokeRec } from '../data/types';
import { ButtonMenu, type Choice } from './BlockMenu';

const coarse = () => matchMedia('(pointer: coarse)').matches;
type Body = RefObject<HTMLDivElement | null>;

/* ---------- selected text ---------- */
const STYLES: [string, LucideIcon, string][] = [['strong', Bold, 'Bold'], ['em', Italic, 'Italic'], ['underline', Underline, 'Underline'], ['strike', Strikethrough, 'Strikethrough'], ['highlight', Highlighter, 'Highlight'], ['code', Code, 'Code']];
export function FormatBar({ chosen, link, onLink, editor }: { chosen: NonNullable<EditorNow['chosen']>; link: string | null; onLink: (address: string | null) => void; editor: Editing }) {
  const { x, y, w, h } = chosen.rect, wide = 334;
  const area = document.querySelector('.text-scroll')?.getBoundingClientRect(), top = area?.top ?? 50, edge = (area?.left ?? 0) + wide / 2 + 8, floor = (visualViewport?.height ?? innerHeight) - 54, above = y - 52, below = y + h + (coarse() ? 26 : 8);
  // iPadOS puts its own menu above selected text, so ours goes below it there.
  const at = coarse() ? (below < floor ? below : above) : above > top + 2 ? above : Math.min(below, floor);
  return (
    <div className="selbar format" role="toolbar" aria-label="Selected text" style={{ position: 'fixed', left: Math.max(edge, Math.min(innerWidth - wide / 2 - 8, x + w / 2)), top: Math.max(top + 4, at) }}
      onMouseDown={e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}>
      {link === null ? <>
        {STYLES.map(([name, icon, label]) => <IconButton key={name} icon={icon} size={18} label={label} pressed={chosen.marks.includes(name)} onClick={() => editor.mark(name)} />)}
        <IconButton icon={Link} size={18} label="Link" pressed={!!chosen.href} onClick={() => onLink(chosen.href)} />
        <IconButton icon={Sigma} size={18} label="Make it a formula" onClick={() => editor.addMath()} />
      </> : <form onSubmit={e => { e.preventDefault(); onLink(null); editor.setLink(link); }}>
        <input autoFocus inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Link address" placeholder="Paste a link" value={link} onChange={e => onLink(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { onLink(null); editor.view.focus(); } }} />
        <button type="submit" className="solid">Save</button>
      </form>}
    </div>
  );
}

/* ---------- formulas ---------- */
/** What each button shows and what it writes. `|` is where the cursor goes. */
const PIECES: [string, string][] = [['x^{2}', '^{|}'], ['x_{i}', '_{|}'], ['\\tfrac{a}{b}', '\\frac{|}{}'], ['\\sqrt{x}', '\\sqrt{|}'], ['\\sum', '\\sum_{|}^{}'], ['\\int', '\\int_{|}^{}'], ['\\pi', '\\pi '], ['\\theta', '\\theta '], ['\\times', '\\times '], ['\\le', '\\le '], ['\\to', '\\to '], ['\\infty', '\\infty '], ['[\\,\\cdots]', '\\begin{bmatrix} | & \\\\ & \\end{bmatrix}']];
export function FormulaBox({ math, body, editor, moved }: { math: NonNullable<EditorNow['math']>; body: Body; editor: Editing; moved?: number }) {
  const input = useRef<HTMLTextAreaElement>(null), box = useRef<HTMLDivElement>(null), [at, setAt] = useState({ left: 0, top: 0 }), caret = useRef<number | null>(null);
  useLayoutEffect(() => { const t = input.current!; t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }, []);
  useLayoutEffect(() => {
    const t = input.current!, outer = body.current!.getBoundingClientRect(), r = math.dom.getBoundingClientRect();
    t.style.height = '0'; t.style.height = `${t.scrollHeight + 2}px`;
    if (caret.current !== null) { t.setSelectionRange(caret.current, caret.current); caret.current = null; }
    const w = box.current!.offsetWidth;
    setAt({ left: Math.max(0, Math.min(outer.width - w, math.block ? (outer.width - w) / 2 : r.left - outer.left)), top: r.bottom - outer.top + 8 });
  }, [math.tex, math.dom, math.block, body, moved]);
  useEffect(() => { const t = setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 250); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) editor.closeMath(false); };
    const t = setTimeout(() => document.addEventListener('pointerdown', outside, true));
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', outside, true); };
  }, [editor]);
  const add = (piece: string) => {
    const t = input.current!, i = piece.indexOf('|'), a = t.selectionStart, b = t.selectionEnd, picked = t.value.slice(a, b), whole = i < 0 ? piece : piece.slice(0, i) + picked + piece.slice(i + 1);
    caret.current = a + (i < 0 ? whole.length : i + picked.length);
    editor.writeMath(t.value.slice(0, a) + whole + t.value.slice(b));
    t.focus();
  };
  return (
    <div ref={box} className="formula" role="dialog" aria-label="Formula" style={at}>
      <textarea ref={input} aria-label="Formula in LaTeX" placeholder="E = mc^2" rows={1} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" value={math.tex} onChange={e => editor.writeMath(e.target.value)}
        onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && (!math.block || e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); editor.closeMath(); } }} />
      <div className="pieces" onMouseDown={e => e.preventDefault()}>
        {PIECES.map(([shown, piece]) => <button key={shown} aria-label={piece.replace('|', '').trim()} onClick={() => add(piece)} dangerouslySetInnerHTML={{ __html: mathHtml(shown, false) }} />)}
        <span className="grow" /><button className="solid" onClick={() => editor.closeMath()}>Done</button>
      </div>
    </div>
  );
}

/* ---------- tables ---------- */
export function TableBar({ table, body, editor }: { table: NonNullable<EditorNow['table']>; body: Body; editor: Editing }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    // Below the table when that is on the screen, or else above it.
    const a = table.dom.getBoundingClientRect(), b = body.current!.getBoundingClientRect(), seen = body.current!.parentElement!.getBoundingClientRect();
    const y = a.bottom + 52 < seen.bottom ? a.bottom + 7 : a.top - 46 > seen.top ? a.top - 44 : seen.bottom - 52, left = Math.max(0, Math.min(a.left - b.left, b.width - 404)), top = y - b.top;
    setAt(old => old?.left === left && old.top === top ? old : { left, top });
  });
  const run = (c: Command) => () => editor.run(c);
  return (
    <div className="tablebar" role="toolbar" aria-label="Table" style={at ?? { visibility: 'hidden' }} onMouseDown={e => e.preventDefault()}>
      <IconButton icon={BetweenVerticalStart} size={17} label="Add a row below" onClick={run(addRowAfter)} />
      <IconButton icon={BetweenHorizontalStart} size={17} label="Add a column to the right" onClick={run(addColumnAfter)} />
      <span className="bar" />
      {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, icon]) => <IconButton key={a} icon={icon} size={17} label={`Line up ${a}`} pressed={(table.align ?? 'left') === a} onClick={run(alignColumn(a === 'left' ? null : a))} />)}
      <span className="bar" />
      <button onClick={run(deleteRow)}>Delete row</button><button onClick={run(deleteColumn)}>Delete column</button>
      <IconButton icon={Trash2} size={17} label="Delete the table" onClick={run(deleteTable)} />
    </div>
  );
}

/* ---------- moving blocks ---------- */
interface Band { x: number; y: number; top: number; cx: number; cy: number; on: boolean; frame: number }
export function Handle({ editor, body, scroller, now, list, onKeep, onLarge }: { /** Moves a sketch to a notebook. */ onKeep: (sketch: string) => void; /** Opens handwriting on the whole screen. */ onLarge: (sketch: string) => void; editor: PageEditor; body: Body; scroller: Body; now: EditorNow; list: Choice[] }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null), [drop, setDrop] = useState<Drop | null>(null), [menu, setMenu] = useState<Anchor | null>(null), [turn, setTurn] = useState<Anchor | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const block = useRef<Block | null>(null), drag = useRef<{ x: number; y: number; on: boolean; frame: number } | null>(null), hovering = useRef(false), target = useRef<Drop | null>(null);
  /** What the handle acts on: the blocks chosen together when its own block is one of them, or else its block. */
  const group = useRef<Block[]>([]), band = useRef<Band | null>(null), swallow = useRef(0);
  const busy = !!(menu || turn);
  const place = (b: Block | null) => {
    block.current = b;
    const line = b && lineOf(editor.view, b), outer = body.current?.getBoundingClientRect(), next = line && outer ? { left: line.left - outer.left, top: line.top - outer.top + line.height / 2 } : null;
    setAt(old => old && next && Math.abs(old.left - next.left) < 0.5 && Math.abs(old.top - next.top) < 0.5 ? old : next);
  };
  const first = () => { const sel = editor.view.state.selection; return sel instanceof BlockSelection ? sel.blocks[0] : blockAt(editor.view.state.doc, sel.from); };
  const groupOf = (b: Block) => { const all = chosenBlocks(editor.view.state); return all?.some(x => b.pos >= x.pos && b.pos < x.pos + x.node.nodeSize) ? all : [b]; };
  // With a mouse it follows the pointer. With a finger it stands beside the line with the cursor, or the first of the chosen blocks.
  useEffect(() => { if (!hovering.current && !drag.current?.on && !busy) place(editor.view.hasFocus() || editor.view.state.selection instanceof BlockSelection ? first() : null); }, [now, busy]);
  useEffect(() => {
    const area = scroller.current!;
    let frame = 0;
    // Dragging the mouse down the space beside the text chooses the blocks it passes, as whole blocks.
    const step = () => {
      const g = band.current;
      if (!g?.on || editor.view.isDestroyed) return;
      const r = area.getBoundingClientRect(), speed = g.cy < r.top + 40 ? g.cy - r.top - 40 : g.cy > r.bottom - 40 ? g.cy - r.bottom + 40 : 0;
      if (speed) area.scrollTop += speed / 4;
      const y0 = g.y - (area.scrollTop - g.top), top = Math.min(y0, g.cy), bottom = Math.max(y0, g.cy), chosen = blocksAcross(editor.view, top, bottom), { state } = editor.view;
      if (chosen && !state.selection.eq(chosen)) editor.view.dispatch(state.tr.setSelection(chosen));
      setBox({ left: Math.min(g.x, g.cx), top, width: Math.abs(g.cx - g.x), height: bottom - top });
      g.frame = requestAnimationFrame(step);
    };
    const down = (e: PointerEvent) => {
      const t = e.target;
      if (e.pointerType !== 'mouse' || e.button !== 0 || busy || drag.current || !(t instanceof Element) || !(t === area || t === body.current || t.classList.contains('ink-layer'))) return;
      e.preventDefault();   // no text selection from here, and the cursor stays
      area.setPointerCapture(e.pointerId);
      band.current = { x: e.clientX, y: e.clientY, top: area.scrollTop, cx: e.clientX, cy: e.clientY, on: false, frame: 0 };
    };
    const move = (e: PointerEvent) => {
      const g = band.current;
      if (g) {
        g.cx = e.clientX; g.cy = e.clientY;
        if (!g.on && Math.hypot(g.cx - g.x, g.cy - g.y) > 5) { g.on = true; document.body.classList.add('banding'); setAt(null); g.frame = requestAnimationFrame(step); }
        return;
      }
      if (e.pointerType !== 'mouse' || drag.current || busy) return;
      hovering.current = true;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (editor.view.isDestroyed || (e.target instanceof Element && e.target.closest('.handle'))) return; const b = blockNear(editor.view, e.clientY); if (b) place(b); });
    };
    const up = () => {
      const g = band.current;
      if (!g) return;
      band.current = null; cancelAnimationFrame(g.frame); setBox(null); document.body.classList.remove('banding');
      // The click that follows is not one on the page
      if (g.on) { swallow.current = performance.now(); if (editor.view.state.selection instanceof BlockSelection) editor.view.focus(); }
    };
    const click = (e: MouseEvent) => { if (performance.now() - swallow.current < 400) { e.stopPropagation(); e.preventDefault(); } swallow.current = 0; };
    const leave = () => { hovering.current = false; };
    area.addEventListener('pointerdown', down); area.addEventListener('pointermove', move); area.addEventListener('pointerleave', leave);
    area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up); area.addEventListener('click', click, true);
    return () => {
      cancelAnimationFrame(frame); up();
      area.removeEventListener('pointerdown', down); area.removeEventListener('pointermove', move); area.removeEventListener('pointerleave', leave);
      area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); area.removeEventListener('click', click, true);
    };
  }, [busy, editor]);

  const act = (make: (list: Block[]) => Transaction | null) => () => { const all = group.current, tr = all.length ? make(all) : null; if (tr) editor.view.dispatch(tr.scrollIntoView()); if (!coarse()) editor.focus(); };
  const stop = () => { if (drag.current) cancelAnimationFrame(drag.current.frame); drag.current = target.current = null; setDrop(null); document.body.classList.remove('dragging'); };
  const step = () => {   // scrolls when the block is held near the top or bottom
    const d = drag.current, area = scroller.current;
    if (!d?.on || !area || !group.current.length) return;
    const r = area.getBoundingClientRect(), speed = d.y < r.top + 60 ? d.y - r.top - 60 : d.y > r.bottom - 60 ? d.y - r.bottom + 60 : 0;
    if (speed) area.scrollTop += speed / 4;
    target.current = dropAt(editor.view, group.current, d.y, d.x); setDrop(target.current);
    d.frame = requestAnimationFrame(step);
  };
  /** A click with Shift chooses the blocks from the cursor, or from those chosen, to this one. */
  const extend = (b: Block) => {
    const { state } = editor.view, sel = state.selection, range = blocksBetween(state.doc, Math.min(sel.from, b.pos), Math.max(sel.to, b.pos + b.node.nodeSize));
    if (range) editor.view.dispatch(state.tr.setSelection(range));
    editor.focus();
  };
  const outer = body.current?.getBoundingClientRect(), several = group.current.length > 1, node = several ? undefined : block.current?.node;
  const sending = useSendItems(node?.type === schema.nodes.ink ? () => (node.attrs.strokes as StrokeRec[]) : undefined);
  const turns = (b: Block) => b.node.isTextblock || b.node.type === schema.nodes.list_item || b.node.type === schema.nodes.toggle;
  return <>
    {at && <button className="handle" aria-label="Move or change this block" title="Drag to move, tap for more" style={at}
      onMouseDown={e => e.preventDefault()}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, on: false, frame: 0 }; }}
      onPointerMove={e => {
        const d = drag.current;
        if (!d) return;
        if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 && block.current) {
          d.on = true; document.body.classList.add('dragging');
          group.current = groupOf(block.current); editor.view.dispatch(select(editor.view.state, group.current)); d.frame = requestAnimationFrame(step);
        }
        if (d.on) { d.x = e.clientX; d.y = e.clientY; }
      }}
      onPointerUp={e => {
        const moved = drag.current?.on, to = target.current, all = group.current, anchor = anchorOf(e.currentTarget), b = block.current;
        stop();
        if (!moved) {
          if (e.shiftKey && b) { extend(b); return; }
          if (b) group.current = groupOf(b);
          setMenu(menu ? null : anchor); return;
        }
        const tr = to && all.length ? moveBlock(editor.view.state, all, to.pos) : null;
        if (tr) { editor.view.dispatch(tr); place(first()); }
      }}
      onPointerCancel={stop}><GripVertical size={16} strokeWidth={1.75} /></button>}
    {drop && outer && <i className="drop-line" style={{ left: drop.left - outer.left, top: drop.y - outer.top, width: drop.width }} />}
    {box && <i className="band" style={box} />}
    {menu && <Menu anchor={menu} onClose={() => setMenu(null)} items={[
      ...(group.current.length && group.current.every(turns) ? [{ label: 'Turn into…', icon: Repeat2, run: () => setTurn(menu) }] : []),
      ...(node?.type === schema.nodes.ink ? [{ label: 'Open large', icon: Maximize2, run: () => onLarge(node.attrs.id as string) }, { label: 'Move to a notebook', icon: NotebookPen, run: () => onKeep(node.attrs.id as string) }, ...sending] : []),
      { label: 'Add a line below', icon: CornerDownLeft, run: () => { act(all => lineBelow(editor.view.state, all))(); editor.focus(); } },
      { label: 'Duplicate', icon: Copy, run: act(all => copyBlock(editor.view.state, all)) },
      { label: 'Move up', icon: ArrowUp, run: act(all => shiftBlock(editor.view.state, all, true)) },
      { label: 'Move down', icon: ArrowDown, run: act(all => shiftBlock(editor.view.state, all, false)) }, null,
      { label: several ? `Delete ${group.current.length} blocks` : 'Delete', icon: Trash2, danger: true, run: act(all => deleteBlock(editor.view.state, all)) },
    ]} />}
    {turn && <ButtonMenu anchor={turn} list={list} onClose={() => setTurn(null)} onPick={c => {
      setTurn(null);
      const all = group.current, text = all.length > 1 ? textOf(editor.view.state, all) : null;
      if (text) editor.view.dispatch(text); else if (block.current) editor.placeIn(block.current.pos);
      c.run(editor);
    }} />}
  </>;
}
