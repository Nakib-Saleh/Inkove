// Small copies of big pictures, and of the first page of PDFs. They show while the file itself is not on this device, and go to
// Drive with it, so that a device that never had it shows something too.
import { thumbOf } from '../pdf/pdf';
import { database } from './db';
import { storedFile } from './files';
import type { ThumbRec } from './types';

/** A smaller file always stays on every device: a small copy of it would hardly take less. */
export const SMALL = 100_000;
const SIDE = 480;   // pixels, of the longer side

/** The small copy of a file that is here. It is made when there is none yet. Null for a small file, and when it can't be made. */
export async function smallOf(id: string): Promise<ThumbRec | null> {
  const f = await storedFile(id), db = await database();
  if (!f || f.size < SMALL) return null;
  if (!f.type) {   // a PDF
    if (!await db.getKey('thumbs', `${id}:1`)) (await thumbOf({ file: id, page: 1, w: 0, h: 0 }))?.close();
    return await db.get('thumbs', `${id}:1`) ?? null;
  }
  const there = await db.get('thumbs', id);
  if (there) return there;
  const url = URL.createObjectURL(f.blob()), img = new Image(), c = document.createElement('canvas');
  try {
    img.src = url; await img.decode();
    const { naturalWidth: w, naturalHeight: h } = img, k = Math.min(1, SIDE / Math.max(w, h)), ctx = c.getContext('2d')!;
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);   // a JPEG has no see-through parts
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, c.width, c.height);
    const jpeg = w && h ? await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.7)) : null;
    if (!jpeg) return null;
    const rec: ThumbRec = { id, data: await jpeg.arrayBuffer(), w, h };
    await db.put('thumbs', rec).catch(() => {});   // no room to keep it: it can be made again
    return rec;
  } catch { return null; } finally { c.width = c.height = 0; URL.revokeObjectURL(url); }
}
