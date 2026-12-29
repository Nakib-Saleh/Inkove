// What takes space on this device, in Settings, and how much of it pictures and PDFs may take.
import { useEffect, useRef, useState } from 'react';
import { Cloud } from 'lucide-react';
import { onMoved } from '../data/coming';
import { database } from '../data/db';
import { getItem, inTrash } from '../data/library';
import { HERE, roomHere, setRoom } from '../data/room';
import { SMALL } from '../data/small';
import type { Item } from '../data/types';
import { link } from '../route';
import { adopt, decide, survey, type Entry } from '../sync/space';
import { driveOn, useSyncStatus } from '../sync/status';
import { count } from './bits';
import { size } from './files';
import { ItemIcon, nameOf, routeOf } from './items';
import { remove } from './space-menu';
import './space.css';

const LIMITS: [number, string][] = [[10e9, '10 GB'], [5e9, '5 GB'], [2e9, '2 GB'], [1e9, '1 GB'], [5e8, '500 MB']];
const AT_FIRST = 5;

/** Handwriting and typed text, worked out from some of each: reading all of it would take long. */
async function written() {
  const db = await database(), [strokes, docs, someStrokes, someDocs] = await Promise.all([db.count('strokes'), db.count('docs'), db.getAll('strokes', undefined, 400), db.getAll('docs', undefined, 40)]);
  const weigh = (v: unknown): number => typeof v === 'string' ? v.length : ArrayBuffer.isView(v) ? v.byteLength : v && typeof v === 'object' ? Object.entries(v).reduce((n, [k, x]) => n + k.length + weigh(x), 8) : 8;
  const mean = (list: number[]) => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
  // Besides its points a stroke takes about 570 bytes in the database, and the words of a page are there a second time, for searching.
  return { ink: strokes * mean(someStrokes.map(s => s.pts.byteLength + 570)), text: docs * mean(someDocs.map(d => 1.6 * weigh(d) + 400)) };
}
interface Row { item: Item; here: number; kept: boolean; leaving: boolean }
interface Look { all: Entry[]; ink: number; text: number; safe: boolean | null }
/** The notes whose pictures and PDFs take the most here. */
function biggest(all: Entry[]): Row[] {
  const rows = new Map<string, Row>();
  for (const f of all) if (f.here && f.size >= SMALL) for (const n of f.notes) {
    const item = getItem(n); if (!item) continue;
    const r = rows.get(n) ?? { item, here: 0, kept: true, leaving: true };
    r.here += f.size; r.kept &&= f.kept; r.leaving &&= f.off; rows.set(n, r);
  }
  return [...rows.values()].sort((a, b) => b.here - a.here);
}

