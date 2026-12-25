// AGENTS.md and CLAUDE.md: how a linked folder works, for the AI that works in it. Claude Code reads CLAUDE.md, and most
// other tools (Antigravity, Codex, Cursor, Copilot) read AGENTS.md, so both get the same words. Inkove writes only the
// part between its two marks; what the owner writes above or below it stays.

const START = '<!-- inkove:start', END = '<!-- inkove:end -->';
/** Changes whenever the words below change, so that an older guide in a folder is brought up to date. */
export const GUIDE_VERSION = 2;

export function guide(folder: string) {
  const name = folder.replace(/[*_`[\]]/g, '') || 'Untitled';
  return `${START} v${GUIDE_VERSION}: Inkove writes this part and keeps it up to date. Your own notes above or below it stay. -->
# How this folder works (Inkove)

This folder is linked to the folder **"${name}"** in Inkove, the owner's app for typed pages and handwriting. Inkove keeps the two the same, both ways: a file you change here changes the note in Inkove within a few seconds, and it reaches the owner's iPad through sync. What the owner writes in Inkove shows up here.

The owner usually writes by hand, with a pen on an iPad. You can't see or change their pen strokes directly: you see them as pictures. You answer with typed text, and on notebook pages you can also draw, with ink of your own.

## What is in this folder

| What you see | What it is | Can you change it? |
|---|---|---|
| \`Name.md\` | A typed page. Its first line, \`# Name\`, is the page's name. | Yes |
| \`Name/\` next to \`Name.md\` | What belongs to the page "Name": its pictures, the pages inside it, and the notebook beside it | Add pages, notebooks and pictures in it. The pictures of handwriting are read-only. |
| \`Name.notebook.md\` | A notebook: paper the owner writes on by hand. This file lists its pages and the typed text on them. | Yes: add typed text, drawings, pages and pictures |
| \`Name.notebook/page-1.png\`, \`page-2.png\`… | How each page of that notebook looks now, with the handwriting | No, read-only |
| \`Name.database.md\` | A database, as a table | No, read-only |
| Any other folder | A folder in Inkove | Yes |
| \`AGENTS.md\`, \`CLAUDE.md\` | This guide | Only outside Inkove's part |

Inkove ignores all other files.

## Seeing the owner's handwriting

- On a typed page, handwriting shows as picture lines, like \`![Handwriting](Name/drawing-1a2b3c.png)\`. Open those pictures to read what was written.
  - \`drawing-…\` is a drawing, or lines written between the paragraphs.
  - \`note-…\` is handwriting in the margin beside the paragraph above it, or marks written over its words.
  - \`window-…\` is a window onto a notebook page, shown inside the typed page.
- In a notebook, open \`Name.notebook/page-N.png\` to see page N as it looks: the handwriting, the typed text, and the PDF page it shows, if any.
- Pictures are brought up to date a few seconds after the owner writes.

## Typed pages (\`.md\`)

Write ordinary Markdown, and Inkove shows it as a page:
- Headings \`#\` to \`######\`, **bold**, *italic*, \`~~strike~~\`, \`<u>underline</u>\`, \`<mark>highlight</mark>\`, lists, numbered lists, to-dos \`- [ ]\` and \`- [x]\`, quotes \`>\`, tables, code blocks, dividers \`---\`, footnotes \`[^1]\` and links.
- Formulas in LaTeX: \`$a^2 + b^2 = c^2$\` inside a line, and \`$$ … $$\` on lines of their own.
- Diagrams: a code block marked \`mermaid\`.
- Toggles, a part that folds away:

  \`\`\`
  <details open>
  <summary>Title</summary>

  What is inside, in Markdown.

  </details>
  \`\`\`
- **New page:** make a new \`.md\` file. Its first line \`# Name\` is its name; without one, the file's name is used.
- **A page inside a page:** put its file in that page's folder, as \`Name/Inner.md\`. A line that is only a link to it shows it at that place.
- **Rename a page:** change its first line. Inkove renames the file to match.
- **Pictures:** put the picture file in the page's folder and link it: \`![What it shows](Name/picture.png)\`.
- **Links to other pages** are relative links to their files, like \`[Week 2](Week%202.md)\`.
- Leave the picture lines of handwriting in place. You may move one along with the text it belongs to. If you delete one, the handwriting comes back: it can't be deleted from here.

## Notebooks (\`.notebook.md\`)

A notebook is paper that the owner writes on with a pen. Its file looks like this:

\`\`\`
# Practice

## Page 1
<!-- page id=3f2a91 size=A4 paper=lined pixels=1191x1685 -->
![Page 1](Practice.notebook/page-1.png)

<!-- text id=9c1d07 x=8% y=12% w=84% -->
**Problem 1.** A gambler starts with $i$ coins.

## Page 2
<!-- page id=77ab12 size=A4 paper=grid pixels=1191x1685 -->
![Page 2](Practice.notebook/page-2.png)
\`\`\`

- Each page starts with a \`<!-- page … -->\` line. The picture under it shows how the page looks, and \`pixels\` says how big that picture is.
- Typed text on a page starts with a \`<!-- text … -->\` line, and the text follows in Markdown (formulas work too). It belongs to the page above it. \`x\` and \`y\` are where its top left corner is, and \`w\` is how wide it is, in percent of the page's width and height.
- **To write on a page:** add a line \`<!-- text x=10% y=40% w=80% -->\` and your text under it, in that page's part. Look at the page picture first and choose empty space, so that you don't write over the owner's handwriting. Leave out \`y\` (or all three) to put the text under everything that is already on the page. On lined paper the text sits on the lines.
- **To change or remove typed text:** edit it, or delete it together with its \`<!-- text … -->\` line. Keep the \`id\` of text you change.
- **To add a page:** add \`## Page N\` and a line \`<!-- page paper=lined -->\` where it should go. Paper can be \`blank\`, \`lined\`, \`grid\`, \`dotted\`, \`cornell\` or \`music\`. Add \`size=A4\`, \`size=A5\`, \`size=Letter\` or \`size=WIDTHxHEIGHT\` (96 to the inch) for a size other than the page before.
- **To add a picture to a page,** such as a diagram or a graph: put the picture file next to the notebook file, and add a line \`<!-- picture x=10% y=50% w=40% -->\` with \`![What it shows](file.png)\` under it. It becomes part of the page, so afterwards it is not listed here.
- You can't delete pages or change the handwriting from here. The owner can move or erase anything you add.
- **New notebook:** make a new \`Name.notebook.md\` file with at least one page line. Or add a PDF file: each of its pages becomes a page to write on, and Inkove writes its \`Name.notebook.md\`. The PDF file itself is left as it is, and later changes to it are not used.
- **Rename a notebook:** change its first line, \`# Name\`.

### Drawing on a notebook page

You can draw on a page with ink of your own: underline, circle or tick the owner's work, point at something with an arrow, or sketch a graph or a diagram. Put a line \`<!-- ink -->\` in that page's part, and an SVG drawing under it:

\`\`\`\`
<!-- ink -->
\`\`\`svg
<svg viewBox="0 0 1191 1685">
  <ellipse cx="420" cy="610" rx="90" ry="40"/>
  <line x1="600" y1="700" x2="515" y2="635" marker-end="arrow"/>
  <path d="M 300 905 Q 410 870 520 905"/>
</svg>
\`\`\`
\`\`\`\`

- **Where it goes.** Without a place, the drawing covers the whole page: its viewBox is stretched across the page's width, keeping its shape. Give it the size from the page line, \`viewBox="0 0 1191 1685"\` for \`pixels=1191x1685\`. That is the size of the page picture, so you draw where you see things in the picture.
- **In empty space,** for a graph or a diagram: \`<!-- ink x=10% y=55% w=40% -->\` puts the drawing's top left corner there and makes it 40% of the page wide; its height follows from its viewBox. Leave out \`y\` to put it under what is on the page.
- **What draws:** \`line\`, \`polyline\`, \`polygon\`, \`rect\`, \`circle\`, \`ellipse\`, \`path\` (curves and arcs too) and \`text\`, also inside \`g\` with a \`transform\`. Lines, rectangles, polygons, circles and ellipses become neat shapes that the owner can reshape. \`marker-end\` or \`marker-start\` on a line or a path gives it an arrowhead, without defining a marker. \`text\` becomes typed text that starts at its \`x\` and stands on its \`y\`. Nothing else in the SVG is used: no pictures, gradients, filters or links.
- **Colour and thickness.** Without \`stroke\`, your ink is magenta (\`#c026d3\`), a colour the owner's pens don't use, so they can tell your marks from their own. Give a \`stroke\` only when the owner asks for a colour or a drawing needs several. \`stroke-width\` is in viewBox units; without it, the line is as thick as a fine pen. Shapes are outlines unless you give them a \`fill\`; \`fill-opacity\` below 1 makes it a see-through tint. A line with \`stroke-opacity\` below 1 is drawn with the highlighter: see-through, under the writing, and yellow unless you give another colour.
- **Draw to help, not to replace.** Keep marks few and small, next to or around the owner's work. Don't draw over handwriting to hide it, and don't draw letters: write words as typed text.
- Once Inkove has drawn it, the drawing is gone from the file and shows in the page picture. It is ink on the page then: you can't change or remove it from here, and the owner can move, reshape or erase it.

## The notebook beside a page

In Inkove a typed page can have a notebook beside it, shown next to the text. It is the first notebook in the page's folder: for the page \`Week 3.md\` it is usually \`Week 3/Week 3.notebook.md\`.
- To give a page a notebook beside it, make \`Week 3/Week 3.notebook.md\`, or put a PDF in \`Week 3/\`.
- A PDF put in the folder of a page that already has a notebook beside it is added at the end of that notebook.
- Write on it like on any notebook, as above.

## Checking the owner's work

- Read their handwriting in the pictures first.
- Don't rewrite what they wrote. Put your feedback after it: in a \`## Feedback\` section at the end of a typed page, or as typed text on the notebook page next to their work (or on a new page after it).
- On a notebook page you can also mark their work with ink: circle or underline a mistake, tick what is right, and point an arrow from a remark to the line it is about.
- Say clearly which line or step each remark is about.

## Good to know

- Inkove may rewrite a file its own way a moment after you change it, for example to give new text an \`id\`. Read a file again before you change it a second time.
- Deleting a file moves its note to Inkove's Trash, where the owner can bring it back. If many notes disappear at once, Inkove asks the owner first.
- To move a note into another folder, move its file. Inkove moves what belongs to it.
- The owner can hide notes from AI. Those are not in this folder, so don't look for them.
- Files that were in this folder before it was linked may have been left out of Inkove by the owner: changing one does nothing in Inkove. To make one a note, save it under a new name.
- If the owner changes a page while you change its file, both changes are kept.
${END}
`;
}

/** The guide put into what a file says already: Inkove's part is replaced, the rest is kept. */
export function withGuide(existing: string | null, folder: string) {
  const ours = guide(folder);
  if (!existing?.trim()) return ours;
  const a = existing.indexOf(START), b = existing.indexOf(END, a);
  if (a >= 0 && b > a) return existing.slice(0, a) + ours.trimEnd() + existing.slice(b + END.length);
  return `${existing.trimEnd()}\n\n${ours}`;
}
