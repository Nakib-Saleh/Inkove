# Inkove

Handwritten notebooks, marked-up PDFs and typed notes with formulas that you can also write on by hand, in one free and open-source app. Notebook pages can be shown live inside typed pages, or opened beside them. It is made for an iPad with a pen and also works on a laptop. On a laptop, an Inkove folder can be linked to a folder on the computer, so that AI tools such as Claude Code or Antigravity can read its notes, handwriting included, write on them, and draw on notebook pages with ink of their own. See [Plan.md](Plan.md) for what is done and what comes next.

**Use it:** open https://nakib-saleh.github.io/Inkove/ in Safari on the iPad, then Share > Add to Home Screen, and always open it from that icon. It works offline.

Notes are stored only on the device you write on. Make a backup now and then in Settings and backup.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

| Command | What it does |
|---|---|
| `npm install` | Gets the building blocks (once) |
| `npm run ipad` | Builds the app and serves it to devices on the same Wi-Fi |
| `npm run dev` | Runs it on this computer while you change the code |
| `npm run check` | Checks the types |
| `npm test` | Tests saving, undo, backups, ink, slides, reading and writing Markdown, and linked folders |
| `npm run test:browser` | Tests the whole app in Chrome with a simulated pen and fingers |

Every change to the `main` branch is tested and then published to the address above by `.github/workflows/publish.yml`.

## Where things are

- `src/ink` is the writing: smoothing, drawing, erasing, and the surface that handles the pen and fingers
- `src/pdf` is adding, showing, searching and exporting PDFs
- `src/text` is typed pages: the editor, formulas, handwriting on the page, and Markdown in and out
- `src/data` is saving, folders, undo and backups
- `src/folders` is linked folders: an Inkove folder and a folder on the computer kept the same, for AI tools
- `src/ui` is everything you see around the page
- `pen-test` is the first experiment, kept for comparing ink

## Licence

[MIT](LICENSE)
