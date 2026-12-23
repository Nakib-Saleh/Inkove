// "Linked from": the pages and notebooks that link to this one, with the line around each link. Nothing shows when there are none.
import './linked.css';
import { useEffect, useState } from 'react';
import { baseOf, getItem, inTemplate, inTrash, useItems } from '../data/library';
import { linkedFrom, linesTo, onLinks, type Line } from '../data/backlinks';
import { penIsDown } from '../ink/pen';
import { follow, link, type Route } from '../route';
import { Dialog } from './bits';
import { ItemIcon, nameOf, routeOf } from './items';

const FEW = 6, LINES = 3;
/** The pages that link to an item, the latest first. Null until they are known. */
function useLinked(id: string) {
  const [found, setFound] = useState<{ from: string; lines: Line[] }[] | null>(null);
  useItems();
  useEffect(() => {
    let gone = false, timer = 0, round = 0;
    const look = async () => {
      if (penIsDown()) { timer = window.setTimeout(() => void look(), 400); return; }
      const mine = ++round, from = await linkedFrom(id), next: typeof found = [];
      // A page that only has this one inside it doesn't count: the path on top shows that already.
      for (const f of from) { const lines = await linesTo(f, id); if (lines.length) next.push({ from: f, lines }); }
      if (!gone && mine === round) setFound(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
    };
    const soon = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => void look().catch(console.error), ms); };
    soon(200);   // after the page itself is there
    const stop = onLinks(to => { if (to.has(id)) soon(100); });
    return () => { gone = true; clearTimeout(timer); stop(); };
  }, [id]);
  return found?.flatMap(f => { const item = getItem(f.from); return item && !inTrash(item) && !inTemplate(item) ? [{ item, lines: f.lines }] : []; }).sort((a, b) => b.item.updated - a.item.updated) ?? null;
}

function List({ id, onPick }: { id: string; onPick?: () => void }) {
  const found = useLinked(id), [all, setAll] = useState(false);
  if (!found) return null;
  if (!found.length) return onPick ? <p className="quiet">No page links here yet. In a page, type [[ or @ to make a link.</p> : null;
  return (
    <section className="linked" aria-label="Linked from">
      {!onPick && <h2>Linked from</h2>}
      <ul>{found.slice(0, all ? undefined : FEW).map(({ item, lines }) => { const to: Route = item.kind === 'notebook' ? { at: 'notebook', id: item.id, page: lines[0].page } : routeOf(item); return (
        <li key={item.id}>
          <a href={link(to)} onClick={e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); onPick?.(); follow(to, id); }}>
            <ItemIcon item={item} size={18} />
            <span><strong>{nameOf(item)}</strong>{baseOf(item) && <em>{nameOf(baseOf(item)!)}</em>}
              {lines.filter(l => l.before.trim() || l.after.trim()).slice(0, LINES).map((l, i) => <small key={i}>{l.before}<b>{l.name}</b>{l.after}</small>)}
              {lines.length > LINES && <small>and {lines.length - LINES} more</small>}
            </span>
          </a>
        </li>); })}</ul>
      {found.length > FEW && !all && <button className="link" onClick={() => setAll(true)}>Show all {found.length}</button>}
    </section>
  );
}

export const LinkedFrom = ({ id }: { id: string }) => <List id={id} />;

/** The same for a notebook or a database, opened from its menu. */
export default function LinkedDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const item = getItem(id);
  return item ? <Dialog title={`Linked to "${nameOf(item)}"`} onClose={onClose} className="small">
    <List id={id} onPick={onClose} />
    <div className="row end"><button className="solid" onClick={onClose}>Done</button></div>
  </Dialog> : null;
}
