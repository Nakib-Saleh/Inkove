// A backup or an export needs whole pictures and PDFs, also those that are not on this device now. They come for as long as it
// takes, and leave again by themselves afterwards when this device has a limit.
import { checkSpace, comingNow, dropFiles, needFiles, onMoved } from './coming';
import { filesHere } from './files';

/** While someone holds this lock, nothing leaves this device. */
export const BORROWING = 'inkove-borrowing';
/** How it goes: how many are still to come of `all`, and how much is here of the one that is coming now. `skip` goes on without the rest. */
export interface Borrowing { left: number; all: number; got: number; size: number; skip: () => void }

/** How long to wait when nothing comes, and when one is coming but stands still. */
const QUIET = 12_000, STILL = 45_000;

/** Runs `work` once these are on this device, or as many of them as can be had now. `without` are the others. */
export async function borrow<T>(files: Iterable<string>, work: (without: Set<string>) => Promise<T>, tell: (b: Borrowing | null) => void = () => {}, stop?: AbortSignal): Promise<T> {
  let any = false;
  const run = async () => {
    const here = await filesHere(), left = new Set([...new Set(files)].filter(id => !here.has(id))), all = left.size;
    if (all) {
      any = true;
      let skipped = false, last = Date.now(), before = '';
      const came = onMoved(ids => { if (ids.some(id => left.has(id))) void filesHere().then(now => left.forEach(id => { if (now.has(id)) left.delete(id); })); });
      try {
        needFiles([...left], true);
        while (left.size && !skipped && !stop?.aborted) {
          const is = [...left].flatMap(id => { const c = comingNow(id); return c?.state === 'coming' && c.size ? c : []; })[0], now = `${left.size} ${is?.got}`;
          if (now !== before) { before = now; last = Date.now(); }
          if (Date.now() - last > (is ? STILL : QUIET)) break;
          tell({ left: left.size, all, got: is?.got ?? 0, size: is?.size ?? 0, skip: () => { skipped = true; } });
          await new Promise(r => setTimeout(r, 250));
        }
      } finally { came(); tell(null); if (left.size) dropFiles([...left]); }   // those that should be here anyway are asked for again by checkSpace
    }
    stop?.throwIfAborted();
    return work(left);
  };
  try { return await (navigator.locks ? navigator.locks.request(BORROWING, { mode: 'shared' }, run) as Promise<T> : run()); } finally { if (any) checkSpace(); }
}
