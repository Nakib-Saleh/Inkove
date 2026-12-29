// Serves the built app to devices on the same Wi-Fi. Run: npm run ipad
// HTTPS is needed because Safari only gives web pages the full set of pen points on secure pages.
import { createServer as createPlain } from 'node:http';
import { createServer } from 'node:https';
import { createSecureContext } from 'node:tls';
import { createServer as createDoor } from 'node:net';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = join(dirname(fileURLToPath(import.meta.url)), '..'), app = process.env.APP ? resolve(process.env.APP) : join(home, 'dist');
const port = Number(process.env.PORT) || 8444, reports = process.env.REPORTS ?? join(home, 'test-reports.json');
const MAX_BODY = 300_000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.pfb': 'application/octet-stream', '.icc': 'application/octet-stream', '.bcmap': 'application/octet-stream' };

function wifiAddress() {
  const found = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list.filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && !/vEthernet|WSL|VirtualBox|VMware/i.test(name))
      .map(a => ({ name, address: a.address })));
  return (found.find(f => /wi-?fi|wlan/i.test(f.name)) ?? found[0])?.address ?? '127.0.0.1';
}

// The certificate is made on this laptop and kept in the temp folder, so its key never lands in the project.
// `name` is for the address with a name, which Google sign-in needs: Google does not take bare numbers.
function certificate(address, name = '') {
  const dir = join(tmpdir(), 'interleaf-lan');
  const key = join(dir, `${name || address}.key`), cert = join(dir, `${name || address}.crt`), config = join(dir, 'openssl.cnf');
  if (!existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(config, [
      '[req]', 'distinguished_name=dn', 'x509_extensions=ext', 'prompt=no', '[dn]', 'CN=Inkove on this Wi-Fi',
      '[ext]', `subjectAltName=${name ? `DNS:${name}` : `IP:${address},IP:127.0.0.1,DNS:localhost`}`, 'extendedKeyUsage=serverAuth', '',
    ].join('\n'));
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-config', config, '-keyout', key, '-out', cert];
    const made = ['openssl', 'C:/Program Files/Git/mingw64/bin/openssl.exe', 'C:/Program Files/Git/usr/bin/openssl.exe'].some(bin => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!made) throw new Error('Could not run openssl. It comes with Git for Windows.');
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

/* ---------- for syncing on the trial ---------- */
// Devices on the Wi-Fi find each other through this server, the way they use Google Drive online.
// SIGNAL=off turns it off, so that browser tests running side by side never connect to each other.
const signalling = process.env.SIGNAL !== 'off', here = new Map(), letters = new Map();
const readBody = (req, most) => new Promise((ok, fail) => {
  const parts = []; let size = 0;
  req.on('data', d => { size += d.length; if (size > most) { req.destroy(); fail(new Error('too big')); } else parts.push(d); });
  req.on('end', () => ok(Buffer.concat(parts))); req.on('error', fail);
});
const json = (res, value, status = 200, headers = {}) => res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(value));
async function signal(req, res, path) {
  if (!signalling) return res.writeHead(404).end();
  const body = JSON.parse((await readBody(req, MAX_BODY)).toString() || '{}');
  if (path === '/signal/poll') {
    here.set(body.device, { name: body.name, at: Date.now() });
    const peers = [...here].filter(([d, p]) => d !== body.device && Date.now() - p.at < 6000).map(([device, p]) => ({ device, name: p.name }));
    const msgs = letters.get(body.device) ?? []; letters.delete(body.device);
    return json(res, { peers, msgs });
  }
  if (path === '/signal/send') { letters.set(body.to, [...(letters.get(body.to) ?? []), body].slice(-20)); return res.writeHead(204).end(); }
  res.writeHead(404).end();
}
// A stand-in for the few Google Drive calls that Inkove makes, kept in memory, so the slow way of
// syncing can be tried without a Google account.
const drive = new Map(), uploads = new Map();
const about = f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: String(f.data.length), ...(!knobs?.nosum && { sha256Checksum: f.sum ??= createHash('sha256').update(f.data).digest('hex') }) });
// For tests: PDFs and pictures go up slowly (`hold`, in milliseconds), the next downloads break off half way (`cut`), every
// piece takes a while (`slow`), nothing answers (`off`), parts of files are not given (`whole`), or it doesn't say what the
// SHA-256 of a file is (`nosum`). `log` is what was asked.
const knobs = process.env.KNOBS === 'on' ? { hold: 0, cut: 0, slow: 0, off: 0, whole: 0, nosum: 0 } : null, log = [], big = name => /^file-[^.]+$/.test(name);
const later = ms => new Promise(r => setTimeout(r, ms));
async function give(req, res, f) {
  const [, a, b] = req.headers.range?.match(/^bytes=(\d+)-(\d+)$/) ?? [], part = a && !knobs?.whole ? f.data.subarray(+a, +b + 1) : f.data;
  if (knobs) log.push(['down', f.name, part.length, part === f.data ? 0 : +a]);
  if (knobs?.slow && big(f.name)) await later(knobs.slow);
  res.writeHead(part === f.data ? 200 : 206, { 'Content-Type': f.type, 'Content-Length': part.length });
  if (!knobs?.cut || !big(f.name)) return res.end(part);
  knobs.cut--; res.write(part.subarray(0, part.length >> 1)); setTimeout(() => res.destroy(), 200);
}
async function fakeDrive(req, res, path, url) {
  const m = path.match(/^\/fake-drive\/drive\/v3\/files\/([^/]+)$/), u = path.match(/^\/fake-drive\/upload\/drive\/v3\/files\/([^/]+)$/);
  if (knobs && path === '/fake-drive/knobs') { Object.assign(knobs, JSON.parse(url.searchParams.get('set') ?? '{}')); return json(res, { ...knobs, files: [...drive.values()].map(about), log: url.searchParams.has('clear') ? log.splice(0) : log }); }
  if (knobs?.off) return res.writeHead(503).end();
  if (path === '/fake-drive/drive/v3/files' && req.method === 'GET') {
    const q = url.searchParams.get('q') ?? '', has = q.match(/name contains '([^']*)'/)?.[1], names = [...q.matchAll(/name = '([^']*)'/g)].map(m => m[1]), after = q.match(/modifiedTime > '([^']*)'/)?.[1];
    const files = [...drive.values()].filter(f => names.length ? names.includes(f.name) : after ? f.modifiedTime > after : !has || f.name.includes(has)).map(about);
    if (knobs) log.push(['list', q, files.length]);
    return json(res, { files });
  }
  if (path === '/fake-drive/drive/v3/about') return json(res, { user: { emailAddress: 'Test Drive on the laptop' } });
  if (m && req.method === 'GET') { const f = drive.get(m[1]); return f ? give(req, res, f) : res.writeHead(404).end(); }
  if (m && req.method === 'DELETE') { drive.delete(m[1]); return res.writeHead(204).end(); }
  if (path === '/fake-drive/upload/drive/v3/files' && req.method === 'POST') {
    const meta = JSON.parse((await readBody(req, MAX_BODY)).toString() || '{}'), id = randomUUID();
    uploads.set(id, meta);
    return res.writeHead(200, { Location: `https://${req.headers.host}/fake-drive/upload-session/${id}` }).end();
  }
  const session = path.match(/^\/fake-drive\/upload-session\/([^/]+)$/);
  if (session && req.method === 'PUT') {
    const meta = uploads.get(session[1]);
    if (!meta) return res.writeHead(404).end();
    uploads.delete(session[1]);
    if (knobs?.hold && big(meta.name)) await later(knobs.hold);
    const f = { id: randomUUID().replace(/-/g, ''), name: meta.name, type: meta.mimeType ?? 'application/octet-stream', data: await readBody(req, 500_000_000), modifiedTime: new Date().toISOString() };
    if (knobs) log.push(['up', f.name, f.data.length]);
    drive.set(f.id, f);
    return json(res, about(f));
  }
  if (u && req.method === 'PATCH') {
    const f = drive.get(u[1]);
    if (!f) return res.writeHead(404).end();
    f.data = await readBody(req, 500_000_000); f.sum = undefined; f.modifiedTime = new Date(Math.max(Date.now(), Date.parse(f.modifiedTime) + 1)).toISOString();
    return json(res, about(f));
  }
  res.writeHead(404).end();
}

