# Closer together (Phase 8)

How typed pages and handwritten notebooks connect, so that using both feels like one app. This comes after better notebooks (Phase 6, [Plan-Notebooks.md](Plan-Notebooks.md)) and better typed pages (Phase 7).

**Status (24 December 2026):** all six ideas are built on the branch `phases-6-to-8`, not online yet, and not yet tried on the iPad. Not built: dragging typed text onto a notebook page. A lasso selection, or a page from the overview, goes into the page with "Put in the page" or "Show in the page beside", or by dragging the selection across.

The four items moved here from Phase 4 were:

- a notebook beside a page
- full screen writing
- typed text in notebooks
- moving a quick sketch into a notebook

Built one by one, they would be four separate features. This plan finds the few ideas underneath them instead, so each new thing works the way you already expect.

## Where this starts from

From Goal.md: in a typed page, you want to attach a notebook, a single page or several pages, and write in them with the iPad. Today, maths means writing it elsewhere, taking a screenshot and attaching it.

What Inkove already has:

- **Typed pages take handwriting** in three styles: in the page, beside it, or pop-up.
- **Notebooks** are separate, with handwriting and slides.
- **Notes sync** between devices, and a typed page is edited live on two devices at once.
- **One idea from the main plan:** a notebook is the same notebook wherever you open it, on its own, inside a page or beside one.

## The rules every part follows

1. **The pen always writes, wherever you are:** in a window, beside a page, or full screen. The pen tools are the same everywhere, and there are no new modes or toolbars.
2. **Things are shown, not copied.** A notebook page shown in a typed page is the same page. Write in either place and both change. "Make a copy" is there when you want a separate one.
3. **Every way in has a way back.** Anything that opens bigger returns you to the exact spot you left, with the same gesture in reverse.
4. **Moving never loses anything.** Removing a window from a page never deletes the notebook page it shows. Deleting a notebook page that is shown somewhere tells you where first.

## The ideas

### 1. Windows: a notebook page inside a typed page

A typed page can show a notebook page, or part of one, as a block in the text: a **window**.

- **Write in it** with the pen, right there in the text. The writing goes into the notebook page.
- **Tap its name** in the corner to open the notebook at that page.
- **A window can show a part of a page:** just the diagram, or just one area of a slide. For a slide, that's your screenshot, but live: if you write on the slide later, the window shows it.
- **Adding one:**
  - type `/` and choose "Handwriting page", which makes a new page in this page's notebook and shows it here
  - or choose "From a notebook…" to pick any page, with thumbnails
  - or drag a page from a notebook's page overview into the text
- **"Shown in":** a notebook page that appears in windows says so in the notebook, with links back to those pages. This uses the links between pages from Phase 7.

**A quick sketch can become a notebook page.** Choose "Move to a notebook" on a sketch. Its handwriting becomes a page in the page's own notebook, and the sketch's place in the text becomes a window onto that page. Nothing on screen jumps or changes. The sketch simply now has a whole page behind it to grow into.

### 2. A page's own notebook

Notebooks can live inside typed pages, the way pages already live inside pages. That is what "attaching" a notebook means:

- The first time you add a handwriting page from a typed page, Inkove makes a notebook inside it, named after the page.
- In the sidebar it shows under its page. In the library it is a normal notebook: export it, sync it, move it.
- You can move any existing notebook into a page to attach it, or out again.

So "Physics, week 3" can hold its typed notes, its handwriting and its slides together, with nothing new to learn.

### 3. Side by side

Open a notebook next to a typed page: typing on the left, handwriting or slides on the right.

- **Opening it:** a button on the page opens its own notebook beside it. You can also open any notebook next to it.
- **Dragging across:**
  - drag a page, a slide or a lasso selection from the notebook into the text, and it becomes a window (rule 2: shown, not copied)
  - drag typed text into the notebook, and it becomes text on the notebook page (idea 5)
- **Clip:** on a slide, draw a rectangle and choose "Clip to page". The clip goes in as a window at the cursor in the typed page. This is the screenshot from Goal.md, with no screenshot.
- **On the iPad held sideways,** the two sit half and half, with a divider to drag.
- **Held upright,** the notebook slides in from the right over part of the page, and slides away with a swipe.

### 4. Bigger and back

Pinch open on any handwriting to give it the whole screen: a sketch, a window, or handwriting in the page. Pinch closed to go back to the same place in the text.

- **Full screen:** the handwriting gets the notebook's full room, with zoom, paper and all the pens. Writing past the edge makes the space bigger.
- **Handwriting in the page:** the text around it stays faintly visible at the top and bottom, so you know where you are.
- **Coming back:** the page shows the new handwriting where it was, and the text below moves down to make room.
- **A button too:** "Open large" does the same, for the laptop and for anyone who doesn't pinch.
- **To check first:** typed pages don't use pinching today, but Safari may zoom the whole page when you pinch. Before building, we check on the iPad that a pinch on handwriting reaches Inkove and nothing else zooms.

