// Drives a real Chrome window with a simulated pen, fingers and mouse, at the size of an iPad.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const found = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** What is in the New menu, in the sidebar and above a folder. */
const NEW = ['New page', 'New notebook', 'New whiteboard', 'New database', 'New folder', 'New from template', 'Import'];
/** What is only in the sidebar, which a notebook keeps tucked away. */
const SIDE = ['Settings and backup', 'Trash', 'Search', 'New', ...NEW];
/** What opens a window over the notebook: the sidebar shown to reach it goes away again behind the window, as the paper was. */
const OVER = ['Settings and backup', 'Search'];
export const shots = process.env.SHOTS ?? join(tmpdir(), 'inkove-shots');

/** Each test browser has a folder of its own, about 25 MB, and so do the PDFs that a test makes. Takes away the ones that were left behind. */
export function tidy() {
  for (const f of readdirSync(tmpdir())) if (/^inkove-(test|decks)-\w{6}$/.test(f)) {
    const folder = join(tmpdir(), f);
    try { if (Date.now() - statSync(folder).mtimeMs > 20 * 60_000) rmSync(folder, { recursive: true, force: true }); } catch { /* in use */ }
  }
}

export async function open(url, { width = 1180, height = 820, scale = 2, touch = true, dark = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'inkove-test-'));
  let chrome, target = null;
  // Now and then Chrome picks a port that fetch refuses to use. Then it starts again.
  for (let tries = 0; !target; tries++) {
    chrome = spawn(found, ['--headless=new', '--remote-debugging-port=0', '--ignore-certificate-errors', '--no-first-run', '--mute-audio', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const address = await new Promise((ok, fail) => {
      let text = '';
      chrome.stderr.on('data', d => { text += d; const m = text.match(/ws:\/\/([^/]+)\//); if (m) ok(m[1]); });
      setTimeout(() => fail(new Error('Chrome did not start')), 15000);
    });
    try { target = (await (await fetch(`http://${address}/json`)).json()).find(t => t.type === 'page'); }
    catch (e) { if (tries > 2) throw e; const over = new Promise(r => { chrome.on('exit', r); }); chrome.kill(); await over; }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let id = 0; const wait = new Map(), errors = [], heard = new Map();
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); }
    heard.get(d.method)?.(d.params);
    if (d.method === 'Page.fileChooserOpened') chooser?.(d.params.backendNodeId);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.description ?? a.value).join(' '));
  };
  let chooser = null;
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async code => {
    const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(`${r.result.exceptionDetails.exception?.description}\nin: ${code}`);
    return r.result?.result?.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  const until = async (code, what = code, ms = 6000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await js(`!!(${code})`)) return;
    throw new Error(`Waited too long for: ${what}`);
  };
  await send('Page.navigate', { url });
  await until('document.querySelector("#root > :not(.before-app)")', 'the app to start', 15000);

  const mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  // The pen reports whole pixels and one constant pressure, like the pen this app is made for.
  const pen = (type, x, y) => mouse(type, Math.round(x), Math.round(y), { pointerType: 'pen', force: 0.12, tiltX: 20 });
  /** Writes along f(t), t from 0 to 1, taking `ms`. */
  const draw = async (f, ms = 160, { hold = 0, pointer = pen } = {}) => {
    const [x, y] = f(0), start = performance.now();
    await pointer('mousePressed', x, y);
    for (let t = 0; t < ms;) { t = Math.min(ms, t + 4); void pointer('mouseMoved', ...f(t / ms)); const early = start + t - performance.now(); if (early > 1) await sleep(early); }
    if (hold) await sleep(hold);
    await pointer('mouseReleased', ...f(1));
  };
  const line = (x0, y0, x1, y1) => t => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  const touchAt = (type, ...points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) });
  /** Moves one or more fingers together. */
  const fingers = async (paths, ms = 200, { steps = Math.round(ms / 8), lift = true } = {}) => {
    await touchAt('touchStart', ...paths.map(f => f(0)));
    for (let i = 1; i <= steps; i++) { await touchAt('touchMove', ...paths.map(f => f(i / steps))); await sleep(ms / steps / 2); }
    if (lift) await touchAt('touchEnd');
  };
  const center = sel => js(`(() => { const e = ${sel.startsWith('(') ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  // Looks in the window or menu on top first, the way a person would.
  const byLabel = label => `([...document.querySelectorAll('dialog[open]'), ...document.querySelectorAll('.popover'), document].flatMap(d => [...d.querySelectorAll('button, a, input')]).find(e => e.offsetParent !== null && (e.getAttribute('aria-label') === ${JSON.stringify(label)} || e.textContent.trim() === ${JSON.stringify(label)})))`;
  /** Clicks something by its visible text or label, with a real click. What is started from the New menu opens that menu first, as a person would. */
  const click = async label => {
    let shown = false;
    if (SIDE.includes(label) && !await js(`!!${byLabel(label)} || !!${byLabel('New')}`) && await js(`!!document.querySelector('[aria-label^="Show sidebar"]')`)) { await js(`document.querySelector('[aria-label^="Show sidebar"]').click()`); await sleep(100); shown = true; }
    if (NEW.includes(label) && !await js(`!!${byLabel(label)}`) && await js(`!!${byLabel('New')}`)) { await click('New'); await until(byLabel(label), `"${label}" in the New menu`); }
    // With a finger, only the open row of the sidebar has its buttons. The menu of any other opens when it is held.
    const held = label.startsWith('Actions for ') && !await js(`!!${byLabel(label)}`) && await js(`(() => { const b = [...document.querySelectorAll('.tree-row .more')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(label)}), a = b?.closest('.tree-row').querySelector('a'); if (!a) return null; a.scrollIntoView({ block: 'nearest' }); const r = a.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (held) { await touchAt('touchStart', held); await sleep(560); await touchAt('touchEnd'); await until(`document.querySelector('.popover.menu')`, `the menu of "${label}"`); return; }
    await until(byLabel(label), `"${label}" on screen`);
    await js(`${byLabel(label)}.scrollIntoView({ block: 'nearest' })`);   // a person would scroll to it
    // Once it stands still: a click while the sidebar slides in would miss.
    let [x, y] = await center(byLabel(label));
    for (let i = 0; i < 30; i++) { await sleep(16); const [p, q] = await center(byLabel(label)) ?? [x, y]; if (p === x && q === y) break; [x, y] = [p, q]; }
    await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(60);
    if (shown && OVER.includes(label) && await js(`location.hash.startsWith('#/notebook') && !!document.querySelector('[aria-label="Hide sidebar"]')`)) { await js(`document.querySelector('[aria-label="Hide sidebar"]').click()`); await sleep(150); }
  };
  /** Clicks something that opens a file picker, and picks these files. */
  const pick = async (label, files) => {
    await send('Page.setInterceptFileChooserDialog', { enabled: true });
    const opened = new Promise(r => { chooser = r; });
    await click(label);
    const node = await Promise.race([opened, sleep(3000)]);
    if (!node) throw new Error(`"${label}" did not open a file picker`);
    await send('DOM.setFileInputFiles', { files, backendNodeId: node });
  };
  const type = text => send('Input.insertText', { text });
  const key = async (k, modifiers = 0) => { const p = { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, modifiers, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, Tab: 9, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] }; await send('Input.dispatchKeyEvent', { type: k === 'Enter' ? 'keyDown' : 'rawKeyDown', ...p, ...(k === 'Enter' && { text: '\r' }) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await sleep(40); };
  const shot = async name => { mkdirSync(shots, { recursive: true }); writeFileSync(join(shots, name), Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')); };
  const gone = new Promise(r => { chrome.on('exit', r); });
  const close = async () => {
    await Promise.race([send('Browser.close'), sleep(1500)]); chrome.kill();
    await Promise.race([gone, sleep(1500)]);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* still in use: run.mjs takes it away later */ }
  };
  return { send, on: (event, f) => heard.set(event, f), js, until, mouse, pen, draw, line, fingers, touchAt, click, pick, byLabel, center, type, key, shot, close, errors };
}

/** Starts the server that the iPad uses, on its own port and with its own report file. */
export async function serve(base, { signal = false } = {}) {
  const first = base + (Number(process.env.PORT_SHIFT) || 0);   // so that two copies of the project can be tested at the same time
  // Windows keeps some ranges of ports for itself, and those can't be used. Then one further on is.
  for (const port of [first, first + 3000, first + 6000]) {
    const p = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: port, REPORTS: join(tmpdir(), `inkove-reports-${port}.json`), SIGNAL: signal ? 'on' : 'off', KNOBS: 'on' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    p.stderr.on('data', d => { said += d; });
    if (await new Promise(done => { p.stdout.once('data', () => done(true)); p.once('exit', () => done(false)); })) { p.stderr.on('data', d => process.stderr.write(d)); return { url: `https://localhost:${port}/`, stop: () => p.kill() }; }
    if (!said.includes('EACCES')) throw new Error(`The server did not start. Is port ${port} in use?\n${said}`);
  }
  throw new Error('The server did not start: Windows keeps all the ports that were tried for itself.');
}

/** What a device knows about its pictures and PDFs, which of them are inside the database, and the files in its private folder with their sizes. */
export const stored = x => x.js(`(async () => {
  const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), get = (s, how) => new Promise(r => { db.transaction(s).objectStore(s)[how]().onsuccess = e => r(e.target.result); });
  const all = await get('stored', 'getAll'), inside = await get('files', 'getAllKeys'), own = {};
  db.close();
  for await (const [name, file] of (await (await navigator.storage.getDirectory()).getDirectoryHandle('files', { create: true })).entries()) await file.getFile().then(f => { own[name] = f.size; }, () => {});   // one may leave meanwhile
  return { all, inside, own };
})()`);

/** Every picture and PDF on a device, wherever its contents are: id, name, type, size and SHA-256. Contents that the database doesn't know are listed as `loose`. */
export const kept = x => x.js(`(async () => {
  const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), get = s => new Promise(r => { db.transaction(s).objectStore(s).getAll().onsuccess = e => r(e.target.result); });
  const recs = await get('stored'), old = new Map((await get('files')).map(f => [f.id, f])), own = new Map(), out = [];
  db.close();
  for await (const [name, file] of (await (await navigator.storage.getDirectory()).getDirectoryHandle('files', { create: true })).entries()) await file.getFile().then(f => own.set(name, f), () => {});
  for (const { id, name, type } of [...recs, ...[...old.values()].filter(f => !recs.some(r => r.id === f.id))]) {
    const data = await own.get(id)?.arrayBuffer().catch(() => null) ?? old.get(id)?.data;   // one can change or leave meanwhile
    own.delete(id);
    out.push([id, name, type ?? '', data?.byteLength ?? -1, data ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('') : '']);
  }
  return [...out.sort((a, b) => a[0] < b[0] ? -1 : 1), ...[...own].map(([name, f]) => ['loose', name, f.size])];
})()`);

/** Collects checks and reports them all, instead of stopping at the first problem. */
export function checks(name) {
  const bad = []; let good = 0, over = false;
  process.on('exit', () => { if (!over) console.log(`${name}: stopped after ${good} passed${bad.length ? `, ${bad.length} FAILED\n  - ${bad.join('\n  - ')}` : ''}`); });
  return {
    ok(what, pass, detail = '') { if (pass) good++; else bad.push(`${what}${detail === '' ? '' : `: ${detail}`}`); },
    done(errors = []) {
      over = true;
      for (const e of errors) bad.push(`error in the page: ${e}`);
      console.log(`${name}: ${good} passed${bad.length ? `, ${bad.length} FAILED\n  - ${bad.join('\n  - ')}` : ''}`);
      return bad.length;
    },
  };
}
