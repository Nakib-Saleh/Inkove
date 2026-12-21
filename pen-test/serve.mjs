// Serves the pen test to devices on the same Wi-Fi. Run: node pen-test/serve.mjs
// HTTPS is needed because Safari only gives web pages the full set of pen points on secure pages.
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 8443;
const resultsFile = join(here, 'results.json');
const MAX_BODY = 3_000_000;
const files = { '/': ['index.html', 'text/html'], '/ink.js': ['ink.js', 'text/javascript'] };

function wifiAddress() {
  const found = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list.filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && !/vEthernet|WSL|VirtualBox|VMware/i.test(name))
      .map(a => ({ name, address: a.address })));
  return (found.find(f => /wi-?fi|wlan/i.test(f.name)) ?? found[0])?.address ?? '127.0.0.1';
}

// The certificate is made on this laptop and kept in the temp folder, so its key never lands in the project.
function certificate(address) {
  const dir = join(tmpdir(), 'badion-pen-test');
  const key = join(dir, `${address}.key`), cert = join(dir, `${address}.crt`), config = join(dir, 'openssl.cnf');
  if (!existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(config, [
      '[req]', 'distinguished_name=dn', 'x509_extensions=ext', 'prompt=no',
      '[dn]', 'CN=Badion pen test',
      '[ext]', `subjectAltName=IP:${address},IP:127.0.0.1,DNS:localhost`, 'extendedKeyUsage=serverAuth', '',
    ].join('\n'));
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '90', '-config', config, '-keyout', key, '-out', cert];
    const candidates = ['openssl', 'C:/Program Files/Git/mingw64/bin/openssl.exe', 'C:/Program Files/Git/usr/bin/openssl.exe'];
    const made = candidates.some(bin => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!made) throw new Error('Could not run openssl. It comes with Git for Windows.');
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

function saveResult(text) {
  const entry = JSON.parse(text);
  const all = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : [];
  writeFileSync(resultsFile, JSON.stringify([...all, entry].slice(-10), null, 2));
}

const address = wifiAddress();
createServer(certificate(address), (req, res) => {
  const path = req.url.split('?')[0];
  const file = files[path];
  if (req.method === 'GET' && file) {
    res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-store' });
    return res.end(readFileSync(join(here, file[0])));
  }
  if (req.method === 'POST' && path === '/results') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > MAX_BODY) req.destroy(); });
    req.on('end', () => {
      try { saveResult(body); res.writeHead(204).end(); } catch { res.writeHead(400).end(); }
    });
    return;
  }
  res.writeHead(404).end();
}).listen(port, () => console.log(`On your iPad (same Wi-Fi), open: https://${address}:${port}`));
