# Better notebooks (Phase 6)

The goal: handwritten notebooks good enough that you never miss GoodNotes, while Inkove stays as light and smooth as it is today. This plan compares Inkove with GoodNotes 6 (from GoodNotes' own help pages, December 2026), picks what is worth having, and puts it in stages. Each stage ends with something you can use, and you try it on the iPad before it goes online.

**Status (24 December 2026):** all stages are built on the branch `phases-6-to-8`, not online yet, and not yet tried on the iPad. Not built: the predicted pen tip in stage 3. Your answers to the open questions are under "Decided" at the end.

## What notebooks can do today

- Notebooks with many pages, in folders. Add, reorder, duplicate and delete pages, with an overview of all pages
- Blank, lined, grid and dotted paper, in white, cream or dark. Every page is A4, upright
- Ballpoint, fountain pen and highlighter, with 8 colours, any colour from a picker, 5 thicknesses and saved favourites
- Lines are smoothed as you write, so they don't wobble. Hold the pen still at the end of a line to make it straight
- Erase whole strokes or parts of them. Undo and redo
- Lasso to move, resize, recolour, copy or delete. Pictures can be added, moved and resized
- PDFs and slides, with room for notes beside or below. Export as PDF. Read mode

## Two things that shape the whole plan

**Your pen.** The Baseus pen tells Safari how far it is tilted, but not how hard you press. So every pen must look good without pressure. Where GoodNotes uses pressure, Inkove can use the tilt of the pen and the speed of the line instead. On a pen that does report pressure, such as an Apple Pencil, pressure is used as well.

**Staying light.** Inkove runs inside Safari and Chrome, so every feature has to earn its place:

- **No new libraries.** Shape recognition, pen styles and paper are our own small code, a few kilobytes each. Nothing that needs a large download, such as handwriting recognition or AI models.
- **Quick to open.** The code that opens Inkove is about 130 KB today (compressed). All of Phase 6 together may add at most 40 KB to it. Tools you use now and then (tape, laser pointer, stickers, links, your own paper) are kept out of that code and only start when you first use them.
- **Small notes.** Paper is drawn, not stored as pictures. A neat shape is stored as its few corners, which is smaller than the handwriting it replaces.
- **No jitter.** Before and after every stage, the crowded-page test measures how smoothly the pen writes on a full page. A stage that makes writing slower is fixed or dropped, as the main plan's rules say.
- **No breakage.** Older notes open exactly as before. Before the first new kind of stroke, Inkove learns to draw anything it doesn't know as plain ink. That goes online first, so a device that hasn't updated yet never breaks on new notes from the other.

## The stages

### Stage 1: Pages

What you get:

- **Page sizes:** A4 (still the default for new notebooks), A5, B5, US Letter, **Screen** (the shape of the iPad screen, so a page fills it with no margins), and **Custom** with your own width and height
- **Portrait or landscape**, for one page or every page
- **More paper:**
  - lined with narrow, medium or wide spacing
  - grid with small or large squares
  - dots
  - Cornell notes (a cue column, notes and a summary box)
  - music staves
- **A page that grows:** an endless page that gets longer as you write near the bottom, for long maths working. It exports as normal PDF pages
- **Your own paper:** use a PDF page or a picture as the paper, for example a planner or a printed worksheet
- **Swipe sideways** one page at a time, as a choice next to scrolling down (as now)

How it works:

- A new notebook still opens at once, with the paper and size you used last. Change it any time from the Paper menu, as now.
- Each page already stores its own size, because PDF slides come in many sizes. So most of this stage is the menu, the new paper patterns and the export.
- When a page gets smaller, writing that falls outside it is kept hidden, not deleted, and shows again if the page grows.

**Done when:** you can make an A5 landscape notebook with Cornell paper, write in it, and export a PDF with pages of the right size.

### Stage 2: Pens and colours

What you get:

- **Brush pen:** thick and thin lines for headings and lettering
- **Pencil:** a grainy line. Lean the pen over to shade with a wider, lighter line, using its tilt
- **Pen settings:** tap the chosen pen again to open them:
  - any thickness with a slider, not only 5 sizes
  - round or sharp line ends
  - **width from speed:** fast lines get thinner, like real ink
  - **width from tilt**
- **Highlighter that is always straight**, as a choice
- **Colours:**
  - change or remove colours in the palette, and keep the ones you add
  - recent colours
  - pick a colour from the page
  - more favourite slots, in any order

How it works:

- Each point of a line already stores its width, so widths from speed or tilt fit the way notes are saved now.
- Pencil grain is a small repeating pattern. If it ever slows writing on a crowded page, the pencil draws plain while the pen is down and gets its grain when the pen lifts.

**Done when:** your handwriting with each pen looks good on the iPad without pressure, and the crowded-page test is as smooth as before.

### Stage 3: Steadier lines

What you get:

- A **steadiness** setting for each pen: Off, Light, Medium or Strong
- Light is what you have now and stays the default for handwriting
- Medium and Strong are for drawing and diagrams: shaky hands and slow careful lines come out clean

How it works:

- Today Inkove already smooths every line: it finds the smoothest curve that stays very close to what you wrote. That is why lines don't wobble.
- Stronger steadiness makes the ink follow the pen tip like it is pulled on a short string, so small shakes never reach the page. When the pen lifts, the line catches up to where you stopped.
- It is a small calculation per point, with nothing to load.

**Done when:** a slow, shaky circle comes out smooth at Strong, and handwriting at Light feels exactly like today.

### Stage 4: Shapes and fill

What you get:

- **Draw and hold:** draw a rough shape in one stroke and keep the pen still at the end, as you do now for straight lines. It becomes a neat shape:
  - line or arrow
  - triangle
  - rectangle or square
  - shape with more corners
  - circle or oval

  Nearly level lines become level, and nearly square or round shapes become exactly square or round.
- **Undo** right after a shape appears brings back your rough drawing
- **Fill:** closed shapes are filled with a see-through tint of the pen colour. You can choose a solid colour or no fill instead
- **Change a shape later:** select it with the lasso to change its line colour and fill, or drag its corners
- **Shape pen:** a choice in the pen settings where every line becomes a shape without holding, for drawing diagrams quickly

Settings (in Settings, under a new **Writing** part):

- Draw and hold to make shapes: on or off
- Fill for new shapes: see-through (the default), solid or none
- Require hold: on, or off to make shapes without holding

How it works:

- Recognising the shape is our own small code that runs once, when the pen holds still. It takes a few milliseconds, not a model download.
- A shape is stored as its corners, so a page of shapes is smaller than the same page of rough lines.

**Done when:** in class you can draw a filled rectangle, a circle, a triangle and an arrow, and they come out right nearly every time. Nothing turns into a shape when you don't hold the pen still.

### Stage 5: Erasing, selecting and finger taps

What you get:

- **Eraser:**
  - erase only highlighter, or only ink, so you can clear highlights without touching your writing
  - go back to the pen you had after you lift the eraser, as a choice
- **Lasso:**
  - a rectangle selection as well as the free one
  - rotate what you selected
  - select only handwriting or only pictures
  - copy a selection as a picture to paste into other apps
- **Finger taps:** tap with two fingers to undo, three fingers to redo. They only count when the fingers tap and lift quickly without moving, so a resting hand or a pinch never undoes anything
- **Scribble to erase:** scribble back and forth over writing to delete it. It is a switch in Settings, off until you turn it on, because shading and crossing out can look like a scribble. Undo brings back anything it took

**Done when:** you can clear the highlights from a page in one sweep, the two-finger tap undoes reliably without ever firing by accident, and a scribble erases only what it covers.

### Stage 6: Study tools

What you get:

- **Tape:** draw a strip of tape over an answer or a definition, then tap it to peel it back and tap again to cover it. "Cover all" and "show all" buttons. For revising. PDF export can leave tape out
- **Laser pointer:** a line that fades after a second and is never saved, for showing something on a shared screen or projector
- **Stickers:** save anything you select (a diagram, symbols, graph axes) to your sticker shelf, and drop it into any notebook. Stickers sync with your notes

**Done when:** you can cover the answers on a page of notes, test yourself by tapping, and reuse a diagram you drew last week.

### Stage 7: Finding your way

What you get:

- **Bookmarks:** mark a page and give it a name. Bookmarks form a contents list in the pages overview
- **The PDF's own contents:** an imported PDF keeps its contents list, which PDF.js already reads, so nothing more to load
- **Go to page** by number
- **Links:** select some writing and link it to a page, in this notebook or another, or to a website. Tap to follow it, and Back returns you
- **Copy or move pages** to another notebook, or make a new notebook from the pages you pick

**Done when:** in a 100-page notebook you can jump to any topic in two taps.

## Left out on purpose

| Feature in GoodNotes | Why not, for now |
|---|---|
| Turning handwriting into text, and searching handwriting | Needs a large recognition model, which makes Inkove heavy or depends on a paid service |
| AI features | Paid services, and not what Inkove is for |
| Audio recording | Already in "Not planned for now" in the main plan |
| Zoom window, for writing large at the bottom of the screen | A big, fiddly piece of work. Pinch to zoom already does most of it. Maybe later |
| Circle to select | Clashes with drawing a circle and holding it to make a shape |
| Pen hover preview | Needs an Apple Pencil Pro and a newer iPad. Your pen and iPad can't hover |
| Template shop, covers and document scanning | Your own paper (Stage 1) covers templates. Scanning may come later in a light form |

## How each stage is checked

- Automated browser tests for every new feature, as for the earlier phases
- The crowded-page smoothness test before and after, on the same computer
- The size of the code that opens Inkove, against the 40 KB budget
- You try it on the iPad, and it goes online only when you say so

## Decided

Your answers, 23 December 2026:

1. New notebooks stay A4, and other sizes can be chosen.
2. Scribble to erase is built, as a switch in Settings.
3. New shapes get a see-through fill.
4. The order stays: pages, pens, steadiness, shapes, erasing, study tools, finding your way.

## Sources

- [GoodNotes: write and customise ink with the Pen tool](https://support.goodnotes.com/hc/en-us/articles/7353756785679-Write-and-customize-ink-with-the-Pen-tool)
- [GoodNotes: shapes and diagramming](https://support.goodnotes.com/hc/en-us/articles/13682939148943-Shapes-and-Diagramming-Draw-perfect-lines-curves-and-shapes)
- [GoodNotes: draw and hold to create perfect shapes](https://www.goodnotes.com/blog/shape-recognition)
- [GoodNotes: erase content with the Eraser tool](https://support.goodnotes.com/hc/en-us/articles/7353718249231-Erase-content-with-the-Eraser-tool)
- [GoodNotes: change a page template](https://support.goodnotes.com/hc/en-us/articles/7353743758991-Change-a-page-template-in-Goodnotes)
- [GoodNotes: import custom notebook templates](https://support.goodnotes.com/hc/en-us/articles/7353728093199-Import-and-manage-custom-notebook-templates)
- [Introducing GoodNotes 6](https://www.goodnotes.com/blog/introducing-goodnotes-6)
- [GoodNotes 6 on the App Store](https://apps.apple.com/us/app/goodnotes-5/id1444383602)
