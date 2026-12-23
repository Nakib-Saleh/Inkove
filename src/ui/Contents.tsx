// The contents of a notebook: its bookmarks, and the contents list that a PDF brought along. Loaded when it is opened first.
import { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkPlus, BookmarkX, Ellipsis, Pencil } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import { outlineOf, type Outline } from '../pdf/outline';
import { anchorOf, IconButton, Menu, prompt, type Anchor } from './bits';

interface Row { index: number; title: string; level: number; mark?: string }

/** Asks for the name of a page's bookmark, and makes or changes it. */
export async function askMark(doc: Notebook, id: string) {
  const old = doc.page(id)?.mark, name = await prompt(old === undefined ? 'Name this bookmark' : 'Rename bookmark', old ?? '', old === undefined ? 'Add bookmark' : 'Save');
  if (name !== null) doc.setMark(id, name.trim());
}

export default function Contents({ doc, current, onGo, reading }: { doc: Notebook; current: number; onGo: (index: number) => void; reading: boolean }) {
  const files = [...new Set(doc.pages.flatMap(p => p.slide?.file ?? []))].join(), [outlines, setOutlines] = useState<Map<string, Outline> | null>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null), [to, setTo] = useState(''), list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all(files.split(',').filter(Boolean).map(async f => [f, await outlineOf(f)] as const)).then(all => { if (!gone) setOutlines(new Map(all)); });
    return () => { gone = true; };
  }, [files]);

  // A page of the PDF can be in the notebook more than once: the first one counts. The ones that were deleted are left out.
  const first = new Map<string, number>(), rows: Row[] = [];
  doc.pages.forEach((p, index) => {
    if (p.slide && !first.has(`${p.slide.file}:${p.slide.page}`)) first.set(`${p.slide.file}:${p.slide.page}`, index);
    if (p.mark !== undefined) rows.push({ index, title: p.mark || `Page ${index + 1}`, level: 0, mark: p.id });
  });
  for (const [file, outline] of outlines ?? []) for (const [level, page, title] of outline) { const index = first.get(`${file}:${page}`); if (index !== undefined) rows.push({ index, title, level }); }
  // In the order of the pages. Sorting keeps the order of a PDF's own list for entries on the same page.
  rows.sort((a, b) => a.index - b.index);
  const here = rows.findLastIndex(r => r.index <= current), page = doc.pages[current];
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'center' }); }, [outlines]);
  const go = () => { const n = Number.parseInt(to, 10); if (n >= 1) onGo(Math.min(n, doc.pages.length) - 1); };
  return (
    <div className="contents">
      <form onSubmit={e => { e.preventDefault(); go(); }}>
        <label>Go to page <input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="go" autoComplete="off" aria-label="Page number" placeholder={String(current + 1)} value={to} onChange={e => setTo(e.target.value.replace(/\D/g, ''))} /></label>
        <span>of {doc.pages.length}</span><button className="plain" disabled={!to}>Go</button>
      </form>
      {!reading && page && page.mark === undefined && <button className="line" onClick={() => void askMark(doc, page.id)}><BookmarkPlus size={17} strokeWidth={1.75} />Bookmark page {current + 1}</button>}
      <ol ref={list}>
        {rows.map((r, i) => (
          <li key={r.mark ?? `${i}`} className={i === here ? 'on' : ''}>
            <button aria-label={`${r.title}, page ${r.index + 1}`} style={{ paddingLeft: 12 + Math.min(r.level, 5) * 16 }} onClick={() => onGo(r.index)}>
              {r.mark !== undefined && <Bookmark size={15} strokeWidth={1.75} fill="currentColor" />}<span>{r.title}</span><em>{r.index + 1}</em>
            </button>
            {r.mark !== undefined && !reading && <IconButton icon={Ellipsis} size={17} label={`Actions for bookmark ${r.title}`} onClick={e => { const anchor = anchorOf(e.currentTarget); setMenu(m => m?.id === r.mark ? null : { id: r.mark!, anchor }); }} />}
          </li>
        ))}
      </ol>
      {!rows.length && <p className="quiet none">{!outlines ? 'Reading the contents…' : files ? 'This PDF has no contents list of its own. Bookmark pages to make one.' : 'Bookmark pages to find them again here.'}</p>}
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
        { label: 'Rename', icon: Pencil, run: () => void askMark(doc, menu.id) },
        { label: 'Remove bookmark', icon: BookmarkX, run: () => doc.setMark(menu.id, undefined) },
      ]} />}
    </div>
  );
}