const address = wifiAddress(), named = `${address.replace(/\./g, '-')}.nip.io`;
const own = certificate(address);
let namedContext = null;
const secure = createServer({ ...own, SNICallback: (servername, done) => {
  if (servername !== named) return done(null, null);
  try { namedContext ??= createSecureContext(certificate(address, named)); done(null, namedContext); } catch (e) { done(e); }
} }, (req, res) => {
  let path, url;
  try { url = new URL(req.url, 'https://local'); path = decodeURIComponent(url.pathname); } catch { return res.writeHead(400).end(); }
  if (path.startsWith('/signal/') && req.method === 'POST') return void signal(req, res, path).catch(() => res.writeHead(400).end());
  if (path.startsWith('/fake-drive/')) return void fakeDrive(req, res, path, url).catch(() => { if (!res.headersSent) res.writeHead(400).end(); });
  if (req.method === 'POST' && path === '/report') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > MAX_BODY) req.destroy(); });
    req.on('end', () => {
      try {
        const all = existsSync(reports) ? JSON.parse(readFileSync(reports, 'utf8')) : [];
        writeFileSync(reports, JSON.stringify([...all, JSON.parse(body)].slice(-20), null, 2));
        res.writeHead(204).end();
      } catch { res.writeHead(400).end(); }
    });
    return;
  }
  // A page that tests how a device gives space back (step 0 of Plan-Storage.md). It is not part of the app.
  if (req.method === 'GET' && path === '/space-test.html') return res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(readFileSync(join(home, 'scripts/space-test.html')));
  const file = resolve(app, `.${path === '/' ? '/index.html' : path}`), type = types[extname(file)];
  if (req.method !== 'GET' || !type || !file.startsWith(app + sep) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(readFileSync(file));
});

// An address typed without https:// arrives here as plain http. Send it to the secure address instead of dropping it,
// which Safari shows as "the network connection was lost".
const plain = createPlain((req, res) => res.writeHead(302, { Location: `https://${req.headers.host ?? `${address}:${port}`}${req.url}`, Connection: 'close' }).end());
createDoor(socket => {
  socket.on('error', () => socket.destroy());
  socket.once('data', first => {
    socket.pause();
    socket.unshift(first);
    (first[0] === 22 ? secure : plain).emit('connection', socket);   // 22 is how every secure connection begins
    process.nextTick(() => socket.resume());
  });
}).listen(port, () => console.log(`On your iPad (same Wi-Fi), open: https://${address}:${port}\nFor Google Drive on the trial, use: https://${named}:${port}`));
