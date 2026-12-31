import { Suspense, useEffect, useRef, useState } from 'react';
import { onMoved } from '../data/coming';
import { boxesOf, filesOfPage, filesOfStrokes, pagesOf, strokesOf } from '../data/db';
import { startOf } from '../data/docs';
import { useRowsIn } from '../data/library';
import type { Notebook } from '../data/notebook';
import type { Item, PageRec, StrokeRec } from '../data/types';
import { drawInk, drawThumb, layered, PAPER, thumbHeight } from '../ink/draw';
import { loadPicture, onPictures, pictureOf, quietly, ready } from '../ink/pictures';
import { Ink } from '../ink/ink';
import { typedInk } from '../ink/typed';
import { join } from '../ink/stroke';
import { thumbOf } from '../pdf/pdf';
import { part } from './bits';

/** Calls `draw` when the element first comes near the screen. */
export function whenSeen(el: Element, draw: () => void) {
  const seen = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { seen.disconnect(); draw(); } }, { rootMargin: '300px' });
  seen.observe(el);
  return () => seen.disconnect();
}

/** Waits for the pictures on a page, and for its own paper. */
const allReady = (page: PageRec, recs: StrokeRec[]) => Promise.all([ready(recs), page.paper.file && loadPicture(page.paper.file)]);

/** What draws the typed text of a page, if there is any. */
const typedOn = async (page: PageRec, inks: Ink[]) => inks.length ? (await import('../text/box-paint')).pagePainter(page, inks) : null;

const BoardCover = part(() => import('./BoardCover'));
/** The first page of a notebook, at its own shape, or all of a whiteboard. `onPages` hears how many pages it has. */
export const Cover = ({ item, onPages }: { item: Item; onPages?: (n: number) => void }) => item.board ? <Suspense fallback={<canvas className="cover board" width={200} height={148} />}><BoardCover item={item} /></Suspense>
  : <FirstPage notebook={item.id} changed={item.updated} onPages={onPages} />;
