// The bars around typed text on a notebook page. Loaded once a notebook has text, or you start typing.
import 'prosemirror-gapcursor/style/gapcursor.css';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Copy, CopyPlus, Grip, Link2, Plus, Trash2 } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import type { Item } from '../data/types';
import type { Surface, TapAt } from '../ink/surface';
import { Boxes, type TypingNow } from '../text/boxes';
import type { Editing, EditorNow } from '../text/editor';
import { BlockMenu, ButtonMenu, choices, matching } from './BlockMenu';
import { anchorOf, IconButton, notify, type Anchor } from './bits';
import { FormatBar, FormulaBox, TableBar } from './PageBars';
import { LinkPicker } from './LinkPicker';
import { openTarget } from './follow';
import { nextTo } from './SelectionBar';

const LIST = choices(() => {}, () => {}).flatMap(c => c.label === 'Page' ? [{ label: 'Link to a page', hint: '[[', words: 'mention notebook database reference @', icon: Link2, run: (e: Editing) => e.askLink() }] : c.label === 'Picture' ? [] : [c]);

/** Text takes undo and redo first, for as long as something is left to undo in it. */
export interface TextUndo { undo: () => boolean; redo: () => boolean }

export default function Typing({ surface, doc, item, first, text, onUndo, onState }: {
  surface: Surface; doc: Notebook; item: Item; first: { at: TapAt; typed: () => string } | null; text: RefObject<TextUndo | null>; onUndo: () => void; onState: (now: Pick<EditorNow, 'canUndo' | 'canRedo'> | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null), layer = useRef<Boxes | null>(null), [on, setOn] = useState<TypingNow | null>(null), [plus, setPlus] = useState<Anchor | null>(null);
  // While an address is typed the text loses the focus, so what was selected is kept here.
  const [address, setAddress] = useState<string | null>(null), chosen = useRef<EditorNow['chosen']>(null);
  if (on?.now.chosen) chosen.current = on.now.chosen;

  useEffect(() => {
    const told = (now: TypingNow | null) => {
      if (!now) { setPlus(null); setAddress(null); }
      onState(now && { canUndo: now.now.canUndo, canRedo: now.now.canRedo });
      // Writing a formula opens the keyboard, and iPadOS only allows that while the tap is still being handled.
      if (now?.now.math) flushSync(() => setOn(now)); else setOn(now);
    };
    const boxes = layer.current = new Boxes(surface, root.current!.parentElement!, doc, { tell: told, note: t => notify(t), undo: onUndo, openLink: (to, newTab) => openTarget(to, item.id, surface.position(), newTab) });
    text.current = boxes;
    if (import.meta.env.MODE !== 'production') Object.assign(window, { boxes });
    if (first) { const typed = first.typed(); boxes.tap(first.at); boxes.catchUp(typed); }
    return () => { boxes.destroy(); layer.current = null; text.current = null; };
  }, [surface, doc]);
  const typing = !!on, writing = !!on?.now.math;
  // The on-screen keyboard covers part of the page. The page moves up just enough to see the cursor.
  useEffect(() => {
    const seen = visualViewport;
    if (!typing || !seen) return;
    const fit = () => {
      const covered = seen.scale > 1.01 ? 0 : Math.round(innerHeight - seen.height), keys = covered > 80 ? covered : 0;
      if (keys) scrollTo(0, 0);
      surface.cover(keys); layer.current?.look();
    };
    fit();
    seen.addEventListener('resize', fit);
    return () => { seen.removeEventListener('resize', fit); surface.cover(0); };
  }, [typing, writing, surface]);

  const now = on?.now, editor = on?.editor, bare = on && !now?.chosen && address === null && !now?.math && !now?.slash && !now?.link;
  return (
    <div className="typing-ui" ref={root}>
      {bare && <div className="selbar" role="toolbar" aria-label="Text box" style={nextTo({ ...on.rect, h: on.rect.h + (!now?.table ? 0 : root.current!.clientWidth < 404 ? 84 : 44) }, root.current, 108)} onMouseDown={e => e.preventDefault()}>
        <button className="icon grip" aria-label="Move" title="Drag to move" onPointerDown={e => layer.current?.move(e.nativeEvent)}><Grip size={18} strokeWidth={1.75} /></button>
        <IconButton icon={Plus} label="Add to the page" pressed={!!plus} onClick={e => setPlus(plus ? null : anchorOf(e.currentTarget))} />
        <IconButton icon={CopyPlus} label="Duplicate" onClick={() => layer.current?.duplicate()} />
        <IconButton icon={Copy} label="Copy" onClick={() => layer.current?.copy()} />
        <IconButton icon={Trash2} label="Delete" onClick={() => layer.current?.remove()} />
      </div>}
      {editor && now?.table && !now.chosen && <TableBar table={now.table} body={root} editor={editor} />}
      {editor && now?.math && <FormulaBox key={`${now.math.block}`} math={now.math} body={root} editor={editor} moved={on.moves} />}
      {editor && !now?.math && (now?.chosen || address !== null) && chosen.current && <FormatBar chosen={chosen.current} link={address} onLink={setAddress} editor={editor} />}
      {editor && now?.slash && <BlockMenu rich grouped={!now.slash.text.trim()} rect={now.slash.rect} list={matching(LIST, now.slash.text)} keys={f => { editor.slashKey = f; }} onPick={c => editor.pickSlash(() => c.run(editor))} onClose={() => editor.closeSlash()} />}
      {editor && now?.link && <LinkPicker link={now.link} item={item} editor={editor} />}
      {editor && plus && <ButtonMenu rich anchor={plus} list={LIST} onClose={() => setPlus(null)} onPick={c => { setPlus(null); c.run(editor); }} />}
    </div>
  );
}
