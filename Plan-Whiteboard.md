# Whiteboard

An endless board to write on, where you can't lose your writing.

**Status (1 January 2027):** all steps, groups of places and smooth fast zooming are built on the branch `whiteboard` and work in the tests on the laptop. They still have to be tried on the iPad. Nothing is online yet. The numbers in brackets are from the list you chose from: 1 to 9, 11, 12, 13 and 17. The other four are under [Later](#later).

## The problem

On an endless board it is easy to get lost. You zoom out too far or scroll away, the screen is empty, and nothing tells you where your writing is. Concepts, a popular drawing app, even has a help page called "[I lost my drawing on the infinite canvas. How do I find it again?](https://tophatch.helpshift.com/hc/faq/133-i-lost-my-drawing-on-the-infinite-canvas-how-do-i-find-it-again)"

So finding your way back is not an extra here. It is in the first version. Three things that go wrong in other apps shaped this plan:

| What goes wrong elsewhere | What Inkove will do |
|---|---|
| You have to save your places yourself, as "scenes" in [Freeform](https://support.apple.com/en-ph/guide/ipad/navigate-and-present-scenes-ipad9c7aadac/ipados) or bookmarks in [Endless Paper](https://apps.apple.com/us/app/endless-paper/id1294105620). That only helps if you thought of it before | The board finds your places by itself |
| The small map shows almost nothing. For one [Miro user](https://community.miro.com/ask-the-community-45/scaling-minimap-2633) it was 90% empty, because of a few forgotten text boxes | Stray marks are kept apart, and long empty stretches are drawn shorter on the map, so every place on it can be seen |
| Big boards get slow. A [review](https://apps.apple.com/us/app/prodrafts-freenotes-mind-map/id1545810067) says so about Freeform and Concepts, and [Goodnotes](https://support.goodnotes.com/hc/en-us/articles/13662989983503) limits how much fits on a board | The first step is a very full board, to try on your iPad. The rest waits until that is smooth |

## What you get

**New → Whiteboard** opens endless dotted paper. (It is not called "Board", because databases already have a Board view.) It works like a notebook without pages:

- The same pens, eraser, shapes, lasso, typed text, pictures, stickers, undo and read mode.
- The pen always writes, one finger moves the board, two fingers zoom, and a double tap with a finger types. On the laptop, the wheel or trackpad moves, Ctrl and the wheel zoom, and holding the space bar lets you drag the board with the mouse.
- It is in your library like any notebook: in a folder or inside a typed page, in search, in backups and on all your devices. What you write on the iPad shows on the laptop.
- The dots adapt to the zoom. Zoom out, and the fine ones fade while bigger ones stay. Plain paper and a grid are there too, in white, cream or dark.

### You can't get lost

| When | What is there | What a tap does |
|---|---|---|
| The screen is empty | Arrows at the edges to your nearest places, and "Back to my writing" (3) | An arrow takes you to that place. The button takes you to where you last wrote |
| You are far out | The names of your places, big enough to read (2) | Takes you into that place, at the size you write at |
| Always | The zoom number at the bottom (4) | Shows the whole board. Tap it again, and you are back where you were. With more than one [group](#groups), the first tap shows the group you are in and the second one all groups |
| Always | **Places**, where a notebook has Pages (1) | Opens a list with a small picture of every place, the one you wrote in last on top. Above it is a small map |
| After every jump | Back (6) | Takes you back, step by step |

```
┌───────────────────────────────────────────────────┐
│  All notes / Physics                      Places  │
│                                                   │
│                                                   │
│  ◂ Heat                                 Waves ▸   │
│                                                   │
│                                                   │
│               [ Back to my writing ]              │
│                                             100%  │
└───────────────────────────────────────────────────┘
        an empty part of the board, after about a second
```

- **It never ends (5).** The board goes on in every direction, and nothing stops you. First it ended one screen past your writing, but that did not feel endless on the iPad. However far you go, the arrows and "Back to my writing" are there, and you can zoom out until your writing is on the screen. Every board can be zoomed out to 5%, about 20 screens side by side, however little is on it.
- **It opens where you left it (6),** on each device.
- **The arrows wait** until the board has been empty and still for about a second, and go away when the pen touches it. So they don't flicker, and they are not in the way when you start something new there.
- **There is no map that is always on the screen.** In a [study with 32 people](https://interactions.acm.org/archive/view/january-february-2003/navigation-patterns-usability-of-zoomable-user-interfaces1), people were faster on a map where the important names were bigger, and liked it better. A separate small map slowed them down, although they liked having one. So the names come first, and the small map is in the Places list.

### Groups

Places near each other are a group, such as all of Physics on one side of the board and Maths far away on the other.

- **They make themselves.** Places within about a screen and a half of each other belong together. After a longer empty stretch a new group begins. Two groups that grow together become one, and both headings stay.
- **They have a name.** It is the biggest heading in the group, or the one you give it in the Places list. That one is written on the board in big letters, so all your devices show it.
- **The Places list is sorted by group.** Tap a group's name to see all of it, or a picture to go to that place.
- **Arrows point to groups and say how far they are,** such as "Physics, 5 screens". In a gap inside a group they point to its places.
- **The zoom number works in steps:** the group you are in, then all groups, then back to where you were.
- **All groups at once stay readable.** Each is a small picture with its name, where it lies on the board, and the empty space between them is drawn shorter. Tap one to go there.

### Your writing keeps its size

- **Back to your writing size (7).** The board knows at which zoom you write. When you are at another one, one tap brings you back to it, so your handwriting is as big in one place as in the next.
- **Lock it (7).** Then two fingers only move the board. Seeing the whole board still works, and going into a place brings you back to the locked size.
- **Big headings (8).** Zoom out and write: the pen gets thicker to match. So you can write a heading over a whole topic in one go, and read it from far away.

### More on the board

- **Slides and PDF pages (11).** Put pages of a PDF or of a notebook on the board, whole or just a part, and write on and around them. They are shown, not copied, as in typed pages: what you write on a slide is also in its notebook, and it moves along when you move the slide. A tap on its name opens the slide in its notebook, and Back returns.
- **Cards (13).** A page, a notebook, a database or another whiteboard as a card with its icon, name and small picture. Tap it to open it, and Back returns to the same spot. One board can be the start page of a whole course, with arrows between the lectures.

### The board in the rest of Inkove

- **In a typed page (12).** Show a place from a board in your typed notes, live. When the place grows, the page shows all of it. You can write in it there, and a tap on its name opens the board at that place.
- **Export (9).** A PDF with one page for each place and their names as its contents, the whole board as one big page, or a picture.
- **Your AI tools (17).** In a folder that is linked to your laptop, an AI sees a picture of the whole board and of every place, and the typed text. It can add typed text and draw in ink of its own, in a place or in a new one beside the others. It can't change your handwriting, and you can undo what it did.

## How it works

### Finding places

- The board is divided into squares, each about 3 cm wide on a notebook page. Squares with something in them belong together when there are fewer than two empty squares between them. So a gap about as wide as a hand starts a new place.
- Up to three strokes with nothing else near them are a stray mark. Stray marks are listed at the end, where you can look at them, or delete them all at once. The map and the whole view leave them out.
- On the whole board, a place never gets smaller than a fingertip, so you can always see and tap it, however far apart your places are.
- When a place gets bigger than about six screens, it is divided at its widest gaps, so that you can still read its picture in the list.
- While you write, only the squares under the new stroke are looked at.
- Nothing about this is saved or synced. Every device finds the same places from the same writing, so there is nothing that could go wrong between two devices.

**A name is a typed heading on the board.** Double tap and type one, or choose Name in the Places list, which puts one above the writing. So a name syncs, search finds it, and it moves along with the lasso, without anything new to learn. If two places grow together, both headings stay.

### Staying smooth

- **The same writing code as notebooks.** What makes the pen feel right there (smoothing, palm protection, drawing only what is new) is the same code.
- **Drawn in squares.** Only what is on the screen and just around it is drawn, a little in every frame, and it waits while the pen is down.
- **A small picture of the whole board is always ready.** It is kept up to date while you write, and saved on the device. It shows at once when you open a board, and wherever the sharp drawing isn't ready yet. So zooming out never shows an empty screen.
- **Simple lines from far away.** Where a stroke is thinner than a dot on the screen, a thin line is enough.

I measured this with Inkove's own drawing code on a board with 30,000 strokes, which is about 20 crowded pages:

| On the laptop | Safari's engine | Chrome, slowed down 4 times |
|---|---|---|
| Finding all places | 12 ms | 59 ms |
| Drawing the whole board from far away | 42 ms | 157 ms |
| The longest step, when it is drawn in pieces | 2 ms | 6.5 ms |
| Drawing one full screen, in pieces | about 40 ms | 130 to 220 ms |
| Reading the board from storage | not measured | 417 ms |

All 20 places and 3 stray marks were found right. The iPad has to confirm the speed, which is what step 0 is for.

### What is saved

- A whiteboard is a notebook with one page that has no edges. So sync, undo, search, backups, links and the trash work stroke by stroke as they do now.
- Slides, parts of pages and cards are one new kind of thing: a picture with a link to what it shows. Inkove draws the live page over that picture.
- A device that still has an older Inkove shows the middle of a board as a normal page, and such a box as the picture, which opens the note. Nothing is lost, and everything is there once it is updated.
- PDFs still come and go on the iPad ([Plan-Storage.md](Plan-Storage.md)). A slide that is on a board keeps a small picture on every device, so there is something to see until its PDF is back.

### Staying light

The code for whiteboards loads when you open one for the first time, and what opens Inkove grows by less than 1 KB. There is no new library. Notebooks stay as they are: the tests that measure the pen on a crowded page run before and after every step.

## The steps

Every step is tried on your iPad first, and goes online when you say so.

### Step 0: a very full board to try

- [x] The endless board itself: moving, zooming, writing, and the small picture that is always ready
- [x] In the trial version, a button in Places that fills it with 30,000 strokes in 20 places

**Done when:** on your iPad, the pen writes on the full board as smoothly as in a notebook, moving and zooming never stop or show an empty screen, and the board opens within a second. If not, I fix that before anything else is built.

**On the laptop,** with its processor slowed down 4 times and 30,000 strokes on the board (the time from one picture on the screen to the next, which should stay below 17 ms):

| | 95 of 100 are below |
|---|---|
| Writing, highlighting, erasing | 7 to 12 ms |
| Moving, zooming | 6 to 12 ms |
| Flying to the whole board | 18 ms |
| Opening the board | something shows after 0.1 s, sharp after 0.8 s |


### Step 1: a board you can't get lost on (1, 3, 4, 5, 6, 7)

- [x] Whiteboard in the New menu, with its small picture on the shelf
- [x] Places with the small map, and stray marks apart
- [x] Arrows, "Back to my writing", the whole board in one tap, Back after every jump
- [x] It opens where you left it, one tap to your writing size, and the lock

**Done when:** you swipe and zoom around for ten seconds without looking, and one tap brings you back to your writing. This is the first version for everyday use.

### Step 2: the big picture (2, 8, 9)

- [x] Names that stay readable from far away
- [x] The pen that gets thicker when you are far out
- [x] Export as a PDF with a page for each place, as one big page, or as a picture

**Done when:** you can read the names of ten places on the whole board, tap one and write on, and the PDF has one good page for each of them.

### Step 3: slides and cards on the board (11, 13)

- [x] Pages of a PDF or a notebook on the board, whole or a part, which you can write on
- [x] Cards for pages, notebooks, databases and whiteboards

**Done when:** you put three slides of a lecture on a board, write on them, draw arrows between them, open one in its notebook, and Back returns you to the same spot.

### Step 4: the board everywhere (12, 17)

- [x] A place from a board in a typed page, which grows with it
- [x] Whiteboards in linked folders, and the guide that tells AI tools how to use them

**Done when:** a typed page shows a place, and writing in either shows in both. An AI tool adds a diagram next to your writing, and your writing is unchanged.

## My choices, to try on the iPad

These are easy to change once you have felt them:

- A new place starts after a gap about as wide as a hand, and a new group after about a screen and a half.
- The arrows come after one second.
- Below half of your writing size the pen gets 2, 4 or 8 times thicker. It goes in steps, so that two headings written at nearly the same zoom match.
- What you write on a slide belongs to the slide, so it is in the slide's notebook as well. A stroke that leaves the slide, such as an arrow to your notes, belongs to the board.

**One small thing I would add: New place.** A button in the Places list that takes you to an empty spot beside the others, like "Add page" in a notebook. It was not on the list, so it is only built if you want it.

## Later

Not chosen for now, and easy to add afterwards:

- **Boxes and arrows that hold together (10):** move a box, and what is written in it comes along and its arrows stay attached
- **Make room (14):** push everything on one side away to write in between
- **Walk through (15):** go from place to place in order, for revising or presenting
- **Sticky notes (16)**

## Left out on purpose

- **Endless zoom into details.** Things hidden inside other things are the easiest to lose.
- **Tools for teams,** such as voting, timers and other people's cursors. Inkove is for one person's notes.
- **Big collections of ready-made shapes.** They are heavy, and hold-to-shape and stickers already do most of it.
- **Handwriting into typed text.** It needs a large download or a paid service.

## Limits

- The board is not truly endless. It ends after about 1,000 notebook pages in every direction, because beyond that lines would lose their sharpness.
- There is no fixed limit for how much fits on it. Step 0 shows from where on the iPad gets slower, and that number goes here.
- Moving thousands of strokes at once with the lasso takes a moment to save.
- A page in a PDF can be about 5 metres long at most. A bigger board gets smaller on its one big page.
- To show another part of a slide, add the slide again. Of a slide that shows only in part, the words of the hidden rest can still be found in an exported PDF.
- Typed text on top of a slide belongs to the board, not to the slide. So does what you write on a slide in a typed page's window.
- A place in a typed page gets bigger by itself while the page is open, but smaller only when you open the page again, so that nothing moves while you erase.

## Notes for building

- The item stays `kind: 'notebook'`, with `board: true`. It has one `PageRec` of an ordinary size, which is what older versions show. Positions can be negative, so everything that keeps things inside a page (moving a selection, typed text, `roomFor`, pasting) needs its own rule for boards.
- `src/ink/surface.ts`: strips become squares (`divide`, `placeStrip`, `strips`), and `apply`, `bounds`, `fitScale` and `minScale` get a version for boards. The eraser and the lasso look up strokes by square, not one by one. From far away a tap goes into a place and never types.
- 100% is the size of an A4 page that fits the screen, the same as in notebooks. The view is kept for each device under `place:<id>`, as now, with the zoom.
- Places are worked out in a file of their own without any screen code, so unit tests can check them: gaps, strays, dividing, places that grow together, and erasing.
- Groups are worked out from the places (`groupsOf` in `src/ink/places.ts`) and not saved. The name of one is a typed heading of level 0. It never makes places grow together, and goes with the place it is written at. `arrange` puts groups close together for the overview, the small map and the picture on the shelf.
- Zooming: Safari keeps everything that is stretched with CSS at full sharpness, so a fast pinch needed many screens full of canvas. Now all of it is drawn once in a frame on one canvas as big as the screen (`compose` in `src/ink/board.ts`), from the squares that are there and a coarse picture of each group. Typed text is laid out again in steps (`T`).
- A box on the board is a picture with a `link`, and `show` says what of it is shown: a page, a part or a card. `src/ink/shown.ts` keeps the notebooks of all boxes open and draws them. Undo goes across both, with `src/data/book-change.ts`.
- A window in a typed page has the order of the oldest stroke of the place it shows, which stays the same when the place is moved or grows. When that stroke is gone, it shows the place that lies where it was. `src/text/window-board.ts` finds the place and decides when the window gets bigger.
- In linked folders: `Name.whiteboard.md`, with a part for each place, and `Name.whiteboard/` with the pictures. Everything in a place is measured in the picture of that place, as on notebook pages. `src/folders/board-file.ts` has the form of the file, and `src/folders/mirror.ts` puts new text beside or under what is there, never over it.
- Tests: `tests/browser/board*.mjs` for each step, and a timed one on the full board next to `crowded` and `long`.

## Sources

- Finding the way back: [Concepts](https://tophatch.helpshift.com/hc/faq/133-i-lost-my-drawing-on-the-infinite-canvas-how-do-i-find-it-again) shows arrows to the nearest part of the drawing, and [tldraw](https://tldraw.dev/blog/back-to-content) has a "Back to content" button
- Saved views: [Freeform](https://support.apple.com/en-ph/guide/ipad/navigate-and-present-scenes-ipad9c7aadac/ipados), [Endless Paper](https://apps.apple.com/us/app/endless-paper/id1294105620)
- Maps: [Goodnotes](https://www.goodnotes.com/blog/building-whiteboard-infinite-canvas), also about dots that adapt to the zoom, [Heptabase](https://wiki.heptabase.com/roadmap), and a [map that was 90% empty](https://community.miro.com/ask-the-community-45/scaling-minimap-2633) in Miro
- Names that are bigger when they matter more: [a study with 32 people](https://interactions.acm.org/archive/view/january-february-2003/navigation-patterns-usability-of-zoomable-user-interfaces1)
- Locking the zoom ("the most important factor for me") and big boards that get slow: [reviews of Prodrafts](https://apps.apple.com/us/app/prodrafts-freenotes-mind-map/id1545810067)
- Limits on how much a board can hold: [Goodnotes](https://support.goodnotes.com/hc/en-us/articles/13662989983503)
- Notes as cards on a board: [Obsidian Canvas](https://obsidian.md/help/plugins/canvas). Clips that remember their page: [LiquidText](https://apps.apple.com/us/app/liquidtext-pdf-document-reader-annotate-excerpt/id922765270)
