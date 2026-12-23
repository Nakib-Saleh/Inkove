// The pad for a quick sketch on a typed page.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { watchPinch } from '../text/large';
import { ChevronsDownUp, Maximize2, Minimize2, NotebookPen, StretchHorizontal, Trash2 } from 'lucide-react';
import type { InkLayer, PadAt } from '../text/ink-layer';
import { IconButton } from './bits';

/** The small pad that pops up over the page. */
export function Pad({ at, large = false, layer, root, onKeep, onClose }: { /** Makes it a page of the notebook of this page. */ onKeep: (sketch: string) => void; /** Opened on the whole screen. */ large?: boolean; at: PadAt; layer: InkLayer; root: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; y: number } | null>(null), [place, setPlace] = useState(at), [big, setBig] = useState(false);
  const full = () => { const a = area(); return { x: 12, y: a.top + 12, w: a.w - 24, h: a.h - a.top - 24 }; };
  useLayoutEffect(() => { setPlace(large ? full() : at); setBig(large); }, [at, large]);
  useLayoutEffect(() => { layer.paper(paper.current); return () => layer.paper(null); }, [layer]);
  const area = () => { const r = root.current!; return { w: r.clientWidth, h: r.clientHeight, top: r.querySelector('.topbar')!.clientHeight }; };
  /** Shrinks into its picture on the page. */
  const close = async () => {
    const el = box.current!, to = layer.picture()?.getBoundingClientRect(), from = el.getBoundingClientRect(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) {
      const near = to && to.width && to.bottom > 0 && to.top < innerHeight, end = near ? `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})` : 'translateY(30px)';
      await el.animate([{ transform: 'none', opacity: 1 }, { transform: end, opacity: near ? 0.3 : 0 }], { duration: 210, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'forwards' }).finished.catch(() => {});
    }
    onClose();
  };
  const size = () => { setPlace(big ? at : full()); setBig(!big); };
  // Pinching closed on it puts it away, as the button does.
  const shut = useRef(close); shut.current = close;
  useEffect(() => watchPinch(box.current!, t => t instanceof Node && box.current?.contains(t) ? box.current : null, false, () => void shut.current()), []);
  return (
    <div className="pad" ref={box} role="dialog" aria-label="Sketch" style={{ left: place.x, top: place.y, width: place.w, height: place.h }}>
      <div className="pad-bar"
        onPointerDown={e => { if (e.target instanceof Element && e.target.closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX - place.x, y: e.clientY - place.y }; }}
        onPointerMove={e => { const d = drag.current, a = area(); if (d) setPlace(p => ({ ...p, x: Math.max(-p.w + 90, Math.min(a.w - 90, e.clientX - d.x)), y: Math.max(a.top, Math.min(a.h - 50, e.clientY - d.y)) })); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <IconButton icon={Trash2} size={18} label="Delete this sketch" onClick={() => { layer.discard(); onClose(); }} />
        <IconButton icon={big ? Minimize2 : Maximize2} size={18} label={big ? 'Smaller' : 'Bigger'} onClick={size} />
        <i />
        <IconButton icon={NotebookPen} size={18} label="Move to a notebook" onClick={() => { const id = layer.sketch; onClose(); if (id) onKeep(id); }} />
        <button className="plain" onClick={() => { layer.spread(); onClose(); }}><StretchHorizontal size={17} strokeWidth={1.75} />Full size in text</button>
        <button className="solid" onClick={() => void close()}><ChevronsDownUp size={17} strokeWidth={1.75} />Put away</button>
      </div>
      <div className="pad-paper" ref={paper} />
    </div>
  );
}
