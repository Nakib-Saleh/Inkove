// A notebook beside a typed page. On a wide screen they share it, with a line between them that can be moved. Narrower, the
// notebook slides over part of the page, and away again with a swipe to the right, a tap on the page or its button.
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { keep } from '../data/keep';
import { closeBeside } from '../route';
import { IconButton } from './bits';
import { NotebookView } from './NotebookView';

const LEAST = 340, wide = () => !matchMedia('(max-width: 999px)').matches;

export function Beside({ page, book }: { page: string; book: string }) {
  const [split, setSplit] = useState(() => Number(localStorage.getItem('split')) || 0.5), [line, setLine] = useState<number | null>(null), [side, setSide] = useState(wide);
  const box = useRef<HTMLDivElement>(null), tapped = useRef(0);
  const close = () => closeBeside(page);
  useEffect(() => {
    const q = matchMedia('(max-width: 999px)'), turned = () => setSide(!q.matches);
    q.addEventListener('change', turned);
    return () => q.removeEventListener('change', turned);
  }, []);
  // The bars fold up by the width of their own side, as they do by the width of the screen.
  useEffect(() => {
    const watch = new ResizeObserver(all => { for (const { target, contentRect: { width } } of all) { target.classList.toggle('snug', width < 1000); target.classList.toggle('close', width < 860); target.classList.toggle('tight', width < 700); target.classList.toggle('thin', width < 480); } });
    for (const pane of box.current!.parentElement!.querySelectorAll(':scope > .pane')) watch.observe(pane);
    return () => watch.disconnect();
  }, []);
  // Only the line moves while it is dragged. The two sides change their width once, when it is let go.
  useEffect(() => { const main = box.current?.parentElement; main?.style.setProperty('--split', `${split * 100}%`); return () => { main?.style.removeProperty('--split'); }; }, [split]);
  const place = (to: number) => { setSplit(to); keep('split', String(to)); };
  const fraction = (x: number) => {
    const r = box.current!.parentElement!.getBoundingClientRect(), least = Math.min(0.45, LEAST / r.width);
    return Math.max(least, Math.min(1 - least, (x - r.left) / r.width));
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget, id = e.pointerId;
    e.preventDefault();   // a double click would choose a word nearby
    el.setPointerCapture(id);
    if (e.timeStamp - tapped.current < 320) { tapped.current = 0; place(0.5); return; }   // a double tap: the middle
    tapped.current = e.timeStamp;
    let to: number | null = null;
    const width = el.parentElement!.getBoundingClientRect().width;
    const move = (m: PointerEvent) => { if (m.pointerId === id) { to = fraction(m.clientX); setLine((to - split) * width); } };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      setLine(null);
      if (to !== null && Math.abs(to - split) > 0.005) { tapped.current = 0; place(to); }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  /** A swipe to the right on the bar of the notebook that lies over the page. */
  const swipe = (e: React.PointerEvent) => {
    if (side || !(e.target instanceof Element) || !e.target.closest('.topbar') || e.target.closest('button')) return;
    const x = e.clientX, y = e.clientY, id = e.pointerId, el = e.currentTarget as HTMLElement;
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      if (m.type === 'pointerup' && m.clientX - x > 80 && Math.abs(m.clientY - y) < 60) close();
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  return <>
    {side ? <div className="divider" ref={box} role="separator" aria-orientation="vertical" aria-label="Move to change how wide the two sides are. Double tap for the middle." onPointerDown={drag}>
      {line !== null && <i style={{ transform: `translateX(${line}px)` }} />}
    </div> : <div className="pane-shade" ref={box} onClick={close} />}
    <div className="pane book-pane" onPointerDown={swipe}>
      <NotebookView key={book} id={book} beside lead={<span className="lead"><IconButton icon={X} label="Close the notebook" onClick={close} /></span>} />
    </div>
  </>;
}
