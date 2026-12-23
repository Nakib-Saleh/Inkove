// The list of pages, notebooks and databases to link to, opened with [[ or @ while typing.
import { useEffect, useMemo } from 'react';
import { FileText, FileType, Notebook, Plus, Table2 } from 'lucide-react';
import { baseOf, create, folderOf, getItem, rename, trail, useItems } from '../data/library';
import type { Item } from '../data/types';
import type { EditorNow, PageEditor } from '../text/editor';
import { linkable } from '../text/links';
import { follow } from '../route';
import { BlockMenu, type Choice } from './BlockMenu';
import { notify } from './bits';
import { nameOf, routeOf } from './items';

const MOST = 40;   // more than anyone looks through: typing finds the rest
const iconOf = (i: Item) => i.kind === 'page' ? FileText : i.kind === 'base' ? Table2 : i.pdf ? FileType : Notebook;

export function LinkPicker({ link, item, editor }: { link: NonNullable<EditorNow['link']>; item: Item; editor: PageEditor }) {
  const all = useItems(), things = useMemo(() => linkable().filter(i => i.id !== item.id).map(i => ({ i, name: nameOf(i).toLowerCase(), row: !!baseOf(i) })), [all, item.id]);
  const name = link.text.trim(), found = useMemo(() => {
    const want = name.toLowerCase(), words = want.split(/\s+/);
    if (!want) return things.filter(x => !x.row).slice(0, MOST).map(x => x.i);
    const rank = (n: string) => n.startsWith(want) ? 0 : n.includes(` ${want}`) ? 1 : words.every(w => n.includes(w)) ? 2 : 3, sorted: Item[][] = [[], [], [], [], [], []];
    // Rows of databases only show when they are looked for, and after the pages that fit as well: there can be hundreds.
    for (const x of things) sorted[rank(x.name) * 2 + (x.row ? 1 : 0)]?.push(x.i);
    return sorted.flat().slice(0, MOST);
  }, [things, name]);
  // An @ that turns out to be part of a sentence: the list goes away by itself.
  const prose = link.sign === '@' && !found.length && /\s/.test(name);
  useEffect(() => { if (prose) editor.closeSlash(); }, [prose, editor]);
  if (prose) return null;
  const add = () => {
    // Beside this page, not in it. Next to a database's rows it would become a row, so then in the folder.
    const parent = getItem(item.parent), page = create('page', item.template ? null : parent?.kind === 'base' ? folderOf(item) : item.parent);
    if (name) rename(page.id, name);
    editor.pickLink(getItem(page.id)!);
    notify(`"${nameOf(getItem(page.id)!)}" was made`, { label: 'Open', run: () => follow(routeOf(page), item.id) });
  };
  const list: Choice[] = [
    ...found.map((i): Choice => ({ id: i.id, label: nameOf(i), hint: '', words: '', where: (baseOf(i) ? [baseOf(i)!] : trail(i)).map(nameOf).join(' / '), icon: iconOf(i), run: () => editor.pickLink(i) })),
    { id: 'new', label: name ? `New page “${name}”` : 'New page', hint: '', words: '', icon: Plus, run: add },
  ];
  return <BlockMenu label="Link to" rect={link.rect} list={list} keys={f => { editor.slashKey = f; }} onPick={c => c.run(editor)} onClose={() => editor.closeSlash()} />;
}
