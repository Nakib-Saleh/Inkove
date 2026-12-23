// Actions on folders, notebooks and pages, used by the sidebar and the folder view.
import { Suspense, useState } from 'react';
import { ArrowRightLeft, Columns2, Copy, FileDown, FileText, FileType, FileUp, Folder, FolderPlus, Home, LayoutTemplate, Link2, Notebook, NotebookPen, Pencil, Signature, SquarePen, Table2, Trash2 } from 'lucide-react';
import { canMove, childrenOf, create, duplicate, fits, getItem, inTemplate, move, rename, restore, trash, useItems, withContents } from '../data/library';
import type { Item } from '../data/types';
import { beside, go, routeNow, type Route } from '../route';
import { confirm, Dialog, Menu, notify, part, prompt, type Anchor } from './bits';
import { useDeskItems } from './Desk';
import { InkDialog } from './InkStyles';
import { ExportDialog, pickFiles } from './pdf';
import { openTemplates } from './ask-template';

const LinkedDialog = part(() => import('./LinkedFrom'));

export const nameOf = (item: Item) => item.title || 'Untitled';
export const routeOf = (item: Item): Route => ({ at: item.kind, id: item.id });
export function ItemIcon({ item, size = 17 }: { item: Item; size?: number }) {
  const Icon = item.kind === 'folder' ? Folder : item.kind === 'page' ? FileText : item.kind === 'base' ? Table2 : item.pdf ? FileType : Notebook;
  return <Icon size={size} strokeWidth={1.75} />;
}

export async function newItem(kind: Item['kind'], parent: string | null) {
  if (kind === 'base') { go(routeOf((await import('../base/data')).makeBase(parent))); return; }
  if (kind !== 'folder') { go(routeOf(create(kind, parent))); return; }
  const title = await prompt('New folder', '', 'Create');
  if (title === null) return;
  const folder = create('folder', parent);
  rename(folder.id, title);
}
export async function askRename(item: Item) {
  const title = await prompt(`Rename ${item.template ? 'template' : item.kind === 'base' ? 'database' : item.kind}`, item.title);
  if (title !== null) rename(item.id, title);
}
/** Moves to the trash. `openId` is what is on screen, so we can leave it if it goes too. */
export function toTrash(item: Item, openId?: string | null) {
  const inside = withContents(item.id), books = inside.filter(i => i.kind === 'notebook').map(i => i.id);
  if (!books.length) { away(item, openId); return; }
  // Typed pages elsewhere can show pages of these notebooks.
  void import('../data/shown').then(async m => {
    const where = (await m.shownFrom(books)).filter(i => !inside.some(x => x.id === i.id));
    if (!where.length || await confirm('Move to trash?', `Pages of "${nameOf(item)}" are shown in ${m.namesOf(where)}. They show again when you restore it.`, 'Move to trash')) away(item, openId);
  }).catch((e: unknown) => { console.error(e); away(item, openId); });
}
function away(item: Item, openId?: string | null) {
  const leaves = !!openId && withContents(item.id).some(i => i.id === openId);
  trash(item.id);
  const around = getItem(item.parent);
  if (leaves) go(around ? routeOf(around) : { at: 'folder', id: null });
  notify(`"${nameOf(item)}" moved to trash`, { label: 'Undo', run: () => restore(item.id) });
}

async function saveAsTemplate(item: Item) {
  const { copyItem } = await import('../data/copy'), made = await copyItem(item.id, { parent: null, template: true });
  if (made) notify(`"${nameOf(item)}" is now under Templates`, { label: 'Show', run: () => openTemplates({ parent: item.parent }) });
}

export function ItemMenu({ item, anchor, openId, onClose, onMove, onExport, onInk, onLinks }: { item: Item; anchor: Anchor; openId?: string | null; onClose: () => void; onMove: () => void; onExport: () => void; onInk: () => void; onLinks: () => void }) {
  const fromTemplate = { label: 'New from template…', icon: LayoutTemplate, run: () => openTemplates({ parent: item.id, pages: item.kind === 'page' }) }, desk = useDeskItems(item), now = routeNow();
  return (
    <Menu anchor={anchor} onClose={onClose} items={[
      ...(item.kind === 'folder' ? [
        { label: 'New page inside', icon: SquarePen, run: () => void newItem('page', item.id) }, fromTemplate,
        { label: 'New notebook inside', icon: NotebookPen, run: () => void newItem('notebook', item.id) },
        { label: 'New database inside', icon: Table2, run: () => void newItem('base', item.id) },
        { label: 'Import files here', icon: FileUp, run: () => pickFiles(item.id) },
        { label: 'New folder inside', icon: FolderPlus, run: () => void newItem('folder', item.id) }, null,
      ] : item.kind === 'page' ? [{ label: 'New page inside', icon: SquarePen, run: () => void newItem('page', item.id) }, fromTemplate, { label: 'New notebook inside', icon: NotebookPen, run: () => void newItem('notebook', item.id) }, { label: 'New database inside', icon: Table2, run: () => void newItem('base', item.id) }, { label: 'Handwriting style…', icon: Signature, run: onInk }, null] : []),
      { label: 'Rename', icon: Pencil, run: () => void askRename(item) },
      ...(item.template ? [] : [{ label: 'Move to…', icon: ArrowRightLeft, run: onMove }]),
      ...(item.kind !== 'folder' ? [{ label: 'Duplicate', icon: Copy, run: () => void duplicate(item.id) }, ...(inTemplate(item) ? [] : [{ label: 'Save as template', icon: LayoutTemplate, run: () => void saveAsTemplate(item) }]), { label: item.kind !== 'notebook' ? 'Export as Markdown' : 'Export as PDF', icon: FileDown, run: onExport }] : []),
      ...(item.kind === 'notebook' || item.kind === 'base' ? [{ label: 'Linked from…', icon: Link2, run: onLinks }] : []),   // a page shows it below its text
      ...(item.kind === 'notebook' && now.at === 'page' && now.book !== item.id ? [{ label: 'Open beside this page', icon: Columns2, run: () => beside(now.id, item.id) }] : []),
      ...desk,
      null,
      { label: 'Move to trash', icon: Trash2, danger: true, run: () => toTrash(item, openId) },
    ]} />
  );
}

/** The menu and the "Move to" window for one item, opened with `open(item, anchor)`. */
export function useItemMenu(openId?: string | null) {
  const [menu, setMenu] = useState<{ item: Item; anchor: Anchor } | null>(null), [moving, setMoving] = useState<Item | null>(null), [exporting, setExporting] = useState<Item | null>(null), [inking, setInking] = useState<string | null>(null), [links, setLinks] = useState<string | null>(null);
  return {
    open: (item: Item, anchor: Anchor) => setMenu(m => m?.item.id === item.id ? null : { item, anchor }),
    element: <>
      {menu && <ItemMenu {...menu} openId={openId} onClose={() => setMenu(null)} onMove={() => setMoving(menu.item)} onExport={() => setExporting(menu.item)} onInk={() => setInking(menu.item.id)} onLinks={() => setLinks(menu.item.id)} />}
      {links && <Suspense fallback={null}><LinkedDialog id={links} onClose={() => setLinks(null)} /></Suspense>}
      {inking && <InkDialog id={inking} onClose={() => setInking(null)} />}
      {exporting && <ExportDialog item={exporting} onClose={() => setExporting(null)} />}
      {moving && <MoveDialog item={moving} onClose={() => setMoving(null)} />}
    </>,
  };
}

function MoveDialog({ item, onClose }: { item: Item; onClose: () => void }) {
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
