import { useEffect, useRef, useState } from 'react';
import { pagesOf, strokesOf } from '../data/db';
import { startOf } from '../data/docs';
import type { Notebook } from '../data/notebook';
import type { Item, PageRec } from '../data/types';
import { drawThumb, PAPER } from '../ink/draw';
import { Ink } from '../ink/ink';
import { thumbOf } from '../pdf/pdf';

/** Calls `draw` when the element first comes near the screen. */
function whenSeen(el: Element, draw: () => void) {
  const seen = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { seen.disconnect(); draw(); } }, { rootMargin: '300px' });
  seen.observe(el);
  return () => seen.disconnect();
}

/** The first page of a notebook. `changed` is when the notebook was last edited. */
export function Cover({ notebook, changed }: { notebook: string; changed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const stop = whenSeen(ref.current!, () => void (async () => {
      const [page] = await pagesOf(notebook);
      if (!page) return;
      const inks = (await strokesOf(page.id)).map(r => new Ink(r)), picture = page.slide ? await thumbOf(page.slide, () => !gone) : null, c = ref.current;
      if (!gone && c) {
        const wide = page.w / page.h > 0.8;   // wider than the cover: shown whole, on the colour that is behind pages everywhere else
        c.classList.toggle('wide', wide); c.style.background = wide ? '' : PAPER[page.paper.color].page;
        drawThumb(c, page, inks, 190, picture);
      }
      picture?.close();
    })());
    return () => { gone = true; stop(); };
  }, [notebook, changed]);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** The start of a typed page, small. */
export function PageCover({ item }: { item: Item }) {
  const [text, setText] = useState('');
  useEffect(() => { let gone = false; void startOf(item.id).then(t => { if (!gone) setText(t); }); return () => { gone = true; }; }, [item.id, item.updated]);
  return <div className="text-cover" aria-hidden="true"><strong>{item.title || 'Untitled'}</strong>{text}</div>;
}

/** A page of the open notebook. Redraws a moment after its ink changes. */
export function PageThumb({ doc, page }: { doc: Notebook; page: PageRec }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false, seen = false, timer = 0;
    const draw = async () => {
      seen = true;
      // Read from storage unless the page is open, so long notebooks do not fill the memory.
      const picture = page.slide ? await thumbOf(page.slide, () => !gone) : null;
      const inks = doc.ink(page.id) ?? (await strokesOf(page.id)).map(r => new Ink(r));
      if (!gone && ref.current) drawThumb(ref.current, page, inks, 140, picture);
      picture?.close();
    };
    const stop = whenSeen(ref.current!, () => void draw());
    const changed = (c: { page: string }) => { if (c.page === page.id && seen) { clearTimeout(timer); timer = window.setTimeout(() => void draw(), 300); } };
    doc.onInk.add(changed);
    return () => { gone = true; clearTimeout(timer); stop(); doc.onInk.delete(changed); };
  }, [doc, page]);
  return <canvas ref={ref} aria-hidden="true" style={{ background: PAPER[page.paper.color].page, aspectRatio: `${page.w} / ${page.h}` }} />;
}
