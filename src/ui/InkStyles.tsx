// Where the pen writes on a typed page. It is chosen on a new page, and can be changed later.
import { PanelRight, PictureInPicture2, Signature, type LucideIcon } from 'lucide-react';
import { getItem, setInk, useItems } from '../data/library';
import type { InkStyle, Item } from '../data/types';
import { Dialog } from './bits';

const STYLES: { style: InkStyle; label: string; icon: LucideIcon; hint: string }[] = [
  { style: 'page', label: 'In the page', icon: Signature, hint: 'Write in any empty space. The text below moves down to make room.' },
  { style: 'beside', label: 'Beside it', icon: PanelRight, hint: 'Paper to the right of your text. Each note stays next to the part it is about.' },
  { style: 'popup', label: 'Pop-up', icon: PictureInPicture2, hint: 'A pad opens under your pen. Put it away, and it becomes a small picture.' },
];

export function InkStyles({ item }: { item: Item }) {
  const now = STYLES.find(s => s.style === (item.ink ?? 'page'))!;
  return (
    <section className="ink-styles" aria-label="Handwriting">
      <div className="choice" role="group" aria-label="Where handwriting goes">
        {STYLES.map(({ style, label, icon: Icon }) => <button key={style} aria-pressed={style === now.style} onClick={() => setInk(item.id, style)}><Icon size={17} strokeWidth={1.75} />{label}</button>)}
      </div>
      <p>{now.hint}</p>
    </section>
  );
}

export function InkDialog({ id, onClose }: { id: string; onClose: () => void }) {
  useItems();
  const item = getItem(id);
  return item ? (
    <Dialog title="Where handwriting goes" onClose={onClose} className="small">
      <InkStyles item={item} />
      <p className="quiet">What you already wrote stays where it is.</p>
      <div className="row end"><button className="solid" onClick={onClose}>Done</button></div>
    </Dialog>
  ) : null;
}
