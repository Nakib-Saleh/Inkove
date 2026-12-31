// Adding PDFs and Markdown files to the library, and saving notebooks and pages as files.
import { Suspense, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Borrowing } from '../data/borrow';
import { withContents } from '../data/library';
import { HERE } from '../data/room';
import type { Item } from '../data/types';
import { go } from '../route';
import { count, Dialog, notify, part, prompt } from './bits';
import { handOver, size } from './files';
import { Getting } from './Getting';
import { nameOf, routeOf } from './items';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

const isText = (f: File) => /\.(md|markdown|mdown|mkd|txt|zip)$/i.test(f.name);

/** Opens the file picker. It must be called directly from a tap. */
export function pickFiles(parent: string | null) {
  // The last type stands for any file. Without it, iPadOS can show .md files in grey.
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,.md,.markdown,.txt,.zip,application/pdf,text/markdown,text/plain,application/zip,image/*,application/octet-stream', multiple: true, hidden: true });
  input.onchange = () => { const files = [...input.files ?? []]; input.remove(); if (files.length) void addFiles(files, parent); };
  input.oncancel = () => input.remove();
  document.body.append(input);   // Safari can lose track of an input that is not on the page
  input.click();
}
let adding = false;
/** PDFs become notebooks. Markdown files become pages, with the pictures that were picked together with them. */
export async function addFiles(files: File[], parent: string | null) {
  const pdfs = files.filter(isPdf), texts = files.filter(isText);
  if (!pdfs.length && !texts.length) { notify(files.some(f => /\.pptx?$/i.test(f.name)) ? 'Save the slides as a PDF first, then add that.' : 'You can add PDFs, .md files and .zip files with .md files in them.'); return; }
  if (adding) { notify('Still adding the last files. Try again in a moment.'); return; }
  if (texts.length) {
    adding = true;
    let made: Item[] = [];
    try {
      notify(texts.length > 1 ? `Adding ${texts.length} files…` : `Adding ${texts[0].name}…`, undefined, 'busy');
      const { importFiles } = await import('../text/import');
      made = await importFiles(files.filter(f => !isPdf(f)), parent, (done, all) => { if (all > 5) notify(`Adding ${done} of ${all}…`, undefined, 'busy'); });
      notify(made.length > 1 ? `${count(made.length, 'item')} added` : null);
    } catch (e) { console.error(e); notify(e instanceof Error ? e.message : 'The files could not be added.', undefined, 'problem'); }
    adding = false;
    if (!pdfs.length) { if (made.length === 1) go(routeOf(made[0])); return; }
  }
  adding = true;
  const made: Item[] = [], failed: string[] = [];
  try {
    const { importPdf } = await import('../pdf/import');
    for (const [i, f] of pdfs.entries()) {
      notify(`Adding ${pdfs.length > 1 ? `${i + 1} of ${pdfs.length}: ` : ''}${f.name}…`, undefined, 'busy');
      try {
        const item = await importPdf(f, parent, wrong => prompt(wrong ? 'That password did not work' : `Password for "${f.name}"`, '', 'Open', 'password'));
        if (item) made.push(item);
      } catch (e) { console.error(e); failed.push(e instanceof Error ? e.message : `"${f.name}" could not be added.`); }
    }
    if (failed.length) notify(failed.join(' '), undefined, 'problem');
    else if (made.length > 1) notify(`${count(made.length, 'PDF')} added`);
    else notify(null);
  } catch (e) { console.error(e); notify('PDFs could not be opened. Close Inkove, open it again and retry.', undefined, 'problem'); }
  adding = false;
  if (made.length === 1 && pdfs.length === 1) go(routeOf(made[0]));
}

/** Makes a file of an item with everything in it, once the pictures and PDFs that are not on this device have come. `left` is how many could not be had. */
export async function whole<T>(item: Item, make: () => Promise<T>, tell: (b: Borrowing | null) => void, stop: AbortSignal): Promise<T & { left: number }> {
  const [{ borrow }, { filesOf }] = await Promise.all([import('../data/borrow'), import('../data/shows')]);
  return borrow(await filesOf(withContents(item.id).flatMap(i => i.trashed ? [] : i.id)), async without => ({ ...await make(), left: without.size }), b => { if (!stop.aborted) tell(b); }, stop);
}
export const Without = ({ n, what }: { n: number; what: string }) => <p>{n === 1 ? `One ${what} is` : `${n} ${what} are`} not on {HERE} and could not be had now. In the file {n === 1 ? 'it is' : 'they are'} only a small copy, or missing. Export it again when you are online.</p>;

const ExportBoard = part(() => import('./ExportBoard'));
export const ExportDialog = (props: { item: Item; onClose: () => void }) => props.item.board ? <Suspense><ExportBoard {...props} /></Suspense> : props.item.kind !== 'notebook' ? <ExportPage {...props} /> : <ExportPdf {...props} />;

function ExportPage({ item, onClose }: { item: Item; onClose: () => void }) {
  const [done, setDone] = useState<{ file: Blob; name: string; pages: number; marks: number; left: number } | null>(null), [failed, setFailed] = useState(false), [getting, setGetting] = useState<Borrowing | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    void whole(item, async () => (await import('../text/export')).exportPage(item), setGetting, stop.signal).then(d => { if (!stop.signal.aborted) setDone(d); }, (e: unknown) => { if (stop.signal.aborted) return; console.error(e); setFailed(true); });
    return () => stop.abort();
  }, [item.id]);
  const keep = async () => { if (done && await handOver(done.file, done.name)) { onClose(); notify('File saved'); } }, zip = done?.name.endsWith('.zip');
  return (
    <Dialog title="Export as Markdown" onClose={onClose} className="small">
      <p role="status">{failed ? 'The file could not be made. Nothing was changed.' : !done ? getting ? <Getting is={getting} /> : 'Making the file…' : zip ? `"${nameOf(item)}" is ready as a .zip${done.pages > 1 ? `, with ${count(done.pages - 1, 'page')} inside it` : ''}. Pictures and handwriting are in their own folder.` : `"${nameOf(item)}" is ready as a .md file.`}</p>
      {!!done?.left && <Without n={done.left} what={done.left === 1 ? 'picture or PDF' : 'pictures and PDFs'} />}
      {!!done?.marks && <p>Underlines, circles and highlights made with the pen are not in the file, because a .md file can't hold them.</p>}
      <div className="row end">
        <button className="plain" onClick={onClose}>{failed ? 'Close' : 'Cancel'}</button>
        {!failed && <button className="solid" disabled={!done} onClick={() => void keep()}><Download size={17} strokeWidth={1.75} />Save{done ? ` (${size(done.file.size)})` : ''}</button>}
      </div>
    </Dialog>
  );
}

