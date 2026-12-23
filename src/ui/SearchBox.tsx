import { useEffect, useMemo, useState } from 'react';
import { saved } from '../data/db';
import { detailText, fieldsOf } from '../data/bases';
import { allTexts } from '../data/docs';
import { baseOf, inTemplate, inTrash, trail, useItems } from '../data/library';
import type { Item } from '../data/types';
import { bringWords, go } from '../route';
import { Dialog } from './bits';
import { ItemIcon, nameOf, routeOf } from './items';

/** The words around the first match, in three parts, so that the match can be shown in bold. */
function around(text: string, words: string[]): [string, string, string] | null {
  const low = text.toLowerCase(), at = Math.min(...words.map(w => low.indexOf(w)).filter(i => i >= 0));
  if (!Number.isFinite(at)) return null;
  const word = words.filter(w => low.startsWith(w, at)).sort((a, b) => b.length - a.length)[0], from = Math.max(0, at - 28), flat = (s: string) => s.replace(/\s+/g, ' ');
  return [(from ? '…' : '') + flat(text.slice(from, at)), text.slice(at, at + word.length), flat(text.slice(at + word.length, at + word.length + 90))];
}

export function SearchBox({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(''), [on, setOn] = useState(0), [texts, setTexts] = useState<Map<string, string>>(new Map()), items = useItems();
  useEffect(() => { let gone = false; void saved().then(allTexts).then(t => { if (!gone) setTexts(t); }); return () => { gone = true; }; }, []);
  const found = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean), out: { item: Item; part: ReturnType<typeof around>; named: boolean; found: boolean }[] = [];
    for (const item of items) {
      if (inTrash(item) || inTemplate(item)) continue;
      const base = baseOf(item);
      if (base && !words.length) continue;   // the rows of databases only show when they are looked for
      const name = nameOf(item).toLowerCase(), typed = texts.get(item.id) ?? '', body = base ? `${fieldsOf(base).map(f => detailText(item, f)).filter(Boolean).join(' · ')}\n${typed}` : typed, low = words.length ? body.toLowerCase() : '', named = words.every(w => name.includes(w));
      if (named || words.every(w => name.includes(w) || low.includes(w))) out.push({ item, named, part: words.length ? around(body, words) : null, found: !base || words.some(w => typed.toLowerCase().includes(w)) });
    }
    return out.sort((a, b) => Number(b.named) - Number(a.named) || b.item.updated - a.item.updated).slice(0, 30);
  }, [text, items, texts]);
  const open = (i: number) => { const f = found[i]; if (!f) return; onClose(); if (f.item.kind === 'page' && f.part && f.found) bringWords(text); go(routeOf(f.item)); };
  return (
    <Dialog title="Search" onClose={onClose} className="search">
      <input autoFocus type="search" placeholder="Search names and typed text" aria-label="Search names and typed text" value={text}
        onChange={e => { setText(e.target.value); setOn(0); }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') setOn(Math.min(found.length - 1, on + 1)); else if (e.key === 'ArrowUp') setOn(Math.max(0, on - 1));
          else if (e.key === 'Enter') open(on); else return;
          e.preventDefault();
        }} />
      <div className="picker">
        {found.map(({ item, part }, i) => (
          <button key={item.id} className={i === on ? 'on' : ''} onClick={() => open(i)}>
            <ItemIcon item={item} />
            <span>{nameOf(item)}{part && <small>{part[0]}<b>{part[1]}</b>{part[2]}</small>}</span><em>{trail(item).map(nameOf).join(' / ')}</em>
          </button>
        ))}
        {!found.length && <p className="quiet">{text ? `Nothing found for "${text}". Handwriting can't be searched.` : 'Your notes will appear here.'}</p>}
      </div>
    </Dialog>
  );
}
