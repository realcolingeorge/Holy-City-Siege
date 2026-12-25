// HOLY CITY SIEGE — rules engine. Pure logic: runs in the browser and in Node.
// State is plain JSON so it can be saved, loaded and (later) synced online.

export const DEFAULT_RULES = {
  startingTroops: { 2: 40, 3: 35, 4: 30, 5: 25, 6: 22 },
  minReinforce: 3, worthDivisor: 3, townHallTroops: 2,
  costs: { bunker: 4, relay: 4, silo: 6, commander: 6 },
  // cash in stars for troops: troops for spending 0,1,2,3… stars at once (beyond the table: +starTroopsStep per star)
  starTroops: [0, 1, 2, 4, 7, 10, 13, 17, 21, 25, 30], starTroopsStep: 5,
  starTroopsMax: 10,          // most troops one cash-in can give (so 5★ is the sweet spot)
  abilityCooldown: 1,         // turns before a commander ability recharges (1 = every turn; empty = each power's own)
  incomeFrom: 'districts',    // base troops = districts held ÷ worthDivisor; ★ worth only pays stars on capture
  turnOrderBonus: 3,          // extra starting troops per seat ahead of last (4 players: +9, +6, +3, +0)
  events: true, eventChance: 0.35, // random location events at the start of a round
  captureStarsPerTurn: 2,     // most stars you can earn from captures in one turn
  starsLostPerDistrict: 1,    // stars you lose when one of your districts falls
  dieMax: 6,                  // a modified die never goes above this (6 + 1 = 6)
  townHallsToWin: 4,          // 0 = domination only. Town Halls are free: hold a whole district to place one there
  outlawBonus: 3, outlawPerCapture: 1, mayorTax: 3,
  commanderBonus: 1, bunkerBonus: 1, townHallDefense: 1, maxDieMod: 2,
  siloRange: 2, startStars: 3, commanderKillStars: 2,
  maxPowerups: 3, startingTownHall: false,
};

export const STRUCTURES = {
  bunker: { name: 'Bunker', desc: '+1 to the defender\'s best die in this district.' },
  relay: { name: 'Comms Relay', desc: '+1 star at the start of each of your turns.' },
  silo: { name: 'Rocket Silo', desc: 'Once per turn, strike a district up to 2 hops away. A roll of 1 blows the silo up.' },
  townhall: { name: 'Town Hall', desc: 'Free once you hold an entire district: one per district. +2 troops per turn, +1 defense. Hold enough of them to win.' },
};

