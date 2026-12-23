# Typing and handwriting on one page: what to fix

A review of typed pages you also write on by hand (Phase 4, with what Phases 6 to 8 added), done on 24 December 2026 on the branch `phases-6-to-8`. Every problem below was seen in Chrome on the laptop, and the numbers were measured there. Nothing in this plan is built yet.

The rules are the same as in the other plans: no new libraries, nothing extra to do while the pen moves, and fewer buttons rather than more.

## What works well

- Marks on words follow their words through typing, new lines and undo. This was the hard part, and it holds.
- The pen never waits. Saving, and changes from the other device, wait for a pause in the writing.
- One undo covers typing and writing, and a hand resting on the screen neither types nor writes.
- Typing is quick on an ordinary page: 0.1 ms for each letter on a long page.

## Problems found

1. **Handwriting doesn't fit a narrower page.** Handwriting on a typed page has a fixed size. On the iPad, held either way, the text is always 720 px wide, so everything lines up. With the notebook beside it, the page is 458 px wide and its text only 339 px:
   - a drawing written at the normal width was cut off by 308 px, and the page scrolled sideways
   - an underline under "has happened. We write" ran on past the end of the line, because "We write" had moved to the next line
   - a drawing beside the line "Example:" stuck out past the edge

   A phone or a narrow laptop window does the same.
2. **Writing between two paragraphs lands on top of the text.** Handwriting in the space between two typed paragraphs stayed on top of both, and the text did not move. Only an empty line, or the space after the end, counts as empty. To write between two paragraphs you first type an empty line (the keyboard comes up and goes down again), or find "Make room" at the end of the pen bar.
3. **Deleting a line deletes the drawing next to it, without a word.** A drawing beside the line "Example:" disappeared together with the line. Undo brings it back, but only while Inkove stays open.
4. **An erased drawing leaves a hole.** After everything in a drawing was erased, its empty space, 152 px tall, stayed in the page until it was selected and deleted.
5. **"Beside it" and the notebook beside squeeze the text.** With both, the text was 182 px wide, three or four words a line, between the dotted paper and the notebook. Two different things are also called "beside".
6. **After drawing on the laptop, the keyboard types nothing.** You have to turn off "Write by hand" and click back into the text. The same happens with a keyboard on the iPad.
7. **Many ways to do one thing.** A page has three ways of writing, chosen per page, four handwriting entries in the + menu (Handwriting, Sketch, Handwriting page, From a notebook), the notebook beside, and Make room. Each makes sense on its own. Together they are a lot to learn for "I want to write here by hand".
8. **Typing slows down as marks pile up.** One letter took 0.1 ms on a long page without handwriting, and 1.0 ms with 108 marks, because every letter measures every mark again, also those far off the screen. Not noticeable yet, but the iPad is slower and a term of notes adds up.
9. **Small things.** The page's own notebook is listed again at the end of the page, under the page's own name. In side by side, the page's top bar takes two rows.

## The plan

### 1. Handwriting fits any width (built)

- When the text is narrower than usual, drawings in it are shown smaller, all by the same amount, the way windows onto notebook pages already are. Nothing is cut off, and the page never scrolls sideways.
- What you write in a drawing while it is shown smaller comes out larger at the normal width, as in a zoomed-out notebook.
- Drawings beside the text shrink the same way. Marks on words keep their size, like the words, and stay with their first word.
- With the notebook beside, the sidebar folds away, so the page gets more room. It comes back when the notebook closes.

How: each drawing remembers how wide the text was where it was written, and is shown smaller only where the text is narrower than that. Handwriting written beside the notebook therefore keeps the size of the typed text in the full view too. Older handwriting shrinks only where it would stick out. Older versions of Inkove ignore the new number.

**Done when:** a page written on the iPad looks the same, only smaller, with its notebook beside it, and nothing sticks out.

### 2. Write between two paragraphs (built)

- Hold the pen still for a moment in the space between two paragraphs, and a blue line shows there. Pull down, and the text moves down to make room. Then write in it.
- If the pen moves any other way, it just writes, so resting the pen there can't surprise you.
- This is Make room without the button, so the button leaves the pen bar.

