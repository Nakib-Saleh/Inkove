# Notebooks: review and plan

A look through the notebook module (the pages you write and draw on like GoodNotes), 24 December 2026, on the branch `phases-6-to-8`. I read the code and then measured on the laptop, in Chrome, with the processor slowed down four times to be closer to the iPad. I list only what I could show is wrong.

## What is wrong

### 1. Erasing on a full page stutters (measured)

On a page with 1,500 strokes, I swept the eraser across the page for 1.5 seconds.

- **"Only what you touch":** the page was redrawn 512 to 582 times in that one sweep. That is once for every pen sample, several times per screen frame. Each pen movement took 10 to 23 ms of work, and some frames took half a second or more. Writing on the same page stays under 17 ms a frame.
- **"Whole strokes":** the page is redrawn once for every stroke that is hit. The slowest frames were 24 to 42 ms, in three runs.

The cause is in `erase()` in [src/ink/surface.ts](src/ink/surface.ts). Every pen sample that takes something away changes the page right away, and each change redraws that part of the page. When you are zoomed in, two canvases are redrawn each time. Safari on the iPad also sends several samples per movement, and even sends some twice, so the iPad gets the same problem, likely worse.

The eraser on typed pages ([src/text/ink-layer.ts](src/text/ink-layer.ts)) works the same way, but those pages hold far fewer marks, so it matters much less there.

### 2. A stray finger tap opens the keyboard (a choice to make, not a bug)

A quick tap with one finger on an empty spot starts a text box, and on the iPad the keyboard comes up over half the screen. Your pen always writes, so this tap is the only way to type in a notebook on the iPad, and that is why it was made this way. It is already ignored for a resting hand, for a tap that stops scrolling, and for a tap within a second after writing. Any other light touch still opens the keyboard. An empty box goes away again, so nothing is lost. It is just disruptive.

### 3. A sticker quietly leaves out typed text (small)

If you choose a drawing together with a text box and tap "Save as sticker", only the drawing is kept. That is on purpose: a sticker can also go on typed pages, and a notebook text box can't live there. But the message just says "Saved to your stickers", so you only find out when the label is missing. I tried it: the stored sticker held one stroke and no text.

### 4. Ticking "Use for the whole notebook" changes every page at once (small)

In the Paper menu, this tick box looks like a setting for your next choice. Ticking it already applies the current page's paper, or its size on the Size tab, to every page. Pages that had another paper or their own paper change too, with no message. The Undo button does bring them back.

## What I checked and found fine

- **Long strokes:** the line being written is redrawn whole at every movement, so I timed a six-second scribble. The work per movement grew from 2.6 to 3.8 ms, and frames stayed smooth. Not worth changing.
- **Lifting and landing the pen** on the full page: about 8 ms with the slowed processor, about 2 ms at normal speed. Redrawing the new stroke onto the page is 2 ms of that.
- **Dragging a lasso selection** of about 275 strokes: 2 to 5 ms per movement.
- **The top bar on an upright iPad** (820 pixels wide): every button fits.
- **Undo order between typed text and ink:** right. Text becomes a normal undo step once you leave the box.
- **Saving:** if the device refuses to save, you are told. Strokes are not lost silently.
- **Writing, scrolling and zooming on a full page:** the crowded-page test already checks these, and it passes.
- **Paper menu:**
  - Sizes, turning the page, custom sizes and pages that get longer all work. Custom sizes are kept between 5 cm and 1.2 m, so a mistyped number can't make an unusable page.
  - Your own paper from a picture or one page of a PDF works, including PDFs with a password. It is stored at about 190 dots per inch, as PNG or JPEG, whichever is smaller.
  - Writing that ends up outside a smaller page is hidden, not deleted, and you are told so.
- **Shape recognition:**
  - A rough rectangle and a rough circle, held, became a neat rectangle and circle. A word held at the end stayed handwriting.
  - The recognising runs once, while the pen is held still. It caused no long pause, apart from one 67 ms pause on a first try with the slowed processor, while the pen was resting anyway.
  - Undo brings back the rough line.
  - Scribble to erase never takes what is under tape, and it is off unless you turn it on.
- **Tape:**
  - A pen tap or a finger tap peels a strip and covers it again, also in read mode.
  - New tape always covers, also after "Show all".
  - Page thumbnails never show what is under tape.
  - The eraser doesn't take what is hidden under tape along with the tape.
  - What is peeled is forgotten when the app closes, as planned.
