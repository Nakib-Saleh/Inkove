// Finds words in the slides and the typed text of the open notebook.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { needFiles, onMoved } from '../data/coming';
import type { Notebook } from '../data/notebook';
import { HERE } from '../data/room';
import type { Hit, Surface } from '../ink/surface';
import type { PageRec } from '../data/types';
import { MissingPdf } from '../pdf/pdf';
import { boxesOf, plain, search, textOf } from '../pdf/text';
import { IconButton } from './bits';

/** Where the words are in the typed text of a page. */
async function inText(doc: Notebook, page: PageRec, words: string): Promise<Hit[]> {
  const inks = doc.typed(page.id), find = words.toLowerCase();
  if (!inks.some(i => plain(i.rec.typed!.text).flat.includes(find))) return [];
  const all = await (await import('../text/box-paint')).drawingsOf(page, inks);
  return all.flatMap((d, i) => { const { x0, y0 } = inks[i].box, x = x0 + 0.5, y = y0 + 0.5; return search(d.words, words).map(([a, b]) => ({ page: page.id, boxes: boxesOf(d.words, a, b).map(r => ({ x0: r.x0 + x, y0: r.y0 + y, x1: r.x1 + x, y1: r.y1 + y })) })).filter(h => h.boxes.length); });
}

export function FindBar({ start: given = '', doc, s, page, onClose }: { start?: string; doc: Notebook; s: () => Surface | null; page: number; onClose: () => void }) {
  const [text, setText] = useState(given), [hits, setHits] = useState<Hit[]>([]), [at, setAt] = useState(0), [busy, setBusy] = useState(false), [silent, setSilent] = useState(false), [away, setAway] = useState(false), [again, setAgain] = useState(0);
  const from = useRef(page), input = useRef<HTMLInputElement>(null);
  from.current = page;
  useEffect(() => () => s()?.showHits([], 0), []);
  // Words in a PDF that is not here yet are found once it is.
  useEffect(() => away ? onMoved(ids => { if (doc.pages.some(p => p.slide && ids.includes(p.slide.file))) setAgain(n => n + 1); }) : undefined, [away, doc]);

  useEffect(() => {
    let gone = false;
    const words = text.trim();
    setHits([]); setAt(0); setBusy(!!words); setAway(false);
    if (!words) { s()?.showHits([], 0); return; }
    const timer = setTimeout(() => void (async () => {
      const found: Hit[] = [], start = from.current;
      let current = -1, any = false, shown = 0;
      const missing = new Set<string>();
      const show = (go: boolean) => { shown = performance.now(); setHits([...found]); setAt(Math.max(0, current)); s()?.showHits(found, Math.max(0, current), go); };
      for (const [i, p] of doc.pages.entries()) {
        const t = p.slide && !missing.has(p.slide.file) ? await textOf(p.slide).catch((error: unknown) => { if (error instanceof MissingPdf) missing.add(p.slide!.file); return null; }) : null, typed = await inText(doc, p, words).catch((error: unknown) => { console.error(error); return []; });
        if (gone) return;
        if (!t && !typed.length) continue;
        if (t?.runs.length) any = true;
        for (const [a, b] of t ? search(t, words) : []) { const boxes = boxesOf(t!, a, b); if (boxes.length) found.push({ page: p.id, boxes }); }
        found.push(...typed);
        // Go to the first place on this slide or after it, as soon as it is known.
        if (current < 0 && i >= start && found.length && found[found.length - 1].page === p.id) { current = found.findIndex(h => h.page === p.id); show(true); }
        else if (performance.now() - shown > 250) show(false);
      }
      show(current < 0 && found.length > 0);
      setBusy(false); setSilent(!any); setAway(missing.size > 0);
      needFiles([...missing]);
    })(), 180);
    return () => { gone = true; clearTimeout(timer); };
  }, [text, doc, again]);

  const step = (by: number) => { if (!hits.length) return; const next = (at + by + hits.length) % hits.length; setAt(next); s()?.showHits(hits, next); };
  const word = text.trim(), name = doc.hasTyped ? 'Find in this notebook' : 'Find in the slides';
  return (
    <div className="findbar" role="search">
      <input ref={input} autoFocus type="search" placeholder={name} aria-label={name} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { step(e.shiftKey ? -1 : 1); e.preventDefault(); } else if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }} />
      <span role="status">{hits.length ? `${at + 1} of ${hits.length}` : !word ? '' : busy ? 'Looking…' : away ? `The PDF is not on ${HERE} yet` : silent && !doc.hasTyped ? 'No text in this PDF' : 'Not found'}</span>
      <IconButton icon={ChevronUp} label="Previous" disabled={!hits.length} onClick={() => step(-1)} />
      <IconButton icon={ChevronDown} label="Next" disabled={!hits.length} onClick={() => step(1)} />
      <IconButton icon={X} label="Close find" onClick={onClose} />
    </div>
  );
}