### 5. Type anywhere

Notebooks take typed text, using the same typing as pages: headings, lists, formulas with `$...$`, and Bangla too.

- **Double tap with a finger** on an empty spot of a notebook page to type there. One tap on text that is already there types in it. On the laptop, click.
- Typed text on a notebook page can be moved with the lasso, like handwriting.
- **Search finds it,** so typed headings make your notebooks searchable even though handwriting isn't.
- **On the laptop,** this makes notebooks useful without a pen: type into the same notebook you write in on the iPad.

### 6. Two devices, one desk

You often have the laptop and the iPad open together. When they are connected by fast sync:

- **"Open on my iPad":** on the laptop, opens the same page, or its notebook, on the iPad.
- **"Send to my laptop":** on a selection on the iPad, puts it as a window at the cursor in the page open on the laptop.

So you can type on the laptop's keyboard and write on the iPad at the same time, in the same notes. That isn't possible with one device.

## How it feels in use

**A lecture with slides.** Open the lecture page. Its notebook with the teacher's slides is beside it. You type notes on the left and write on the slides on the right. When a slide has the key diagram, you draw a rectangle around it and clip it into your notes. Later, you open the notes, and the clipped diagram shows what you wrote on the slide after class.

**Maths homework.** The question is typed. Under it, you start writing the working by hand, in the page. It gets long, so you pinch it open to full screen and keep going. Pinch closed, and you are back under the question with the full working in place.

**Revision.** Your summary page has windows onto the three key pages of your handwritten notes. With the tape from Phase 6 over the answers, you test yourself right from the summary.

**Handwriting first.** You write class notes in a notebook, then double tap with a finger to type a heading and a formula on the page. A month later, searching for that heading finds the page.

## Staying light

The same rules as Phase 6 (see "Staying light" in [Plan-Notebooks.md](Plan-Notebooks.md)):

- **Windows are drawn like pictures,** the way handwriting in pages already is, cut into tiles that are drawn only near the screen. A window becomes live only when the pen touches it, and only one writing surface is ever live at a time. A page with ten windows opens as fast as a page with ten pictures.
- **Typing in notebooks reuses the typed-page editor,** which already loads separately. It loads only when a notebook page has text or you start typing.
- **Side by side reuses the two views** that exist. Slides off screen are not drawn, as now.
- **Two devices use the fast sync connection** that is already open, with small messages.
- **No new libraries.** The crowded-page test is run with a page and a notebook side by side too.

What is saved stays small:

- A window is a small block in the page that names the notebook, the page and, for a clip, the area.
- Text on a notebook page is saved like a stroke, one record per piece of text, so sync merges it the same way.
- Exports: a window becomes a picture in `.md` and PDF exports, as handwriting in pages already does.

## The stages

1. **Windows and a page's own notebook.** This includes moving a sketch into a notebook, and "Shown in".
   *Done when:* a physics page shows two pages of its notebook, writing in either place shows in both, and a sketch moved into the notebook still shows in the page.
2. **Bigger and back.**
   *Done when:* you can pinch open a sketch or a window, write a long derivation, pinch closed, and be in the same place.
3. **Side by side, with dragging and clips.**
   *Done when:* during a lecture you can type on the left, write on slides on the right, and clip part of a slide into your notes in one move.
4. **Type anywhere.**
   *Done when:* a notebook page has a typed heading and a formula, search finds it, and you can type into that notebook from the laptop.
5. **Two devices, one desk.**
   *Done when:* typing on the laptop and writing on the iPad, you can send a drawing from the iPad to the cursor on the laptop.

**Done when (the whole phase):** you can take one real lecture's notes, switching between typing, writing and slides, without choosing a mode or thinking about which tool you are in.

## What we won't do

- **No "integration mode" and no second toolbar.** Every part above uses the pen, fingers, `/` and the lasso, as now.
- **No hidden copies.** Copies are made only when you ask for one, so notes never disagree with each other.
- **No new kind of item to learn.** A page's notebook is a normal notebook. A window is a block like any other.

## Decided

Your answers, 23 December 2026:

1. **Upright iPad:** the notebook slides over part of the page.
2. **Dragging from a notebook:** it shows live. "Make a copy" is there when you want one.
3. **The page's notebook** shows under its page in the sidebar.
4. **Two devices:** both "Open on my iPad" and "Send to my laptop" are built.
5. **The three handwriting styles** on typed pages all stay for now.
