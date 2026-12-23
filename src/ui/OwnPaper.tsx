// Picks a PDF or a picture to use as paper. For a PDF with more pages, it asks which one.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { fromPicture, readSheets, type OwnPaper, type Sheets } from '../pdf/own-paper';
import { Dialog, notify, prompt } from './bits';

/** Gives null when the person changes their mind. */
export async function makeOwnPaper(file: File): Promise<OwnPaper | null> {
  notify('Making the paper…', undefined, 'busy');
  try {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return done(await fromPicture(file));
    const sheets = await readSheets(file, wrong => { notify(null); return prompt(wrong ? 'That password did not work' : `Password for "${file.name}"`, '', 'Open', 'password'); });
    if (!sheets) return done(null);
    try {
      const page = sheets.pages > 1 ? (notify(null), await choose(sheets)) : 1;
      if (page === null) return null;
      notify('Making the paper…', undefined, 'busy');
      return done(await sheets.use(page));
    } finally { sheets.close(); }
  } catch (e) { console.error(e); notify(e instanceof Error ? e.message : 'The paper could not be made.', undefined, 'problem'); return null; }
}
const done = (paper: OwnPaper | null) => { notify(null); return paper; };

function choose(sheets: NonNullable<Sheets>) {
  const host = document.createElement('div'), root = createRoot(host);
  return new Promise<number | null>(answer => root.render(<Choose sheets={sheets} onPick={answer} />)).finally(() => root.unmount());
}
function Choose({ sheets, onPick }: { sheets: NonNullable<Sheets>; onPick: (page: number | null) => void }) {
  return (
    <Dialog title="Which page?" onClose={() => onPick(null)}>
      <ol className="sheet-picker">{Array.from({ length: sheets.pages }, (_, i) => <li key={i}><button aria-label={`Use page ${i + 1}`} onClick={() => onPick(i + 1)}><Small sheets={sheets} page={i + 1} /></button>{i + 1}</li>)}</ol>
      <div className="row end"><button className="plain" onClick={() => onPick(null)}>Cancel</button></div>
    </Dialog>
  );
}
/** Drawn when it is first seen, so that a long PDF opens at once. */
function Small({ sheets, page }: { sheets: NonNullable<Sheets>; page: number }) {
  const ref = useRef<HTMLSpanElement>(null), [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let gone = false;
    const seen = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      seen.disconnect();
      sheets.small(page).then(canvas => { if (!gone) { ref.current!.replaceChildren(canvas); setDrawn(true); } }, () => {});   // closed meanwhile, or a page that can't be drawn: its number still works
    }, { rootMargin: '200px' });
    seen.observe(ref.current!);
    return () => { gone = true; seen.disconnect(); };
  }, [sheets, page]);
  return <span ref={ref} className={drawn ? '' : 'waiting'} />;
}