- **Laser pointer:** nothing is saved, and nothing runs once the line has faded.
- **Stickers:**
  - Saving, dropping one on the page (chosen, ready to move), deleting with Undo, and syncing work.
  - The study test also drops one on a typed page.
  - The code for tape, laser and stickers loads only when you first use them.

## The plan

### Step 1: erase smoothly on full pages (built)

- During one pen movement, gather everything the eraser takes. Change the page once, so it is redrawn at most once per screen frame instead of once per sample.
- Undo stays one step for the whole sweep, as now.
- Do the same in the typed pages' eraser.
- Add a check to the crowded-page test: erasing parts and erasing whole strokes on the full page stay under 17 ms a frame, and the page is redrawn no more often than there are frames.
- Size: a few lines in two files, nothing new to load. It makes no difference to writing.

**Done when:** both kinds of erasing on the full page are as smooth as writing on it, in the test and on the iPad.

**Built.** The page now changes once per pen movement, and the typed pages' eraser does the same. I ran the new crowded-page check on the old code and on the new code: 1,500 strokes, processor slowed four times, three sweeps of 0.9 seconds each. The sweep is shorter than the one in finding 1, so the counts are smaller.

| | Old code | New code |
|---|---|---|
| "Only what you touch": page redrawn | 200 to 208 times, for 123 to 150 pen movements | 113 to 146 times, for 148 to 156 pen movements |
| "Only what you touch": slowest 5% of frames | 12.3 ms | 6.4 ms, the same as writing |
| "Whole strokes": page redrawn | 27 to 40 times, for 136 to 149 pen movements | 32 to 37 times, for 136 to 140 pen movements |
| "Whole strokes": slowest 5% of frames | 6.2 ms | 6.3 ms |

The laptop's screen draws a frame every 6 ms, so 12 ms means a missed frame. "Whole strokes" was already fine in this test, because it rarely takes more than one stroke per sample. The test now checks that both kinds never redraw more often than the pen moves and stay under 17 ms a frame. The iPad is still to be tried.

### Step 2: decide what a finger tap does (built: option 2, the double tap)

1. **Keep it as it is.**
2. **Double tap with a finger to type (my suggestion).**
   - One tap on empty paper does nothing.
   - A tap on text that is already there still edits it.
   - A mouse click on the laptop still types.
   - The iPad keyboard can still open, because it opens on the second tap.
   - It is a small change. The typing test then needs a double tap where it now uses one.
3. **Type only with a tool:** add a text tool to the toolbar, as GoodNotes does. This needs one more button, so I don't suggest it.

**Built, option 2.**
- One tap on empty paper now does nothing.
- Two taps count as a double tap when they come within 0.45 seconds and land close together.
- A resting hand, a tap soon after the pen, and a tap that closes a menu or lets go of a selection still don't count.

Two small problems showed up in testing and are fixed:
- **After Escape on an empty box, the next click within a second was ignored.** That rule is meant for the click that closes an empty box. Escape, undo and pasted ink no longer trigger it.
- **In Chrome with touch, one tap on text could open the box without the cursor in it.** Chrome sometimes can't cancel the start of a touch, and then sends a click of its own, which took the cursor away. The tap now cancels that click at the end of the touch. On the iPad the click was already stopped, so nothing changes there.

### Step 3: say what a sticker leaves out (built)

When typed text was chosen too, the message says "Saved to your stickers, without the typed text". One line.

**Built,** with a check in the study test. That check found an older slip in the test itself: it pressed the toolbar's Undo instead of the message's, and quietly erased a stroke. That is fixed too.

### Step 4: say when the whole notebook changed (built)

When ticking "Use for the whole notebook" changes other pages, a message says so, with an Undo button, the way it already does when writing gets hidden. One line.

**Built.** The message is "Every page has this paper now", "Every page has this size now" or "Every slide has this room for notes now". It shows only when another page really changed. The paper test checks it.

## Not in this plan

- The review covers all of the notebook module: drawing the page, writing, erasing, choosing, scrolling, undo, saving, the Paper menu, shapes, tape, the laser pointer and stickers.
- An earlier pen test found one slow frame when the pen lands, cause unknown. That test was its own page, not the app. In the app, the work at pen-down is about 1 ms. Nothing to fix from this review, but the next iPad pen report will show whether it still happens.