/** `changed` is when the notebook was last edited. */
function FirstPage({ notebook, changed, onPages }: { notebook: string; changed: number; onPages?: (n: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), told = useRef(onPages);
  told.current = onPages;
  useEffect(() => {
    let gone = false, own: string[] = [];
    const draw = async () => {
      const pages = await pagesOf(notebook), [page] = pages;
      if (!gone) told.current?.(pages.length);
      if (!page) return;
      const recs = await strokesOf(page.id);
      own = [...filesOfPage(page), ...filesOfStrokes(recs)];
      const inks = recs.map(r => new Ink(r)), picture = page.slide ? await thumbOf(page.slide, () => !gone) : null;
      await allReady(page, recs);
      const typed = await typedOn(page, (await boxesOf(page.id)).map(typedInk));
      const c = ref.current;
      if (!gone && c) {
        c.style.background = PAPER[page.paper.color].page;
        drawThumb(c, page, inks, 190, picture, typed);
      }
      picture?.close();
    };
    const stop = whenSeen(ref.current!, () => void draw()), stopFiles = onMoved(ids => { if (own.some(f => ids.includes(f))) void draw(); });   // its PDF or a picture on it came, or a small copy of one
    return () => { gone = true; stop(); stopFiles(); };
  }, [notebook, changed]);
  // The size of an A4 page until it is drawn, so that the shelf does not jump.
  return <canvas ref={ref} className="cover" width={134} height={190} aria-hidden="true" />;
}

/** A notebook with a cover of its own colour, as on a shelf of real ones. */
export function BookCover({ item, onPages }: { item: Item; onPages?: (n: number) => void }) {
  const told = useRef(onPages);
  told.current = onPages;
  useEffect(() => { let gone = false; void pagesOf(item.id).then(p => { if (!gone) told.current?.(p.length); }); return () => { gone = true; }; }, [item.id, item.updated]);
  return <div className="book-cover" style={{ '--c': item.color } as React.CSSProperties} aria-hidden="true"><span>{item.title || 'Untitled'}</span></div>;
}

/** The band at the top of a typed page: a colour, a gradient of colours, or a picture of its own. Anything else that came from elsewhere is left out. */
export function coverStyle(cover: string | null | undefined, url?: string | null): React.CSSProperties | undefined {
  if (!cover) return undefined;
  if (cover.startsWith('file:')) return url ? { backgroundImage: `url("${url}")` } : { background: 'var(--hover)' };
  return /^(#[0-9a-f]{6}|linear-gradient\(\d+deg(, #[0-9a-f]{6}){2,3}\))$/i.test(cover) ? { background: cover } : undefined;
}

/** The start of a typed page, small. */
export function PageCover({ item }: { item: Item }) {
  const [start, setStart] = useState<{ text: string; ink: StrokeRec[] }>({ text: '', ink: [] }), url = usePictureUrl(item.cover);
  useEffect(() => { let gone = false; void startOf(item.id).then(s => { if (!gone) setStart(s); }); return () => { gone = true; }; }, [item.id, item.updated]);
  return <div className="text-cover" aria-hidden="true">
    {item.cover && <i className="cover-band" style={coverStyle(item.cover, url)} />}
    {item.icon && <span className="cover-icon">{item.icon}</span>}
    <strong>{item.title || 'Untitled'}</strong>{start.ink.length > 0 && <InkCover strokes={start.ink} />}{start.text}
  </div>;
}

/** An address for a stored picture given as "file:…", once it has been read. `open`: what shows it is open, so that it is asked for when it is not on this device. */
export function usePictureUrl(src: string | null | undefined, open = false) {
  const [url, setUrl] = useState<string | null>(null), id = src?.startsWith('file:') ? src.slice(5) : null;
  useEffect(() => {
    if (!id) { setUrl(null); return; }
    let gone = false;
    const read = () => void loadPicture(id).then(img => { if (gone) return; setUrl(img?.src ?? null); if (open) pictureOf(id); });
    read();
    const stop = onPictures(ids => { if (ids?.includes(id)) read(); });
    return () => { gone = true; stop(); };
  }, [id, open]);
  return url;
}

/** The first pages in a database. */
export function BaseCover({ item }: { item: Item }) {
  const rows = useRowsIn(item.id).filter(r => !r.trashed);
  return <div className="text-cover base-cover" aria-hidden="true"><strong>{item.title || 'Untitled'}</strong>{[...rows].sort((a, b) => a.order - b.order).slice(0, 12).map(r => <p key={r.id}>{r.title || 'Untitled'}</p>)}</div>;
}

/** The first handwriting on a typed page, as wide as the cover. */
function InkCover({ strokes }: { strokes: StrokeRec[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, draw = () => {
      const inks = strokes.map(s => new Ink(s)), b = inks.map(i => i.box).reduce(join), dpr = Math.min(2, devicePixelRatio || 1), room = c.parentElement!.clientWidth - 28, k = Math.min(0.42, room / (b.x1 - b.x0));
      const w = Math.max(1, (b.x1 - b.x0) * k), h = Math.max(1, Math.min(230, (b.y1 - b.y0) * k)), res = k * dpr, ctx = c.getContext('2d')!;
      c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
      ctx.setTransform(res, 0, 0, res, -b.x0 * res, -b.y0 * res);
      quietly(() => { for (const ink of layered(inks)) drawInk({ ctx, res, x: 0, y: 0 }, ink, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'white'); });
    };
    let gone = false;
    void ready(strokes).then(() => { if (!gone) draw(); });
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => { gone = true; theme.disconnect(); c.width = c.height = 0; };
  }, [strokes]);
  return <canvas ref={ref} />;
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
      await Promise.all([allReady(page, inks.map(i => i.rec)), doc.typedReady]);
      const typed = await typedOn(page, doc.typed(page.id));
      if (!gone && ref.current) drawThumb(ref.current, page, inks, 140, picture, typed);
      picture?.close();
    };
    const stop = whenSeen(ref.current!, () => void draw());
    const changed = (c: { page: string }) => { if (c.page === page.id && seen) { clearTimeout(timer); timer = window.setTimeout(() => void draw(), 300); } };
    const text = (pages: Set<string>) => { if (pages.has(page.id)) changed({ page: page.id }); };
    doc.onInk.add(changed); doc.onTyped.add(text);
    const stopFiles = onMoved(ids => { if (seen && filesOfPage(page).some(f => ids.includes(f))) void draw(); });
    return () => { gone = true; clearTimeout(timer); stop(); stopFiles(); doc.onInk.delete(changed); doc.onTyped.delete(text); };
  }, [doc, page]);
  return <canvas ref={ref} aria-hidden="true" style={{ background: PAPER[page.paper.color].page, aspectRatio: `${page.w} / ${thumbHeight(page)}` }} />;
}
