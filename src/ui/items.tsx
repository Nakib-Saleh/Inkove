// Actions on folders, notebooks and pages, used by the sidebar and the folder view.
import { Suspense, useState } from 'react';
import { ArrowRightLeft, Columns2, Copy, Eye, EyeOff, FileDown, FileText, FileType, FileUp, Folder, FolderPlus, FolderSync, Home, LayoutTemplate, Link2, Notebook, NotebookPen, Palette, Pencil, Pin, Presentation, Signature, SquarePen, Table2, Trash2 } from 'lucide-react';
import { canMove, childrenOf, create, duplicate, fits, getItem, inTemplate, move, rename, restore, trail, trash, update, useItems, withContents } from '../data/library';
import type { Item } from '../data/types';
import { beside, go, routeNow, type Route } from '../route';
import { confirm, Dialog, Menu, notify, part, prompt, type Anchor } from './bits';
import { useDeskItems } from './Desk';
import { spaceItems } from './space-menu';
import { InkDialog } from './InkStyles';
import { ExportDialog, pickFiles } from './pdf';
import { openTemplates } from './ask-template';
import { canLink } from '../folders/status';

const LinkedDialog = part(() => import('./LinkedFrom')), BookColors = part(() => import('./PageLook').then(m => ({ default: m.BookColors })));

export const nameOf = (item: Item) => item.title || 'Untitled';
/** The colour of a notebook's cover, when it has one. Anything that is not a colour is left out. */
export const bookColor = (item: Item) => item.kind === 'notebook' && typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : undefined;
export const routeOf = (item: Item): Route => ({ at: item.kind, id: item.id });
export function ItemIcon({ item, size = 17 }: { item: Item; size?: number }) {
  if (item.icon) return <span className="emoji" style={{ '--size': `${size}px`, width: size, height: size } as React.CSSProperties} aria-hidden>{item.icon}</span>;
  const Icon = item.kind === 'folder' ? Folder : item.kind === 'page' ? FileText : item.kind === 'base' ? Table2 : item.pdf ? FileType : item.board ? Presentation : Notebook, color = bookColor(item);
  return <Icon size={size} strokeWidth={1.75} style={color ? { color } : undefined} />;
}

export async function newItem(kind: Item['kind'] | 'board', parent: string | null) {
  if (kind === 'board') { go(routeOf(create('notebook', parent, { board: true }))); return; }
  if (kind === 'base') { go(routeOf((await import('../base/data')).makeBase(parent))); return; }
  if (kind !== 'folder') { go(routeOf(create(kind, parent))); return; }
  const title = await prompt('New folder', '', 'Create');
  if (title === null) return;
  const folder = create('folder', parent);
  rename(folder.id, title);
}
/** Everything that can be started, in one menu: in the sidebar, above a folder, and on the plus of a row. Inside a page there are no folders. */
export function NewMenu({ anchor, target, onClose, onPick = () => {} }: { anchor: Anchor; target: string | null; onClose: () => void; onPick?: () => void }) {
  const inPage = getItem(target)?.kind === 'page', done = (f: () => void) => () => { f(); onPick(); };
  return <Menu anchor={anchor} onClose={onClose} label="New" className="new-menu" items={[
    { label: 'Page', name: 'New page', icon: FileText, run: done(() => void newItem('page', target)) },
    { label: 'Notebook', name: 'New notebook', icon: NotebookPen, run: done(() => void newItem('notebook', target)) },
    { label: 'Whiteboard', name: 'New whiteboard', icon: Presentation, run: done(() => void newItem('board', target)) },
    { label: 'Database', name: 'New database', icon: Table2, run: done(() => void newItem('base', target)) },
    ...(inPage ? [] : [{ label: 'Folder', name: 'New folder', icon: FolderPlus, run: () => void newItem('folder', target) }]),
    null,
    { label: 'From a template…', name: 'New from template', icon: LayoutTemplate, run: done(() => openTemplates({ parent: target, pages: inPage })) },
    ...(inPage ? [] : [{ label: 'Import PDF or Markdown…', name: 'Import', icon: FileUp, run: done(() => pickFiles(target)) }]),
  ]} />;
}
export const pin = (item: Item) => update(item.id, { pinned: item.pinned ? null : Date.now() });