export function StorageSettings() {
  const [look, setLook] = useState<Look | null>(null), [room, choose] = useState(roomHere), [rows, setRows] = useState(AT_FIRST), again = useRef(() => {}), drive = driveOn(), { everything } = useSyncStatus();
  useEffect(() => {
    let gone = false, timer = 0, busy = false, more = false;
    const read = async () => {
      if (busy) { more = true; return; }
      busy = true;
      try {
        const [all, w, safe] = await Promise.all([survey(), written(), navigator.storage?.persisted?.().catch(() => null) ?? null]);
        if (!gone) setLook({ all, ...w, safe });
      } catch (error) { console.error(error); }
      busy = false; if (more && !gone) { more = false; soon(); }
    };
    const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => void read(), 400); };
    again.current = soon;
    void read().then(() => adopt()).then(soon).catch(console.error);   // files from before their sizes were noted
    const stop = onMoved(soon);
    return () => { gone = true; clearTimeout(timer); stop(); };
  }, []);

  const pick = (v: string) => { const to = Number(v) || null; choose(to); setRoom(to); again.current(); };
  const all = look?.all ?? [], sum = (list: Entry[]) => list.reduce((n, f) => n + f.size, 0), here = all.filter(f => f.here), files = sum(here);
  const coming = new Set(decide(all, room).get), away = all.filter(f => !f.here && !coming.has(f.id)), list = biggest(all), over = room !== null && files > room && here.some(f => f.size >= SMALL && !f.kept);
  const say = (n: number, about = '') => !look ? '…' : n ? about + size(n) : 'none';
  const leave = async (r: Row) => { await remove([r.item], `"${nameOf(r.item)}"`); again.current(); };
  return (
    <section className="space">
      <h3>Space on {HERE}</h3>
      <div className="space-bar" aria-hidden="true">{look && ([['files', files], ['ink', look.ink], ['text', look.text]] as const).map(([of, n]) => n > 0 && <i key={of} className={`of-${of}`} style={{ flexGrow: n }} />)}</div>
      <ul className="space-parts">
        <li><i className="of-files" />PDFs and pictures <b>{say(files)}</b></li>
        <li><i className="of-ink" />Handwriting <b>{say(look?.ink ?? 0, 'about ')}</b></li>
        <li><i className="of-text" />Typed notes <b>{say(look?.text ?? 0, 'about ')}</b></li>
      </ul>
      {look && <>
        {away.length > 0 && <p className="space-away"><Cloud size={16} strokeWidth={1.75} /><span>{sum(away) ? size(sum(away)) : count(away.length, 'file')} more {drive ? 'is in Google Drive, and' : ''} comes when you open it.</span></p>}
        {coming.size > 0 && <p className="space-away" role="status"><Cloud size={16} strokeWidth={1.75} /><span>{count(coming.size, 'file')}{sum(all.filter(f => coming.has(f.id))) ? ` (${size(sum(all.filter(f => coming.has(f.id))))})` : ''} still to come. Keep Inkove open {drive ? 'until they are here' : 'here and on the device that has them'}.</span></p>}
      </>}
      <label className="space-limit"><span>PDFs and pictures may take</span>
        <select value={room ?? ''} disabled={!drive && room === null} onChange={e => pick(e.target.value)}>
          <option value="">Everything</option>
          {room !== null && !LIMITS.some(([n]) => n === room) && <option value={room}>{size(room)}</option>}
          {LIMITS.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
        </select>
      </label>
      <p className="quiet">{!drive ? `A limit needs Google Drive: nothing leaves ${HERE} before it is safe there.`
        : room === null ? HERE === 'this computer' ? 'Everything stays here, also without internet. Leave one device on this, such as this computer. Then there are always two copies: here and in Google Drive.'
          : 'Everything stays here, also without internet. With a limit, the notes you haven’t opened for the longest time give up their PDFs and pictures when it is full. They come back when you open them.'
        : over ? 'Making room. Each file leaves as soon as Google Drive is sure to have it.'
        : 'When it is full, the notes you haven’t opened for the longest time give up their PDFs and pictures. They come back when you open them. What you wrote and typed always stays.'}</p>
      {drive && room !== null && everything === false && <p className="space-warn">No other device has said that it keeps everything. Open Inkove on your laptop, with Everything chosen there. Until then, Google Drive has the only copy of what is not on {HERE}.</p>}
      {list.length > 0 && <>
        <p className="label">What takes the most</p>
        <ul className="space-list">{list.slice(0, rows).map(r => (
          <li key={r.item.id}>
            <a href={link(routeOf(r.item))}><ItemIcon item={r.item} /><span>{nameOf(r.item)}{inTrash(r.item) && <small>In the trash</small>}</span></a>
            <small>{size(r.here)}</small>
            {r.leaving ? <small>Leaving</small> : r.kept ? <small>Always kept</small> : drive ? <button className="plain" aria-label={`Remove ${nameOf(r.item)} from ${HERE}`} onClick={() => void leave(r)}>Remove</button> : null}
          </li>))}</ul>
        {list.length > rows && <button className="link" onClick={() => setRows(rows + 20)}>Show more</button>}
      </>}
      {look && look.safe !== null && <p className="quiet">{look.safe ? 'The browser keeps this data until you delete it.' : `The browser may clear this data when ${HERE} runs short of space. Google Drive or a backup keeps your notes safe.`}</p>}
    </section>
  );
}
