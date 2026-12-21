// Adding PDFs to the library, and saving notebooks as PDFs.
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Item } from '../data/types';
import { go } from '../route';
import { count, Dialog, notify, prompt } from './bits';
import { handOver, size } from './files';
import { nameOf, routeOf } from './items';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Opens the file picker. It must be called directly from a tap. */
export function pickPdf(parent: string | null) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true });
  input.onchange = () => { const files = [...input.files ?? []]; input.remove(); if (files.length) void addPdfs(files, parent); };
  input.oncancel = () => input.remove();
  document.body.append(input);   // Safari can lose track of an input that is not on the page
  input.click();
}
let adding = false;
export async function addPdfs(files: File[], parent: string | null) {
  const pdfs = files.filter(isPdf);
  if (!pdfs.length) { notify('Only PDF files can be added. Save slides as a PDF first.'); return; }
  if (adding) { notify('Still adding the last PDF. Try again in a moment.'); return; }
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

/** Makes the PDF as soon as it opens, then offers to save it. */
export function ExportDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [done, setDone] = useState<{ file: Blob; pictures: number } | null>(null), [at, setAt] = useState(''), [failed, setFailed] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    void import('../pdf/export').then(m => m.exportPdf(item.id, (n, all) => { if (!stop.signal.aborted) setAt(`Page ${Math.min(n + 1, all)} of ${all}`); }, stop.signal))
      .then(d => { if (!stop.signal.aborted) setDone(d); }, (e: unknown) => { if (stop.signal.aborted) return; console.error(e); setFailed(true); });
    return () => stop.abort();
  }, [item.id]);
  // A second tap, because iPadOS only opens the share sheet directly from a tap.
  const keep = async () => { if (done && await handOver(done.file, `${nameOf(item).replace(/[\\/:*?"<>|]/g, '-')}.pdf`)) { onClose(); notify('PDF saved'); } };
  return (
    <Dialog title="Export as PDF" onClose={onClose} className="small">
      <p role="status">{failed ? 'The PDF could not be made. Your notebook is unchanged.' : done ? `"${nameOf(item)}" is ready, with everything you wrote on it.` : `Making the PDF… ${at}`}</p>
      {done && done.pictures > 0 && <p>{count(done.pictures, 'slide')} could only be added as {done.pictures === 1 ? 'a picture' : 'pictures'}, so the text there can't be selected.</p>}
      <div className="row end">
        <button className="plain" onClick={onClose}>{failed ? 'Close' : 'Cancel'}</button>
        {!failed && <button className="solid" disabled={!done} onClick={() => void keep()}><Download size={17} strokeWidth={1.75} />Save{done ? ` (${size(done.file.size)})` : ''}</button>}
      </div>
    </Dialog>
  );
}
