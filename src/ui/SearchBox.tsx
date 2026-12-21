import { useState } from 'react';
import { FileText, Folder, Notebook } from 'lucide-react';
import { inTrash, trail, useItems } from '../data/library';
import { go } from '../route';
import { Dialog } from './bits';
import { nameOf, routeOf } from './items';

export function SearchBox({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(''), [on, setOn] = useState(0), words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = useItems().filter(i => !inTrash(i) && words.every(w => nameOf(i).toLowerCase().includes(w))).sort((a, b) => b.updated - a.updated).slice(0, 12);
  const open = (i: number) => { if (found[i]) { onClose(); go(routeOf(found[i])); } };
  return (
    <Dialog title="Search" onClose={onClose} className="search">
      <input autoFocus type="search" placeholder="Find a notebook or folder" aria-label="Find a notebook or folder" value={text}
        onChange={e => { setText(e.target.value); setOn(0); }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') setOn(Math.min(found.length - 1, on + 1)); else if (e.key === 'ArrowUp') setOn(Math.max(0, on - 1));
          else if (e.key === 'Enter') open(on); else return;
          e.preventDefault();
        }} />
      <div className="picker">
        {found.map((item, i) => (
          <button key={item.id} className={i === on ? 'on' : ''} onClick={() => open(i)}>
            {item.kind === 'folder' ? <Folder size={17} strokeWidth={1.75} /> : item.pdf ? <FileText size={17} strokeWidth={1.75} /> : <Notebook size={17} strokeWidth={1.75} />}
            <span>{nameOf(item)}</span><em>{trail(item).map(nameOf).join(' / ')}</em>
          </button>
        ))}
        {!found.length && <p className="quiet">{text ? `Nothing is named "${text}".` : 'Your notebooks will appear here.'}</p>}
      </div>
    </Dialog>
  );
}
