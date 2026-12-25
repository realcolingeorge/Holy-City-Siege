// Holy City Siege on Cloudflare: online war rooms + shared all-time stats for the website version.
//   /ws?create=1  or  /ws?room=ABCD   WebSocket into a war room (one Durable Object per room code)
//   GET/POST /api/stats               all-time stats shared by everyone who plays on the website
// Same protocol as server/online.js, so the game's browser code works with either.
// Game data (maps, commanders, powers, rules) is read from the published website (SITE_URL).
import { DurableObject } from 'cloudflare:workers';
import { Game } from '../../public/js/engine.js';
import { nextAction } from '../../public/js/ai.js';

const GRACE_MS = 20000;      // a disconnected player's turn is played by autopilot after this
const ROOM_TTL = 6 * 3600e3; // an abandoned room's code can be reused after this
const COLORS = ['#3aa0ff', '#ff3b4e', '#36d6a0', '#ffb43a', '#c86bff', '#f2f2f2', '#ff7ad1', '#9aff3a', '#3fe0ff', '#ff8a3a'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (n) => [...bytes(n)].map((b) => b.toString(16).padStart(2, '0')).join('');
const code4 = () => [...bytes(4)].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[b % 24]).join('');

async function siteJSON(env, file) {
  const base = String(env.SITE_URL || '').replace(/\/$/, '');
  const r = await fetch(`${base}/data/${file}`, { cf: { cacheTtl: 60 } });
  if (!r.ok) throw new Error(`Couldn't load ${file} from ${base} (${r.status})`);
  return r.json();
}

// ---------------------------------------------------------------- front door
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      let code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (url.searchParams.has('create')) { // pick a code that isn't in use
        code = '';
        for (let i = 0; i < 8 && !code; i++) { const c = code4(); const info = await env.ROOMS.get(env.ROOMS.idFromName(c)).info(); if (!info.live) code = c; }
        if (!code) return new Response('Could not find a free room code, try again', { status: 503 });
      }
      if (code.length !== 4) return new Response('Bad room code', { status: 400 });
      const fwd = new URL(req.url); fwd.searchParams.set('code', code);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(new Request(fwd, req));
    }

    if (url.pathname === '/api/stats') {
      const stats = env.STATS.get(env.STATS.idFromName('all'));
      if (req.method === 'GET') return json(await stats.load());
      if (req.method === 'POST') {
        if (+(req.headers.get('Content-Length') || 0) > 400000) return json({ error: 'too big' }, 413);
        const b = await req.json().catch(() => null);
        return json(await stats.record(b?.state, { map: typeof b?.map === 'string' ? b.map.slice(0, 80) : undefined, online: false }));
      }
      return json({ error: 'Shared stats can only be read or added to from the website' }, 405);
    }

    if (url.pathname === '/' || url.pathname === '/api/health') return json({ ok: true, game: 'Holy City Siege', site: env.SITE_URL });
    return json({ error: 'not found' }, 404);
  },
};

// ---------------------------------------------------------------- shared all-time stats (one record per finished game)
export class Stats extends DurableObject {
  async load() {
    const all = await this.ctx.storage.list({ prefix: 'g:' });
    return { v: 1, games: [...all.values()].sort((a, b) => a.date - b.date) };
  }
  async record(state, meta = {}) {
    if (!state || state.winner === null || state.winner === undefined || !Array.isArray(state.players) || state.players.length > 10) return { ok: false, error: 'game not finished' };
    const rec = summarize(state, meta); if (!rec.id) rec.id = 'g' + Date.now().toString(36);
    const key = 'g:' + String(rec.id).slice(0, 60);
    if (await this.ctx.storage.get(key)) return { ok: true, duplicate: true };
    await this.ctx.storage.put(key, rec);
    const all = await this.ctx.storage.list({ prefix: 'g:' });
    if (all.size > 2000) await this.ctx.storage.delete([...all.entries()].sort((a, b) => a[1].date - b[1].date).slice(0, all.size - 2000).map(([k]) => k));
    return { ok: true };
  }
}
function summarize(state, { id, date, map, online } = {}) { // same record as server/stats.js
  const owned = (pid) => Object.values(state.d || {}).filter((x) => x.owner === pid).length;
  const lastWin = [...(state.log || [])].reverse().find((l) => /held|controls|eliminated/.test(l.m || ''));
  return {
    id: state.gameId || id, date: date || Date.now(), map: map || state.mapId, rounds: state.round, online: !!online,
    winner: state.winner, reason: lastWin?.m || '',
    players: state.players.map((p) => ({
      avatarId: p.avatarId, callsign: p.callsign, color: p.color, human: p.human ?? !p.ai, ai: p.ai || null,
      won: p.id === state.winner, alive: p.alive, districts: owned(p.id), stars: p.stars, stats: p.stats || {},
    })),
  };
}

