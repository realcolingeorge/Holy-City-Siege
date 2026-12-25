// Online play: WebSocket rooms. The host's server runs the real game (rules engine + CPU turns)
// and streams events to every browser, so all players always see the same battle.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Game } from '../public/js/engine.js';
import { nextAction } from '../public/js/ai.js';

const GRACE_MS = 20000;      // a disconnected player's turn is played by autopilot after this
const ROOM_TTL = 6 * 3600e3; // empty rooms are cleaned up after this

// ---------------------------------------------------------------- minimal WebSocket (RFC 6455)
class Socket {
  constructor(sock) {
    this.sock = sock; this.buf = Buffer.alloc(0); this.open = true;
    sock.setNoDelay(true);
    sock.on('data', (d) => this.onData(d));
    sock.on('close', () => this.end());
    sock.on('error', () => this.end());
  }
  end() { if (!this.open) return; this.open = false; try { this.sock.destroy(); } catch { /* gone */ } this.onclose?.(); }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1], op = b0 & 0x0f, fin = b0 & 0x80, masked = b1 & 0x80;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (len > 4e6) return this.end();
      const need = off + (masked ? 4 : 0) + len; if (this.buf.length < need) return;
      let payload = Buffer.from(this.buf.subarray(off + (masked ? 4 : 0), need));
      if (masked) { const k = this.buf.subarray(off, off + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= k[i & 3]; }
      this.buf = this.buf.subarray(need);
      if (op === 0x8) return this.end();
      if (op === 0x9) { this.frame(0xA, payload); continue; }
      if (op === 0xA) { this.alive = true; continue; }
      if (op === 0x1 || op === 0x2) this.frag = [payload]; else if (op === 0x0 && this.frag) this.frag.push(payload);
      if (fin && this.frag) { const msg = Buffer.concat(this.frag).toString('utf8'); this.frag = null; try { this.onmessage?.(JSON.parse(msg)); } catch (e) { console.error('bad message', e.message); } }
    }
  }
  frame(op, data) {
    if (!this.open) return; const len = data.length; let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    try { this.sock.write(Buffer.concat([head, data])); } catch { this.end(); }
  }
  send(obj) { this.frame(0x1, Buffer.from(JSON.stringify(obj))); }
}