export async function askRename(item: Item) {
  const title = await prompt(`Rename ${item.template ? 'template' : item.kind === 'base' ? 'database' : item.board ? 'whiteboard' : item.kind}`, item.title);
  if (title !== null) rename(item.id, title);
}
/** Moves to the trash. `openId` is what is on screen, so we can leave it if it goes too. */
export function toTrash(item: Item, openId?: string | null) {
  const inside = withContents(item.id), books = inside.filter(i => i.kind === 'notebook').map(i => i.id);
  if (!books.length) { away(item, openId); return; }
  // Typed pages elsewhere can show pages of these notebooks.
  void import('../data/shown').then(async m => {
    const where = (await m.shownFrom(books)).filter(i => !inside.some(x => x.id === i.id));
    if (!where.length || await confirm('Move to trash?', `${item.board ? 'A part' : 'Pages'} of "${nameOf(item)}" ${item.board ? 'is' : 'are'} shown in ${m.namesOf(where)}. ${item.board ? 'It shows' : 'They show'} again when you restore it.`, 'Move to trash')) away(item, openId);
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

export function ItemMenu({ item, anchor, openId, onClose, onMove, onExport, onInk, onLinks, onColor, onLinked }: { item: Item; anchor: Anchor; openId?: string | null; onClose: () => void; onMove: () => void; onExport: () => void; onInk: () => void; onLinks: () => void; onColor: () => void; onLinked: () => void }) {
  const fromTemplate = { label: 'New from template…', icon: LayoutTemplate, run: () => openTemplates({ parent: item.id, pages: item.kind === 'page' }) }, desk = useDeskItems(item), now = routeNow();
  const inside = ([['notebook', 'notebook', NotebookPen], ['board', 'whiteboard', Presentation], ['base', 'database', Table2]] as const).map(([kind, name, icon]) => ({ label: `New ${name} inside`, icon, run: () => void newItem(kind, item.id) }));
  return (
    <Menu anchor={anchor} onClose={onClose} items={[
      ...(item.kind === 'folder' ? [
        { label: 'New page inside', icon: SquarePen, run: () => void newItem('page', item.id) }, fromTemplate,
        ...inside,
        { label: 'Import files here', icon: FileUp, run: () => pickFiles(item.id) },
        { label: 'New folder inside', icon: FolderPlus, run: () => void newItem('folder', item.id) }, null,
      ] : item.kind === 'page' ? [{ label: 'New page inside', icon: SquarePen, run: () => void newItem('page', item.id) }, fromTemplate, ...inside, { label: 'Handwriting style…', icon: Signature, run: onInk }, null] : []),
      ...(item.template ? [] : [{ label: item.pinned ? 'Unpin from the sidebar' : 'Pin to the sidebar', icon: Pin, run: () => pin(item) }]),
      { label: 'Rename', icon: Pencil, run: () => void askRename(item) },
      ...(item.kind === 'notebook' && !item.board && !item.template ? [{ label: 'Cover colour…', icon: Palette, run: onColor }] : []),
      ...(item.template ? [] : [{ label: 'Move to…', icon: ArrowRightLeft, run: onMove }]),
      ...(item.kind !== 'folder' ? [{ label: 'Duplicate', icon: Copy, run: () => void duplicate(item.id) }, ...(inTemplate(item) ? [] : [{ label: 'Save as template', icon: LayoutTemplate, run: () => void saveAsTemplate(item) }]), { label: item.kind !== 'notebook' ? 'Export as Markdown' : item.board ? 'Export…' : 'Export as PDF', icon: FileDown, run: onExport }] : []),
      ...(item.kind === 'notebook' || item.kind === 'base' ? [{ label: 'Linked from…', icon: Link2, run: onLinks }] : []),   // a page shows it below its text
      ...(item.kind === 'notebook' && now.at === 'page' && now.book !== item.id ? [{ label: 'Open beside this page', icon: Columns2, run: () => beside(now.id, item.id) }] : []),
      // A folder linked to one on the computer, where AI tools can work on its notes; and what they don't see.
      ...(item.kind === 'folder' && !item.template && (item.linked || canLink()) ? [{ label: item.linked ? 'Linked folder…' : 'Link to a folder on this computer…', icon: FolderSync, run: () => item.linked ? onLinked() : void linkIt(item) }] : []),
      ...(!item.template && trail(item).some(f => f.linked) ? [{ label: item.noAi ? 'Show to AI' : 'Hide from AI', icon: item.noAi ? Eye : EyeOff, run: () => hideFromAi(item) }] : []),
      ...desk,
      ...(item.template ? [] : spaceItems(item)),
      null,
      { label: 'Move to trash', icon: Trash2, danger: true, run: () => toTrash(item, openId) },
    ]} />
  );
}

const FolderLink = part(() => import('./FolderLink'));
const linkIt = async (item: Item) => (await import('./FolderLink')).linkFolder(item.id, item.title).catch((error: unknown) => { console.error(error); notify('The folder could not be linked.', undefined, 'problem'); });
function hideFromAi(item: Item) {
  update(item.id, { noAi: item.noAi ? null : true });
  notify(item.noAi ? `"${nameOf(item)}" is in the linked folder again` : `"${nameOf(item)}" is hidden from AI: its files leave the linked folder`);
}

/** The menu and the "Move to" window for one item, opened with `open(item, anchor)`. */
export function useItemMenu(openId?: string | null) {
  const [menu, setMenu] = useState<{ item: Item; anchor: Anchor } | null>(null), [moving, setMoving] = useState<Item | null>(null), [exporting, setExporting] = useState<Item | null>(null), [inking, setInking] = useState<string | null>(null), [links, setLinks] = useState<string | null>(null), [coloring, setColoring] = useState<{ item: Item; anchor: Anchor } | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  return {
    open: (item: Item, anchor: Anchor) => setMenu(m => m?.item.id === item.id ? null : { item, anchor }),
    element: <>
      {menu && <ItemMenu {...menu} openId={openId} onClose={() => setMenu(null)} onMove={() => setMoving(menu.item)} onExport={() => setExporting(menu.item)} onInk={() => setInking(menu.item.id)} onLinks={() => setLinks(menu.item.id)} onColor={() => setColoring(menu)} onLinked={() => setLinked(menu.item.id)} />}
      {linked && <Suspense fallback={null}><FolderLink id={linked} onClose={() => setLinked(null)} /></Suspense>}
      {coloring && <Suspense fallback={null}><BookColors item={coloring.item} anchor={coloring.anchor} onClose={() => setColoring(null)} /></Suspense>}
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
