// The details of a row, on top of its page. They are the same ones as in the database, and can be changed here too.
import './base.css';
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Plus } from 'lucide-react';
import { fieldsOf } from '../data/bases';
import type { Field, Item } from '../data/types';
import { anchorOf, type Anchor } from '../ui/bits';
import { setValue } from './data';
import { FieldMenu, NewField } from './Fields';
import { valueOf } from './model';
import { isTyped, KINDS, Picker, Shown, spoken, TypeBox, writeTyped } from './Values';

export default function Details({ row, base, reading }: { row: Item; base: Item; reading: boolean }) {
  const fields = useMemo(() => fieldsOf(base), [base]), [edit, setEdit] = useState<{ id: string; keys?: boolean; anchor?: Anchor } | null>(null), [menu, setMenu] = useState<{ field: Field; anchor: Anchor } | null>(null), [more, setMore] = useState<Anchor | null>(null);
  const start = (f: Field, el: Element, keys = false) => {
    if (reading) return;
    if (f.kind === 'check') { setValue(base.id, row, f, valueOf(row, f) ? null : true); return; }
    flushSync(() => setEdit(edit?.id === f.id && edit.anchor ? null : { id: f.id, keys, ...(!isTyped(f.kind) && { anchor: anchorOf(el) }) }));
  };
  const field = edit?.anchor && fields.find(f => f.id === edit.id);
  return (
    <section className="base base-details" aria-label="Details">
      {fields.map(f => {
        const { icon: Icon } = KINDS[f.kind], typing = edit?.id === f.id && isTyped(f.kind), empty = valueOf(row, f) === null && f.kind !== 'check';
        return <div className="detail-row" key={f.id}>
          <button className="detail-name" disabled={reading} aria-label={`Detail ${f.name}`} onClick={e => setMenu(menu ? null : { field: f, anchor: anchorOf(e.currentTarget) })}><Icon size={16} strokeWidth={1.75} /><span>{f.name}</span></button>
          {typing ? <TypeBox value={String(valueOf(row, f) ?? '')} kind={f.kind} label={f.name} onSave={text => writeTyped(base.id, row, f, text)} onDone={() => setEdit(e => e?.id === f.id ? null : e)} />
            : <div className="detail-value" role={f.kind === 'check' ? 'checkbox' : 'button'} aria-checked={f.kind === 'check' ? !!valueOf(row, f) : undefined} tabIndex={reading ? -1 : 0} aria-label={`${f.name}: ${spoken(row, f)}`}
              onClick={e => { if (!(e.target as Element).closest('a')) start(f, e.currentTarget); }} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); start(f, e.currentTarget, true); } }}>
              {empty ? <span className="none">{reading ? '' : 'Empty'}</span> : <Shown row={row} field={f} />}</div>}
        </div>;
      })}
      {!reading && <button className="detail-name detail-new" onClick={e => setMore(more ? null : anchorOf(e.currentTarget))}><Plus size={16} strokeWidth={1.75} /><span>Add a detail</span></button>}
      {edit && field && <Picker base={base.id} row={row} field={field} keys={edit.keys} anchor={edit.anchor!} onClose={() => setEdit(null)} />}
      {menu && <FieldMenu base={base} field={fields.find(f => f.id === menu.field.id) ?? menu.field} anchor={menu.anchor} onClose={() => setMenu(null)} />}
      {more && <NewField base={base} anchor={more} onClose={() => setMore(null)} />}
    </section>
  );
}
