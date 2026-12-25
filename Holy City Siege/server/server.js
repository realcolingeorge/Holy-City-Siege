// HOLY CITY SIEGE — game server. No dependencies: needs only Node.js 18+.
// Serves the game, the Command Center editor, and a JSON API backed by files in /data.
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { attachOnline } from './online.js';
import { makeStats } from './stats.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const PORT = +process.env.PORT || 4280;
for (const d of ['maps', 'uploads', 'saves']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ico': 'image/x-icon' };
const safeId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
const readJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJSON = (f, v) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); };

function send(res, code, body, type = 'application/json') {
  const buf = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(buf);
}
function body(req, limit = 40e6) {
  return new Promise((ok, bad) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { bad(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { bad(e); } });
  });
}
function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}
function listMaps() {
  return fs.readdirSync(path.join(DATA, 'maps')).filter((f) => f.endsWith('.json')).map((f) => {
    const m = readJSON(path.join(DATA, 'maps', f), null);
    return m && { id: m.id, name: m.name, subtitle: m.subtitle || '', region: m.region || '', blurb: m.blurb || '', style: m.style || '', order: m.id === 'charleston' ? 0 : m.order ?? 99, districts: (m.districts || []).length, zones: (m.zones || []).length, bridges: (m.bridges || []).length };
  }).filter(Boolean).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)); // Charleston is the flagship, always first
}

const lanIPs = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
let publicUrl = null;
const netInfo = () => ({ lan: lanIPs().map((ip) => `http://${ip}:${PORT}`), public: publicUrl });
// Editing the game's files is only allowed from the host computer itself (not from Wi-Fi or internet guests)
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];

