// Choosing a place on a whiteboard to show on a typed page. Loaded when it is used first.
import './window-ui.css';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Notebook } from '../data/notebook';
import type { Item } from '../data/types';
import type { Win } from '../data/window-id';
import { placesIn, readingOrder, roomAround, type Place } from '../ink/places';
import { ready } from '../ink/pictures';
import { shownOn, type Shown } from '../ink/shown';
import { ago, Dialog } from './bits';
import { nameOf } from './items';
import { PlacePicture } from './PlacePicture';

export default function PlacePick({ book, onPick, onClose, onBack }: { book: Item; onPick: (win: Win) => void; onClose: () => void; onBack?: () => void }) {
  const [doc, setDoc] = useState<Notebook | null>(null), [places, setPlaces] = useState<Place[] | null>(null), shown = useRef<Shown | null>(null);
  useEffect(() => {
    let gone = false;
    const opened = Notebook.open(book.id), holder = {};
    void opened.then(async d => {
      const { id, paper } = d.pages[0];
      d.keepOnly(new Set([id]), holder);
      await Promise.all([d.load(id), d.typedReady]);
      const inks = d.ink(id) ?? [], slides = await shownOn(inks, paper.color === 'dark');
      await ready(inks.map(i => i.rec));
      if (gone) { slides?.destroy(); return; }
      shown.current = slides;
      const all = placesIn(inks, d.typed(id));
      setDoc(d); setPlaces(readingOrder(all.some(p => !p.stray) ? all.filter(p => !p.stray) : all));
    }).catch(console.error);
    return () => { gone = true; shown.current?.destroy(); void opened.then(d => d.close(holder), () => {}); };
  }, [book.id]);
  const pick = (p: Place) => onPick({ book: book.id, page: doc!.pages[0].id, area: roomAround(p.box), place: p.first });
  return (
    <Dialog title={`Which place on "${nameOf(book)}"?`} onClose={onClose}>
      <ol className="page-pick place-pick">{doc && places?.map(p => (
        <li key={p.id}><button className="sheet-button" aria-label={p.name ?? 'A place without a name'} onClick={() => pick(p)}><PlacePicture shows={() => shown.current?.steps} doc={doc} place={p} look={doc.pages[0].paper.color} /></button><span>{p.name ?? `Written ${ago(p.last)}`}</span></li>
      ))}</ol>
      {places && !places.length && <p className="quiet">Nothing is written on this whiteboard yet.</p>}
      <div className="row end">{onBack && <button className="plain" onClick={onBack}><ChevronLeft size={17} strokeWidth={1.75} />Back</button>}{!onBack && <button className="plain" onClick={onClose}>Cancel</button>}</div>
    </Dialog>
  );
}
