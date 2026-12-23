// Templates: your own, and a few to start from. Starting from one makes an ordinary copy.
import './template-box.css';
import { useState } from 'react';
import { Ellipsis, LayoutTemplate, Pencil, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import { copyItem } from '../data/copy';
import { recordFor, textFor } from '../data/docs';
import { addPages, fits, folderOf, getItem, lastInk, useItems } from '../data/library';
import { newId, type DocJson, type Item } from '../data/types';
import { bringTitle, go } from '../route';
import { BUILT_IN, type BuiltIn } from '../text/built-in';
import { Dialog, IconButton, notify } from './bits';
import { askRename, nameOf, routeOf, toTrash } from './items';
import type { Asking } from './ask-template';
import { BaseCover, Cover, PageCover } from './Thumb';

const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** Makes a page from one of the templates that come with the app. */
async function fromBuiltIn(t: BuiltIn, parent: string | null) {
  const { parseMarkdown } = await import('../text/markdown'), now = new Date(), time = now.getTime(), doc = parseMarkdown(t.text(now)).toJSON() as DocJson, id = newId();
  const item: Item = { id, kind: 'page', parent, title: t.title(now), order: time, created: time, updated: time, trashed: null, ink: lastInk() };
  return await addPages([{ item, doc: recordFor(id, doc), text: textFor(id, doc) }], []) ? item : null;
}

export default function Templates({ asking, onClose }: { asking: Asking; onClose: () => void }) {
  const mine = useItems().filter(i => i.template && !i.trashed && (i.kind !== 'notebook' || !asking.pages)).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  const [more, setMore] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const make = async (from: () => Promise<Item | null>) => {
    if (busy) return;
    setBusy(true);
    const item = await from().catch((e: unknown) => { console.error(e); return null; });
    onClose();
    if (!item) { notify('The page could not be made. Try again.', undefined, 'problem'); return; }
    asking.made?.(item);
    if (asking.made && item.kind === 'base') return;   // it is in the page now, ready to use
    if (item.kind === 'page') bringTitle(item.id);
    go(routeOf(item));
  };
  // A notebook goes beside a page, not in it.
  const into = getItem(asking.parent), own = (t: Item) => make(() => copyItem(t.id, { title: `${nameOf(t)}, ${today()}`, parent: !into || fits(t.kind, into.kind) ? asking.parent : folderOf(into), template: undefined }));
  return (
    <Dialog title="New from template" onClose={onClose} className="templates">
      {mine.length > 0 && <>
        <h3>Your templates</h3>
        <ul className="books">{mine.map(t => (
          <li key={t.id}>
            <button className="card" aria-label={nameOf(t)} disabled={busy} onClick={() => void own(t)}>{t.kind === 'page' ? <PageCover item={t} /> : t.kind === 'base' ? <BaseCover item={t} /> : <Cover notebook={t.id} changed={t.updated} />}</button>
            <div><p><strong>{nameOf(t)}</strong></p><IconButton icon={Ellipsis} size={18} label={`Change ${nameOf(t)}`} pressed={more === t.id} onClick={() => setMore(more === t.id ? null : t.id)} /></div>
            {more === t.id && <div className="change">
              <IconButton icon={SquareArrowOutUpRight} size={18} label="Open to change it" onClick={() => { onClose(); go(routeOf(t)); }} />
              <IconButton icon={Pencil} size={18} label="Rename" onClick={() => void askRename(t)} />
              <IconButton icon={Trash2} size={18} label="Delete" onClick={() => { onClose(); toTrash(t); }} />
            </div>}
          </li>))}</ul>
        <h3>To start from</h3>
      </>}
      <ul className="books">{BUILT_IN.map(t => (
        <li key={t.id}>
          <button className="card" aria-label={t.name} disabled={busy} onClick={() => void make(() => fromBuiltIn(t, asking.parent))}><div className="text-cover" aria-hidden="true"><strong>{t.name}</strong>{t.about}</div></button>
          <div><p><strong>{t.name}</strong></p></div>
        </li>))}</ul>
      <p className="quiet"><LayoutTemplate size={16} strokeWidth={1.75} />{mine.length ? 'Changing a template never changes the pages you made from it.' : 'To make your own, choose "Save as template" in the menu of a page, a notebook or a database.'}</p>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}
