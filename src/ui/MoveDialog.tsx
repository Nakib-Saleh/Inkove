// The window to move something to another folder. Loaded when it is used first.
import { Home } from 'lucide-react';
import { canMove, childrenOf, fits, move, useItems } from '../data/library';
import type { Item } from '../data/types';
import { Dialog, notify } from './bits';
import { ItemIcon, nameOf } from './items';

export default function MoveDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const all = useItems(), rows: { id: string | null; title: string; depth: number; item?: Item }[] = [{ id: null, title: 'All notes', depth: 0 }];
  const walk = (parent: string | null, depth: number) => {
    for (const f of childrenOf(all, parent)) if (fits(item.kind, f.kind) && f.id !== item.id) { rows.push({ id: f.id, title: nameOf(f), depth, item: f }); if (f.kind !== 'base') walk(f.id, depth + 1); }
  };
  walk(null, 1);
  return (
    <Dialog title={`Move "${nameOf(item)}" to`} onClose={onClose} className="small">
      <div className="picker">
        {rows.map(r => (
          <button key={r.id ?? 'top'} disabled={r.id === item.parent || !canMove(item.id, r.id)} style={{ paddingLeft: 12 + r.depth * 18 }}
            onClick={() => { move(item.id, r.id); onClose(); notify(`Moved to ${r.title}`); }}>
            {r.item ? <ItemIcon item={r.item} /> : <Home size={17} strokeWidth={1.75} />}<span>{r.title}</span>{r.id === item.parent && <em>it's here now</em>}
          </button>
        ))}
      </div>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}
