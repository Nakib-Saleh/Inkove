// How links between pages look and behave while a page is open: with an icon and the name that the item
// has now, and as one piece. The text itself is not touched, so a new name is not a change to the page.
// The name that is saved in the text stays there, without any width, and the present name stands after it.
import { DOMSerializer, Slice, type Node } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { allItems, baseOf, getItem, inTemplate, inTrash, onLibrary, trail } from '../data/library';
import { awayHref, changeLinks, homeHref, runsIn, targetOf, type Target } from '../data/links';
import type { DocJson, Item } from '../data/types';
import { schema } from './schema';

const m = schema.marks;
export const nameNow = (item: Item) => item.title || 'Untitled';
export const hrefOf = (item: Item) => `#/${item.kind}/${item.id}`;

/* ---------- things to link to ---------- */
/** Everything that can be linked to, the latest first. Not folders, templates, or what is in the trash. */
export const linkable = () => allItems().filter(i => i.kind !== 'folder' && !inTrash(i) && !inTemplate(i)).sort((a, b) => b.updated - a.updated);
/** The item with exactly this name, if there is one. */
export const byName = (name: string) => { const want = name.trim().toLowerCase(), found = want ? linkable().filter(i => i.title.toLowerCase() === want) : []; return found.find(i => !baseOf(i)) ?? found[0]; };
/** Links whose words are the name of what they link to show that name from now on, also when it changes. The others keep their words. */
export function enliven(doc: DocJson, title = (t: Target) => getItem(t.id)?.title): DocJson {
  const named = changeLinks(doc, r => { const name = title(r.target); return name && !r.times ? { href: r.href, title: name } : null; });
  return changeLinks(named, r => r.times ? null : { href: r.href, title: '' });
}

/* ---------- where the links are ---------- */
interface Piece { from: number; to: number; href: string; title: string; live: boolean }
const known = new WeakMap<Node, Piece[]>();
const NONE: Piece[] = [];
/** The links in one line. Lines never change, so each is looked at once. */
function inLine(line: Node): Piece[] {
  let out = known.get(line);
  if (out) return out;
  out = NONE;
  if (line.content.content.some(c => c.marks.some(x => x.type === m.link && targetOf(x.attrs.href)))) {
    out = [];
    const at = [0];
    line.forEach((c, pos) => { at.push(pos + c.nodeSize); });
    for (const r of runsIn((line.toJSON() as DocJson).content!)) {
      const from = at[r.from], size = (at[r.to] - from) / (r.times || 1);
      for (let i = 0; i < (r.times || 1); i++) out.push({ from: from + i * size, to: from + (i + 1) * size, href: r.href, title: r.title, live: r.times > 0 });
    }
  }
  known.set(line, out);
  return out;
}
function piecesIn(doc: Node): Piece[] {
  const out: Piece[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    for (const p of inLine(node)) out.push({ ...p, from: pos + 1 + p.from, to: pos + 1 + p.to });
    return false;
  });
  return out;
}

/* ---------- how they look ---------- */
/** What a link shows now: the kind picks the icon, and `gone` says why it can't be opened. */
function look(p: Piece) {
  const item = getItem(targetOf(p.href)!.id), gone = !item ? 'deleted' : inTrash(item) ? 'in the trash' : '';
  return { name: item ? nameNow(item) : p.title, gone, kind: item?.pdf ? 'pdf' : targetOf(p.href)!.at, path: item && !gone ? [...trail(item), item].map(nameNow).join(' / ') : '' };
}
function draw(p: Piece) {
  const { name, gone, kind, path } = look(p), dom = document.createElement('span');
  dom.className = `ref${gone ? ' gone-ref' : ''}`; dom.dataset.kind = kind; dom.textContent = name; dom.contentEditable = 'false'; dom.title = gone ? '' : path;
  if (gone) { const why = document.createElement('small'); why.textContent = ` (${gone})`; dom.append(why); }
  return dom;
}
function decorate(doc: Node, list: Piece[]) {
  return DecorationSet.create(doc, list.flatMap(p => {
    const l = look(p);
    if (p.live) return [Decoration.inline(p.from, p.to, { class: 'ref-text', 'aria-hidden': 'true' }), Decoration.widget(p.to, () => draw(p), { side: -1, key: JSON.stringify([p.href, l]), ignoreSelection: true })];
    return l.gone ? [Decoration.inline(p.from, p.to, { class: 'gone-ref', title: l.name ? `${l.name} (${l.gone})` : l.gone })] : [];
  }));
}

interface Shown { list: Piece[]; set: DecorationSet }
const key = new PluginKey<Shown>('links');
const shown = (doc: Node): Shown => { const list = piecesIn(doc); return { list, set: list.length ? decorate(doc, list) : DecorationSet.empty }; };
const live = (state: EditorState) => (key.getState(state)?.list ?? NONE).filter(p => p.live);

