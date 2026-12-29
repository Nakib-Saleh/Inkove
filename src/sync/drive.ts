// The few Google Drive calls that syncing needs, all inside Inkove's hidden folder.
import { accessToken, cloudBase, SignInAgain } from './google';

/** `sha256Checksum` is made by Drive from what it has, so it tells whether a file there is right without downloading it. */
export interface DriveFile { id: string; name: string; modifiedTime: string; size?: string; sha256Checksum?: string }
const FIELDS = 'id,name,modifiedTime,size,sha256Checksum';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export class Drive {
  private base = cloudBase();

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const url = path.startsWith('http') ? path : `${this.base}${path}`;
      const r = await fetch(url, { ...init, headers: { ...init.headers as Record<string, string>, Authorization: `Bearer ${await accessToken(attempt > 0)}` } });
      if (r.ok) return r;
      // An old key: get a new one and try again once. Busy: wait a little.
      if (r.status === 401 && attempt === 0) continue;
      const said = await r.text().catch(() => '');
      if (/storageQuota/i.test(said)) throw new Error('Google Drive is full. Syncing goes on once there is room again.');
      if ((r.status === 429 || r.status >= 500 || r.status === 403 && /rate|quota/i.test(said)) && attempt < 3) { await sleep(1000 * 2 ** attempt + Math.random() * 500); continue; }
      if (r.status === 401) throw new SignInAgain('Sign in to Google again.');
      throw new Error(`Google Drive said ${r.status}: ${said.slice(0, 200)}`);
    }
  }

  /** The files in Inkove's folder, or only those whose names start with `start`, those with exactly these names, or those that changed after `since`. */
  async list(start = '', names: string[] = [], since = 0): Promise<DriveFile[]> {
    const find = names.length ? names.map(n => `name = '${n}'`).join(' or ') : since ? `modifiedTime > '${new Date(since).toISOString().slice(0, 19)}'` : start && `name contains '${start}'`;
    const out: DriveFile[] = [];
    let page = '';
    do {
      const q = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '1000', fields: `nextPageToken,files(${FIELDS})`, ...(find && { q: find }), ...(page && { pageToken: page }) });
      const data = await (await this.call(`/drive/v3/files?${q}`)).json() as { files: DriveFile[]; nextPageToken?: string };
      out.push(...data.files);
      page = data.nextPageToken ?? '';
    } while (page);
    return out;
  }
  async read(id: string): Promise<ArrayBuffer> { return (await this.call(`/drive/v3/files/${id}?alt=media`)).arrayBuffer(); }
  /** A part of a file. Gives all of it when Drive doesn't want to cut it. A part that takes minutes is given up: the connection is gone. */
  async part(id: string, from: number, to: number): Promise<ArrayBuffer> {
    return (await this.call(`/drive/v3/files/${id}?alt=media`, { headers: { Range: `bytes=${from}-${to - 1}` }, signal: AbortSignal.timeout(180_000) })).arrayBuffer();
  }
  /** Adds a file. Large ones go up in one piece too, through Drive's way for big files. It says first how big it is, so that Drive can say no before it is sent. */
  async create(name: string, data: Uint8Array | ArrayBuffer | Blob, type = 'application/octet-stream'): Promise<DriveFile> {
    const start = await this.call(`/upload/drive/v3/files?uploadType=resumable&fields=${FIELDS}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(data instanceof Blob ? data.size : data.byteLength) },
      body: JSON.stringify({ name, parents: ['appDataFolder'], mimeType: type }),
    });
    const at = start.headers.get('Location');
    if (!at) throw new Error('Google Drive did not take the file');
    return (await this.call(at, { method: 'PUT', headers: { 'Content-Type': type }, body: data as BodyInit })).json() as Promise<DriveFile>;
  }
  async write(id: string, data: Uint8Array | string, type = 'application/json'): Promise<DriveFile> {
    return (await this.call(`/upload/drive/v3/files/${id}?uploadType=media&fields=${FIELDS}`, { method: 'PATCH', headers: { 'Content-Type': type }, body: data as BodyInit })).json() as Promise<DriveFile>;
  }
  async remove(id: string) { await this.call(`/drive/v3/files/${id}`, { method: 'DELETE' }).catch(e => { if (!String(e).includes(' 404')) throw e; }); }
  async account(): Promise<string> {
    const data = await (await this.call('/drive/v3/about?fields=user(emailAddress,displayName)')).json() as { user?: { emailAddress?: string; displayName?: string } };
    return data.user?.emailAddress ?? data.user?.displayName ?? '';
  }
}
