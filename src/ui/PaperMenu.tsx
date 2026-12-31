// The Paper menu: lines, colour, size, your own paper, and how pages turn. Loaded when it is first opened.
import { useLayoutEffect, useRef, useState } from 'react';
import { FileUp, Plus, RectangleHorizontal, RectangleVertical } from 'lucide-react';
import { spaceOf, type Notebook, type Size, type Space } from '../data/notebook';
import { sheetOf, type PageRec, type Paper, type PaperColor, type Pattern } from '../data/types';
import { drawPaper, gapOf, targetOf } from '../ink/draw';
import { onPictures } from '../ink/pictures';
import { isWide, mm, nameOf, sizeOf, turned, units, type SizeName } from '../ink/sizes';
import { notify, Popover, type Anchor } from './bits';

const PATTERNS: [Pattern, string][] = [['blank', 'Blank'], ['lined', 'Lined'], ['grid', 'Grid'], ['dotted', 'Dotted'], ['cornell', 'Cornell'], ['music', 'Music']];
const BOARDS: [Pattern, string][] = [['dotted', 'Dotted'], ['grid', 'Grid'], ['blank', 'Blank']];
const COLORS: [PaperColor, string][] = [['white', 'White'], ['cream', 'Cream'], ['dark', 'Dark']];
const GAPS: [Paper['gap'], string][] = [['narrow', 'Narrow'], [undefined, 'Medium'], ['wide', 'Wide']];
const SPACES: [Space, string][] = [['none', 'None'], ['right', 'Beside'], ['below', 'Below']];
const SIZES: SizeName[] = ['A4', 'A5', 'B5', 'Letter', 'Screen', 'Custom'];

