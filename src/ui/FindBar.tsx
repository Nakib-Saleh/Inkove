// Finds words in the slides of the open notebook.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import type { Hit, Surface } from '../ink/surface';
import { boxesOf, search, textOf } from '../pdf/text';
import { IconButton } from './bits';

export function FindBar({ doc, s, page, onClose }: { doc: Notebook; s: () => Surface | null; page: number; onClose: () => void }) {
  const [text, setText] = useState(''), [hits, setHits] = useState<Hit[]>([]), [at, setAt] = useState(0), [busy, setBusy] = useState(false), [silent, setSilent] = useState(false);
  const from = useRef(page), input = useRef<HTMLInputElement>(null);
  from.current = page;
  useEffect(() => () => s()?.showHits([], 0), []);

  useEffect(() => {
    let gone = false;
    const words = text.trim();
    setHits([]); setAt(0); setBusy(!!words);
    if (!words) { s()?.showHits([], 0); return; }
    const timer = setTimeout(() => void (async () => {
      const found: Hit[] = [], start = from.current;
      let current = -1, any = false, shown = 0;
      const show = (go: boolean) => { shown = performance.now(); setHits([...found]); setAt(Math.max(0, current)); s()?.showHits(found, Math.max(0, current), go); };
      for (const [i, p] of doc.pages.entries()) {
        if (!p.slide) continue;
        const t = await textOf(p.slide).catch(() => null);
        if (gone) return;
        if (t?.runs.length) any = true;
        for (const [a, b] of t ? search(t, words) : []) { const boxes = boxesOf(t!, a, b); if (boxes.length) found.push({ page: p.id, boxes }); }
        // Go to the first place on this slide or after it, as soon as it is known.
        if (current < 0 && i >= start && found.length && found[found.length - 1].page === p.id) { current = found.findIndex(h => h.page === p.id); show(true); }
        else if (performance.now() - shown > 250) show(false);
      }
      show(current < 0 && found.length > 0);
      setBusy(false); setSilent(!any);
    })(), 180);
    return () => { gone = true; clearTimeout(timer); };
  }, [text, doc]);

  const step = (by: number) => { if (!hits.length) return; const next = (at + by + hits.length) % hits.length; setAt(next); s()?.showHits(hits, next); };
  const word = text.trim();
  return (
    <div className="findbar" role="search">
      <input ref={input} autoFocus type="search" placeholder="Find in the slides" aria-label="Find in the slides" value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { step(e.shiftKey ? -1 : 1); e.preventDefault(); } else if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }} />
      <span role="status">{hits.length ? `${at + 1} of ${hits.length}` : !word ? '' : busy ? 'Looking…' : silent ? 'No text in this PDF' : 'Not found'}</span>
      <IconButton icon={ChevronUp} label="Previous" disabled={!hits.length} onClick={() => step(-1)} />
      <IconButton icon={ChevronDown} label="Next" disabled={!hits.length} onClick={() => step(1)} />
      <IconButton icon={X} label="Close find" onClick={onClose} />
    </div>
  );
}
