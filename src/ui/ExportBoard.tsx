// Saving a whiteboard as a file: a PDF with a page for each place, a PDF with one big page, or a picture. Loaded when it is used first.
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Borrowing } from '../data/borrow';
import type { Item } from '../data/types';
import { count, Dialog, notify } from './bits';
import { handOver, size } from './files';
import { Getting } from './Getting';
import { nameOf } from './items';
import { fileNameOf, whole, Without } from './pdf';

type How = 'places' | 'whole' | 'picture';
const HOW: [How, string][] = [['places', 'A page for each place'], ['whole', 'One big page'], ['picture', 'A picture']];
interface Made { file: Blob; tape: number; stray: number; left: number; says: string }

export default function ExportBoard({ item, onClose }: { item: Item; onClose: () => void }) {
  const [how, setHow] = useState<How>('places'), [tape, setTape] = useState(true), [done, setDone] = useState<Made | null>(null), [at, setAt] = useState(''), [failed, setFailed] = useState(false), [getting, setGetting] = useState<Borrowing | null>(null);
  useEffect(() => {
    const stop = new AbortController(), { signal } = stop;
    setDone(null); setFailed(false); setAt('');
    const make = async () => {
      if (how === 'picture') {
        const [{ pngOfBoard }, { boardPage }] = await Promise.all([import('../ink/board-picture'), import('../pdf/board')]), p = await pngOfBoard(await boardPage(item.id), tape);
        return { ...p, says: `A picture of the whole board is ready, ${p.w} × ${p.h} pixels.` };
      }
      const p = await (await import('../pdf/export')).exportPdf(item.id, (n, all) => { if (!signal.aborted && all > 1) setAt(`Page ${Math.min(n + 1, all)} of ${all}`); }, signal, tape, how);
      return { ...p, says: how === 'whole' ? 'A PDF with everything on one big page is ready.' : `A PDF with ${count(p.sheets, 'page')} is ready${p.sheets > 1 ? ', one for each place' : ''}.` };
    };
    void whole(item, make, setGetting, signal).then(d => { if (!signal.aborted) setDone(d); }, (e: unknown) => { if (signal.aborted) return; console.error(e); setFailed(true); });
    return () => stop.abort();
  }, [item.id, how, tape]);
  const picture = how === 'picture', keep = async () => { if (done && await handOver(done.file, fileNameOf(item, picture ? 'png' : 'pdf'))) { onClose(); notify(picture ? 'Picture saved' : 'PDF saved'); } };
  return (
    <Dialog title={`Export "${nameOf(item)}"`} onClose={onClose} className="small export-board">
      <div role="radiogroup" aria-label="How to export it">{HOW.map(([h, label]) => <label key={h} className="check"><input type="radio" name="how" checked={how === h} onChange={() => setHow(h)} />{label}</label>)}</div>
      <p role="status">{failed ? 'The file could not be made. Your whiteboard is unchanged.' : done ? done.says : getting ? <Getting is={getting} /> : `Making the file… ${at}`}{!!done?.stray && ` ${count(done.stray, 'stray mark')} ${done.stray > 1 ? 'are' : 'is'} left out.`}</p>
      {!!done?.left && <Without n={done.left} what={done.left === 1 ? 'PDF or picture' : 'PDFs and pictures'} />}
      {!failed && (!!done?.tape || !tape) && <label className="check"><input type="checkbox" checked={tape} onChange={e => setTape(e.target.checked)} />Cover the answers with your tape</label>}
      <div className="row end">
        <button className="plain" onClick={onClose}>{failed ? 'Close' : 'Cancel'}</button>
        {!failed && <button className="solid" disabled={!done} onClick={() => void keep()}><Download size={17} strokeWidth={1.75} />Save{done ? ` (${size(done.file.size)})` : ''}</button>}
      </div>
    </Dialog>
  );
}