/** A small piece of the paper, drawn like the real one. */
function Sample({ paper }: { paper: Paper }) {
  const ref = useRef<HTMLCanvasElement>(null), { pattern, color, gap, file } = paper;
  useLayoutEffect(() => {
    const draw = () => {
      const c = ref.current!, dpr = Math.min(3, devicePixelRatio || 1), w = file || pattern === 'cornell' ? 300 : pattern === 'music' ? 330 : 170, h = w * 44 / 58, res = 58 * dpr / w;
      c.width = Math.round(58 * dpr); c.height = Math.round(44 * dpr);
      const t = targetOf(c, res);
      t.ctx.setTransform(res, 0, 0, res, 0, 0);
      drawPaper(t, { pattern, color, gap, file }, { x0: 0, y0: 0, x1: w, y1: h }, w, h);
    };
    draw();
    return file ? onPictures(draw) : undefined;
  }, [pattern, color, gap, file]);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** Opens the picker for a PDF or a picture. */
function pickPaper(then: (file: File) => void) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,application/pdf,image/*', hidden: true });
  input.onchange = () => { const file = input.files?.[0]; input.remove(); if (file) then(file); };
  input.oncancel = () => input.remove();
  document.body.append(input); input.click();
}

export default function PaperMenu({ anchor, doc, page, bar, across, endless, onAcross, onClose }: { anchor: Anchor; /** For a whiteboard: only what fits paper without edges. */ endless: boolean; doc: Notebook; page: string; bar: number; across: boolean; onAcross: (on: boolean) => void; onClose: () => void }) {
  const rec = doc.page(page) ?? doc.pages[0], now = rec.paper, space = rec.slide ? spaceOf(rec) : null;
  const size: Size = { w: rec.w, h: sheetOf(rec) }, wide = isWide(size), named = nameOf(size, bar);
  const [every, setEvery] = useState(!!space), [tab, setTab] = useState<'style' | 'size'>('style'), [custom, setCustom] = useState(false);
  const ids = (all = every) => all ? doc.pages.map(p => p.id) : [rec.id];
  const undo = { label: 'Undo', run: () => { doc.undo(); } };
  const hiding = (of: string[]) => void doc.hidesInk(of).then(hidden => { if (hidden) notify(space ? 'What you wrote in that space is hidden, not deleted.' : 'What you wrote outside the page is hidden, not deleted.', undo); });
  const setSpace = (to: Space, all = every) => {   // one wide slide would make all the others look small
    const of = all ? doc.pages.filter(p => p.slide).map(p => p.id) : [rec.id];
    doc.setSpace(of, to);
    hiding(of);
  };
  const set = (changes: Partial<Paper>, all = every) => doc.setPaper(ids(all), { ...now, ...changes });
  const setSize = (to: Size, all = every) => { const of = ids(all); return doc.setSize(of, to).then(() => hiding(of)); };
  const own = (file: string, to: Size, all = every) => { const of = ids(all); return doc.setOwnPaper(of, file, to).then(() => hiding(of)); };
  const pick = () => pickPaper(file => {
    onClose();
    void import('./OwnPaper').then(m => m.makeOwnPaper(file)).then(p => { if (p) own(p.file, p.size); }, (e: unknown) => { console.error(e); notify('The paper could not be made.', undefined, 'problem'); });
  });
  // Your own papers that this notebook already uses
  const mine = new Map(doc.pages.flatMap((p): [string, Size][] => p.paper.file ? [[p.paper.file, { w: p.w, h: sheetOf(p) }]] : []));
  const looks = (p: PageRec) => JSON.stringify([p.paper, p.w, p.h, p.sheet, p.grows]);
  const all = async (on: boolean) => {
    setEvery(on);
    if (!on) return;
    const before = new Map(doc.pages.map(p => [p.id, looks(p)]));
    if (space) setSpace(space, true);
    else if (tab === 'size') await setSize(size, true);
    else if (now.file) await own(now.file, size, true);
    else set({}, true);
    // Ticking it already changed other pages: say so, with a way back.
    if (doc.pages.some(p => p.id !== rec.id && before.has(p.id) && before.get(p.id) !== looks(p)))
      notify(space ? 'Every slide has this room for notes now.' : tab === 'size' ? 'Every page has this size now.' : 'Every page has this paper now.', undo);
  };
  return (
    <Popover anchor={anchor} onClose={onClose} className="options paper" label="Paper">
      {space ? <>
        <h3>Room for notes</h3>
        <div className="patterns">{SPACES.map(([s, label]) => <button key={s} aria-pressed={space === s} onClick={() => setSpace(s)}><i className={`space ${s}`} />{label}</button>)}</div>
      </> : !endless && <div className="choice" role="group" aria-label="What to change">
        <button aria-pressed={tab === 'style'} onClick={() => setTab('style')}>Style</button><button aria-pressed={tab === 'size'} onClick={() => setTab('size')}>Size</button>
      </div>}
      <div className="pane">
        {tab === 'style' && space !== 'none' && <>
          {space && <h3>Paper</h3>}
          <div className="patterns samples">
            {(endless ? BOARDS : PATTERNS).filter(([p]) => !space || (p !== 'cornell' && p !== 'music')).map(([p, label]) => <button key={p} aria-pressed={!now.file && now.pattern === p} onClick={() => set({ pattern: p, file: undefined })}><Sample paper={{ ...now, pattern: p, file: undefined }} />{label}</button>)}
            {!space && !endless && [...mine].slice(0, 4).map(([file, to], i) => <button key={file} aria-pressed={now.file === file} onClick={() => own(file, to)}><Sample paper={{ pattern: 'blank', color: 'white', file }} />{mine.size > 1 ? `Own ${i + 1}` : 'Own'}</button>)}
            {!space && !endless && <button onClick={pick} aria-label="Use a PDF or a picture as paper"><i className="from-file"><FileUp size={18} strokeWidth={1.75} /></i>{mine.size ? 'Another' : 'Your own'}</button>}
          </div>
          {!now.file && <div className="colours" role="group" aria-label="Paper colour">{COLORS.filter(([c]) => !space || c !== 'dark').map(([c, label]) => <button key={c} aria-pressed={now.color === c} onClick={() => set({ color: c })}><i className={`on-${c}`} />{label}</button>)}</div>}
          {gapOf(now) > 0 && <div className="choice" role="group" aria-label={now.pattern === 'grid' ? 'Size of the squares' : now.pattern === 'dotted' ? 'Space between dots' : 'Space between lines'}>{GAPS.map(([g, label]) => <button key={label} aria-pressed={now.gap === g} onClick={() => set({ gap: g })}>{label}</button>)}</div>}
        </>}
        {tab === 'size' && !space && <>
          <div className="page-sizes">{SIZES.map(name => {
            const s = name === 'Custom' ? named === 'Custom' ? size : { w: 1, h: 1 } : sizeOf(name, wide, bar), k = Math.min(0.036, 38 / Math.max(s.w, s.h));
            return <button key={name} aria-pressed={custom ? name === 'Custom' : named === name} onClick={() => { setCustom(name === 'Custom'); if (name !== 'Custom') setSize(s); }}>
              <span>{name === 'Custom' ? <i className="any" /> : <i style={{ width: Math.round(s.w * k), height: Math.round(s.h * k) }} />}</span>{name}</button>;
          })}</div>
          {(custom || named === 'Custom') && <Custom key={`${size.w}x${size.h}`} size={size} onSet={setSize} />}
          <div className="choice" role="group" aria-label="Which way up">
            <button aria-pressed={!wide} onClick={() => { if (wide) setSize(named === 'Screen' ? sizeOf('Screen', false, bar) : turned(size)); }}><RectangleVertical size={17} strokeWidth={1.75} />Portrait</button>
            <button aria-pressed={wide} onClick={() => { if (!wide) setSize(named === 'Screen' ? sizeOf('Screen', true, bar) : turned(size)); }}><RectangleHorizontal size={17} strokeWidth={1.75} />Landscape</button>
          </div>
          <label className="line"><input type="checkbox" checked={!!rec.grows} onChange={e => void doc.setGrows(ids(), e.target.checked)} />Gets longer as you write</label>
        </>}
      </div>
      {!endless && <><label className="line"><input type="checkbox" checked={every} onChange={e => void all(e.target.checked)} />Use for {space ? 'every slide' : 'the whole notebook'}</label>
      <button className="line" onClick={() => { doc.addPage(doc.pages.findIndex(p => p.id === rec.id)); onClose(); }}><Plus size={17} strokeWidth={1.75} />Add a blank page after this one</button>
      <h3 className="turning">Next page</h3>
      <div className="choice" role="group" aria-label="How to go to the next page"><button aria-pressed={!across} onClick={() => onAcross(false)}>Scroll down</button><button aria-pressed={across} onClick={() => onAcross(true)}>Swipe sideways</button></div></>}
    </Popover>
  );
}

function Custom({ size, onSet }: { size: Size; onSet: (size: Size) => void }) {
  const [w, setW] = useState(String(mm(size.w))), [h, setH] = useState(String(mm(size.h))), ok = Number(w) > 0 && Number(h) > 0;
  const field = (label: string, value: string, change: (v: string) => void) => <label>{label}<input inputMode="numeric" aria-label={`${label} in millimetres`} value={value} onFocus={e => e.target.select()} onChange={e => change(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>;
  const next = { w: units(Number(w)), h: units(Number(h)) };
  return (
    <form className="custom-size" onSubmit={e => { e.preventDefault(); if (ok) onSet(next); }}>
      {field('Width', w, setW)}<span>×</span>{field('Height', h, setH)}<span>mm</span>
      <button className="solid" disabled={!ok || (mm(next.w) === mm(size.w) && mm(next.h) === mm(size.h))}>Set</button>
    </form>
  );
}