// ---------------------------------------------------------------- rooms
export function attachOnline(server, { DATA, readJSON, writeJSON, stats }) {
  const rooms = new Map();
  const code4 = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join(''); } while (rooms.has(c)); return c; };
  const avatars = () => readJSON(path.join(DATA, 'avatars.json'), []);
  const COLORS = ['#3aa0ff', '#ff3b4e', '#36d6a0', '#ffb43a', '#c86bff', '#f2f2f2', '#ff7ad1', '#9aff3a', '#3fe0ff', '#ff8a3a'];

  server.on('upgrade', (req, sock) => {
    if (!req.url.startsWith('/ws')) return sock.destroy();
    const key = req.headers['sec-websocket-key']; if (!key) return sock.destroy();
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const ws = new Socket(sock); ws.alive = true;
    ws.onmessage = (m) => handle(ws, m);
    ws.onclose = () => disconnect(ws);
  });
  setInterval(() => {
    for (const r of rooms.values()) {
      for (const m of r.members) if (m.ws) { if (!m.ws.alive) { m.ws.end(); continue; } m.ws.alive = false; m.ws.frame(0x9, Buffer.alloc(0)); }
      if (!r.members.some((m) => m.connected) && Date.now() - r.touched > ROOM_TTL) { clearTimeout(r.timer); rooms.delete(r.code); }
    }
  }, 25000);

  const pub = (r) => ({ code: r.code, started: !!r.game, settings: r.settings, cpus: r.cpus,
    members: r.members.map((m) => ({ id: m.id, avatar: m.avatar, color: m.color, host: m.host, connected: m.connected, seat: r.seats[m.id] ?? null })) });
  const broadcast = (r, msg) => { for (const m of r.members) if (m.connected) m.ws.send(msg); };
  const sendRoom = (r) => broadcast(r, { t: 'room', room: pub(r) });
  const taken = (r, except) => ({ av: new Set([...r.members.filter((m) => m !== except).map((m) => m.avatar), ...r.cpus.map((c) => c.avatar)]), col: new Set([...r.members.filter((m) => m !== except).map((m) => m.color), ...r.cpus.map((c) => c.color)]) });
  const freeAvatar = (r, except) => { const t = taken(r, except); return avatars().find((a) => !t.av.has(a.id)); };
  const freeColor = (r, pref, except) => { const t = taken(r, except); return !t.col.has(pref) ? pref : COLORS.find((c) => !t.col.has(c)) || pref; };
  const total = (r) => r.members.length + r.cpus.length;

  function handle(ws, m) {
    const r = ws.room; const me = ws.member;
    if (r) r.touched = Date.now();
    switch (m.t) {
      case 'hello': return hello(ws, m);
      case 'pick': {
        if (!r || r.game) return;
        const t = taken(r, me);
        if (m.avatar && !t.av.has(m.avatar)) { me.avatar = m.avatar; const a = avatars().find((x) => x.id === m.avatar); if (!m.color && a) me.color = freeColor(r, a.color, me); }
        if (m.color && !t.col.has(m.color)) me.color = m.color;
        return sendRoom(r);
      }
      case 'cpu': {
        if (!r || r.game || !me.host) return;
        if (m.op === 'add' && total(r) < 6) { const a = freeAvatar(r); if (a) r.cpus.push({ avatar: a.id, color: freeColor(r, a.color), level: m.level || 'hard' }); }
        if (m.op === 'remove') r.cpus.splice(m.i, 1);
        if (m.op === 'level' && r.cpus[m.i]) r.cpus[m.i].level = m.level;
        if (m.op === 'avatar' && r.cpus[m.i]) { const t = taken(r); const list = avatars(); let i = list.findIndex((a) => a.id === r.cpus[m.i].avatar);
          for (let k = 0; k < list.length; k++) { i = (i + (m.dir || 1) + list.length) % list.length; if (!t.av.has(list[i].id)) { r.cpus[m.i].avatar = list[i].id; break; } } }
        return sendRoom(r);
      }
      case 'settings': { if (!r || r.game || !me.host) return; Object.assign(r.settings, m.settings || {}); return sendRoom(r); }
      case 'start': return start(r, me);
      case 'act': return act(r, me, m.action);
      case 'reset': { if (!r || !me.host) return; clearTimeout(r.timer); r.game = null; r.seats = {}; return sendRoom(r); }
      case 'leave': { if (!r) return; if (!r.game && !me.host) r.members = r.members.filter((x) => x !== me); ws.room = null; ws.member = null; me.connected = false; me.ws = null; return sendRoom(r); }
    }
  }

  function hello(ws, m) {
    let r, me;
    if (m.create) {
      r = { code: code4(), touched: Date.now(), members: [], cpus: [], seats: {}, settings: { setup: 'deal', mapId: 'charleston', halls: readJSON(path.join(DATA, 'rules.json'), {}).townHallsToWin ?? 4, startHall: false, speed: 1 }, game: null, timer: null };
      rooms.set(r.code, r);
    } else {
      r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return ws.send({ t: 'err', fatal: true, error: `No game with code ${String(m.code || '').toUpperCase()}. Ask the host for a fresh link.` });
      me = r.members.find((x) => x.token && x.token === m.token);
    }
    if (!me) {
      if (!r.game && total(r) >= 6) return ws.send({ t: 'err', fatal: true, error: 'That war room is full (6 commanders).' });
      const a = freeAvatar(r);
      me = { id: crypto.randomBytes(4).toString('hex'), token: crypto.randomBytes(12).toString('hex'), host: !!m.create, avatar: a?.id, color: freeColor(r, a?.color || COLORS[0]) };
      if (r.game) me.spectator = true;
      r.members.push(me);
    }
    if (me.ws && me.ws !== ws) { me.ws.room = null; me.ws.end(); }
    me.ws = ws; me.connected = true; me.lastSeen = Date.now(); ws.room = r; ws.member = me;
    ws.send({ t: 'welcome', code: r.code, token: me.token, id: me.id, host: me.host });
    sendRoom(r);
    if (r.game) { ws.send({ t: 'start', state: r.game.s, map: r.map, catalog: r.catalog, seat: r.seats[me.id] ?? -1, events: [] }); pump(r); }
  }

  function disconnect(ws) {
    const r = ws.room, me = ws.member; if (!r || !me || me.ws !== ws) return;
    me.connected = false; me.ws = null; me.lastSeen = Date.now();
    if (!r.game && !me.host) r.members = r.members.filter((x) => x !== me);
    sendRoom(r); if (r.game) pump(r);
  }

  function start(r, me) {
    if (!r || r.game || !me?.host) return;
    const list = avatars(); const byId = Object.fromEntries(list.map((a) => [a.id, a]));
    const humans = r.members.filter((m) => !m.spectator && byId[m.avatar]);
    const entries = [...humans.map((m) => ({ m, a: byId[m.avatar], color: m.color, ai: null })), ...r.cpus.filter((c) => byId[c.avatar]).map((c) => ({ a: byId[c.avatar], color: c.color, ai: c.level }))];
    if (entries.length < 2) return me.ws?.send({ t: 'err', error: 'Need at least two commanders (add a CPU or invite a friend).' });
    const map = readJSON(path.join(DATA, 'maps', r.settings.mapId + '.json'), null) || readJSON(path.join(DATA, 'maps', 'charleston.json'), null);
    const catalog = readJSON(path.join(DATA, 'powerups.json'), {});
    const rules = { ...readJSON(path.join(DATA, 'rules.json'), {}), townHallsToWin: +r.settings.halls, startingTownHall: !!r.settings.startHall };
    if (r.settings.events === false) rules.events = false;
    const players = entries.map((e) => ({ name: e.a.name || e.a.callsign, callsign: e.a.callsign, avatarId: e.a.id, color: e.color, ai: e.ai, powerups: e.a.powerups || [] }));
    r.game = Game.create({ map, players, rules, catalog, setup: r.settings.setup === 'draft' ? 'draft' : 'deal' }); r.map = map; r.catalog = catalog; r.seats = {}; r.statsDone = false;
    entries.forEach((e, i) => { if (e.m) r.seats[e.m.id] = i; });
    const events = r.game.flush();
    for (const m of r.members) if (m.connected) m.ws.send({ t: 'start', state: r.game.s, map, catalog, seat: r.seats[m.id] ?? -1, events });
    sendRoom(r); save(r); later(r, est(events));
  }

  function act(r, me, action) {
    const g = r?.game; if (!g || !action) return;
    if (r.seats[me.id] !== g.s.cur || g.cur.ai) return me.ws?.send({ t: 'err', error: 'Not your turn' });
    const res = g.perform(action);
    if (!res.ok) return me.ws?.send({ t: 'err', error: res.error });
    broadcast(r, { t: 'ev', events: res.events || [], state: g.s });
    if (res.events?.some((e) => e.type === 'turn' || e.type === 'win')) save(r);
    later(r, est(res.events || []));
  }

  // CPU turns and autopilot for players who dropped out
  function later(r, ms) { clearTimeout(r.timer); r.timer = setTimeout(() => pump(r), ms); }
  function pump(r) {
    clearTimeout(r.timer); const g = r.game; if (!g || g.s.winner !== null) return;
    const p = g.cur; const owner = r.members.find((m) => r.seats[m.id] === p.id);
    let auto = !!p.ai;
    if (!p.ai && owner && !owner.connected) { const wait = owner.lastSeen + GRACE_MS - Date.now(); if (wait > 0) return later(r, wait + 50); auto = true; }
    if (!p.ai && !owner) auto = true;
    if (!auto) return;
    let res = g.perform(nextAction(g)); if (!res.ok) res = g.perform({ a: 'endphase' });
    broadcast(r, { t: 'ev', events: res.events || [], state: g.s });
    if (res.events?.some((e) => e.type === 'turn' || e.type === 'win')) save(r);
    later(r, est(res.events || []) / (r.settings.speed || 1));
  }
  function est(events) {
    let ms = 120;
    for (const e of events) ms += ({ turn: 1700, event: 3600, capture: 650, silo: 7400, ability: 6200, zone: 1500, commander_killed: 1900, commander_retreat: 1600, claim: 380, draft_start: 2000, troops_dealt: 5600, eliminated: 2200, decree: 2000, mayor: 1700, seize: 1400, fortify: 800, deploy: 200, build: 800, commander: 500, win: 2600 })[e.type]
      ?? (e.type === 'battle' ? battleMs(e) : 150);
    return ms;
  }
  // matches the dice theater on the clients: full first round (with modifier badges), quicker blitz rounds
  function battleMs(e) {
    const r0 = e.rounds[0] || { attMods: [], defMods: [] };
    const shown = e.rounds.length > 6 ? 5 : e.rounds.length;
    if (e.fast) return 900 + e.rounds.length * 700 + (e.captured ? 700 : 0); // auto-roll: just the casualties
    return 4500 + (r0.attMods.length + r0.defMods.length) * 750 + (r0.rerolled ? 1500 : 0) + (shown - 1) * 1250 + (e.captured ? 800 : 600);
  }
  function save(r) {
    if (r.game?.s.winner !== null && r.game?.s.winner !== undefined && !r.statsDone) { r.statsDone = true; try { stats?.record(r.game.s, { map: r.map.name + ' (online)', online: true }); } catch { /* best effort */ } }
    try { writeJSON(path.join(DATA, 'saves', `online-${r.code.toLowerCase()}.json`), { state: r.game.s, mapId: r.map.id, mapName: r.map.name + ' (online)', map: r.map, catalog: r.catalog, saved: Date.now() }); } catch { /* best effort */ }
  }
  return { rooms };
}
