# Inkove plan

One free, open-source app for typed notes and handwriting, made for an iPad with a pen and a laptop.

**Now (23 December 2026):** Phases 0 to 5 are online at https://nakib-saleh.github.io/Inkove/. Typed pages can be written on by hand in three ways, chosen per page, with a pop-up pad for quick sketches. Notes sync between devices, straight across on the same Wi-Fi and through Google Drive when apart, and a typed page open on two devices is edited live on both. Inkove installs as an app from Chrome on Android and Windows, and from Safari on the iPad Home Screen.

**Online (25 December 2026):** Phases 6, 7 and 8, and a new look that makes Inkove feel more like Notion and GoodNotes (see "Look and feel" below), are online too. They pass their tests in Chrome; try them on the iPad and say what to change.

**Online (26 December 2026):** AI folders. Link an Inkove folder to a folder on the laptop, in Chrome or Edge, and AI tools working in that folder can read, add and change its notes, and draw on notebook pages in ink of their own (see "AI folders" below). Try it on the laptop and say what to change.

| Phase | What you get | Status |
|---|---|---|
| 0. Pen test | Proof that writing feels good in the browser | Done |
| 1. Notebooks | Handwritten notebooks in folders | Done |
| 2. PDFs and slides | Write on your teacher's slides | Done |
| 3. Typed pages | Notion-style pages and `.md` import | Done |
| 4. Typing and handwriting together | Write by hand anywhere on a typed page, quick sketch pad | Done; the rest moved to Phase 8 |
| 5. Sync | The same notes on iPad and laptop, and live editing on both | Done |
| 6. Better notebooks | Page sizes, more pens, steadier lines, shapes with fill, study tools | Online, to try on the iPad: [Plan-Notebooks.md](Plan-Notebooks.md) |
| 7. Better typed pages | Databases, links between pages, templates | Online, to try on the iPad: [Plan-Pages.md](Plan-Pages.md) |
| 8. Closer together | Notebook pages shown live in typed pages, side by side, full screen and back, typing in notebooks | Online, to try on the iPad: [Plan-Together.md](Plan-Together.md) |
| Look and feel | One New button, a shelf of real covers, page icons and covers, a pen tray, paper on a desk, dark mode | Online, to try on the iPad: see below |
| AI folders | Your AI tools (Claude Code, Antigravity and others) read, add and change notes in Inkove folders you link to folders on the laptop; free | Online, to try on the laptop: [AI folders](#ai-folders) |
| Space on the iPad | All your notes are always there, while PDFs and pictures come when you need them and leave when space runs short | Built on the branch `storage`, to try on the iPad before it goes online: [Plan-Storage.md](Plan-Storage.md) |

Each phase ends with something you can use every day. We don't start the next one until its "Done when" is true on your iPad.

## How it fits together

There is one library. Folders hold two kinds of things:

- **Notebooks** are handwritten. A PDF you import also becomes a notebook.
- **Pages** are typed, and you can write on them by hand anywhere.

All handwriting is the same thing at different sizes. A quick sketch, a diagram between two paragraphs and a full notebook use the same pens and the same saving, so any of them can grow into the next. A notebook is the same notebook wherever you open it: on its own, inside a page or beside one.

## Rules for every phase

- **One app, not two:** typing and handwriting share one page, one look, one undo and one library. If it feels like a drawing app placed inside a text app, it isn't finished.
- **Look:** clean like Notion, with plenty of white space, a simple sidebar, quiet colours and few visible buttons. Light and dark mode.
- **Pen and fingers:** the pen always writes. Fingers scroll, zoom and tap to type. On the empty paper of a notebook it takes a double tap, so that a stray touch doesn't bring up the keyboard. There is no button to switch between typing and writing.
- **Smooth first:** if a feature makes writing slower, we fix or drop the feature.
- **Light:** Inkove runs inside Safari and Chrome, so it must stay small and quick. A feature's code loads only when you first use it, we add no large libraries, and saved notes stay compact. No jitter and no glitches: fewer features that work every time beat many that sometimes don't.
- **Never lose notes:** everything saves automatically, works offline and can be exported as a backup file.
- **Everyone has their own space:** each person's notes stay on their own device, separate from everyone else's, with no account. Sync goes through storage each person owns, their own Google Drive. There is never one shared place holding everybody's notes.
- **Free:** no paid services, no Apple developer fee and only open-source parts.
- **English and Bangla** both work for typing.

## Phase 0: Pen test (done)

- [x] The Baseus pen works as a pen in Safari, and palm touches are ignored
- [x] Wobbly and pixelated lines fixed
- [x] Decision: build a web app, not an App Store app

## Phase 1: Notebooks (done)

**The app itself**
- [x] Notion-style layout with a sidebar
- [x] Folders inside folders; rename, move and delete, with a trash to restore from
- [x] Opens from the iPad Home Screen and works offline
- [x] Automatic saving, plus backup export and import
- [x] Read mode for studying: a notebook or page opens for reading, and the pen doesn't write

**Writing**
- [x] One writing area that works at any size, so notebooks, pages and sketches all use it
- [x] Notebooks with many pages; add, reorder, duplicate and delete pages
- [x] Blank, lined, grid and dotted paper
- [x] Pinch to zoom and move around, with ink staying sharp
- [x] Ballpoint, fountain pen and highlighter, with colours, thickness and saved favourites
- [x] Erase whole strokes or parts of them; undo and redo
- [x] Lasso to move, resize, recolour, copy or delete
- [x] Hold the pen still at the end of a line to straighten it

**Done when:** you can take a full lecture of handwritten notes on the iPad, close the app, reopen it offline and find everything there. A crowded page must write as smoothly as an empty one.

## Phase 2: PDFs and slides (done)

- [x] Import a PDF as a notebook, also when it needs a password
- [x] Write and highlight on it with all the Phase 1 tools
- [x] Add blank pages between slides, and extra writing space beside or below a slide
- [x] Page overview to jump around long slide decks
- [x] Search, copy and highlight the text in a PDF
- [x] Export any notebook or marked-up PDF as a PDF
- [x] Backups include the PDFs

Slides are drawn in the background and wait while the pen is down, so writing on them is as smooth as on paper. A scanned PDF is only pictures, so its text can't be searched.

PowerPoint files need to be saved as PDF first. Browsers have no reliable free way to show them.

**Done when:** you can open a 100-page slide deck, write on it during class, export it and see your writing in another app.

## Phase 3: Typed pages

**Typing**
- [x] Headings, lists, checkboxes, toggles, toggle headings, quotes, dividers, images, tables and code
- [x] Formulas, both inside a sentence and on their own line
- [x] `/` to insert anything, and drag to reorder
- [x] Pages inside pages
- [x] Search across all typed text

**Markdown (`.md`)**
- [x] Quick import: drop in one file or many, or paste Markdown straight into a page
- [x] Formulas survive in every common style: `$...$`, `$$...$$`, `\(...\)` and `\[...\]`, including multi-line ones
- [x] Prices like `$5` are not mistaken for formulas
- [x] Tables, nested lists, checkboxes, code, links and images keep their format
- [x] Anything the app doesn't understand is kept as plain text, never dropped
- [x] Export back to `.md`

Import takes `.md` files, the pictures picked together with them, and `.zip` files such as a Notion export, which keep their folders. A page with pictures or pages inside it exports as a `.zip`.

**The editor:** we tested Milkdown and BlockNote on a real lecture file with 352 formulas inside sentences. Milkdown read 35 of them and BlockNote none, so we use ProseMirror, the engine inside both, with our own reader for formulas. It reads every one.

**Done when:** your own `.md` files import with every formula correct, and exporting then re-importing gives the same page.

## Phase 4: Typing and handwriting together

**This phase is open on purpose.** We tried three ways of writing on a typed page, and all three were worth keeping. So each page has its own, chosen when you make the page and changeable later. Using them for real shows which one works best.

- **In the page:** empty space becomes handwriting, and the text below moves down
- **Beside it:** paper next to the text, where each note stays with the part it is about
- **Pop-up:** a pad opens under the pen and becomes a small picture when you put it away

Marks on typed words work the same in all three. Handwriting is saved inside the page, so backups, copies and covers include it.

**On the page**
- [x] Touch the pen to an empty spot and start writing there. Tap with a finger and start typing
- [x] Handwriting sits directly on the page, with no box or border around it
- [x] The space grows as you write, and the text below moves down
- [x] Circle, underline or highlight typed text. The marks stay with their paragraph when it moves
- [x] Select, drag, copy, delete and undo work the same on typing and handwriting. The lasso chooses handwriting anywhere on the page, and what you drop belongs to where it lands: a line, the paper beside it, or its own space
- [x] The pen tools appear when you use the pen and disappear when you type
- [x] Pasted pictures sit on the page like handwriting: move and resize them anywhere, or hold still over the space between two lines to fit them there. Notebooks take pictures too

**Quick sketch**
- [x] With the pop-up style, a small pad opens over the page. Putting it away leaves a small picture where you were, which you can reopen, make bigger, spread out full size in the text, or delete

Moving a sketch into a notebook, and the other ways of bringing notebooks and pages together, are now Phase 8.

**On the laptop and in `.md` files**
- [x] The same page looks the same on both devices. Without a pen, `/` adds a drawing you make with the mouse
- [x] Exporting to `.md` saves handwriting as pictures in the right places

Underlines and circles on typed words are not in the `.md` file, because it has no place for them.

**The hard part:** marks on typed text must still line up after you edit the sentence. They hold on to a word, and the tests cover typing, new lines, moving, deleting and undo.

**Still open:** which of the three handwriting styles works best for you. Use them for real; we keep the ones you use.

## Phase 5: Sync

Two ways, used together. How to set it up is in [SYNC.md](SYNC.md).

- [x] **Fast, on the same Wi-Fi:** devices connect directly (WebRTC) and every change goes across as it is saved: strokes, pages, pictures, PDFs, folders and the trash
- [x] **Slow, through Google Drive:** for devices that are apart. Each device writes only its own files in Inkove's hidden Drive folder (`drive.appdata`), so two devices never overwrite each other's files
- [x] Devices find each other through the same Drive, so only your own devices connect. On the Wi-Fi trial, the laptop's trial server stands in for Drive
- [x] Changes made apart on both devices are combined, not overwritten: strokes and folders by their latest change, typed pages merged paragraph by paragraph and letter by letter, with handwriting stroke by stroke. A page open on screen takes in changes from the other device while you type, and undo still undoes only your own
- [x] **Both at once:** a typed page open on two connected devices is edited live. Every change goes across as it is made, and the device with the smaller id puts them in order, so typing, deleting and writing on both at the same moment all stay, once, and both show the same page
- [x] Each person signs in to their own Google Drive, so notes stay separate and private
- [x] Signing in is optional. Without it, Inkove keeps working on one device
- [x] Sending never makes the pen wait: whole typed pages go across in a pause in the writing

Every change is stored with a time, and typed pages also count their versions on each device. That tells whether one version already includes another, or whether both changed and need merging. On a direct connection only one of the two devices merges, so they always end up the same.

**Known issue:** on the laptop, fast sync with the iPad connected in Chrome but not in Zen, on the same Wi-Fi. The reason isn't found yet. This Wi-Fi's router doesn't pass a connection back into its own network through the internet address, so the two devices must find each other directly, by local names that each browser makes up. Use Chrome or Edge on Windows for now.

**Known issue:** when the first transfer of a PDF goes wrong, the other device never asks for it again, and the page says that its PDF is missing. It is fixed on the branch `storage`, and goes online with it ([Plan-Storage.md](Plan-Storage.md), step 1).

**Done when:** you can write on the iPad, continue on the laptop, edit on both while offline and lose nothing.

## Phase 6: Better notebooks

Handwritten notebooks good enough that you never miss GoodNotes, without making Inkove heavy. The full plan, in stages, is in [Plan-Notebooks.md](Plan-Notebooks.md).

- [x] **Pages:** sizes (A4, A5, Letter and your own), portrait or landscape, more kinds of paper, and a page that grows as you write
- [x] **Pens:** brush pen and pencil, with shading from the pen's tilt; finer thickness; your own colours
- [x] **Steadier lines:** a steadiness setting that smooths out shaky lines (not built: a predicted pen tip, which the app has no code for yet)
- [x] **Shapes:** draw and hold to turn a rough shape into a neat one, with a see-through fill you can change or turn off
- [x] **Erasing and selecting:** erase only highlighter, go back to the pen after erasing, rectangle select, rotate, two-finger tap to undo, scribble to erase
- [x] **Study tools:** tape to cover answers and tap to reveal, a laser pointer, and stickers made from your own handwriting
- [x] **Finding your way:** bookmarks, links to pages, copy or move pages between notebooks

## Phase 7: Better typed pages

The full plan is in [Plan-Pages.md](Plan-Pages.md).

- [x] Notion-style databases: table, board and calendar
- [x] Links between pages, showing what links back
- [x] Page templates
- [x] Several blocks at once: choose them with a drag beside the text, with Escape or with Shift on a handle, then move them together, also into a toggle or under a list item
- [x] The page's headings at its right edge: a short line for each, which opens into a list when you point at it or tap it
- [x] Mermaid diagrams: a `mermaid` code block, or `/diagram`, shows the diagram under its code

## Phase 8: Closer together

Typed pages and notebooks working as one. The full plan, built on a few simple rules, is in [Plan-Together.md](Plan-Together.md).

- [x] **Windows:** a typed page shows a notebook page, or part of one, live. Write in either place and both change. A quick sketch can become a notebook page this way
- [x] **A page's own notebook:** notebooks can live inside typed pages, which is how a notebook is attached
- [x] **Side by side:** typing on the left, notebook or slides on the right. Drag across, or clip part of a slide into your notes (not built: dragging typed text onto a notebook page)
- [x] **Bigger and back:** pinch open any handwriting to full screen, pinch closed to return to the same place
- [x] **Type anywhere:** typed text and formulas on notebook pages, found by search
- [x] **Two devices, one desk:** type on the laptop and write on the iPad in the same notes, and send things between them

**Done when:** you can take one real lecture's notes, switching between typing, writing and slides, without choosing a mode or thinking about which tool you are in.

## Look and feel

Inkove's colours and fonts were already close to Notion's; what held it back was layout. This work changed that with CSS and a few small parts, without touching the pen's drawing code, and the main file got smaller, not bigger (Settings now loads the first time it opens).

- [x] **Sizes and styles:** one set of sizes, shadows and animation speeds; tighter rows with a mouse and roomier ones on the iPad; filled, quiet and icon buttons only; thin scrollbars on the laptop, with their room kept so that a typed page doesn't shift sideways when it grows long enough to scroll
- [x] **Sidebar:** one New button (page, notebook, database, folder, template, import), a button that makes a page in one tap, Pinned items, "…" and "+" on each row, a quiet sync line, and breadcrumbs that fold earlier folders into "…" instead of cutting names short
- [x] **Menus anywhere:** a long press on the iPad, or a right click on the laptop, opens an item's menu in the sidebar and on the shelf
- [x] **Home shelf:** notebooks, pages, PDFs and slides at their real shape on one line, folders as folders with a count, the name with a ⌄ menu, then the date and size; sort and grid or list; a Recent row when there are more than eight notes; a notebook cover colour you can pick
- [x] **Typed pages:** an emoji icon (about 60 built in, or any from the keyboard) shown wherever the page is listed or linked, a cover colour or your own picture, "Edited 5 min ago" in the top bar, and a "/" menu in groups with a short description for each entry
- [x] **Notebooks:** they open with the sidebar tucked away (a swipe in from the left edge brings it back in the Home Screen app, and the choice is remembered), a top bar in three parts with the notebook's own "…" menu at its end, pens in a tray with the one in use raised, three quick colours and sizes beside it (when another tool is chosen they stay, faded, and a tap on one goes back to the pen; the eraser shows its own sizes there), paper with a shadow on a darker desk, and a page number at the bottom that fades once you stop scrolling
- [x] **Motion and touch:** menus fade and grow a little, the sidebar slides in, buttons dip when pressed, and all of it stops when the device asks for less motion. On the iPad, rows and menu entries are 44 px tall and icon buttons 40 px, so that the notebook's bar still fits the iPad held upright; nothing needs a mouse pointer to be found
- [x] **Empty screens:** a small drawing and three big ways to start: page, notebook or template
- [x] **Dark mode:** neutral greys, a desk darker than the paper, faint outlines where shadows don't show, and slides at their own shape

New installs start with no favourite pens, since the quick colours do that job; favourites you already have stay.

## AI folders

Students ask an AI to write notes, then download them, move them into Inkove, write on them by hand, and screenshot or download them again so the AI can check. AI folders end that. An Inkove folder is linked to a real folder on the laptop, and Inkove keeps the two the same. Any AI that works with files on the computer (Claude Code, Antigravity, Gemini's command-line tool, Claude's desktop app) can then read the notes there, handwriting included, add new ones and change the typed ones. Nothing outside a linked folder leaves Inkove. It costs nothing: Chrome and Edge can keep access to a folder and say when a file in it changes, so there is no server and no account.

**What is in a linked folder**

| File | What it is | Can the AI change it? |
|---|---|---|
| `Name.md` | A typed page. Its first line `# Name` is its name | Yes |
| `Name/` next to `Name.md` | What belongs to that page: its pictures, the pages inside it, the notebook beside it | Pages, notebooks and new pictures yes, pictures of handwriting no |
| `Name.notebook.md` | A notebook: its pages, and the typed text on them | Yes: typed text, drawings, new pages, pictures |
| `Name.notebook/page-1.png` | How each notebook page looks, with the handwriting | No |
| `Name.database.md` | A database, as a table | No |
| `AGENTS.md`, `CLAUDE.md` | How the folder works, for the AI. Claude Code reads `CLAUDE.md`, most other tools `AGENTS.md`. Your own notes outside Inkove's part are kept | Only outside Inkove's part |

- Handwriting is never lost: the AI sees it as pictures, and can't change it. A picture line the AI deletes from a page comes back.
- The AI can draw on notebook pages with ink of its own: it writes an SVG drawing under a line `<!-- ink -->`, and Inkove makes it real ink. Lines, boxes, polygons, circles and ovals become neat shapes, curves become pen strokes, arrows get heads, see-through lines become highlighter, and text becomes typed text. Its ink is magenta unless it picks a colour, so its marks stand out from the owner's. Each page line says how big the page's picture is (`pixels=1191x1685`), so the AI draws exactly where it sees things in the picture. A drawing is used once, then leaves the file; it is ink the owner can move, reshape or erase, and the AI can't change it afterwards. The owner's strokes are never touched.
- A new `.md` file becomes a page, a new `.notebook.md` a notebook, a new PDF a notebook to write on, a new folder a folder. A PDF in a page's folder becomes the notebook beside that page, or is added to its end.
- A deleted file sends its note to Inkove's Trash. If many notes disappear at once, Inkove asks first.
- If a page is changed in Inkove and in its file at the same moment, both changes are kept, the same way as between two devices.
- Anything can be marked **Hide from AI**: it is not written to the folder.
- Inkove lists what the AI changed, each with Undo.
- Linking a folder that has files in it asks first: **Add them** makes notes of its Markdown files, notebooks and PDFs, and writes them again Inkove's way; **Leave them** keeps them as they are for good, and only files added later become notes.
- Inkove never deletes or writes over a file it did not write, and the folders that were there before stay. A page that shows a picture the owner had there gets a copy of its own (`picture-1a2b3c4d.png`).
- A folder inside a linked folder can be linked to a folder of its own; then its notes are only there.
- A file is read a moment after it stops changing, so that a file being written or moved isn't taken half done.
- Only one Inkove tab keeps the folders up to date; the others say so.

**Limits.** The link lives on the laptop, in Chrome or Edge (the installed app counts): Safari on the iPad can't keep access to a folder. The iPad gets everything through sync. Inkove must be open on the laptop (minimised is fine) to pass changes across, and catches up when it opens. Chat apps in a browser can't see laptop folders; Claude's desktop app can be given the folder, or the folder can be inside Google Drive for desktop.

**Steps**
- [x] 1. The AI can read: link a folder, pages as `.md` with handwriting as pictures, notebooks as `.notebook.md` with page pictures, Hide from AI, `AGENTS.md` and `CLAUDE.md`
- [x] 2. The AI can add: new pages, notebooks, PDFs and folders come into Inkove
- [x] 3. The AI can change: page edits merged with handwriting kept, typed text on notebook pages, deletions to Trash, renames and moves, the list of AI changes with Undo
- [x] 4. The AI can draw: SVG drawings in notebook files become ink on the page, in a colour of its own (online 26 December 2026)

## Not planned for now

Editing together with other people, AI inside Inkove (AI tools work on your notes through AI folders instead), turning handwriting into text, handwriting search and audio recording. New ideas go here or into a later phase, so the current phase stays the same size.

## Decisions

| Decision | Choice |
|---|---|
| Name | Inkove |
| Web address | https://nakib-saleh.github.io/Inkove/, free on GitHub Pages. Notes are tied to it, so the repo and the GitHub account must keep their names. Only the app is online, never your notes. |
| Type of app | Web app, added to the iPad Home Screen, and installed from Chrome on Android and Windows |
| Where synced notes live | On each device, and in each person's own Google Drive, in Inkove's hidden folder. Devices on the same Wi-Fi also send changes straight to each other |
| Licence | MIT, so anyone can use it for anything |
| Main tools | TypeScript, React and Vite; notes stored on the device |
| Ink | Our own, in `src/ink`, with prediction off |
| PDFs | PDF.js to show them, pdf-lib to export them |
| Typed pages | ProseMirror, with our own Markdown and formula reader in `src/text`; KaTeX draws the formulas |
| Diagrams | Mermaid, since its text format is the one people already write. It loads the first time a page shows a diagram, not when the app starts, and stays on the device from then on |
| Quick sketch | Stays as a thumbnail when closed |
| Handwriting in pages | Three ways, chosen per page: in the page, beside it, or pop-up. We see over time which one works best |

**Still to decide**

| Question | When |
|---|---|
| Which of the three handwriting styles on typed pages to keep | After using windows and side by side (Phase 8) |