const stats = makeStats({ DATA, readJSON, writeJSON });
const api = {
  'GET /api/bootstrap': () => ({
    net: netInfo(),
    maps: listMaps(), avatars: readJSON(path.join(DATA, 'avatars.json'), []),
    powerups: readJSON(path.join(DATA, 'powerups.json'), {}), rules: readJSON(path.join(DATA, 'rules.json'), {}),
    settings: readJSON(path.join(DATA, 'settings.json'), {}),
  }),
  'GET /api/maps': () => listMaps(),
  'GET /api/maps/:id': (p) => readJSON(path.join(DATA, 'maps', safeId(p.id) + '.json'), null) || [404, { error: 'no such map' }],
  'PUT /api/maps/:id': (p, b) => { const id = safeId(p.id); if (!id || !Array.isArray(b.districts)) return [400, { error: 'bad map' }]; b.id = id; writeJSON(path.join(DATA, 'maps', id + '.json'), b); return { ok: true, id }; },
  'DELETE /api/maps/:id': (p) => { const f = path.join(DATA, 'maps', safeId(p.id) + '.json'); if (fs.existsSync(f)) fs.renameSync(f, f + '.deleted'); return { ok: true }; },
  'GET /api/avatars': () => readJSON(path.join(DATA, 'avatars.json'), []),
  'PUT /api/avatars': (p, b) => { if (!Array.isArray(b)) return [400, { error: 'expected a list' }]; writeJSON(path.join(DATA, 'avatars.json'), b); return { ok: true }; },
  'GET /api/powerups': () => readJSON(path.join(DATA, 'powerups.json'), {}),
  'PUT /api/powerups': (p, b) => { writeJSON(path.join(DATA, 'powerups.json'), b); return { ok: true }; },
  'GET /api/rules': () => readJSON(path.join(DATA, 'rules.json'), {}),
  'PUT /api/rules': (p, b) => { writeJSON(path.join(DATA, 'rules.json'), b); return { ok: true }; },
  'PUT /api/settings': (p, b) => { writeJSON(path.join(DATA, 'settings.json'), b); return { ok: true }; },
  'POST /api/upload': (p, b) => {
    const m = /^data:(image\/(png|jpeg|webp|gif)|audio\/(mpeg|ogg|wav));base64,(.+)$/.exec(b.data || '');
    if (!m) return [400, { error: 'expected an image or audio data URL' }];
    const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav' }[m[1]];
    const base = safeId(path.parse(b.name || 'file').name) || 'file';
    const name = `${base}-${crypto.randomBytes(3).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(DATA, 'uploads', name), Buffer.from(m[4], 'base64'));
    return { ok: true, url: '/uploads/' + name };
  },
  'GET /api/stats': () => stats.load(),
  'POST /api/stats': (p, b) => stats.record(b.state, { map: b.map, online: false }),
  'DELETE /api/stats': () => stats.reset(),
  'GET /api/saves': () => fs.readdirSync(path.join(DATA, 'saves')).filter((f) => f.endsWith('.json')).map((f) => {
    const s = readJSON(path.join(DATA, 'saves', f), null); if (!s) return null;
    return { id: path.parse(f).name, saved: s.saved, map: s.mapName, round: s.state?.round, players: (s.state?.players || []).map((p) => p.callsign), over: s.state?.winner !== null && s.state?.winner !== undefined };
  }).filter(Boolean).sort((a, b) => (b.saved || 0) - (a.saved || 0)),
  'GET /api/saves/:id': (p) => readJSON(path.join(DATA, 'saves', safeId(p.id) + '.json'), null) || [404, { error: 'no such save' }],
  'PUT /api/saves/:id': (p, b) => { b.saved = Date.now(); writeJSON(path.join(DATA, 'saves', safeId(p.id) + '.json'), b); return { ok: true }; },
  'DELETE /api/saves/:id': (p) => { const f = path.join(DATA, 'saves', safeId(p.id) + '.json'); if (fs.existsSync(f)) fs.unlinkSync(f); return { ok: true }; },
};
const routes = Object.entries(api).map(([k, fn]) => {
  const [method, pat] = k.split(' ');
  const keys = []; const re = new RegExp('^' + pat.replace(/:(\w+)/g, (_, n) => (keys.push(n), '([^/]+)')) + '$');
  return { method, re, keys, fn };
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p.startsWith('/api/')) {
      for (const r of routes) {
        const m = r.method === req.method && r.re.exec(p);
        if (m) {
          const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
          if (r.method !== 'GET' && !isLocal(req)) return send(res, 403, { error: 'Only the host computer can change game files' });
          const b = ['PUT', 'POST'].includes(req.method) ? await body(req) : null;
          const out = await r.fn(params, b);
          return Array.isArray(out) && typeof out[0] === 'number' ? send(res, out[0], out[1]) : send(res, 200, out);
        }
      }
      return send(res, 404, { error: 'unknown endpoint' });
    }
    if (p.startsWith('/uploads/')) return serveFile(res, path.join(DATA, 'uploads', path.basename(p)));
    if (p.startsWith('/data/')) { const f = path.join(DATA, path.normalize(p.slice(6)).replace(/^(\.\.[/\\])+/, '')); if (!f.startsWith(DATA) || f.includes('saves')) return send(res, 403, { error: 'no' }); return serveFile(res, f); }
    let f = path.join(PUB, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(PUB)) return send(res, 403, { error: 'no' });
    if (p === '/' ) f = path.join(PUB, 'index.html');
    if (p === '/admin' || p === '/command') f = path.join(PUB, 'admin.html');
    return serveFile(res, f);
  } catch (e) {
    console.error(e); send(res, 500, { error: String(e.message || e) });
  }
});

attachOnline(server, { DATA, readJSON, writeJSON, stats });

function startTunnel() {
  const bin = process.env.CLOUDFLARED; if (!bin) { console.log('  (Online tunnel not available: cloudflared missing)'); return; }
  console.log('  Opening an internet link for friends… (takes ~10 seconds)');
  const cf = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  const scan = (buf) => { const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(buf.toString()); if (m && !publicUrl) { publicUrl = m[0];
    console.log('\n  ════════════════════════════════════════════════════════════');
    console.log(`   INTERNET INVITE LINK:  ${publicUrl}`);
    console.log('   Friends anywhere can open it in a browser to join your war room.');
    console.log('  ════════════════════════════════════════════════════════════\n'); } };
  cf.stdout.on('data', scan); cf.stderr.on('data', scan);
  cf.on('exit', (c) => { publicUrl = null; console.log('  Internet link closed (cloudflared exited ' + c + ')'); });
  const kill = () => { try { cf.kill(); } catch { /* already gone */ } };
  process.on('exit', kill); process.on('SIGINT', () => { kill(); process.exit(0); }); process.on('SIGTERM', () => { kill(); process.exit(0); });
}

server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.log(`\n  The game server is already running — open http://localhost:${PORT}\n`); process.exit(0); } throw e; });
server.listen(PORT, '0.0.0.0', () => {
  const lan = lanIPs();
  console.log('\n  ███ HOLY CITY SIEGE ███  server online');
  console.log(`  Game:            http://localhost:${PORT}`);
  console.log(`  Command Center:  http://localhost:${PORT}/admin`);
  for (const ip of lan) console.log(`  On your Wi-Fi:   http://${ip}:${PORT}`);
  console.log('\n  Leave this window open while you play. Ctrl+C to stop.\n');
  if (process.argv.includes('--online')) startTunnel();
});
