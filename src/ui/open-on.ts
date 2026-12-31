// Asks another device to open something, and says here what came of it.
import { database } from '../data/db';
import type { Win } from '../data/window-id';
import type { Item, StrokeRec } from '../data/types';
import { moved } from '../ink/ink';
import type { ToPut } from '../sync/desk';
import { boxOf } from '../text/ink-piece';
import type { PeerState } from '../sync/status';
import { notify } from './bits';
import { isOpen } from './here';
import { nameOf } from './items';

let latest = 0;
export async function openOn({ device, name, desk }: PeerState, item: Item) {
  const { id, kind } = item, what = `"${nameOf(item)}"`, at = isOpen(id)?.where(), mine = ++latest;   // where it is now, before anything moves
  if (kind === 'folder') return;
  if (!desk) { notify(`Update Inkove on ${name} first: close it there and open it again.`); return; }
  const [{ ask }, text] = await Promise.all([import('../sync/engine'), kind === 'page' && database().then(db => db.getKey('docs', id))]);
  // It mostly answers at once. Only when it doesn't, say what is going on.
  const slow = setTimeout(() => notify(`Opening on ${name}…`, undefined, 'busy'), 400);
  ask(device, { do: 'open', kind, id, ...(text && { text: true as const }), ...(at && { at }) }, said => {
    clearTimeout(slow);
    if (mine !== latest) return;   // something else was asked for since
    if (said === 'waiting') { notify(`Waiting until ${what} is on ${name}…`, undefined, 'busy'); return; }
    notify({
      opened: `Opened on ${name}`, behind: `Opened on ${name}. Inkove is behind another window or tab there.`, asked: `${name} is in use, so it asks there first.`,
      missing: `${what} is not on ${name} yet. Try again in a moment.`, gone: `${what} is in the trash on ${name}.`,
      cannot: `Update Inkove on ${name} first: close it there and open it again.`, nowhere: `${what} could not be opened on ${name}.`,
      silent: `${name} didn't answer. Open Inkove on its screen, then try again.`,
    }[said]);
  });
}

/* ---------- sending something to the cursor there ---------- */
/** A part of a notebook page, shown live there; or handwriting, at the size it has on this screen. */
export type Sending = Win | StrokeRec[];
/** More than this would hold up syncing over the same connection. */
const MOST = 400_000;
const short = (v: number) => Math.round(v * 10) / 10;
function wishOf(what: Sending): ToPut | null {
  if (!Array.isArray(what)) {
    const { book, page, area: a, place } = what;
    return { do: 'put', window: { notebook: book, page, ...(a && { area: { x: a.x0, y: a.y0, w: a.x1 - a.x0, h: a.y1 - a.y0 } }), ...(place && { place }) } };
  }
  const b = boxOf(what);
  if (!b) return null;
  const x = b.x0, y = b.y0;   // from (0, 0): the box holds how wide the lines are
  const strokes = what.map(({ pen, color, size, src, turn, shape, fill, link, pts }) => ({ pen, color, size: short(size), pts: Array.from(moved(pts, -x, -y), short), ...(src && { src }), ...(turn && { turn }), ...(shape && { shape }), ...(fill && { fill }), ...(link && { link }) }));
  return { do: 'put', ink: { w: Math.ceil(b.x1 - x), h: Math.ceil(b.y1 - y), strokes: strokes as unknown as StrokeRec[] } };
}
let sent = 0;
/** Puts it at the cursor of the page that is open on the other device, and says here what came of it. */
export async function sendTo({ device, name, desk }: PeerState, what: Sending | null) {
  const wish = what && wishOf(what), mine = ++sent;
  if (!wish) return;
  if (desk < 2) { notify(`Update Inkove on ${name} first: close it there and open it again.`); return; }
  if (JSON.stringify(wish).length > MOST) { notify('That is too much to send at once. Choose less, or move it to a notebook and send a part of its page.'); return; }
  const { ask } = await import('../sync/engine'), part = wish.window ? 'the notebook page' : 'it';
  const slow = setTimeout(() => notify(`Sending to ${name}…`, undefined, 'busy'), 400);
  ask(device, wish, said => {
    clearTimeout(slow);
    if (mine !== sent) return;
    if (said === 'waiting') { notify(`Waiting until the notebook page is on ${name}…`, undefined, 'busy'); return; }
    notify({
      opened: `Put on ${name}, at the cursor`, behind: `Put on ${name}. Inkove is behind another window or tab there.`, asked: `Put on ${name}, at the cursor`,
      missing: `${part[0].toUpperCase()}${part.slice(1)} is not on ${name} yet. Try again in a moment.`, gone: `The notebook is in the trash on ${name}.`,
      cannot: `Update Inkove on ${name} first: close it there and open it again.`, nowhere: `No typed page is open on ${name}. Open one there, put the cursor where it should go, and send it again.`,
      silent: `${name} didn't answer. Open Inkove on its screen, then try again.`,
    }[said]);
  });
}