**Done when:** you can put a drawing between two typed paragraphs with the pen alone, without the keyboard.

### 3. Editing text never deletes a drawing (built)

- A drawing beside the text, or a note on the paper beside it, stays when its line is deleted. It moves to the line that takes its place.
- Marks on words (underlines, circles, highlights) still go with their words.

How: new handwriting remembers whether it was drawn on words or beside them. Older handwriting behaves as now.

**Done when:** deleting lines next to drawings leaves every drawing on the page.

### 4. No holes (built)

- Room with nothing written in it closes up when you start typing somewhere else or close the page. That covers the room left after erasing, and room made by holding the pen that was not used. While you are still writing there, it stays.
- It goes with your next change, so one undo brings it back.
- The space kept under a drawing for its next line stays. It is what lets you go on writing there later.

**Done when:** erasing a drawing and typing on leaves no gap.

### 5. Typing goes on after drawing (built)

- After drawing, a key on a keyboard types where the cursor was, and the pens go away. On the iPad's own keyboard, a tap on the text is still needed, as now.
- On a page where nothing was typed yet, or when the cursor is out of sight, the first letter goes on after what was written last: at the end of its line, or on a new line below a drawing. So the page does not jump away to a cursor far above. Other keys first just bring the cursor there, so Backspace can't take away what was just written.
- Ctrl+Z and Ctrl+Y undo and redo after drawing too, and the pens stay out.

### 6. Fewer ways to write: your choice after trying them on the iPad

- When you have used the three ways of writing on the iPad, keep the one you use. My suggestion is "In the page". The notebook beside now does what "Beside it" was for, without squeezing the text, and the pop-up pad stays as "Sketch" in the + menu. What is already written beside the text stays where it is.
- After that, new pages stop asking how you want to write.
- If you keep "Beside it", its paper gets narrower when the notebook is beside, so that the text keeps at least 360 px.
- In the + menu, "Handwriting page" and "From a notebook…" become one entry, "Notebook page…", with a new page first in its list.
- The page's own notebook is no longer listed again at the end of the page.

### 7. Typing stays quick on a page full of marks (built)

- On a page with more than 40 marks, a typed letter only measures the handwriting near the screen. The rest is measured when you scroll to it.
- Marks in the paragraphs you did not type in keep the place they were measured at. A moment after you stop typing, everything near the screen is measured again, in case something moved without a change to the text, like a formula that finished loading.

**Done when:** with 500 marks on a page, a letter takes about as long as on a page without any. Measured on the laptop (`tests/browser/marks.mjs`): 3.8 ms before, 0.5 to 0.7 ms after, against 0.2 to 0.3 ms on a page without marks.

### Small

- In side by side, the page's top bar stays on one row: Redo and Read go into the … menu when it is narrow.

## Left alone on purpose

- **The keyboard closes when the pen writes.** Otherwise iPadOS turns pen strokes on text into typed letters. A finger tap to type stays.
- **Underlines across a line break.** When text wraps differently, a long underline follows its first word and can stick out past the end of the line. Cutting strokes word by word would cost more than it is worth.
- **Turning handwriting into text, and searching handwriting.** Still not planned.
- **New buttons.** The only new thing to learn is holding the pen to make room. Steps 2 and 6 take buttons away.

## Order and size

Steps 1 to 4 come first, as they fix what goes wrong on ordinary pages. Step 5 is small. Step 6 waits for your choice, and step 7 comes last.

Together they add less than 3 KB to the app, and less still if a way of writing is retired. They add nothing to the time a stroke takes. Each step gets checks in `tests/browser/handwriting.mjs`, at the normal width and with the notebook beside.

As built (steps 1 to 5 and 7): 2.6 KB gzipped in all. 1.8 KB of it is in the page's own code, which loads when a page opens, and 68 bytes in the code that starts the app. The checks are in `tests/browser/page-ink.mjs`, at the normal width and with the notebook beside, in `tests/jots.test.ts` for step 3, and in `tests/browser/marks.mjs` for step 7.