// ---------------------------------------------------------------- RNG
function rand(st) { // mulberry32, state kept in st.rng
  let t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const d6 = (st) => 1 + Math.floor(rand(st) * 6);
function shuffle(st, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(st) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------------------------------------------------------------- Game
import { deckFor } from './events.js';

export class Game {
  constructor(state, map, catalog) {
    for (const [k, v] of Object.entries(DEFAULT_RULES)) if (state.rules && state.rules[k] === undefined) state.rules[k] = JSON.parse(JSON.stringify(v)); // older saves pick up newer rules
    this.s = state; this.map = map; this.catalog = catalog || {};
    this.adj = {};
    for (const d of map.districts) this.adj[d.id] = new Set();
    for (const [a, b] of map.links) { if (this.adj[a] && this.adj[b]) { this.adj[a].add(b); this.adj[b].add(a); } }
    this.dmeta = Object.fromEntries(map.districts.map((d) => [d.id, d]));
    this.zones = {};
    for (const z of map.zones) this.zones[z.id] = { ...z, members: [] };
    for (const d of map.districts) if (this.zones[d.zone]) this.zones[d.zone].members.push(d.id);
    this.events = [];
    this.bridgeSet = new Set((map.bridges || []).map(([a, b]) => [a, b].sort().join('|')));
  }
  isBridge(a, b) { return this.bridgeSet.has([a, b].sort().join('|')); }
  bridgesClosed() { return (this.s.effects || []).some((x) => x.type === 'bridges_closed'); }
  blackout() { return (this.s.effects || []).some((x) => x.type === 'blackout'); }
  open(a, b) { return !(this.bridgesClosed() && this.isBridge(a, b)); }

  // ---------- creation
  static create({ map, players, rules, catalog, seed, setup = 'deal' }) {
    const R = { ...DEFAULT_RULES, ...(rules || {}), costs: { ...DEFAULT_RULES.costs, ...((rules || {}).costs || {}) } };
    const st = {
      v: 1, gameId: 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), mapId: map.id, rules: R, round: 1, cur: 0, phase: 'deploy', reinforcements: 0,
      rng: (seed ?? Math.floor(Math.random() * 2 ** 31)) | 0,
      players: players.map((p, i) => ({
        id: i, name: p.name, callsign: p.callsign || p.name, avatarId: p.avatarId, color: p.color, ai: p.ai || null, human: p.human ?? !p.ai,
        alive: true, stars: R.startStars, commander: { alive: true, d: null },
        powerups: (p.powerups || []).slice(0, R.maxPowerups), cooldowns: {}, stats: { captured: 0, lost: 0, kills: 0, battles: 0, won: 0, abilities: 0, missiles: 0, halls: 0, starsEarned: 0, starsLost: 0, cmdKills: 0, maxDistricts: 0, maxTroops: 0, turns: 0 },
      })),
      d: {}, pending: null, mayor: null, outlaw: null, effects: [], turn: { abilityUsed: [], silos: [], attacks: 0, fortifyLeft: 0 }, winner: null, log: [], turnCount: 0,
    };
    const g = new Game(st, map, catalog);
    const ids = shuffle(st, map.districts.map((d) => d.id));
    for (const id of ids) st.d[id] = { owner: -1, troops: 0, st: null };
    for (const [id, kind] of Object.entries(map.start || {})) if (st.d[id]) st.d[id].st = kind;
    st.cur = Math.floor(rand(st) * players.length);
    if (setup === 'draft') { // players take turns claiming districts; first pick becomes their HQ
      st.phase = 'claim'; st.draftPicks = 0;
      g.emit({ type: 'draft_start', p: st.cur, msg: 'District draft: commanders take turns claiming districts' });
      return g;
    }
    st.dealOrder = ids; // dealt round-robin, animated by the client
    ids.forEach((id, i) => { st.d[id].owner = (st.cur + i) % players.length; st.d[id].troops = 1; });
    for (const p of st.players) p.commander.d = null;
    g.finishSetup();
    return g;
  }

  // claim a district during the draft
  claim(id) {
    const st = this.s; const p = this.cur;
    if (st.phase !== 'claim') return this.fail('The draft is over');
    if (st.d[id]?.owner !== -1) return this.fail('Already claimed');
    st.d[id].owner = p.id; st.d[id].troops = 1; st.draftPicks++;
    const hq = !p.commander.d; if (hq) p.commander.d = id;
    this.emit({ type: 'claim', d: id, p: p.id, hq, msg: hq ? `${p.callsign} sets up HQ in ${this.dmeta[id].name}` : null });
    const left = Object.values(st.d).filter((x) => x.owner === -1).length;
    if (!left) this.finishSetup();
    else st.cur = (st.cur + 1) % st.players.length;
    return { ok: true, events: this.flush() };
  }

  // remaining starting troops go mostly to border districts; commanders start in each HQ
  finishSetup() {
    const st = this.s; const R = st.rules; const total = R.startingTroops[st.players.length] || 25;
    const placed = {};
    for (const p of st.players) {
      const mine = this.owned(p.id); if (!mine.length) continue;
      const w = mine.map((k) => (this.isBorder(k) ? 3 : 1) + (k === p.commander.d ? 3 : 0));
      const W = w.reduce((a, b) => a + b, 0);
      let left = total + (st.players.length - 1 - p.id) * (R.turnOrderBonus || 0) - mine.length; // earlier seats get a few extra troops to make up for moving first
      while (left-- > 0) { let r = rand(st) * W, i = 0; while (r > w[i]) r -= w[i++]; st.d[mine[i]].troops++; placed[mine[i]] = (placed[mine[i]] || 0) + 1; }
      if (!p.commander.d || st.d[p.commander.d].owner !== p.id) p.commander.d = mine.slice().sort((a, b) => st.d[b].troops - st.d[a].troops)[0];
      if (R.startingTownHall && !st.d[p.commander.d].st) st.d[p.commander.d].st = 'townhall';
    }
    this.emit({ type: 'troops_dealt', placed, msg: 'Starting troops deployed' });
    st.phase = 'deploy';
    this.startTurn(true);
  }

  // ---------- queries
  get cur() { return this.s.players[this.s.cur]; }
  owned(pid) { return Object.keys(this.s.d).filter((k) => this.s.d[k].owner === pid); }
  ownerOf(id) { return this.s.d[id]?.owner; }
  alivePlayers() { return this.s.players.filter((p) => p.alive); }
  has(p, pu) { return p.powerups.includes(pu); }
  cost(item, p = this.cur) { const c = this.s.rules.costs[item] ?? 0; return item === 'silo' && this.has(p, 'artillery_expert') ? Math.max(1, c - 2) : c; }
  pu(id) { return this.catalog[id] || { id, name: id, cooldown: 3, type: 'active' }; }
  townHalls(pid) { return this.owned(pid).filter((k) => this.s.d[k].st === 'townhall').length; }
  // districts (zones) this player fully holds that have no Town Hall yet: each earns one free Town Hall
  hallZones(pid) { return this.zonesOf(pid).filter((z) => !this.zones[z].members.some((k) => this.s.d[k].st === 'townhall')); }
  hallSpots(pid) { return this.hallZones(pid).flatMap((z) => this.zones[z].members.filter((k) => !this.s.d[k].st)); }
  starTroops(n) { const T = this.s.rules.starTroops || DEFAULT_RULES.starTroops; n = n | 0; if (n <= 0) return 0; const v = n < T.length ? T[n] : T[T.length - 1] + (n - T.length + 1) * (this.s.rules.starTroopsStep ?? 5); return Math.min(v, this.s.rules.starTroopsMax || Infinity); }
  starsForMax() { let n = 1; while (n < 40 && this.starTroops(n + 1) > this.starTroops(n)) n++; return n; } // stars past this add nothing
  gainStars(p, n, reason) { if (n <= 0) return 0; p.stars += n; p.stats.starsEarned = (p.stats.starsEarned || 0) + n; return n; }
  troopsOf(pid) { return this.owned(pid).reduce((a, k) => a + this.s.d[k].troops, 0); }
  zoneOwner(zid) {
    const m = this.zones[zid]?.members || [];
    if (!m.length) return null;
    const o = this.s.d[m[0]].owner;
    return o >= 0 && m.every((k) => this.s.d[k].owner === o) ? o : null;
  }
  zonesOf(pid) { return Object.keys(this.zones).filter((z) => this.zoneOwner(z) === pid); }
  commanderAt(id) { return this.s.players.find((p) => p.alive && p.commander.alive && p.commander.d === id) || null; }
  isBorder(id) { const o = this.s.d[id].owner; for (const n of this.adj[id]) if (this.s.d[n].owner !== o) return true; return false; }

  hops(from, maxH) { // BFS distances through any districts
    const dist = { [from]: 0 }; const q = [from];
    while (q.length) { const c = q.shift(); if (dist[c] >= maxH) continue; for (const n of this.adj[c]) if (dist[n] === undefined) { dist[n] = dist[c] + 1; q.push(n); } }
    return dist;
  }
  connected(from, to, pid) { // through own districts
    if (from === to) return true;
    const seen = new Set([from]); const q = [from];
    while (q.length) { const c = q.shift(); for (const n of this.adj[c]) if (!seen.has(n) && this.s.d[n].owner === pid && this.open(c, n)) { if (n === to) return true; seen.add(n); q.push(n); } }
    return false;
  }

  reinforcementBreakdown(pid) {
    const R = this.s.rules; const mine = this.owned(pid);
    const worth = mine.reduce((a, k) => a + (this.dmeta[k].worth || 1), 0);
    const base = Math.max(R.minReinforce, Math.floor((R.incomeFrom === 'worth' ? worth : mine.length) / R.worthDivisor));
    const cut = (this.s.effects || []).filter((x) => x.type === 'income').reduce((a, x) => a + x.cut, 0);
    const zones = this.zonesOf(pid).map((z) => ({ id: z, name: this.zones[z].name, bonus: this.zones[z].bonus }));
    const th = this.townHalls(pid) * R.townHallTroops;
    const rec = (this.has(this.s.players[pid], 'recruiter') ? 1 : 0) + (this.has(this.s.players[pid], 'logistics') ? 1 : 0);
    return { base, worth, districts: mine.length, zones, townhalls: th, recruiter: rec, event: -cut,
      total: Math.max(1, base + zones.reduce((a, z) => a + z.bonus, 0) + th + rec - cut) };
  }

  // attack targets from a district
  attackTargets(from) {
    const st = this.s; const p = this.cur; const out = [];
    if (!st.d[from] || st.d[from].owner !== p.id || st.d[from].troops < 2) return out;
    for (const n of this.adj[from]) if (st.d[n].owner !== p.id && this.open(from, n)) out.push(n);
    if (st.turn.paradrop && p.commander.alive && p.commander.d === from) {
      const h = this.hops(from, 2);
      for (const k in h) if (h[k] === 2 && st.d[k].owner !== p.id && !out.includes(k)) out.push(k);
    }
    return out;
  }
  fortifyTargets(from) {
    const st = this.s; const pid = st.cur; if (st.d[from]?.owner !== pid) return [];
    return this.owned(pid).filter((k) => k !== from && this.connected(from, k, pid));
  }
  siloTargets(from) {
    const st = this.s; if (st.d[from]?.st !== 'silo' || st.d[from].owner !== st.cur) return [];
    const h = this.hops(from, st.rules.siloRange + (this.has(this.cur, 'artillery_expert') ? 1 : 0));
    return Object.keys(h).filter((k) => h[k] > 0 && st.d[k].owner !== st.cur && st.d[k].troops > 1);
  }

  // ---------- events/log
  trackPeak(p) { const s = p.stats; s.maxDistricts = Math.max(s.maxDistricts || 0, this.owned(p.id).length); s.maxTroops = Math.max(s.maxTroops || 0, this.troopsOf(p.id)); }
  emit(e) { this.events.push(e); if (e.msg) { this.s.log.push({ r: this.s.round, p: this.s.cur, m: e.msg }); if (this.s.log.length > 200) this.s.log.shift(); } }
  flush() { const e = this.events; this.events = []; return e; }
  fail(msg) { return { ok: false, error: msg }; }

  // ---------- turn flow
  startTurn(first = false) {
    const st = this.s; const p = this.cur; const R = st.rules;
    st.turnCount++;
    if (p.stats) { p.stats.turns = (p.stats.turns || 0) + 1; this.trackPeak(p); }
    st.turn = { capStars: 0, captured: 0, fortifyLeft: this.has(p, 'logistics') ? 99 : 1, commanderMoved: false, silos: [], loadedDice: false, paradrop: false, secondStrike: false, abilityUsed: [] };
    st.effects = st.effects.filter((e) => e.until !== p.id);
    // victory by town halls held since last turn
    if (R.townHallsToWin > 0 && this.townHalls(p.id) >= R.townHallsToWin && !first) {
      return this.win(p.id, `${p.callsign} held ${R.townHallsToWin} Town Halls for a full round`);
    }
    for (const k in p.cooldowns) if (p.cooldowns[k] > 0) p.cooldowns[k]--;
    // income
    const relays = this.owned(p.id).filter((k) => st.d[k].st === 'relay').length;
    const starInc = relays + (this.has(p, 'war_chest') ? 1 : 0);
    if (starInc) { this.gainStars(p, starInc); this.emit({ type: 'stars', p: p.id, n: starInc, reason: 'income' }); }
    const rb = this.reinforcementBreakdown(p.id);
    st.reinforcements = rb.total;
    st.phase = 'deploy';
    // mayor decree
    if (st.mayor === p.id) {
      if (st.outlaw && st.outlaw.by === p.id) this.resolveOutlaw();
      if (this.alivePlayers().length > 2) st.pending = { type: 'decree' };
    }
    this.emit({ type: 'turn', p: p.id, round: st.round, reinforcements: rb.total, msg: `Round ${st.round}: ${p.callsign} takes command` });
    return { ok: true };
  }

  newRound() {
    const st = this.s; st.round++;
    // mayor = strictly most town halls
    let best = 0, who = null, tie = false;
    for (const p of this.alivePlayers()) { const t = this.townHalls(p.id); if (t > best) { best = t; who = p.id; tie = false; } else if (t === best && t > 0) tie = true; }
    const prev = st.mayor;
    st.mayor = best > 0 && !tie ? who : null;
    if (st.mayor !== prev) this.emit({ type: 'mayor', p: st.mayor, msg: st.mayor === null ? 'The mayor\'s office is vacant' : `${st.players[st.mayor].callsign} is the new Mayor` });
    this.rollEvent();
  }

  // ---------- random location events (see events.js)
  rollEvent(force) {
    const st = this.s; const R = st.rules;
    st.effects = (st.effects || []).filter((x) => x.untilRound === undefined || x.untilRound >= st.round);
    if (!force && (!R.events || st.round < 2 || rand(st) > (R.eventChance ?? 0.35))) return null;
    const deck = deckFor(this.map); let ev = force ? deck.find((x) => x.type === force) || deck[0] : deck[Math.floor(rand(st) * deck.length)];
    const hasBridges = this.bridgeSet.size > 0;
    if (!hasBridges && ['flood', 'fog'].includes(ev.type)) ev = deck.find((x) => x.type === 'storm') || deck.find((x) => x.type === 'festival');
    const out = { type: 'event', kind: ev.type, name: ev.name, text: ev.text, hits: [], msg: `${ev.name}: ${ev.text}` };
    const owned = Object.keys(st.d).filter((k) => st.d[k].owner >= 0);
    const pick = (arr) => arr[Math.floor(rand(st) * arr.length)];
    const lose = (k, share) => { const t = st.d[k]; if (!t || t.owner < 0) return; const n = Math.min(t.troops - 1, Math.max(1, Math.round(t.troops * share))); if (n > 0) { t.troops -= n; out.hits.push({ d: k, n: -n }); } };
    const close = () => { st.effects.push({ type: 'bridges_closed', untilRound: st.round }); out.closed = true; };
    switch (ev.type) {
      case 'storm': { const zs = Object.keys(this.zones).filter((z) => this.zones[z].members.some((k) => st.d[k].owner >= 0)); const z = pick(zs); out.z = z; for (const k of this.zones[z].members) lose(k, ev.share ?? 0.25); break; }
      case 'flood': { const ends = new Set((this.map.bridges || []).flatMap(([a, b]) => [a, b])); for (const k of ends) lose(k, ev.share ?? 0.2); close(); break; }
      case 'fog': close(); break;
      case 'highstorm': { for (const d of this.map.districts) if (d.center[0] > this.map.width * 0.5) lose(d.id, ev.share ?? 0.3); close(); break; }
      case 'quake': { const n = Math.min(owned.length, ev.count ?? 5); const pool = owned.slice(); for (let i = 0; i < n; i++) { const k = pool.splice(Math.floor(rand(st) * pool.length), 1)[0]; lose(k, ev.share ?? 0.3); if (st.d[k].st && st.d[k].st !== 'townhall') { out.hits.push({ d: k, n: 0, wrecked: st.d[k].st }); st.d[k].st = null; } } break; }
      case 'frost': st.effects.push({ type: 'income', cut: ev.cut ?? 2, untilRound: st.round }); out.cut = ev.cut ?? 2; break;
      case 'blackout': st.effects.push({ type: 'blackout', untilRound: st.round }); break;
      case 'festival': { const k = pick(owned); st.d[k].troops += ev.troops ?? 4; out.hits.push({ d: k, n: ev.troops ?? 4 }); out.p = st.d[k].owner; break; }
      case 'windfall': {
        const alive = this.alivePlayers(); const under = alive.slice().sort((a, b) => this.owned(a.id).length - this.owned(b.id).length || this.troopsOf(a.id) - this.troopsOf(b.id))[0];
        const mine = this.owned(under.id); const k = mine.filter((x) => this.isBorder(x)).sort((a, b) => st.d[a].troops - st.d[b].troops)[0] || mine[0];
        if (k) { st.d[k].troops += ev.troops ?? 5; out.hits.push({ d: k, n: ev.troops ?? 5 }); }
        if (ev.stars) this.gainStars(under, ev.stars); out.p = under.id; out.stars = ev.stars || 0;
        out.msg = `${ev.name}: ${ev.text} (${under.callsign})`; break;
      }
    }
    this.emit(out);
    return out;
  }

  resolveOutlaw() {
    const st = this.s; const o = st.outlaw; if (!o) return;
    let best = 0, who = null;
    for (const [pid, n] of Object.entries(o.caps)) if (n > best) { best = n; who = +pid; }
    if (who !== null) { st.players[who].stars += st.rules.outlawBonus; this.emit({ type: 'stars', p: who, n: st.rules.outlawBonus, reason: 'bounty', msg: `${st.players[who].callsign} collects the bounty on ${st.players[o.p].callsign}` }); }
    st.outlaw = null;
  }

  endPhase() {
    const st = this.s; if (st.winner !== null) return this.fail('Game over');
    if (st.pending?.type === 'movein') this.moveIn(st.pending.min, false);
    if (st.pending?.type === 'decree') st.pending = null;
    if (st.phase === 'deploy') {
      if (st.reinforcements > 0) this.autoDeploy();
      st.phase = 'attack';
    } else if (st.phase === 'attack') st.phase = 'fortify';
    else return this.endTurn();
    this.emit({ type: 'phase', phase: st.phase });
    return { ok: true, events: this.flush() };
  }

  endTurn() {
    const st = this.s; if (st.pending?.type === 'movein') this.moveIn(st.pending.min, false);
    st.pending = null;
    const n = st.players.length; let i = st.cur;
    do { i = (i + 1) % n; } while (!st.players[i].alive && i !== st.cur);
    const wrapped = i <= st.cur;
    st.cur = i;
    if (wrapped) this.newRound();
    this.startTurn();
    return { ok: true, events: this.flush() };
  }
  firstAlive() { return this.s.players.findIndex((p) => p.alive); }

  autoDeploy() {
    const st = this.s; const mine = this.owned(st.cur).filter((k) => this.isBorder(k));
    const pool = mine.length ? mine : this.owned(st.cur);
    while (st.reinforcements > 0 && pool.length) { const k = pool[Math.floor(rand(st) * pool.length)]; st.d[k].troops++; st.reinforcements--; this.emit({ type: 'deploy', d: k, n: 1 }); }
  }

  // ---------- deploy phase
  deploy(id, n = 1) {
    const st = this.s;
    if (st.phase !== 'deploy') return this.fail('Not in deploy phase');
    if (st.d[id]?.owner !== st.cur) return this.fail('Not your district');
    n = Math.min(n, st.reinforcements); if (n <= 0) return this.fail('No reinforcements left');
    st.d[id].troops += n; st.reinforcements -= n;
    this.emit({ type: 'deploy', d: id, n });
    return { ok: true, events: this.flush() };
  }

  canBuy(item, id) {
    const st = this.s; const p = this.cur;
    if (item === 'townhall') {
      if (!['deploy', 'attack', 'fortify'].includes(st.phase) || st.pending) return 'Not right now';
      if (!this.hallZones(p.id).length) return 'Hold an entire district first';
      if (st.d[id]?.owner !== p.id) return 'Pick one of your districts';
      if (!this.hallZones(p.id).includes(this.dmeta[id].zone)) return 'This district already has a Town Hall, or you don\'t hold all of it';
      if (st.d[id].st) return 'This spot already has a structure';
      return null;
    }
    const c = this.cost(item, p);
    if (st.phase !== 'deploy') return 'Buy during the deploy phase';
    if (item === 'reinforce') return p.stars >= 1 ? null : 'No stars to cash in';
    if (p.stars < c) return `Needs ${c} stars`;
    if (item === 'commander') { if (p.commander.alive) return 'Commander is alive'; if (st.d[id]?.owner !== p.id) return 'Pick one of your districts'; return null; }
    if (st.d[id]?.owner !== p.id) return 'Pick one of your districts';
    if (st.d[id].st) return 'District already has a structure';
    return null;
  }
  buy(item, id, n) {
    const st = this.s; const p = this.cur; const why = this.canBuy(item, id);
    if (why) return this.fail(why);
    if (item === 'reinforce') { // cash in n stars at once: the more you cash in, the better the rate
      const k = Math.max(1, Math.min(p.stars, (n ?? p.stars) | 0)); const t = this.starTroops(k);
      p.stars -= k; st.reinforcements += t;
      this.emit({ type: 'buy', item, n: t, stars: k, msg: `${p.callsign} cashes in ${k}★ for ${t} troops` });
      return { ok: true, events: this.flush() };
    }
    if (item !== 'townhall') p.stars -= this.cost(item, p); else p.stats.halls = (p.stats.halls || 0) + 1;
    if (item === 'commander') { p.commander = { alive: true, d: id }; this.emit({ type: 'commander', p: p.id, d: id, msg: `${p.callsign} returns to the field` }); }
    else { st.d[id].st = item; this.emit({ type: 'build', d: id, kind: item, p: p.id, msg: `${p.callsign} builds a ${STRUCTURES[item].name} in ${this.dmeta[id].name}` }); }
    return { ok: true, events: this.flush() };
  }

  decree(kind, a, b) {
    const st = this.s; const p = this.cur;
    if (st.pending?.type !== 'decree') return this.fail('No decree pending');
    if (kind === 'tax') {
      const from = st.players[a], to = st.players[b];
      if (!from?.alive || !to?.alive || a === p.id || b === p.id || a === b) return this.fail('Pick two rivals');
      const n = Math.min(from.stars, st.rules.mayorTax); from.stars -= n; to.stars += n;
      this.emit({ type: 'decree', kind, a, b, n, msg: `Mayor ${p.callsign} taxes ${from.callsign} ${n}★ and pays ${to.callsign}` });
    } else if (kind === 'bounty') {
      const t = st.players[a]; if (!t?.alive || a === p.id) return this.fail('Pick a rival');
      st.outlaw = { p: a, by: p.id, caps: {} };
      this.emit({ type: 'decree', kind, a, msg: `Mayor ${p.callsign} declares ${t.callsign} an OUTLAW` });
    }
    st.pending = null;
    return { ok: true, events: this.flush() };
  }

  // ---------- combat
  diceMods(from, to, attackerId) {
    const st = this.s; const R = st.rules; const att = [], def = [];
    const ac = this.commanderAt(from); const dc = this.commanderAt(to);
    if (ac && ac.id === attackerId) att.push({ src: 'Commander', scope: 'high', n: R.commanderBonus });
    if (st.turn.loadedDice) att.push({ src: 'Loaded Dice', scope: 'all', n: 1 });
    if (dc && dc.id === st.d[to].owner) {
      def.push({ src: 'Commander', scope: 'high', n: R.commanderBonus });
      if (this.has(dc, 'iron_curtain')) def.push({ src: 'High Ground', scope: 'all', n: 1 });
    } else { // High Ground also covers the defender's districts next to its commander
      const owner = st.players[st.d[to].owner]; const oc = owner?.commander;
      if (owner && oc?.alive && oc.d && this.has(owner, 'iron_curtain') && this.adj[to].has(oc.d)) def.push({ src: 'High Ground', scope: 'high', n: 1 });
    }
    const s = st.d[to].st;
    if (s === 'bunker') def.push({ src: 'Bunker', scope: 'high', n: R.bunkerBonus });
    if (s === 'townhall') def.push({ src: 'Town Hall', scope: 'high', n: R.townHallDefense });
    if (st.effects.some((e) => e.type === 'sandbags' && e.d === to && e.owner === st.d[to].owner)) def.push({ src: 'Dug In', scope: 'all', n: 1 });
    return { att, def };
  }
  static applyMods(dice, mods, cap, max = 6) {
    const v = dice.map((x) => ({ raw: x, mod: 0 }));
    for (const m of mods) { if (m.scope === 'all') v.forEach((d) => (d.mod += m.n)); else if (v.length) v[0].mod += m.n; }
    v.forEach((d) => { d.mod = Math.min(d.mod, cap); d.val = Math.max(1, Math.min(max, d.raw + d.mod)); if (d.raw + d.mod > max) d.capped = true; });
    return v;
  }

  attack(from, to, opts = {}) {
    const st = this.s; const p = this.cur; const R = st.rules;
    if (st.winner !== null) return this.fail('Game over');
    if (st.phase !== 'attack') return this.fail('Not in attack phase');
    if (st.pending) return this.fail('Finish the current order first');
    if (!this.attackTargets(from).includes(to)) return this.fail('Invalid target');
    const paradrop = !this.adj[from].has(to);
    const defender = st.players[st.d[to].owner];
    const rounds = [];
    let secondUsed = false;
    const stopAt = Math.max(1, opts.stopAt || 1);
    do {
      const A = st.d[from], D = st.d[to];
      const aN = Math.min(3, A.troops - 1, opts.dice || 3), dN = Math.min(2, D.troops);
      const mods = this.diceMods(from, to, p.id);
      let ar = Array.from({ length: aN }, () => d6(st)).sort((x, y) => y - x);
      let dr = Array.from({ length: dN }, () => d6(st)).sort((x, y) => y - x);
      let av = Game.applyMods(ar, mods.att, R.maxDieMod, R.dieMax ?? 6).sort((x, y) => y.val - x.val);
      let dv = Game.applyMods(dr, mods.def, R.maxDieMod, R.dieMax ?? 6).sort((x, y) => y.val - x.val);
      let aL = 0, dL = 0, rerolled = false;
      const cmp = () => { aL = 0; dL = 0; for (let i = 0; i < Math.min(av.length, dv.length); i++) { if (av[i].val > dv[i].val) dL++; else aL++; } };
      cmp();
      let pre = null;
      if (dL === 0 && this.has(p, 'second_strike')) { // Double Tap: every total miss is re-rolled once
        secondUsed = true; st.turn.secondStrike = true; rerolled = true; pre = av.map((x) => ({ ...x }));
        ar = Array.from({ length: aN }, () => d6(st)).sort((x, y) => y - x);
        av = Game.applyMods(ar, mods.att, R.maxDieMod, R.dieMax ?? 6).sort((x, y) => y.val - x.val); cmp();
      }
      let blocked = 0;
      const dc = this.commanderAt(to);
      if (dc && dc.id === D.owner && this.has(dc, 'deflector')) { for (let i = 0; i < dL; i++) if (d6(st) >= 6) blocked++; }
      dL -= blocked;
      A.troops -= aL; D.troops -= dL;
      p.stats.battles++; p.stats.lost += aL; p.stats.kills += dL; defender.stats.lost += dL; defender.stats.kills += aL;
      rounds.push({ att: av, def: dv, attMods: mods.att, defMods: mods.def, aL, dL: dL, hits: dL + blocked, blocked, rerolled, pre });
      if (D.troops <= 0) break;
    } while (opts.blitz && st.d[from].troops > stopAt && st.d[from].troops >= 2);
    if (st.turn.loadedDice) st.turn.loadedDice = Math.max(0, (st.turn.loadedDice === true ? 1 : st.turn.loadedDice) - 1) || false;
    if (paradrop) st.turn.paradrop = false;
    const captured = st.d[to].troops <= 0;
    if (captured) p.stats.won = (p.stats.won || 0) + 1;
    this.emit({ type: 'battle', from, to, att: p.id, def: defender.id, rounds, captured, paradrop, fast: !!opts.auto });
    if (captured) this.capture(from, to, rounds[rounds.length - 1].att.length);
    return { ok: true, captured, events: this.flush() };
  }

  capture(from, to, diceUsed) {
    const st = this.s; const p = this.cur; const D = st.d[to]; const prev = D.owner; const prevP = st.players[prev];
    D.owner = p.id; D.troops = 0; st.turn.captured++; p.stats.captured++;
    const worth = this.dmeta[to].worth || 1; const R = st.rules;
    const cap = R.captureStarsPerTurn ?? 99; st.turn.capStars = st.turn.capStars || 0;
    let stars = Math.max(0, Math.min(worth, cap - st.turn.capStars)); st.turn.capStars += stars;
    if (st.outlaw && st.outlaw.p === prev) { stars += st.rules.outlawPerCapture * (this.has(p, 'bounty_hunter') ? 2 : 1); st.outlaw.caps[p.id] = (st.outlaw.caps[p.id] || 0) + 1; }
    this.gainStars(p, stars);
    const lost = Math.min(prevP.stars, R.starsLostPerDistrict ?? 0); prevP.stars -= lost; prevP.stats.starsLost = (prevP.stats.starsLost || 0) + lost;
    const hadZone = Object.keys(this.zones).filter((z) => this.zoneOwner(z) === p.id);
    this.emit({ type: 'capture', d: to, by: p.id, from: prev, stars, lost, msg: `${p.callsign} captures ${this.dmeta[to].name}${lost ? ` · ${prevP.callsign} loses ${lost}★` : ''}` });
    const z = this.dmeta[to].zone;
    if (this.zoneOwner(z) === p.id && !hadZone.includes(z)) this.emit({ type: 'zone', z, p: p.id, hall: this.hallZones(p.id).includes(z), msg: `${p.callsign} holds all of ${this.zones[z].name}` });
    this.trackPeak(p);
    if (D.st) this.emit({ type: 'seize', d: to, kind: D.st, by: p.id });
    // a commander whose district falls retreats to an adjacent district its owner still holds;
    // with no contiguous friendly ground to fall back to, the commander is lost
    const retreat = prevP.commander.alive && prevP.commander.d === to
      ? [...this.adj[to]].filter((n) => st.d[n].owner === prev).sort((a, b) => st.d[b].troops - st.d[a].troops)[0] : null;
    if (retreat) {
      prevP.commander.d = retreat;
      this.emit({ type: 'commander_retreat', p: prev, from: to, to: retreat, msg: `${prevP.callsign}'s commander retreats from ${this.dmeta[to].name} to ${this.dmeta[retreat].name}` });
    } else if (prevP.commander.alive && prevP.commander.d === to) {
      prevP.commander.alive = false;
      const bonus = st.rules.commanderKillStars + (this.has(p, 'bounty_hunter') ? 2 : 0);
      this.gainStars(p, bonus); p.stats.cmdKills = (p.stats.cmdKills || 0) + 1;
      this.emit({ type: 'commander_killed', p: prev, by: p.id, d: to, stars: bonus, msg: `${prevP.callsign}'s commander was cut off and captured in ${this.dmeta[to].name}!` });
    }
    if (this.owned(prev).length === 0) {
      prevP.alive = false;
      this.gainStars(p, prevP.stars); prevP.stars = 0;
      if (st.mayor === prev) st.mayor = null;
      if (st.outlaw?.p === prev) this.resolveOutlaw();
      this.emit({ type: 'eliminated', p: prev, by: p.id, msg: `${prevP.callsign} has been eliminated by ${p.callsign}` });
    }
    const A = st.d[from];
    const max = A.troops - 1, min = Math.min(diceUsed, max);
    st.pending = { type: 'movein', from, to, min: Math.max(1, min), max: Math.max(1, max), canCommander: p.commander.alive && p.commander.d === from };
    if (this.alivePlayers().length === 1) { this.moveIn(st.pending.max, false); this.win(p.id, `${p.callsign} controls ${this.map.id === 'charleston' ? 'the Tri-County' : this.map.name || 'the map'}`); }
  }

  moveIn(n, withCommander) {
    const st = this.s; const pm = st.pending; if (pm?.type !== 'movein') return this.fail('Nothing to move');
    n = Math.max(pm.min, Math.min(pm.max, n | 0));
    st.d[pm.from].troops -= n; st.d[pm.to].troops += n;
    if (withCommander && pm.canCommander) this.cur.commander.d = pm.to;
    st.pending = null;
    this.emit({ type: 'movein', from: pm.from, to: pm.to, n, commander: !!(withCommander && pm.canCommander) });
    return { ok: true, events: this.flush() };
  }

  fireSilo(from, to) {
    const st = this.s; const p = this.cur;
    if (st.phase !== 'attack') return this.fail('Silos fire during the attack phase');
    if (st.pending) return this.fail('Finish the current order first');
    if (st.turn.silos.includes(from)) return this.fail('This silo already fired this turn');
    if (!this.siloTargets(from).includes(to)) return this.fail('Out of range');
    if (this.blackout()) return this.fail('Blackout: no launches this round');
    st.turn.silos.push(from); p.stats.missiles = (p.stats.missiles || 0) + 1;
    const shots = this.has(p, 'artillery_expert') ? 2 : 1; const res = [];
    let exploded = false;
    for (let i = 0; i < shots && !exploded; i++) {
      const r = d6(st); const pro = this.has(p, 'artillery_expert'); let k = r === 1 ? (pro ? 1 : 0) : r <= 3 ? 1 : r <= 5 ? 2 : 3;
      k = Math.min(k, st.d[to].troops - 1); st.d[to].troops -= k;
      if (r === 1 && !pro) { exploded = true; st.d[from].st = null; if (st.d[from].troops > 1) st.d[from].troops--; }
      res.push({ roll: r, kills: k });
    }
    const kills = res.reduce((a, x) => a + x.kills, 0);
    this.emit({ type: 'silo', from, to, shots: res, kills, exploded, p: p.id, msg: exploded ? `Silo in ${this.dmeta[from].name} explodes on the pad!` : `Rocket strike on ${this.dmeta[to].name}: ${kills} destroyed` });
    return { ok: true, events: this.flush() };
  }

  // ---------- fortify phase
  fortify(from, to, n) {
    const st = this.s; const pid = st.cur;
    if (st.phase !== 'fortify') return this.fail('Not in fortify phase');
    if (st.turn.fortifyLeft <= 0) return this.fail('No fortify moves left');
    if (!this.fortifyTargets(from).includes(to)) return this.fail('Not connected');
    n = Math.min(n | 0, st.d[from].troops - 1); if (n <= 0) return this.fail('Need to leave 1 troop');
    st.d[from].troops -= n; st.d[to].troops += n; st.turn.fortifyLeft--;
    const bonus = 0;
    this.emit({ type: 'fortify', from, to, n, p: pid, bonus });
    return { ok: true, events: this.flush() };
  }
  moveCommander(to) {
    const st = this.s; const p = this.cur;
    if (st.phase !== 'fortify') return this.fail('Reposition your commander in the fortify phase');
    if (!p.commander.alive) return this.fail('Your commander is down');
    if (st.turn.commanderMoved) return this.fail('Commander already moved');
    if (!this.fortifyTargets(p.commander.d).includes(to)) return this.fail('Not connected');
    const from = p.commander.d; p.commander.d = to; st.turn.commanderMoved = true;
    this.emit({ type: 'commander_move', p: p.id, from, to });
    return { ok: true, events: this.flush() };
  }

  // ---------- commander powers
  abilityState(id) {
    const st = this.s; const p = this.cur; const a = this.pu(id);
    if (!this.has(p, id)) return { usable: false, why: 'Not assigned' };
    if (st.phase === 'claim') return { usable: false, why: 'Draft in progress' };
    if (a.type !== 'active') return { usable: false, why: 'Passive' };
    if (this.blackout()) return { usable: false, why: 'Blackout this round' };
    if (st.winner !== null) return { usable: false, why: 'Game over' };
    if ((p.cooldowns[id] || 0) > 0) return { usable: false, why: `Recharging (${p.cooldowns[id]} turns)` };
    if (st.turn.abilityUsed.includes(id)) return { usable: false, why: 'Used this turn' };
    if (a.needsCommander !== false && !p.commander.alive) return { usable: false, why: 'Commander is down' };
    if (a.phases && !a.phases.includes(st.phase)) return { usable: false, why: `Use during ${a.phases.join('/')}` };
    if (st.pending) return { usable: false, why: 'Finish the current order first' };
    return { usable: true };
  }
  abilityTargets(id) {
    const st = this.s; const p = this.cur; const cd = p.commander.d;
    const enemyWithin = (h) => { const d = this.hops(cd, h); return Object.keys(d).filter((k) => d[k] > 0 && st.d[k].owner !== p.id); };
    switch (id) {
      case 'mortar': return enemyWithin(2).filter((k) => st.d[k].troops > 1);
      case 'sabotage': return enemyWithin(3).filter((k) => st.d[k].st || st.d[k].troops > 1);
      case 'defection': return [...this.adj[cd]].filter((k) => st.d[k].owner !== p.id && st.d[k].troops >= 3);
      case 'sandbags': return this.owned(p.id);
      case 'airlift': return this.owned(p.id).filter((k) => st.d[k].troops > 1);
      default: return null; // no target needed
    }
  }
  useAbility(id, t, t2, n) {
    const st = this.s; const p = this.cur; const a = this.pu(id);
    const ok = this.abilityState(id); if (!ok.usable) return this.fail(ok.why);
    const targets = this.abilityTargets(id);
    if (targets && !targets.includes(t)) return this.fail('Invalid target');
    const cd = p.commander.d; const nm = (k) => this.dmeta[k].name;
    let ev = { type: 'ability', id, p: p.id, name: a.name };
    switch (id) {
      case 'loaded_dice': st.turn.loadedDice = 2; ev.msg = `${p.callsign}: LOADED DICE — the next 2 assaults get +1 on every die`; break;
      case 'paradrop': st.turn.paradrop = true; st.d[cd].troops += 3; ev.d = cd; ev.add = 3; ev.msg = `${p.callsign}: AIRBORNE — 3 paratroopers land, and the commander can strike 2 districts away`; break;
      case 'rally': st.d[cd].troops += 2; ev.d = cd; ev.add = 2; ev.msg = `${p.callsign} rallies 2 fresh troops in ${nm(cd)}`; break;
      case 'mortar': {
        const roll = [d6(st), d6(st), d6(st)]; let k = roll.filter((x) => x >= 3).length; k = Math.min(k, st.d[t].troops - 1);
        st.d[t].troops -= k; Object.assign(ev, { from: cd, d: t, roll, kills: k, msg: `${p.callsign}'s barrage hits ${nm(t)}: ${k} destroyed` }); break;
      }
      case 'sandbags': st.effects.push({ type: 'sandbags', d: t, owner: p.id, until: p.id }); Object.assign(ev, { d: t, msg: `${nm(t)} digs in: +1 on all defense dice` }); break;
      case 'sabotage': {
        const kind = st.d[t].st;
        if (kind) { st.d[t].st = null; Object.assign(ev, { d: t, kind, msg: `Saboteurs destroy the ${STRUCTURES[kind].name} in ${nm(t)}` }); }
        else { const k = Math.min(2, st.d[t].troops - 1); st.d[t].troops -= k; Object.assign(ev, { d: t, kills: k, msg: `Saboteurs strike ${nm(t)}: ${k} troops lost` }); }
        break;
      }
      case 'defection': st.d[t].troops -= 2; st.d[cd].troops += 2; Object.assign(ev, { from: t, d: cd, msg: `2 troops defect from ${nm(t)} to ${p.callsign}` }); break;
      case 'airlift': {
        if (st.d[t2]?.owner !== p.id || t2 === t) return this.fail('Pick a second district of yours');
        const m = Math.min(n || st.d[t].troops - 1, st.d[t].troops - 1); st.d[t].troops -= m; st.d[t2].troops += m + 2;
        Object.assign(ev, { from: t, d: t2, n: m, add: 2, msg: `Airlift: ${m} troops fly from ${nm(t)} to ${nm(t2)}, plus 2 volunteers` }); break;
      }
      case 'wildcard': {
        const opts = ['rally', 'stars', 'loaded', 'dig', 'troops'];
        const pick = opts[Math.floor(rand(st) * opts.length)];
        if (pick === 'rally') { st.d[cd].troops += 2; ev.d = cd; ev.add = 2; ev.msg = '23 FLAVORS → +2 troops at the commander'; }
        else if (pick === 'stars') { p.stars += 1; ev.msg = '23 FLAVORS → +1 star'; }
        else if (pick === 'loaded') { st.turn.loadedDice = true; ev.msg = '23 FLAVORS → Loaded Dice'; }
        else if (pick === 'dig') { st.effects.push({ type: 'sandbags', d: cd, owner: p.id, until: p.id }); ev.d = cd; ev.msg = '23 FLAVORS → commander district dug in'; }
        else { st.d[cd].troops += 1; p.stars += 1; ev.d = cd; ev.add = 1; ev.msg = '23 FLAVORS → +1 troop and +1 star'; }
        ev.pick = pick; break;
      }
      default: return this.fail('Unknown power');
    }
    p.cooldowns[id] = st.rules.abilityCooldown || a.cooldown || 3; st.turn.abilityUsed.push(id); p.stats.abilities = (p.stats.abilities || 0) + 1;
    this.emit(ev);
    return { ok: true, events: this.flush() };
  }

  // single entry point for UI, AI and (later) network play
  perform(a) {
    switch (a.a) {
      case 'claim': return this.claim(a.d);
      case 'decree': return a.kind === 'skip' ? (this.s.pending = null, { ok: true, events: this.flush() }) : this.decree(a.kind, a.x, a.y);
      case 'buy': return this.buy(a.item, a.d, a.n);
      case 'deploy': return this.deploy(a.d, a.n);
      case 'ability': return this.useAbility(a.id, a.t, a.t2, a.n);
      case 'attack': return this.attack(a.from, a.to, a);
      case 'movein': return this.moveIn(a.n, a.cmd);
      case 'silo': return this.fireSilo(a.from, a.to);
      case 'fortify': return this.fortify(a.from, a.to, a.n);
      case 'cmdmove': return this.moveCommander(a.to);
      case 'endphase': return this.endPhase();
      case 'endturn': { // skip the rest of the turn: leftover troops are auto-deployed first
        const st = this.s; if (st.winner !== null) return this.fail('Game over');
        if (st.phase === 'claim') return this.fail('Draft in progress');
        if (st.phase === 'deploy' && st.reinforcements > 0) this.autoDeploy();
        if (st.pending?.type === 'decree') st.pending = null;
        return this.endTurn();
      }
      default: return this.fail('Unknown action');
    }
  }

  win(pid, reason) {
    const st = this.s; st.winner = pid; st.phase = 'over'; st.pending = null;
    for (const p of st.players) if (p.alive) this.trackPeak(p);
    this.emit({ type: 'win', p: pid, reason, msg: reason });
    return { ok: true };
  }
}
