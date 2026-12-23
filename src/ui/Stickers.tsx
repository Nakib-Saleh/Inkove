// The sticker shelf. A tap drops a sticker on the page, ready to be moved. Loaded when it is opened first.
import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { allStickers, dropSticker, putSticker } from '../data/stickers';
import { newId, type StickerRec } from '../data/types';
import { drawInk, layered } from '../ink/draw';
import { Ink } from '../ink/ink';
import { onPictures, ready } from '../ink/pictures';
import { allCovered } from '../ink/tape';
import { onRemote } from '../sync/events';
import { IconButton, notify } from './bits';

export default function Stickers({ onPick, onClose }: { onPick: (inks: Ink[]) => void; onClose: () => void }) {
  const [list, setList] = useState<StickerRec[] | null>(null);
  useEffect(() => {
    let gone = false;
    const read = () => void allStickers().then(l => { if (!gone) setList(l); }, (e: unknown) => { console.error(e); if (!gone) setList([]); });
    read();
    const stop = onRemote(a => { if (a.stickers.length || a.stickersGone.length) read(); });
    return () => { gone = true; stop(); };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [onClose]);
  const remove = async (s: StickerRec) => {
    if (!await dropSticker(s.id)) return;
    setList(l => l?.filter(x => x.id !== s.id) ?? l);
    notify('Sticker deleted', { label: 'Undo', run: () => void putSticker(s).then(() => setList(l => l && [...l, s].sort((a, b) => b.order - a.order))) });
  };
  return (
    <aside className="overview shelf" aria-label="Stickers">
      <header><h2>Stickers</h2><IconButton icon={X} label="Close stickers" onClick={onClose} /></header>
      {list?.length === 0 ? <p className="quiet none">Nothing here yet. Select a drawing with the lasso, then tap “Save as sticker”. You can use it again in any notebook or page.</p>
        : <ol>{list?.map((s, i) => (
          <li key={s.id}>
            <button className="sheet-button" aria-label={`Add sticker ${i + 1} to the page`} onClick={() => onPick(s.strokes.map(r => new Ink({ ...r, id: newId() })))}><Preview sticker={s} /></button>
            <div><span /><IconButton icon={Trash2} size={17} label={`Delete sticker ${i + 1}`} onClick={() => void remove(s)} /></div>
          </li>
        ))}</ol>}
    </aside>
  );
}

function Preview({ sticker: { w, h, strokes } }: { sticker: StickerRec }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, W = 136, H = 100, dpr = Math.min(2, devicePixelRatio || 1);
    const draw = () => {
      const k = Math.min(1.4, (W - 16) / w, (H - 16) / h), res = k * dpr, ctx = c.getContext('2d')!;
      c.width = W * dpr; c.height = H * dpr;
      ctx.setTransform(res, 0, 0, res, (c.width - w * res) / 2, (c.height - h * res) / 2);
      allCovered(() => { for (const ink of layered(strokes.map(s => new Ink(s)))) drawInk({ ctx, res, x: 0, y: 0 }, ink, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'white'); });
    };
    let gone = false;
    void ready(strokes).then(() => { if (!gone) draw(); });
    const stop = onPictures(() => { if (!gone && strokes.some(s => s.src)) draw(); }), theme = new MutationObserver(draw);   // a picture that came later from the other device
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => { gone = true; stop(); theme.disconnect(); c.width = c.height = 0; };
  }, [w, h, strokes]);
  return <canvas ref={ref} aria-hidden="true" />;
}