/* ---------- one piece ---------- */
/** An arrow away from a link, over one letter of the text beside it. The browser needs two presses there: its first one only leaves the hidden name. */
function beside(view: EditorView, e: KeyboardEvent, back: boolean, list: Piece[]) {
  const { state } = view, { selection: sel } = state, { head, $head } = sel, next = back ? $head.nodeBefore : $head.nodeAfter;
  if (!e.key.startsWith('Arrow') || e.ctrlKey || e.metaKey || e.altKey || (!e.shiftKey && !sel.empty) || !next?.isText || !list.some(x => (back ? x.from : x.to) === head)) return false;
  const letters = [...new Intl.Segmenter().segment(next.text!)], step = letters[back ? letters.length - 1 : 0].segment.length, to = back ? head - step : head + step;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, e.shiftKey ? sel.anchor : to, to)).scrollIntoView());
  return true;
}
function press(view: EditorView, e: KeyboardEvent) {
  const { state } = view, { selection: sel } = state;
  if (e.isComposing || !(sel instanceof TextSelection) || !['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return false;
  const back = e.key === 'Backspace' || e.key === 'ArrowLeft', { head } = sel, list = live(state), p = list.find(x => (back ? x.to : x.from) === head);
  if (!p) return beside(view, e, back, list);
  if (e.key === 'Backspace' || e.key === 'Delete') { if (!sel.empty) return false; view.dispatch(state.tr.delete(p.from, p.to).scrollIntoView()); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey || (!e.shiftKey && !sel.empty)) return false;
  const to = back ? p.from : p.to;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, e.shiftKey ? sel.anchor : to, to)).scrollIntoView());
  return true;
}
/** Typing right beside a link. Chrome would empty the hidden name while it puts the letter in, and the link would be gone. */
function letter(view: EditorView, e: InputEvent) {
  const { state } = view, { selection: sel } = state, text = e.data;
  if (e.inputType !== 'insertText' || e.isComposing || view.composing || !text || !(sel instanceof TextSelection) || !sel.empty || !live(state).some(p => p.from === sel.head || p.to === sel.head)) return false;
  const usual = () => view.state.tr.insertText(text).scrollIntoView();
  e.preventDefault();
  if (!view.someProp('handleTextInput', f => f(view, sel.from, sel.to, text, usual))) view.dispatch(usual());
  return true;
}
/** The cursor never stands inside a link, and one that was partly deleted goes as a whole. */
function whole(trs: readonly Transaction[], old: EditorState, state: EditorState) {
  const was = live(old), now = live(state);
  if (!was.length && !now.length) return null;
  const tr = state.tr;
  if (trs.some(t => t.docChanged) && !trs.some(t => t.getMeta('addToHistory') === false || t.getMeta('history$') || t.getMeta('paste'))) for (const p of was) {
    let { from, to } = p;
    for (const t of trs) { from = t.mapping.map(from, 1); to = t.mapping.map(to, -1); }
    if (to <= from || to - from >= p.to - p.from) continue;
    const left = tr.mapping.map(from), end = tr.mapping.map(to);
    if (state.doc.nodeAt(from)?.marks.some(x => x.type === m.link && x.attrs.href === p.href && x.attrs.title === p.title)) tr.delete(left, end);
  }
  const sel = tr.selection, inside = (pos: number) => now.find(p => tr.mapping.map(p.from) < pos && tr.mapping.map(p.to) > pos);
  if (sel instanceof TextSelection) {
    const a = inside(sel.anchor), h = inside(sel.head);
    if (a || h) {
      const start = (p: Piece) => tr.mapping.map(p.from), end = (p: Piece) => tr.mapping.map(p.to), before = old.selection.head, onward = sel.head >= sel.anchor;
      if (sel.empty) tr.setSelection(TextSelection.create(tr.doc, before <= start(h!) ? end(h!) : start(h!)));
      else tr.setSelection(TextSelection.create(tr.doc, a ? onward ? start(a) : end(a) : sel.anchor, h ? onward ? end(h) : start(h) : sel.head));
    }
  }
  return tr.docChanged || tr.selectionSet ? tr : null;
}

/* ---------- copying ---------- */
const changed = (slice: Slice, f: (doc: DocJson) => DocJson) => {
  if (!slice.size) return slice;
  let has = false;
  slice.content.descendants(c => { has ||= c.marks.some(x => x.type === m.link); return !has; });
  if (!has) return slice;
  const json = slice.toJSON() as { content: DocJson[]; openStart?: number; openEnd?: number };
  return Slice.fromJSON(schema, { ...json, ...f({ type: 'doc', content: json.content }) });
};
/** The present names, for what leaves the page. */
export const presentNames = (doc: DocJson) => changeLinks(doc, r => { const item = getItem(r.target.id); return item && r.times ? { text: nameNow(item), title: nameNow(item), href: r.href } : null; });
/** Links that also work outside the app. */
export const awayLinks = (slice: Slice) => changed(slice, d => changeLinks(d, r => ({ href: awayHref(r.href), title: '' })));
// Outside the app, a copied link is a normal web link that opens Inkove. Pasted here, it is one of ours again (see schema.ts).
const copier = new DOMSerializer(DOMSerializer.nodesFromSchema(schema), {
  ...DOMSerializer.marksFromSchema(schema),
  link: x => ['a', { href: awayHref(x.attrs.href as string), ...(x.attrs.title && { title: x.attrs.title as string }) }, 0],
});

