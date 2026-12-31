// Adding PDFs and Markdown files to the library.
import type { Item } from '../data/types';
import { go } from '../route';
import { count, notify, prompt } from './bits';
import { routeOf } from './items';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

const isText = (f: File) => /\.(md|markdown|mdown|mkd|txt|zip)$/i.test(f.name);

/** Opens the file picker. It must be called directly from a tap. */
export function pickFiles(parent: string | null) {
  // The last type stands for any file. Without it, iPadOS can show .md files in grey.
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,.md,.markdown,.txt,.zip,application/pdf,text/markdown,text/plain,application/zip,image/*,application/octet-stream', multiple: true, hidden: true });
  input.onchange = () => { const files = [...input.files ?? []]; input.remove(); if (files.length) void addFiles(files, parent); };
  input.oncancel = () => input.remove();
  document.body.append(input);   // Safari can lose track of an input that is not on the page
  input.click();
}
let adding = false;
/** PDFs become notebooks. Markdown files become pages, with the pictures that were picked together with them. */
export async function addFiles(files: File[], parent: string | null) {
  const pdfs = files.filter(isPdf), texts = files.filter(isText);
  if (!pdfs.length && !texts.length) { notify(files.some(f => /\.pptx?$/i.test(f.name)) ? 'Save the slides as a PDF first, then add that.' : 'You can add PDFs, .md files and .zip files with .md files in them.'); return; }
  if (adding) { notify('Still adding the last files. Try again in a moment.'); return; }
  if (texts.length) {
    adding = true;
    let made: Item[] = [];
    try {
      notify(texts.length > 1 ? `Adding ${texts.length} files…` : `Adding ${texts[0].name}…`, undefined, 'busy');
      const { importFiles } = await import('../text/import');
      made = await importFiles(files.filter(f => !isPdf(f)), parent, (done, all) => { if (all > 5) notify(`Adding ${done} of ${all}…`, undefined, 'busy'); });
      notify(made.length > 1 ? `${count(made.length, 'item')} added` : null);
    } catch (e) { console.error(e); notify(e instanceof Error ? e.message : 'The files could not be added.', undefined, 'problem'); }
    adding = false;
    if (!pdfs.length) { if (made.length === 1) go(routeOf(made[0])); return; }
  }
  adding = true;
  const made: Item[] = [], failed: string[] = [];
  try {
    const { importPdf } = await import('../pdf/import');
    for (const [i, f] of pdfs.entries()) {
      notify(`Adding ${pdfs.length > 1 ? `${i + 1} of ${pdfs.length}: ` : ''}${f.name}…`, undefined, 'busy');
      try {
        const item = await importPdf(f, parent, wrong => prompt(wrong ? 'That password did not work' : `Password for "${f.name}"`, '', 'Open', 'password'));
        if (item) made.push(item);
      } catch (e) { console.error(e); failed.push(e instanceof Error ? e.message : `"${f.name}" could not be added.`); }
    }
    if (failed.length) notify(failed.join(' '), undefined, 'problem');
    else if (made.length > 1) notify(`${count(made.length, 'PDF')} added`);
    else notify(null);
  } catch (e) { console.error(e); notify('PDFs could not be opened. Close Inkove, open it again and retry.', undefined, 'problem'); }
  adding = false;
  if (made.length === 1 && pdfs.length === 1) go(routeOf(made[0]));
}
