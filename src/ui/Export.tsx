// Saving a page, a notebook or a whiteboard as a file. Loaded when it is used first.
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Borrowing } from '../data/borrow';
import type { Item } from '../data/types';
import { count, Dialog, notify } from './bits';
import ExportBoard from './ExportBoard';
import { fileNameOf, whole, Without } from './export-file';
import { handOver, size } from './files';
import { Getting } from './Getting';
import { nameOf } from './items';

export default function Export(props: { item: Item; onClose: () => void }) { return props.item.board ? <ExportBoard {...props} /> : props.item.kind !== 'notebook' ? <ExportPage {...props} /> : <ExportPdf {...props} />; }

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
