// Asks the worker that writes pictures and PDFs. Loaded when the first one is written.
import { privateFolder, putFile, storing } from './files';
import type { Job } from './keeper-worker';
import { Sha256 } from './sha256';

let worker: Worker | undefined, asked = 0, rest = 0;
const waiting = new Map<number, { ok: (out: unknown) => void; fail: (error: Error) => void; timer: number }>();
function stop(why: string) {
  worker?.terminate(); worker = undefined;
  for (const w of waiting.values()) { clearTimeout(w.timer); w.fail(new Error(why)); }
  waiting.clear();
}
async function ask<T>(job: Job, move: Transferable[] = []): Promise<T> {
  await privateFolder();   // there is none in a private window, or in an old browser
  if (!worker) {
    worker = new Worker(new URL('./keeper-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { n, out, error } }: MessageEvent<{ n: number; out?: unknown; error?: string }>) => {
      const w = waiting.get(n);
      if (!w) return;
      waiting.delete(n); clearTimeout(w.timer);
      if (error === undefined) w.ok(out); else w.fail(new Error(error));
      // With nothing to do it stops, and then takes no memory.
      window.clearTimeout(rest); if (!waiting.size) rest = window.setTimeout(() => stop('Stopped'), 20_000);
    };
    worker.onerror = e => stop(`The part of Inkove that stores files could not work: ${e.message}`);
  }
  window.clearTimeout(rest);
  return new Promise((ok, fail) => {
    // Long enough for a slow device. Without an answer by then, the file is kept in the database instead.
    const timer = window.setTimeout(() => stop('Storing the file took too long'), 30_000 + ('data' in job && job.data instanceof Blob ? job.data.size / 2000 : 0));
    waiting.set(++asked, { ok: ok as (out: unknown) => void, fail, timer });
    worker!.postMessage({ n: asked, job }, move);
  });
}

/** Writes a whole file. */
export const put = (id: string, data: Blob | ArrayBuffer) => ask<boolean>({ do: 'put', id, data: new Blob([data]) });
/** The id for a file, made from its contents, without having all of it in memory. */
export const idOf = async (data: Blob) => (await ask<string>({ do: 'sum', data })).slice(0, 40);

/** What a picture or PDF is called and how big it is. A PDF has no type. `sum` is what the sender says its SHA-256 is, if it knows. */
export interface About { name: string; type?: string; password?: string; size: number; sum?: string }
/** What came of files where they can't be written piece by piece. It is lost when the app closes. */
const held = new Map<string, { parts: ArrayBuffer[]; sum: Sha256 }>();
/**
 * A picture or PDF that comes in pieces. What is here of it stays when it breaks off, also when the app closes, and the
 * next try goes on from there.
 */
export async function arriving(id: string) {
  let mem = held.get(id), got = mem?.sum.size ?? 0;
  if (!mem) try { got = await ask<number>({ do: 'have', id }); } catch { held.set(id, mem = { parts: [], sum: new Sha256() }); }
  return {
    /** How much of it is here. */
    get got() { return got; },
    async add(data: ArrayBuffer) {
      if (mem) { mem.parts.push(data); got = mem.sum.add(new Uint8Array(data)).size; } else got = await ask<number>({ do: 'add', id, at: got, data }, [data]);
    },
    async restart() { got = 0; if (mem) held.set(id, mem = { parts: [], sum: new Sha256() }); else await ask({ do: 'drop', id }); },
    /** Keeps it, once all of it is here. False when it is not what it should be: then it has to come again. */
    async done({ size, sum, ...about }: About): Promise<boolean> {
      const is = mem ? mem.sum.end() : await ask<string>({ do: 'end', id });
      if (!is.startsWith(id) && is !== sum) { await this.restart(); return false; }
      const contents = mem && { id, ...about, data: await new Blob(mem.parts).arrayBuffer() };
      const ok = await storing(tx => putFile(tx, { id, ...about, size, at: contents ? 'db' : 'own', came: Date.now(), got: true }, contents ?? null));
      held.delete(id);
      return ok;
    },
  };
}
export type Arriving = Awaited<ReturnType<typeof arriving>>;
