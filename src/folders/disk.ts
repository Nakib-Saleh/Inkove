// The folder on the computer, as linked folders need it. `HandleDisk` is a real folder (Chrome and Edge); `MemoryDisk`
// stands in for one in the tests. Paths use / and never start with it. Like Windows, a name is the same in small and
// capital letters.

export interface Entry { path: string; size: number; time: number }
export interface Listing { files: Entry[]; dirs: string[] }
export interface Disk {
  /** Every file and folder, or null when there are too many for a folder of notes. */
  list(): Promise<Listing | null>;
  read(path: string): Promise<Blob>;
  /** How big a file is and when it was written last, or null when it isn't there. */
  stat(path: string): Promise<Entry | null>;
  /** Writes a file whole, making its folders. It is never seen half written. */
  write(path: string, data: Blob | string): Promise<Entry>;
  remove(path: string): Promise<void>;
  folder(dir: string): Promise<void>;
  /** Removes these folders when nothing is left in them, the deepest first. */
  prune(dirs: string[]): Promise<void>;
}

/** More than a folder of notes has: probably a whole drive or a code project. */
export const MOST_FILES = 3000;
const DEEPEST = 12;
/** Hidden folders, the files that apps keep while a file is open, and folders of code. */
const skipped = (name: string, dir: boolean) => name.startsWith('.') || name.startsWith('~$') || (dir && /^(node_modules|__pycache__)$/i.test(name));
const parts = (path: string) => path.split('/').filter(Boolean);

export class HandleDisk implements Disk {
  constructor(readonly root: FileSystemDirectoryHandle) {}
  private async dir(names: string[], create = false) {
    let at = this.root;
    for (const name of names) at = await at.getDirectoryHandle(name, { create });
    return at;
  }
  async list(): Promise<Listing | null> {
    const files: Entry[] = [], dirs: string[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, at: string, depth: number): Promise<boolean> => {
      const here: [string, FileSystemFileHandle][] = [], inner: [string, FileSystemDirectoryHandle][] = [];
      for await (const [name, h] of dir.entries()) {
        if (skipped(name, h.kind === 'directory')) continue;
        if (h.kind === 'directory') inner.push([name, h as FileSystemDirectoryHandle]); else here.push([name, h as FileSystemFileHandle]);
      }
      if (files.length + here.length > MOST_FILES) return false;
      const found = await Promise.all(here.map(async ([name, h]) => { try { const f = await h.getFile(); return { path: at + name, size: f.size, time: f.lastModified }; } catch { return null; } }));
      for (const f of found) if (f) files.push(f);
      for (const [name, h] of inner) {
        dirs.push(`${at}${name}/`);
        if (depth < DEEPEST && !await walk(h, `${at}${name}/`, depth + 1)) return false;
      }
      return true;
    };
    return await walk(this.root, '', 0) ? { files, dirs } : null;
  }
  async read(path: string) { const p = parts(path); return (await (await this.dir(p.slice(0, -1))).getFileHandle(p[p.length - 1])).getFile(); }
  async stat(path: string) {
    try { const f = await this.read(path); return { path, size: f.size, time: f.lastModified }; } catch (error) {
      if (error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'TypeMismatchError')) return null;
      throw error;
    }
  }
  async write(path: string, data: Blob | string): Promise<Entry> {
    const p = parts(path), file = await (await this.dir(p.slice(0, -1), true)).getFileHandle(p[p.length - 1], { create: true });
    const out = await file.createWritable();
    try { await out.write(data); await out.close(); } catch (error) { await out.abort().catch(() => {}); throw error; }
    const f = await file.getFile();
    return { path, size: f.size, time: f.lastModified };
  }
  async remove(path: string) {
    const p = parts(path);
    try { await (await this.dir(p.slice(0, -1))).removeEntry(p[p.length - 1]); } catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error; }
  }
  async folder(dir: string) { await this.dir(parts(dir), true); }
  async prune(dirs: string[]) {
    for (const d of [...new Set(dirs)].sort((a, b) => parts(b).length - parts(a).length)) {
      const p = parts(d);
      if (!p.length) continue;
      try {
        const dir = await this.dir(p);
        let empty = true;
        for await (const _ of dir.keys()) { empty = false; break; }
        if (empty) await (await this.dir(p.slice(0, -1))).removeEntry(p[p.length - 1]);
      } catch { /* gone already, or something is in it */ }
    }
  }
}

/** A folder in memory, for the tests. `now` gives the time a file was written. */
export class MemoryDisk implements Disk {
  files = new Map<string, { path: string; data: Blob; time: number }>();
  dirs = new Map<string, string>();
  constructor(public now = () => Date.now()) {}
  private name(path: string) { return path.toLowerCase(); }
  private within(path: string) {
    const p = parts(path);
    for (let i = 1; i < p.length; i++) {
      const d = `${p.slice(0, i).join('/')}/`;
      if (!this.dirs.has(this.name(d))) this.dirs.set(this.name(d), d);
    }
  }
  async list() {
    return { files: [...this.files.values()].map(f => ({ path: f.path, size: f.data.size, time: f.time })), dirs: [...this.dirs.values()] };
  }
  async read(path: string) { const f = this.files.get(this.name(path)); if (!f) throw new DOMException('Not found', 'NotFoundError'); return f.data; }
  async stat(path: string) { const f = this.files.get(this.name(path)); return f ? { path: f.path, size: f.data.size, time: f.time } : null; }
  async write(path: string, data: Blob | string) {
    const old = this.files.get(this.name(path)), blob = typeof data === 'string' ? new Blob([data]) : data, time = this.now();
    // Like Windows: a file written again keeps the name it had.
    this.files.set(this.name(path), { path: old?.path ?? path, data: blob, time });
    this.within(path);
    return { path: old?.path ?? path, size: blob.size, time };
  }
  async remove(path: string) { this.files.delete(this.name(path)); }
  async folder(dir: string) { this.within(`${dir}x`); }
  async prune(dirs: string[]) {
    for (const d of [...new Set(dirs)].sort((a, b) => parts(b).length - parts(a).length)) {
      const key = this.name(d), inside = (k: string) => k !== key && k.startsWith(key);
      if (![...this.files.keys()].some(inside) && ![...this.dirs.keys()].some(inside)) this.dirs.delete(key);
    }
  }
  /** What a file says, for the tests. */
  async text(path: string) { return (await this.read(path)).text(); }
}