/* ---------- the lists opened with / and with [[ or @ ---------- */
/** Where the sign was typed that opened a list. */
export interface Sign { from: number; sign: string }
/** What stands after the sign now, or null when the cursor left it. */
export function signNow({ doc, selection: { $from, empty } }: EditorState, on: Sign | null, dismissed: number) {
  if (!on || !empty || on.from >= doc.content.size || $from.pos <= on.from || $from.start() > on.from || on.from === dismissed) return null;
  const { from, sign } = on, text = doc.textBetween(from, $from.pos, '', ' '), fits = sign === '/' ? text.length < 24 && !/^\/\s|\s{2}/.test(text) : text.length < 90 && !/^@\s|\s{2}/.test(text);
  return text.startsWith(sign) && fits ? { from, to: $from.pos, sign, text: text.slice(sign.length) } : null;
}
/** Whether typing this opens the list of things to link to, or finishes [[Name]] when there is something with that name. */
export function linkTyped(state: EditorState, from: number, text: string, open: ReturnType<typeof signNow>): { opens?: Sign; picks?: Item } {
  const { $from, $to } = state.selection;
  if ($from.parent.type.spec.code || m.code.isInSet(state.storedMarks ?? $from.marks())) return {};
  const before = state.doc.textBetween($from.start(), from, '', ' ');
  if (open?.sign === '[[' && (text === ']' ? open.text.endsWith(']') : text === ']]')) {
    const picks = byName(open.text.replace(/\]$/, ''));
    if (picks && $from.pos === $to.pos) return { picks };
  }
  if (text === '@' && (!before || /[\s([]$/.test(before))) return { opens: { from, sign: '@' } };
  if (text === '[' && before.endsWith('[')) return { opens: { from: from - 1, sign: '[[' } };
  return text === '[[' ? { opens: { from, sign: '[[' } } : {};
}
/** Puts a link to an item in this place, with the cursor behind it. */
export function putLink(state: EditorState, item: Item, from: number, to: number) {
  const name = nameNow(item), end = from + name.length, tr = state.tr.replaceWith(from, to, schema.text(name, m.link.create({ href: hrefOf(item), title: name }).addToSet(state.doc.resolve(from).marks().filter(x => x.type !== m.link))));
  const next = tr.doc.resolve(end), after = next.parent.textBetween(next.parentOffset, next.parent.content.size, '', ' ');
  if (!/^[\s.,;:!?)\]]/.test(after)) tr.insertText(' ', end);
  return tr.setSelection(TextSelection.create(tr.doc, end + (/^[.,;:!?)\]]/.test(after) ? 0 : 1))).scrollIntoView();
}

/** `busy` is true while the pen is writing: then nothing on the page may move. */
export const linkPlugin = (busy: () => boolean) => new Plugin<Shown>({
  key,
  state: { init: (_, state) => shown(state.doc), apply: (tr, was, _, state) => tr.docChanged || tr.getMeta(key) ? shown(state.doc) : was },
  props: {
    decorations: state => key.getState(state)!.set,
    handleKeyDown: press,
    handleDOMEvents: { beforeinput: letter },
    clipboardSerializer: copier,
    transformCopied: slice => changed(slice, presentNames),
    transformPasted: slice => changed(slice, enliven),
    handlePaste(view, e) {   // the address of something in Inkove, copied from the address bar
      const text = e.clipboardData?.getData('text/plain').trim() ?? '', href = /\s/.test(text) ? '' : homeHref(text), t = href !== text ? targetOf(href) : null, item = t && getItem(t.id);
      if (!item || view.state.selection.$from.parent.type.spec.code || !view.state.selection.empty) return false;
      view.dispatch(view.state.tr.replaceSelectionWith(schema.text(nameNow(item), [m.link.create({ href, title: nameNow(item) })]), false).scrollIntoView().setMeta('paste', true));
      return true;
    },
  },
  appendTransaction: whole,
  view(view) {
    const names = () => { const { list } = key.getState(view.state)!; return list.length ? JSON.stringify(list.map(look)) : ''; };
    let now = names(), timer = 0;
    const follow = () => {
      clearTimeout(timer);
      if (view.isDestroyed || now === names()) return;
      if (busy()) { timer = window.setTimeout(follow, 300); return; }
      now = names();
      view.dispatch(view.state.tr.setMeta(key, true));
    };
    const stop = onLibrary(follow);
    return { update: (_, old) => { if (old.doc !== view.state.doc) now = names(); }, destroy: () => { clearTimeout(timer); stop(); } };
  },
});
