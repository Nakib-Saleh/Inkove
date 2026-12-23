# Better typed pages (Phase 7)

What Notion has that a student misses most in Inkove's typed pages: databases, links that work both ways, and templates. It follows the same rules as [Plan-Notebooks.md](Plan-Notebooks.md): no new libraries, code that loads only when it is used, and notes that stay small.

**Status (24 December 2026):** all three are built on the branch `phases-6-to-8`, not online yet, and not yet tried on the iPad.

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