export const fileNameOf = (item: Item, type: string) => `${nameOf(item).replace(/[\\/:*?"<>|]/g, '-')}.${type}`;
/** Makes the PDF as soon as it opens, then offers to save it. */
function ExportPdf({ item, onClose }: { item: Item; onClose: () => void }) {
  const [done, setDone] = useState<{ file: Blob; pictures: number; tape: number; left: number } | null>(null), [at, setAt] = useState(''), [failed, setFailed] = useState(false), [tape, setTape] = useState(true), [getting, setGetting] = useState<Borrowing | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    setDone(null);
    void whole(item, async () => (await import('../pdf/export')).exportPdf(item.id, (n, all) => { if (!stop.signal.aborted) setAt(`Page ${Math.min(n + 1, all)} of ${all}`); }, stop.signal, tape), setGetting, stop.signal)
      .then(d => { if (!stop.signal.aborted) setDone(d); }, (e: unknown) => { if (stop.signal.aborted) return; console.error(e); setFailed(true); });
    return () => stop.abort();
  }, [item.id, tape]);
  // A second tap, because iPadOS only opens the share sheet directly from a tap.
  const keep = async () => { if (done && await handOver(done.file, fileNameOf(item, 'pdf'))) { onClose(); notify('PDF saved'); } };
  return (
    <Dialog title="Export as PDF" onClose={onClose} className="small">
      <p role="status">{failed ? 'The PDF could not be made. Your notebook is unchanged.' : done ? `"${nameOf(item)}" is ready, with everything you wrote on it.` : getting ? <Getting is={getting} /> : `Making the PDF… ${at}`}</p>
      {!!done?.left && <Without n={done.left} what={done.left === 1 ? 'PDF or picture' : 'PDFs and pictures'} />}
      {done && done.pictures > 0 && !done.left && <p>{count(done.pictures, 'slide')} could only be added as {done.pictures === 1 ? 'a picture' : 'pictures'}, so the text there can't be selected.</p>}
      {!failed && (!!done?.tape || !tape) && <label className="check"><input type="checkbox" checked={tape} onChange={e => setTape(e.target.checked)} />Cover the answers with your tape</label>}
      <div className="row end">
        <button className="plain" onClick={onClose}>{failed ? 'Close' : 'Cancel'}</button>
        {!failed && <button className="solid" disabled={!done} onClick={() => void keep()}><Download size={17} strokeWidth={1.75} />Save{done ? ` (${size(done.file.size)})` : ''}</button>}
      </div>
    </Dialog>
  );
}
