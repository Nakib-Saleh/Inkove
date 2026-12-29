// Makes slide decks for the tests, so that no PDF files have to be kept in the project.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { degrees, PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

const folder = mkdtempSync(join(tmpdir(), 'inkove-decks-'));
/** Slides with a title, some lines of text and a coloured box. `odd` adds a turned page, a cropped page and an upright one. */
export async function deck(name, slides, { odd = false, password } = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fill = (page, title, w = 960, h = 540, dx = 0, dy = 0) => {
    page.drawRectangle({ x: dx, y: dy, width: w, height: h, color: rgb(1, 1, 1) });
    page.drawRectangle({ x: dx + w - 200, y: dy + 60, width: 140, height: 120, color: rgb(0.13, 0.46, 0.79) });
    page.drawText(title, { x: dx + 60, y: dy + h - 90, size: 40, font: bold });
    ['The work done by a force', 'Kinetic energy is one half m v squared', 'Power is work divided by time'].forEach((line, i) => page.drawText(line, { x: dx + 60, y: dy + h - 170 - i * 44, size: 24, font }));
  };
  for (let i = 1; i <= slides; i++) fill(doc.addPage([960, 540]), `Lecture 3, slide ${i}`);
  if (odd) {
    const turned = doc.addPage([540, 960]);   // stored sideways, shown as a wide page
    turned.setRotation(degrees(90));
    turned.drawRectangle({ x: 0, y: 0, width: 540, height: 960, color: rgb(1, 0.97, 0.9) });
    turned.drawText('Turned page', { x: 100, y: 60, size: 40, font: bold, rotate: degrees(90) });
    const cropped = doc.addPage([1160, 740]);   // only the middle is meant to be seen
    cropped.drawRectangle({ x: 0, y: 0, width: 1160, height: 740, color: rgb(1, 0, 0) });
    fill(cropped, 'Cropped page', 960, 540, 100, 100);
    cropped.setCropBox(100, 100, 960, 540);
    fill(doc.addPage([595, 842]), 'Upright page', 595, 842);
  }
  if (password !== undefined) doc.encrypt({ userPassword: password, ownerPassword: `${password}-owner` });
  const path = join(folder, name);
  writeFileSync(path, await doc.save());
  return path;
}

/** Slides that take work to draw: a large photo-like picture, many shapes and a page of small text. */
export async function heavyDeck(name, slides) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.TimesRoman), pictures = [];
  for (let k = 0; k < 6; k++) {
    const w = 1280, h = 720, rows = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; rows[i] = 128 + 100 * Math.sin(x / 90 + k); rows[i + 1] = 128 + 100 * Math.sin(y / 70 + x / 200); rows[i + 2] = (x * y / 900 + k * 40) & 255; }
    pictures.push(await doc.embedPng(png(w, h, rows)));
  }
  for (let i = 0; i < slides; i++) {
    const page = doc.addPage([960, 540]);
    page.drawImage(pictures[i % 6], { x: 480, y: 0, width: 480, height: 270, opacity: 0.8 });
    for (let k = 0; k < 250; k++) page.drawCircle({ x: 500 + k * 1.7, y: 400 + 80 * Math.sin(k / 9 + i), size: 5, color: rgb(k / 250, 0.4, 1 - k / 250), opacity: 0.5 });
    for (let k = 0; k < 34; k++) page.drawText(`Slide ${i + 1}, line ${k + 1}: the total energy of a closed system stays the same over time.`, { x: 30, y: 500 - k * 14, size: 10.5, font });
  }
  const path = join(folder, name);
  writeFileSync(path, await doc.save());
  return path;
}
/** The same slides in a PDF that is this many MB bigger, as one with many photos would be. */
export async function heavier(path, name, mb) {
  const doc = await PDFDocument.load(readFileSync(path)), to = join(folder, name);
  doc.context.register(doc.context.stream(randomBytes(mb << 20)));
  writeFileSync(to, await doc.save());
  return to;
}
/** A photo, as a PNG that doesn't get small: about 2 bytes for each pixel. */
export function photo(name, w, h) {
  const rows = Buffer.alloc((w * 3 + 1) * h), noise = randomBytes(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3, n = noise[y * w + x] & 31; rows[i] = 200 * x / w + n; rows[i + 1] = 90 + n; rows[i + 2] = 200 * y / h + n; }
  const path = join(folder, name);
  writeFileSync(path, png(w, h, rows));
  return path;
}
/** Any other file, in the same folder. */
export const file = (name, contents) => { const path = join(folder, name); writeFileSync(path, contents); return path; };
function png(w, h, rows) {
  const part = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))]);
}
