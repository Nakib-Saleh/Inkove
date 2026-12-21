// Serves the built app to devices on the same Wi-Fi. Run: npm run ipad
// HTTPS is needed because Safari only gives web pages the full set of pen points on secure pages.
import { createServer as createPlain } from 'node:http';
import { createServer } from 'node:https';
import { createServer as createDoor } from 'node:net';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
function certificate(address) {
  const dir = join(tmpdir(), 'interleaf-lan');
  const key = join(dir, `${address}.key`), cert = join(dir, `${address}.crt`), config = join(dir, 'openssl.cnf');
  if (!existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(config, [
      '[req]', 'distinguished_name=dn', 'x509_extensions=ext', 'prompt=no', '[dn]', 'CN=Inkove on this Wi-Fi',
      '[ext]', `subjectAltName=IP:${address},IP:127.0.0.1,DNS:localhost`, 'extendedKeyUsage=serverAuth', '',
    ].join('\n'));
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-config', config, '-keyout', key, '-out', cert];
    const made = ['openssl', 'C:/Program Files/Git/mingw64/bin/openssl.exe', 'C:/Program Files/Git/usr/bin/openssl.exe'].some(bin => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!made) throw new Error('Could not run openssl. It comes with Git for Windows.');
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const address = wifiAddress();
const secure = createServer(certificate(address), (req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'https://local').pathname); } catch { return res.writeHead(400).end(); }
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
}).listen(port, () => console.log(`On your iPad (same Wi-Fi), open: https://${address}:${port}`));
