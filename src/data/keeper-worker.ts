// Writes pictures and PDFs to the browser's private folder, on a thread of its own, so that the pen never waits for a big
// file. It does one thing after another, in the order it was asked, and never holds a whole big file in memory.
import { Sha256 } from './sha256';

/** Writing in place, which only workers can do, and TypeScript only knows there. Older versions of Safari give promises for some of these. */
interface InPlace { write(data: ArrayBuffer, at: { at: number }): number; truncate(size: number): void | Promise<void>; getSize(): number | Promise<number>; flush(): void | Promise<void>; close(): void | Promise<void> }
type Handle = FileSystemFileHandle & { createSyncAccessHandle(): Promise<InPlace> };
export type Job =
  /** The SHA-256 of something. */
  | { do: 'sum'; data: Blob }
  /** Writes a whole file. */
  | { do: 'put'; id: string; data: Blob }
  /** How much there is of a file that comes in pieces, and whether pieces can be written here. */
  | { do: 'have'; id: string }
  /** Adds the next piece to it. Gives how much there is now. */
  | { do: 'add'; id: string; at: number; data: ArrayBuffer }
  /** All of it is here: gives its SHA-256. */
  | { do: 'end'; id: string }
  | { do: 'drop'; id: string };

const PIECE = 4 << 20;
const folder = navigator.storage.getDirectory().then(d => d.getDirectoryHandle('files', { create: true }));
async function inPlace<T>(id: string, work: (h: InPlace) => Promise<T>): Promise<T> {
  const h = await (await (await folder).getFileHandle(id, { create: true }) as Handle).createSyncAccessHandle();
  try { return await work(h); } finally { await h.close(); }
}
function write(h: InPlace, data: ArrayBuffer, at: number) { if (h.write(data, { at }) !== data.byteLength) throw new Error('Not all of it was written'); }
const read = async (id: string) => (await folder).getFileHandle(id).then(h => h.getFile(), () => null);
async function sumOf(data: Blob) {
  const sum = new Sha256();
  for (let at = 0; at < data.size; at += PIECE) sum.add(new Uint8Array(await data.slice(at, at + PIECE).arrayBuffer()));
  return sum;
}
/** Files that are coming in pieces, with the sum of what is here of them. */
const coming = new Map<string, Sha256>();
async function begun(id: string) {
  let sum = coming.get(id);
  if (!sum) { const f = await read(id); coming.set(id, sum = f ? await sumOf(f) : new Sha256()); }
  return sum;
}
const drop = async (id: string) => { coming.delete(id); await (await folder).removeEntry(id).catch(() => {}); };

async function run(job: Job): Promise<unknown> {
  switch (job.do) {
    case 'sum': return (await sumOf(job.data)).end();
    case 'put': {
      const { id, data } = job, { size } = data, there = await read(id);
      // It is here already, for example in another notebook. Writing over it would disturb whoever is reading it.
      if (there?.size === size && (await sumOf(there)).end().startsWith(id)) return true;
      coming.delete(id);
      try {
        await inPlace(id, async h => {
          await h.truncate(0);
          for (let at = 0; at < size; at += PIECE) write(h, await data.slice(at, at + PIECE).arrayBuffer(), at);
          await h.flush();
          if (await h.getSize() !== size) throw new Error('Not all of it was written');
        });
      } catch (error) { await drop(id); throw error; }
      return true;
    }
    case 'have': {
      const { size } = await begun(job.id);
      await inPlace(job.id, async () => {});   // fails where files can be made but not written. Then the pieces are kept elsewhere
      return size;
    }
    case 'add': {
      const sum = await begun(job.id);
      if (sum.size !== job.at) throw new Error('Not the next piece');
      try {
        await inPlace(job.id, async h => {
          if (await h.getSize() !== job.at) throw new Error('What was here of it has changed');
          write(h, job.data, job.at);
        });
      } catch (error) { await drop(job.id); throw error; }
      return sum.add(new Uint8Array(job.data)).size;
    }
    case 'end': {
      const sum = await begun(job.id);
      coming.delete(job.id);
      if ((await read(job.id))?.size !== sum.size) { await drop(job.id); throw new Error('Not all of it is there'); }
      return sum.end();
    }
    case 'drop': return drop(job.id);
  }
}
let queue: Promise<unknown> = Promise.resolve();
onmessage = ({ data: { n, job } }: MessageEvent<{ n: number; job: Job }>) => {
  queue = queue.then(() => run(job)).then(out => postMessage({ n, out }), (error: unknown) => postMessage({ n, error: String(error) }));
};
