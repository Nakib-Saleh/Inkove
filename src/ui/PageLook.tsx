// The emoji and the cover of a typed page, as in Notion. Loaded the first time one of them is changed.
import { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { addPicture } from '../data/docs';
import { update } from '../data/library';
import type { Item } from '../data/types';
import { notify, Popover, type Anchor } from './bits';
import { pickPictures } from './NotebookView';
import './page-look.css';

/** Covers for typed pages: soft colours and gradients. */
const COVERS = [
  'linear-gradient(120deg, #a1c4fd, #c2e9fb)', 'linear-gradient(120deg, #fbc2eb, #a6c1ee)', 'linear-gradient(120deg, #fddb92, #d1fdff)', 'linear-gradient(120deg, #84fab0, #8fd3f4)',
  'linear-gradient(120deg, #f6d365, #fda085)', 'linear-gradient(120deg, #cfd9df, #e2ebf0)', '#e9e4da', '#d7e3ee', '#f1dcdc', '#dde8d5', '#3d4a52', '#202a3a',
];
const EMOJI = [...'📝📚📖📓📒📕📗📘📙🗒️🧮📐📏🔬🧪🧬🔭🌍🗺️🏛️⚖️💡🧠🎯✅⭐🔥❤️💼🗓️⏰📌📎✏️🖊️🎨🎵🎬📷💻⌨️📱🤖⚙️🔧🧩🏃🍎☕🌱🌙☀️🚀💰📈📊🔒✈️🏠🎓🗂️'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(m => m[0]);
/** One emoji, or nothing: what the emoji keyboard gives can be more than one character. */
const firstEmoji = (text: string) => text.match(/(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?|[\u{1F3FB}-\u{1F3FF}])*/u)?.[0] ?? null;

export function IconPicker({ item, anchor, onClose }: { item: Item; anchor: Anchor; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const set = (icon: string | null) => { update(item.id, { icon }); onClose(); };
  return (
    <Popover anchor={anchor} onClose={onClose} className="look icons" label="Page icon">
      <div className="look-head"><b>Icon</b>{item.icon && <button className="plain" onClick={() => set(null)}><Trash2 size={15} strokeWidth={1.75} />Remove</button>}</div>
      <div className="emoji-grid">{EMOJI.map(e => <button key={e} aria-label={`Icon ${e}`} aria-pressed={e === item.icon} onClick={() => set(e)}>{e}</button>)}</div>
      {/* Any other emoji, from the emoji keyboard of the iPad or the laptop. */}
      <input aria-label="Any emoji" placeholder="Or type any emoji here" value={typed} onChange={e => { const one = firstEmoji(e.target.value); if (one) set(one); else setTyped(e.target.value); }} />
    </Popover>
  );
}

export function CoverPicker({ item, anchor, onClose }: { item: Item; anchor: Anchor; onClose: () => void }) {
  const set = (cover: string | null) => { update(item.id, { cover }); onClose(); };
  const own = () => pickPictures(async ([file]) => {
    const src = await addPicture(file).catch(() => null);
    if (src) update(item.id, { cover: src }); else notify('This picture could not be added.');
  });
  return (
    <Popover anchor={anchor} onClose={onClose} className="look covers" label="Page cover">
      <div className="look-head"><b>Cover</b>{item.cover && <button className="plain" onClick={() => set(null)}><Trash2 size={15} strokeWidth={1.75} />Remove</button>}</div>
      <div className="cover-grid">{COVERS.map((c, i) => <button key={c} aria-label={`Cover ${i + 1}`} aria-pressed={c === item.cover} style={{ background: c }} onClick={() => set(c)} />)}</div>
      <button className="plain wide" onClick={() => { onClose(); own(); }}><ImagePlus size={16} strokeWidth={1.75} />Your own picture…</button>
    </Popover>
  );
}

/** Covers for notebooks, as on a shelf of real ones. */
const BOOK_COLORS = ['#35577f', '#2f6b5c', '#8b3b4b', '#b06c37', '#64568f', '#3d434c', '#c39b2b', '#d8d2c4'];

export function BookColors({ item, anchor, onClose }: { item: Item; anchor: Anchor; onClose: () => void }) {
  const set = (color: string | null) => { update(item.id, { color }); onClose(); };
  return (
    <Popover anchor={anchor} onClose={onClose} className="look" label="Cover colour">
      <div className="look-head"><b>Cover</b></div>
      <div className="cover-grid">{BOOK_COLORS.map(c => <button key={c} aria-label={`Cover colour ${c}`} aria-pressed={c === item.color} style={{ background: c }} onClick={() => set(c)} />)}</div>
      <button className="plain wide" aria-pressed={!item.color} onClick={() => set(null)}>Show its first page</button>
    </Popover>
  );
}
