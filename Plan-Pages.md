# Better typed pages (Phase 7)

What Notion has that a student misses most in Inkove's typed pages: databases, links that work both ways, and templates. It follows the same rules as [Plan-Notebooks.md](Plan-Notebooks.md): no new libraries, code that loads only when it is used, and notes that stay small.

**Status (25 December 2026):** all four are built on the branch `phases-6-to-8`, not online yet, and not yet tried on the iPad. The fourth was asked for on 25 December.

## 1. Databases

A database is a list of pages with details: assignments with a due date and a status, books with an author, lectures with a subject.

- **Every row is a page.** Open it and write in it like any other page, by typing or by hand. Its details are at the top.
- **Details (columns):** text, number, choice, several choices, date, checkbox and link. The name of the page is always the first one.
- **Three views of the same rows:**
  - **Table:** type straight into the cells
  - **Board:** a column for each choice, for example To do, Doing and Done. Drag a card to change it
  - **Calendar:** a month, with the rows on their dates. Drag a row to another day, or tap a day to add one
- **Sort and filter** each view.
- **Where it lives:** on its own in the sidebar, or inside a typed page with `/database`.

How it works: rows are ordinary pages, and each detail is saved on its own. So if you change the due date on the iPad and the status on the laptop at the same time, both stay. A database with 500 rows must open and scroll smoothly on the iPad.

**Done when:** you can keep a term's assignments in one, move them on the board, and see them on the calendar, on both devices.

## 2. Links between pages

- **Type `[[` or `@`** and pick a page, a notebook or a database. The link shows its name, and follows it when it is renamed.
- **"Linked from":** at the bottom of a page, a quiet list of the pages that link to it, with the line around each link. It stays hidden when there are none.
- **In `.md` files** a link becomes an ordinary Markdown link, and comes back as a link when imported.

**Done when:** a summary page links to five lectures, and each lecture shows the summary under "Linked from".

## 3. Templates

- **"Save as template"** on any page or notebook. It then waits under Templates.
- **"New from template"** next to New page, with a few to start from: lecture notes, weekly plan, assignment, lab report and reading notes.
- Starting from a template makes an ordinary copy. Changing the template later never changes your pages.

**Done when:** a new lecture page with your own headings takes two taps.

## 4. Several blocks, the headings at the side, and diagrams

Three things from Notion, asked for on 25 December 2026.

- **Several blocks at once.** Choose them in any of these ways:
  - drag with the mouse in the space left or right of the text, down across the blocks
  - select text across a few blocks, then press Escape (Escape on its own chooses the block with the cursor; Escape again goes back to typing)
  - put the cursor in one block, then Shift-click the handle of another
  
  Then the handle of any chosen block moves them all, and its menu deletes, copies or turns all of them into something else. Delete and Backspace take them out, and Ctrl+C or Ctrl+X copy them. One undo puts a move back.
- **Moving into things.** While dragging, the line shows where the blocks go. Further right than the start of the text inside a toggle, they go into the toggle, also a closed one, at its end. Under a list item, they go inside it, as Notion does.
- **Headings at the side.** On a page with two or more headings, a short line for each shows at the right edge, longer for bigger headings, darker where you are. Point at them, or tap them, to see the headings, and click one to go there. They hide when the screen has no room beside the text, so they never cover what you write on.
- **Diagrams.** Write Mermaid code in a code block with the language `mermaid`, or choose Diagram after `/`. The diagram shows under the code. The code hides when the cursor leaves it, and a tap on the diagram shows it again. A mistake is shown with its line, in red, and the code stays in sight to fix it. In Markdown files they stay ordinary `mermaid` code blocks.

How it stays light: Mermaid (2.5 MB in many small parts) is not part of the app's download. A device loads its core and the kind of diagram it needs only the first time a diagram is near the screen, and keeps them for offline use from then on. These files keep their names when Inkove is updated, so diagrams also work offline after an update, and in a window that was open all the time. If a part can't load, the diagram says why and tries again by itself. A diagram far down a page is drawn when you scroll near it. Changing the code draws it again only after a short pause in typing.

**Done when:** a lecture page gets its outline from its headings, a few paragraphs move into a toggle in one drag, and a flowchart drawn from its code changes as you type.