// ---------------------------------------------------------------- one online war room
// Uses hibernating WebSockets, and alarms for CPU turns, so a room costs nothing while it waits.
// Everything is saved after each change, so a room survives restarts and reconnects.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.r = null; this.g = null; this.avatarList = null;
    ctx.blockConcurrencyWhile(async () => {
      this.r = (await ctx.storage.get('room')) || null;
      if (this.r?.started) {
        const s = await ctx.storage.get(['state', 'map', 'catalog']);
        if (s.get('state') && s.get('map')) { this.map = s.get('map'); this.catalog = s.get('catalog') || {}; this.g = new Game(s.get('state'), this.map, this.catalog); }
        else this.r.started = false;
      }
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}')); // keep-alives don't wake the room
  }

  info() { return { live: this.live() }; }
  live() { return !!this.r && (this.ctx.getWebSockets().length > 0 || Date.now() - (this.r.touched || 0) < ROOM_TTL); }

  async fetch(req) {
    const url = new URL(req.url);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ code: url.searchParams.get('code') });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, data) {
    let m; try { m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    try { await this.handle(ws, m); } catch (e) { console.error('room error', e?.stack || e); this.send(ws, { t: 'err', error: 'Server hiccup: ' + (e?.message || e) }); }
  }
  async webSocketClose(ws) { try { ws.close(1000, 'bye'); } catch { /* already closed */ } await this.disconnect(ws); }
  async webSocketError(ws) { await this.disconnect(ws); }
  async alarm() { await this.pump(); }

  // ---- helpers
  sockets(mid, except) { return this.ctx.getWebSockets().filter((w) => w !== except && w.deserializeAttachment()?.mid === mid); }
  isOn(mid, except) { return this.sockets(mid, except).length > 0; }
  me(ws) { const mid = ws.deserializeAttachment()?.mid; return mid ? this.r?.members.find((x) => x.id === mid) : null; }
  send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch { /* gone */ } }
  broadcast(obj, except) { const s = JSON.stringify(obj); for (const w of this.ctx.getWebSockets()) if (w !== except && w.deserializeAttachment()?.mid) try { w.send(s); } catch { /* gone */ } }
  pub(except) { const r = this.r; return { code: r.code, started: !!this.g, settings: r.settings, cpus: r.cpus,
    members: r.members.map((m) => ({ id: m.id, avatar: m.avatar, color: m.color, host: m.host, connected: this.isOn(m.id, except), seat: r.seats[m.id] ?? null })) }; }
  sendRoom(except) { this.broadcast({ t: 'room', room: this.pub(except) }, except); }
  async avatars(fresh) { if (!this.avatarList || fresh) this.avatarList = await siteJSON(this.env, 'avatars.json'); return this.avatarList; }
  taken(except) { const r = this.r; return { av: new Set([...r.members.filter((m) => m !== except).map((m) => m.avatar), ...r.cpus.map((c) => c.avatar)]), col: new Set([...r.members.filter((m) => m !== except).map((m) => m.color), ...r.cpus.map((c) => c.color)]) }; }
  async freeAvatar(except) { const t = this.taken(except); return (await this.avatars()).find((a) => !t.av.has(a.id)); }
  freeColor(pref, except) { const t = this.taken(except); return !t.col.has(pref) ? pref : COLORS.find((c) => !t.col.has(c)) || pref; }
  total() { return this.r.members.length + this.r.cpus.length; }
  async save(withState) { this.r.touched = Date.now(); const put = { room: this.r }; if (withState && this.g) put.state = this.g.s; await this.ctx.storage.put(put); }

  // ---- messages (same as server/online.js)
  async handle(ws, m) {
    if (m.t === 'hello') return this.hello(ws, m);
    const r = this.r; const me = this.me(ws); if (!r || !me) return;
    switch (m.t) {
      case 'pick': {
        if (this.g) return;
        const t = this.taken(me);
        if (m.avatar && !t.av.has(m.avatar)) { me.avatar = m.avatar; const a = (await this.avatars()).find((x) => x.id === m.avatar); if (!m.color && a) me.color = this.freeColor(a.color, me); }
        if (m.color && !t.col.has(m.color)) me.color = m.color;
        this.sendRoom(); return this.save();
      }
      case 'cpu': {
        if (this.g || !me.host) return;
        if (m.op === 'add' && this.total() < 6) { const a = await this.freeAvatar(); if (a) r.cpus.push({ avatar: a.id, color: this.freeColor(a.color), level: m.level || 'hard' }); }
        if (m.op === 'remove') r.cpus.splice(m.i, 1);
        if (m.op === 'level' && r.cpus[m.i]) r.cpus[m.i].level = m.level;
        if (m.op === 'avatar' && r.cpus[m.i]) { const t = this.taken(); const list = await this.avatars(); let i = list.findIndex((a) => a.id === r.cpus[m.i].avatar);
          for (let k = 0; k < list.length; k++) { i = (i + (m.dir || 1) + list.length) % list.length; if (!t.av.has(list[i].id)) { r.cpus[m.i].avatar = list[i].id; break; } } }
        this.sendRoom(); return this.save();
      }
      case 'settings': { if (this.g || !me.host) return; Object.assign(r.settings, m.settings || {}); this.sendRoom(); return this.save(); }
      case 'start': return this.start(ws, me);
      case 'act': return this.act(ws, me, m.action);
      case 'reset': { if (!me.host) return; await this.ctx.storage.deleteAlarm(); this.g = null; r.started = false; r.seats = {}; await this.ctx.storage.delete(['state', 'map', 'catalog']); this.sendRoom(); return this.save(); }
      case 'leave': {
        if (!this.g && !me.host) r.members = r.members.filter((x) => x !== me);
        me.lastSeen = Date.now(); ws.serializeAttachment({}); this.sendRoom(); return this.save();
      }
    }
  }

  async hello(ws, m) {
    const code = ws.deserializeAttachment()?.code;
    let me;
    if (m.create) {
      if (this.r && this.live() && this.r.members.some((x) => this.isOn(x.id, ws))) return this.send(ws, { t: 'err', fatal: true, error: 'That room code is busy. Try hosting again.' });
      const rules = await siteJSON(this.env, 'rules.json').catch(() => ({}));
      this.r = { code, touched: Date.now(), members: [], cpus: [], seats: {}, started: false, statsDone: false,
        settings: { setup: 'deal', mapId: 'charleston', halls: rules.townHallsToWin ?? 4, startHall: false, speed: 1 } };
      this.g = null; await this.ctx.storage.deleteAlarm(); await this.ctx.storage.delete(['state', 'map', 'catalog']);
      await this.avatars(true);
    } else {
      if (!this.r || !this.live()) return this.send(ws, { t: 'err', fatal: true, error: `No game with code ${String(m.code || code || '').toUpperCase()}. Ask the host for a fresh link.` });
      me = this.r.members.find((x) => x.token && x.token === m.token);
    }
    if (!me) {
      if (!this.g && this.total() >= 6) return this.send(ws, { t: 'err', fatal: true, error: 'That war room is full (6 commanders).' });
      const a = await this.freeAvatar();
      me = { id: hex(4), token: hex(12), host: !!m.create, avatar: a?.id, color: this.freeColor(a?.color || COLORS[0]) };
      if (this.g) me.spectator = true;
      this.r.members.push(me);
    }
    for (const w of this.sockets(me.id, ws)) { w.serializeAttachment({}); try { w.close(4000, 'replaced'); } catch { /* gone */ } } // same seat opened elsewhere
    ws.serializeAttachment({ mid: me.id, code: this.r.code });
    me.lastSeen = Date.now();
    this.send(ws, { t: 'welcome', code: this.r.code, token: me.token, id: me.id, host: me.host });
    this.sendRoom(); await this.save();
    if (this.g) { this.send(ws, { t: 'start', state: this.g.s, map: this.map, catalog: this.catalog, seat: this.r.seats[me.id] ?? -1, events: [] }); await this.pump(); }
  }

  async disconnect(ws) {
    const me = this.me(ws); if (!me || !this.r) return;
    ws.serializeAttachment({});
    if (this.isOn(me.id, ws)) return; // still connected in another tab
    me.lastSeen = Date.now();
    if (!this.g && !me.host) this.r.members = this.r.members.filter((x) => x !== me);
    this.sendRoom(ws); await this.save();
    if (this.g) await this.pump();
  }

  async start(ws, me) {
    const r = this.r; if (this.g || !me.host) return;
    const list = await this.avatars(true); const byId = Object.fromEntries(list.map((a) => [a.id, a]));
    const humans = r.members.filter((m) => !m.spectator && byId[m.avatar]);
    const entries = [...humans.map((m) => ({ m, a: byId[m.avatar], color: m.color, ai: null })), ...r.cpus.filter((c) => byId[c.avatar]).map((c) => ({ a: byId[c.avatar], color: c.color, ai: c.level }))];
    if (entries.length < 2) return this.send(ws, { t: 'err', error: 'Need at least two commanders (add a CPU or invite a friend).' });
    const map = await siteJSON(this.env, `maps/${String(r.settings.mapId || 'charleston').replace(/[^a-z0-9_-]/gi, '')}.json`).catch(() => siteJSON(this.env, 'maps/charleston.json'));
    const [catalog, baseRules] = await Promise.all([siteJSON(this.env, 'powerups.json'), siteJSON(this.env, 'rules.json').catch(() => ({}))]);
    const rules = { ...baseRules, townHallsToWin: +r.settings.halls, startingTownHall: !!r.settings.startHall };
    if (r.settings.events === false) rules.events = false;
    const players = entries.map((e) => ({ name: e.a.name || e.a.callsign, callsign: e.a.callsign, avatarId: e.a.id, color: e.color, ai: e.ai, powerups: e.a.powerups || [] }));
    this.g = Game.create({ map, players, rules, catalog, setup: r.settings.setup === 'draft' ? 'draft' : 'deal' });
    this.map = map; this.catalog = catalog; r.seats = {}; r.started = true; r.statsDone = false;
    entries.forEach((e, i) => { if (e.m) r.seats[e.m.id] = i; });
    const events = this.g.flush();
    for (const w of this.ctx.getWebSockets()) { const mid = w.deserializeAttachment()?.mid; if (mid) this.send(w, { t: 'start', state: this.g.s, map, catalog, seat: r.seats[mid] ?? -1, events }); }
    this.sendRoom();
    await this.ctx.storage.put({ map, catalog }); await this.save(true);
    await this.later(est(events));
  }

  async act(ws, me, action) {
    const g = this.g; if (!g || !action) return;
    if (this.r.seats[me.id] !== g.s.cur || g.cur.ai) return this.send(ws, { t: 'err', error: 'Not your turn' });
    const res = g.perform(action);
    if (!res.ok) return this.send(ws, { t: 'err', error: res.error });
    this.broadcast({ t: 'ev', events: res.events || [], state: g.s });
    await this.afterStep(res.events);
    await this.later(est(res.events || []));
  }

  // CPU turns and autopilot for players who dropped out (paused while nobody is connected)
  async later(ms) { await this.ctx.storage.setAlarm(Date.now() + Math.max(10, ms)); }
  async pump() {
    await this.ctx.storage.deleteAlarm();
    const g = this.g; if (!g || g.s.winner !== null) return;
    if (!this.r.members.some((m) => this.isOn(m.id))) return; // everyone left: pick up where we were when someone returns
    const p = g.cur; const owner = this.r.members.find((m) => this.r.seats[m.id] === p.id);
    let auto = !!p.ai;
    if (!p.ai && owner && !this.isOn(owner.id)) { const wait = (owner.lastSeen || 0) + GRACE_MS - Date.now(); if (wait > 0) return this.later(wait + 50); auto = true; }
    if (!p.ai && !owner) auto = true;
    if (!auto) return;
    let res = g.perform(nextAction(g)); if (!res.ok) res = g.perform({ a: 'endphase' });
    this.broadcast({ t: 'ev', events: res.events || [], state: g.s });
    await this.afterStep(res.events);
    await this.later(est(res.events || []) / (this.r.settings.speed || 1));
  }
  async afterStep() {
    if (this.g.s.winner !== null && !this.r.statsDone) {
      this.r.statsDone = true;
      try { await this.env.STATS.get(this.env.STATS.idFromName('all')).record(this.g.s, { map: (this.map?.name || 'Map') + ' (online)', online: true }); } catch (e) { console.error('stats', e); }
    }
    await this.save(true);
  }
}

// how long the clients take to play back a batch of events (so CPU turns wait for the animations)
function est(events) {
  let ms = 120;
  for (const e of events) ms += ({ turn: 1700, event: 3600, capture: 650, silo: 7400, ability: 6200, zone: 1500, commander_killed: 1900, commander_retreat: 1600, claim: 380, draft_start: 2000, troops_dealt: 5600, eliminated: 2200, decree: 2000, mayor: 1700, seize: 1400, fortify: 800, deploy: 200, build: 800, commander: 500, win: 2600 })[e.type]
    ?? (e.type === 'battle' ? battleMs(e) : 150);
  return ms;
}
function battleMs(e) {
  const r0 = e.rounds[0] || { attMods: [], defMods: [] };
  const shown = e.rounds.length > 6 ? 5 : e.rounds.length;
  if (e.fast) return 900 + e.rounds.length * 700 + (e.captured ? 700 : 0);
  return 4500 + (r0.attMods.length + r0.defMods.length) * 750 + (r0.rerolled ? 1500 : 0) + (shown - 1) * 1250 + (e.captured ? 800 : 600);
}
