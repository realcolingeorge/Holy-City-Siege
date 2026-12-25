// HOLY CITY SIEGE — app controller: screens, HUD, input (mouse/keyboard/controller), event playback, AI turns.
import * as THREE from 'three';
import { Game, STRUCTURES } from './engine.js';
import { nextAction } from './ai.js';
import { WarRoom } from './render3d.js';
import { hologram, dossier, holoBust, loadImage } from './portrait.js';
import { DiceTheater } from './dice.js';
import { ScreenDice } from './screendice.js';
import { Fireworks } from './fireworks.js';
import { HoloProjector, BattleStage } from './holo.js';
import { badge } from './icons.js';
import { Audio } from './audio.js';
import { Pads, BUTTONS as B } from './gamepad.js';
import { api } from './api.js';
import { Net, session } from './net.js';
import { AI_LEVELS } from './ai.js';
import { quip, turnQuip } from './quips.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COLORS = ['#3aa0ff', '#ff3b4e', '#36d6a0', '#ffb43a', '#c86bff', '#f2f2f2', '#ff7ad1', '#9aff3a', '#3fe0ff', '#ff8a3a'];
const PHASE_NAMES = { deploy: 'DEPLOY', attack: 'ATTACK', fortify: 'FORTIFY' };
const XB = { A: '<span class="xb A">A</span>', B: '<span class="xb B">B</span>', X: '<span class="xb X">X</span>', Y: '<span class="xb Y">Y</span>', LB: '<span class="xb sh">LB</span>', RB: '<span class="xb sh">RB</span>', LT: '<span class="xb sh">LT</span>', RT: '<span class="xb sh">RT</span>', VIEW: '<span class="xb sh">⧉ View</span>', MENU: '<span class="xb sh">☰ Menu</span>', DPAD: '<span class="xb sh">✚</span>', LS: '<span class="xb sh">L-stick</span>', RS: '<span class="xb sh">R-stick</span>' };
const ICON = { bunker: '🛡️', relay: '📡', silo: '🚀', townhall: '🏛️', reinforce: '🪖', commander: '⭐' };

class App {
  async init() {
    this.data = await api.bootstrap();
    this.settings = { narrator: true, music: 0.5, sfx: 0.8, quality: 'high', speed: 1, ...(this.data.settings || {}) };
    this.audio = new Audio(); this.audio.setVolumes(this.settings.music, this.settings.sfx); this.audio.narrator = this.settings.narrator;
    this.war = new WarRoom($('#gl'), $('#overlay'));
    this.war.setQuality(this.settings.quality);
    this.projector = new HoloProjector(this.war);
    this.stage = new BattleStage(this.war);
    const diceSpeed = () => Math.min(3, this.settings.speed * (this.fastForward ? 3 : 1));
    this.screenDice = new ScreenDice({ speed: diceSpeed });
    this.theater = new DiceTheater($('#dice'), { audio: this.audio, stage: this.stage, screen: this.screenDice, speed: () => Math.min(3, this.settings.speed * (this.fastForward ? 3 : 1)), rumble: (ms, s) => this.pads?.rumble(0, ms, s), onStop: () => this.stopAuto() });
    this.settings.attackMode = this.settings.attackMode || 'once';
    this.avatars = this.data.avatars || []; this.catalog = this.data.powerups || {};
    this.maps = {}; if (this.data._map) this.maps[this.data._map.id] = this.data._map;
    await document.fonts.ready;
    this.imgs = {};
    await Promise.all(this.avatars.map(async (a) => { this.imgs[a.id] = await loadImage(a.photo); }));
    const first = (this.data.maps.find((m) => m.id === 'charleston') || this.data.maps[0]).id;
    this.titleMap = await this.getMap(first);
    this.war.load(this.titleMap); this.paintZones(this.titleMap);
    this.pads = new Pads({ button: (b) => this.onPad(b), cursor: (x, y) => this.onPointerMove({ clientX: x, clientY: y, pad: true }), pan: (x, y) => this.war.pan(x, y), zoom: (f) => this.war.zoom(f), connected: () => { this.padMode = true; this.toast('Xbox controller connected: left stick aims · A selects · Menu ends the phase · View pauses'); this.refresh(); } });
    this.bindInput();
    $('#loading').remove();
    this.spin();
    this.showTitle();
    const q = new URLSearchParams(location.search);
    if (q.get('room')) this.joinOnline(q.get('room'));
    else if (q.get('online') === 'host') this.hostOnline();
    else if (session.get()?.code) this.joinOnline(session.get().code);
  }
  async getMap(id) { if (!this.maps[id]) this.maps[id] = await api.map(id); return this.maps[id]; }
  paintZones(map) {
    const zc = Object.fromEntries(map.zones.map((z) => [z.id, z.color]));
    const dim = (c) => '#' + c.replace('#', '').match(/../g).map((x) => Math.round(parseInt(x, 16) * 0.7).toString(16).padStart(2, '0')).join('');
    const owners = Object.fromEntries(map.districts.map((d) => [d.id, dim(zc[d.zone] || '#5f7896')]));
    this.war.applyColors(owners);
  }
  spin() { const f = () => { if (this.screen === 'title' || this.screen === 'setup') this.war.orbit(0.0007, 0); requestAnimationFrame(f); }; f(); }
  saveSettings() { api.saveSettings(this.settings); this.audio.setVolumes(this.settings.music, this.settings.sfx); this.audio.narrator = this.settings.narrator; this.war.setQuality(this.settings.quality); }

  // =============================================================== SCREENS
  setScreen(name, el) { if (this.fireworks && name !== 'victory') { this.fireworks.stop(); this.fireworks = null; } this.screen = name; const s = $('#screens'); s.innerHTML = ''; if (el) s.appendChild(el); this.focusFirst(); }
  showTitle() {
    delete document.body.dataset.phase;
    $('#hud').classList.add('hidden'); this.war.overviewCam(); this.war.cam.want.dist *= 0.85; this.war.cam.want.pitch = 0.82;
    if (this.game) { this.war.load(this.titleMap); this.paintZones(this.titleMap); this.game = null; }
    const el = h(`<div class="screen scrim">
      <div class="logo"><div class="t1">HOLY CITY<br><span>SIEGE</span></div><div class="t2">Charleston Theater · Tri-County Warfare</div><div class="t3">CLASSIFIED // BIRTHDAY OPERATION</div></div>
      <div class="menu">
        <button class="btn primary" data-f data-act="new">Local Battle</button>
        <button class="btn primary" data-f data-act="online">Online Battle</button>
        <button class="btn" data-f data-act="continue">Continue</button>
        <button class="btn" data-f data-act="stats">All-Time Stats</button>
        ${api.online ? '<button class="btn" data-f data-act="admin">Command Center</button>' : ''}
        <button class="btn" data-f data-act="options">Options</button>
      </div>
      <div class="lineup">${this.avatars.map((av, i) => `<div class="lu" style="--c:${av.color};animation-delay:${0.3 + i * 0.08}s"><div class="holo-frame"><img src="${this.titleHolo(av)}"></div><span>${esc(av.callsign)}</span></div>`).join('')}</div></div>`);
    el.addEventListener('click', (e) => { this.audio.init(); const a = e.target.closest('[data-act]')?.dataset.act; if (!a) return; this.audio.play('click');
      if (a === 'new') this.showSetup(); if (a === 'online') this.showOnline(); if (a === 'continue') this.showContinue(); if (a === 'stats') this.showStats(); if (a === 'admin') location.href = api.online ? '/admin' : 'admin.html'; if (a === 'options') this.showOptions(); });
    this.setScreen('title', el);
  }

  // ---------------------------------------------------------- ALL-TIME STATS
  async showStats(humansOnly = this._statsHumans ?? true) {
    this._statsHumans = humansOnly;
    let data; try { data = await api.stats(); } catch { data = { games: [] }; }
    const games = data.games || [];
    const av = Object.fromEntries(this.avatars.map((a) => [a.id, a]));
    const rows = {};
    for (const a of this.avatars) rows[a.id] = { id: a.id, callsign: a.callsign, color: a.color, games: 0, wins: 0, battles: 0, captured: 0, kills: 0, lost: 0, cmdKills: 0, missiles: 0, halls: 0, starsEarned: 0, maxTroops: 0, maxDistricts: 0, abilities: 0 };
    let battles = 0, kills = 0, captured = 0, longest = 0;
    for (const gm of games) {
      longest = Math.max(longest, gm.rounds || 0);
      for (const p of gm.players) {
        const s = p.stats || {}; battles += s.battles || 0; kills += s.kills || 0; captured += s.captured || 0;
        if (humansOnly && !p.human) continue;
        const r = rows[p.avatarId] || (rows[p.avatarId] = { id: p.avatarId, callsign: p.callsign, color: p.color, games: 0, wins: 0, battles: 0, captured: 0, kills: 0, lost: 0, cmdKills: 0, missiles: 0, halls: 0, starsEarned: 0, maxTroops: 0, maxDistricts: 0, abilities: 0 });
        r.games++; if (p.won) r.wins++;
        for (const k of ['battles', 'captured', 'kills', 'lost', 'cmdKills', 'missiles', 'halls', 'starsEarned', 'abilities']) r[k] += s[k] || 0;
        r.maxTroops = Math.max(r.maxTroops, s.maxTroops || 0); r.maxDistricts = Math.max(r.maxDistricts, s.maxDistricts || p.districts || 0);
      }
    }
    const list = Object.values(rows).sort((a, b) => b.wins - a.wins || b.wins / (b.games || 1) - a.wins / (a.games || 1) || b.kills - a.kills);
    const pic = (id) => (av[id] && this.imgs[id] ? `<img src="${this.titleHolo(av[id])}">` : '');
    const fame = [['Most victories', 'wins', ''], ['Most destructive', 'kills', ' troops destroyed'], ['Conqueror', 'captured', ' districts taken'], ['Biggest army', 'maxTroops', ' troops at once'], ['Commander hunter', 'cmdKills', ' commanders downed'], ['Missile maniac', 'missiles', ' missiles fired']]
      .map(([title, k, unit]) => { const top = list.filter((r) => r[k] > 0).sort((a, b) => b[k] - a[k])[0]; return `<div class="fame" style="--c:${top?.color || '#4d6a82'}"><div class="fp">${top ? pic(top.id) : ''}</div><div><span>${title}</span><b>${top ? esc(top.callsign) : '—'}</b><i>${top ? top[k] + unit : 'no record yet'}</i></div></div>`; }).join('');
    const pct = (r) => (r.games ? Math.round((100 * r.wins) / r.games) + '%' : '—');
    const kd = (r) => (r.lost ? (r.kills / r.lost).toFixed(2) : r.kills ? '∞' : '—');
    const table = `<table class="st stats"><tr><th></th><th>Commander</th><th>Games</th><th>Wins</th><th>Win %</th><th>Battles</th><th>Taken</th><th>Destroyed</th><th>Lost</th><th>K/D</th><th>Cmdr kills</th><th>Missiles</th><th>Halls</th><th>Powers</th><th>★</th><th>Best army</th></tr>
      ${list.map((r, i) => `<tr class="${r.games ? '' : 'none'}" style="--c:${r.color}"><td class="rk">${r.games ? i + 1 : ''}</td><td class="who"><span class="mini">${pic(r.id)}</span><b>${esc(r.callsign)}</b></td><td>${r.games}</td><td class="w">${r.wins}</td><td>${pct(r)}</td><td>${r.battles}</td><td>${r.captured}</td><td>${r.kills}</td><td>${r.lost}</td><td>${kd(r)}</td><td>${r.cmdKills}</td><td>${r.missiles}</td><td>${r.halls}</td><td>${r.abilities}</td><td>${r.starsEarned}</td><td>${r.maxTroops}</td></tr>`).join('')}</table>`;
    const recent = games.slice(-12).reverse().map((gm) => { const w = gm.players.find((p) => p.won) || {}; const d = new Date(gm.date);
      return `<div class="rg"><span class="dt">${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span><b style="color:${w.color || '#fff'}">${esc(w.callsign || '?')}${w.human ? '' : ' <small>CPU</small>'}</b><span>${gm.rounds} rounds${gm.online ? ' · online' : ''}</span><span class="dots">${gm.players.map((p) => `<i title="${esc(p.callsign)}${p.human ? '' : ' (CPU)'}" style="background:${p.color}" class="${p.won ? 'w' : ''}"></i>`).join('')}</span></div>`; }).join('') || '<p class="hint">No finished games yet: go win one.</p>';
    const el = h(`<div class="screen scrim statscreen"><div class="panel sp">
      <div class="row" style="justify-content:space-between;align-items:flex-end"><div><div class="lbl">Service record · all games on this computer</div><h1>All-Time Stats</h1></div>
        <div class="row"><button class="btn sm ${humansOnly ? 'primary' : ''}" data-f data-hm="1">Human-played</button><button class="btn sm ${humansOnly ? '' : 'primary'}" data-f data-hm="0">All seats (incl. CPU)</button>${api.cloud ? '<span class="tag" title="Everyone who plays on the website shares this record">SHARED</span>' : '<button class="btn sm danger" data-f data-act="reset">Reset</button>'}<button class="btn primary" data-f data-act="back">Back ${this.kb('Esc', 'B')}</button></div></div>
      <div class="totals"><div><b>${games.length}</b><span>wars fought</span></div><div><b>${battles}</b><span>battles</span></div><div><b>${kills}</b><span>troops destroyed</span></div><div><b>${captured}</b><span>districts taken</span></div><div><b>${longest}</b><span>longest war (rounds)</span></div></div>
      <div class="fames">${fame}</div>
      <div class="sgrid"><div class="tblwrap">${table}</div><div class="recent"><div class="ptitle">Recent wars</div>${recent}</div></div></div></div>`);
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-hm],[data-act]'); if (!b) return; this.audio.play('click');
      if (b.dataset.hm !== undefined) return this.showStats(b.dataset.hm === '1');
      if (b.dataset.act === 'back') return this.game ? this.showVictory() : this.showTitle();
      if (b.dataset.act === 'reset') this.modal('<h3>Reset all-time stats?</h3><p>This wipes every recorded game. It can\'t be undone.</p><div class="row" style="justify-content:flex-end"><button class="btn" data-f data-close>Cancel</button><button class="btn danger" data-f data-v="wipe">Reset stats</button></div>', async (ev, close) => { if (ev.target.closest('[data-v="wipe"]')) { close(); try { await api.resetStats(); this.toast('Stats reset'); } catch (err) { this.toast('Only the host computer can reset stats'); } this.showStats(); } });
    });
    this.setScreen('stats', el);
  }

  // ---------------------------------------------------------- MAP SELECTION
  mapInfo(id) { return this.data.maps.find((x) => x.id === id) || this.data.maps[0]; }
  mapCard(id, canChange) {
    const mi = this.mapInfo(id);
    return `<div class="mapcard ${canChange ? '' : 'ro'}" ${canChange ? 'data-f data-act="maps"' : ''}><canvas class="mthumb" width="210" height="140" data-th="${esc(mi.id)}"></canvas>
      <div class="mc-t"><b>${esc(mi.name)}</b>${mi.id === 'charleston' ? '<em class="flag">FLAGSHIP</em>' : ''}<span>${esc(mi.subtitle || '')}</span><i>${esc(mi.region || '')}${mi.region ? ' · ' : ''}${mi.districts} districts · ${mi.zones} zones</i></div>
      ${canChange ? `<span class="btn sm primary">Change theater ${this.padMode ? XB.A : "▸"}</span>` : ''}</div>`;
  }
  async drawMapCards(root = document) {
    for (const cv of root.querySelectorAll('canvas[data-th]')) { const id = cv.dataset.th; try { const map = await this.getMap(id); this.drawThumb(cv, map); } catch { /* offline */ } }
  }
  // hologram-style thumbnail of a map: zones in their colours, borders, bridges and a grid
  drawThumb(cv, map) {
    const g = cv.getContext('2d'); const W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
    g.fillStyle = '#031020'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(63,196,255,.08)'; g.lineWidth = 1; for (let x = 0; x < W; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 0; y < H; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const sc = Math.min((W - 12) / map.width, (H - 12) / map.height); const ox = (W - map.width * sc) / 2, oy = (H - map.height * sc) / 2;
    const zc = Object.fromEntries(map.zones.map((z) => [z.id, z.color]));
    const P = (x, y) => [ox + x * sc, oy + y * sc];
    for (const d of map.districts) { g.beginPath(); for (const r of d.poly) { r.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y)))); g.closePath(); } g.fillStyle = zc[d.zone] || '#3fc4ff'; g.globalAlpha = 0.72; g.fill(); g.globalAlpha = 1; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 0.8; g.stroke(); }
    const cen = Object.fromEntries(map.districts.map((d) => [d.id, d.center]));
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.setLineDash([2, 2]); g.lineWidth = 1;
    for (const [a, b] of map.bridges || []) { if (!cen[a] || !cen[b]) continue; g.beginPath(); g.moveTo(...P(...cen[a])); g.lineTo(...P(...cen[b])); g.stroke(); }
    g.setLineDash([]);
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(63,196,255,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  chooseMap(current, onPick) {
    const maps = this.data.maps;
    const html = `<div class="ms-head"><div><div class="lbl">Choose your theater · ${maps.length} maps</div><h3>THEATERS OF WAR</h3></div><button class="btn" data-f data-close>Back ${this.kb('Esc', 'B')}</button></div>
      <div class="ms-grid">${maps.map((mi) => `<div class="mcard ${mi.id === current ? 'on' : ''} ${mi.id === 'charleston' ? 'flagship' : ''}" data-f data-pick="${esc(mi.id)}">
        <canvas width="300" height="190" data-th="${esc(mi.id)}"></canvas>
        <div class="mc-t"><b>${esc(mi.name)}</b>${mi.id === 'charleston' ? '<em class="flag">FLAGSHIP</em>' : ''}<span>${esc(mi.subtitle || '')}</span>
        <i>${esc(mi.region || '')} · ${mi.districts} districts · ${mi.zones} zones${mi.bridges ? ` · ${mi.bridges} crossings` : ''}</i>${mi.blurb ? `<p>${esc(mi.blurb)}</p>` : ''}</div></div>`).join('')}</div>`;
    this.modal(html, (e, close) => { const p = e.target.closest('[data-pick]'); if (!p) return; this.audio.play('click'); close(); onPick(p.dataset.pick); }, { cls: 'mapsel' });
    this.drawMapCards($('#modal'));
    requestAnimationFrame(() => { const on = $('#modal .mcard.on'); if (on) { $$('.focus').forEach((x) => x.classList.remove('focus')); on.classList.add('focus'); on.scrollIntoView({ block: 'nearest' }); } });
  }

  async showContinue() {
    const saves = await api.saves();
    const list = saves.filter((s) => !s.over);
    if (!list.length) return this.toast('No campaigns in progress');
    this.modal(`<h3>Resume Campaign</h3><div class="choices" style="flex-direction:column">${list.map((s) => `<button class="btn" data-f data-id="${esc(s.id)}">${esc(s.map || '')} · Round ${s.round} · ${esc((s.players || []).join(', '))}</button>`).join('')}</div><button class="btn" data-f data-close>Back</button>`, async (e, close) => {
      const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
      close(); const sv = await api.loadSave(id); const map = sv.map || await this.getMap(sv.state.mapId);
      this.game = new Game(sv.state, map, sv.catalog || this.catalog); this.saveId = id; this.enterGame(map, true);
    });
  }

  showOptions() {
    const S = this.settings;
    const seg = (key, opts) => `<div class="seg-ctl">${opts.map(([v, l]) => `<button class="btn ${S[key] === v ? 'on' : ''}" data-f data-k="${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
    this.modal(`<h3>Options</h3>
      <div class="opts" style="border:0;padding:6px 0;flex-direction:column;align-items:flex-start;gap:14px">
        <div class="opt"><span class="lbl">Music</span>${seg('music', [[0, 'Off'], [0.3, 'Low'], [0.5, 'Med'], [0.9, 'High']])}</div>
        <div class="opt"><span class="lbl">Effects</span>${seg('sfx', [[0, 'Off'], [0.4, 'Low'], [0.8, 'Med'], [1, 'High']])}</div>
        <div class="opt"><span class="lbl">Narrator voice</span>${seg('narrator', [[true, 'On'], [false, 'Off']])}</div>
        <div class="opt"><span class="lbl">Game speed</span>${seg('speed', [[1, 'Normal'], [2, 'Fast'], [4, 'Turbo']])}</div>
        <div class="opt"><span class="lbl">Graphics</span>${seg('quality', [['high', 'High'], ['low', 'Laptop']])}</div>
      </div><button class="btn primary" data-f data-close>Done</button>`, (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k; let v = b.dataset.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v;
      this.settings[k] = v; $$(`[data-k="${k}"]`).forEach((x) => x.classList.toggle('on', x === b)); this.saveSettings(); this.audio.play('click');
    });
  }

  showSetup() {
    delete document.body.dataset.phase;
    const R = this.data.rules || {};
    const n = Math.min(4, this.avatars.length);
    this.setup = this.setup || { map: this.titleMap.id, halls: R.townHallsToWin ?? 4, startHall: false, events: R.events ?? true,
      slots: Array.from({ length: 6 }, (_, i) => ({ type: i === 0 ? 'human' : i < n ? 'normal' : 'off', avatar: i % Math.max(1, this.avatars.length), color: this.avatars[i]?.color || COLORS[i] })) };
    const el = h(`<div class="screen scrim"><div class="setup panel"><div class="head"><div><div class="lbl">Operation setup</div><h1>WAR COUNCIL</h1></div>
      <div class="row"><button class="btn" data-f data-act="back">Back</button><button class="btn primary" data-f data-act="go">Deploy ▸</button></div></div>
      <div class="slots"></div>
      <div class="opts">
        <div class="opt mapopt"><span class="lbl">Theater</span>${this.mapCard(this.setup.map, true)}</div>
        <div class="opt"><span class="lbl">Town Halls to win</span><div class="seg-ctl">${[0, 2, 3, 4, 5, 6].map((v) => `<button class="btn" data-f data-halls="${v}">${v || 'Domination'}</button>`).join('')}</div></div>
        <div class="opt"><span class="lbl">Start with a Town Hall</span><div class="seg-ctl"><button class="btn" data-f data-sh="1">Yes</button><button class="btn" data-f data-sh="0">No</button></div></div>
        <div class="opt"><span class="lbl">Districts</span><div class="seg-ctl"><button class="btn" data-f data-dr="0">Auto-deal</button><button class="btn" data-f data-dr="1">Draft (take turns)</button></div></div>
        <div class="opt"><span class="lbl">Random events</span><div class="seg-ctl"><button class="btn" data-f data-ev="1" title="Floods, fog, festivals and other local surprises at the start of some rounds">On</button><button class="btn" data-f data-ev="0">Off</button></div></div>
      </div></div></div>`);
    this.setScreen('setup', el);
    this.renderSlots();
    el.addEventListener('click', (e) => {
      const t = e.target; this.audio.init();
      if (t.closest('[data-act="back"]')) { this.audio.play('click'); return this.showTitle(); }
      if (t.closest('[data-act="go"]')) return this.startGame();
      if (t.dataset.map) this.setup.map = t.dataset.map;
      if (t.closest('[data-act="maps"]')) return this.chooseMap(this.setup.map, (id) => { this.setup.map = id; this.showSetup(); });
      if (t.dataset.halls) this.setup.halls = +t.dataset.halls;
      if (t.dataset.sh) this.setup.startHall = t.dataset.sh === '1';
      if (t.dataset.ev) this.setup.events = t.dataset.ev === '1';
      if (t.dataset.dr) this.setup.draft = t.dataset.dr === '1';
      const slot = t.closest('.slot');
      if (slot) {
        const s = this.setup.slots[+slot.dataset.i];
        if (t.dataset.d) { s.avatar = this.nextFreeAvatar(+slot.dataset.i, +t.dataset.d); s.color = this.freeColor(+slot.dataset.i, this.avatars[s.avatar].color); }
        if (t.dataset.type) { const order = ['human', 'easy', 'normal', 'hard', 'extreme', 'off']; s.type = order[(order.indexOf(s.type) + 1) % order.length]; if (s.type !== 'off') { s.avatar = this.nextFreeAvatar(+slot.dataset.i, 0); } }
        if (t.dataset.col) s.color = t.dataset.col;
      }
      this.audio.play('click'); this.renderSlots();
    });
  }
  usedAvatars(except) { return new Set(this.setup.slots.filter((s, i) => i !== except && s.type !== 'off').map((s) => s.avatar)); }
  nextFreeAvatar(i, dir) { const used = this.usedAvatars(i); let a = this.setup.slots[i].avatar; const N = this.avatars.length; for (let k = 0; k < N; k++) { if (dir) a = (a + dir + N) % N; if (!used.has(a)) return a; if (!dir) a = (a + 1) % N; } return a; }
  freeColor(i, pref) { const used = new Set(this.setup.slots.filter((s, j) => j !== i && s.type !== 'off').map((s) => s.color)); if (!used.has(pref)) return pref; return COLORS.find((c) => !used.has(c)) || pref; }
  renderSlots() {
    const box = $('.slots'); if (!box) return; box.innerHTML = '';
    const label = { human: 'HUMAN', easy: 'CPU · EASY', normal: 'CPU · NORMAL', hard: 'CPU · HARD', extreme: 'CPU · EXTREME ☠', off: 'EMPTY' };
    this.setup.slots.forEach((s, i) => {
      const a = this.avatars[s.avatar] || {};
      const el = h(`<div class="slot ${s.type === 'off' ? 'off' : ''}" data-i="${i}" style="--c:${s.color}">
        <button class="btn sm ${s.type === 'human' ? 'primary' : ''}" data-f data-type="1">${label[s.type]}</button>
        <div class="cv"></div><div class="cs">${esc(a.callsign || '—')}</div>
        <div class="pw">${(a.powerups || []).map((p) => `<span title="${esc(this.catalog[p]?.name || p)}">${this.catalog[p]?.icon || '•'}</span>`).join('')}</div>
        <div class="nav"><button class="btn sm" data-f data-d="-1">◀</button><button class="btn sm" data-f data-d="1">▶</button></div>
        <div class="swatches">${COLORS.map((c) => `<div class="sw ${c === s.color ? 'on' : ''}" data-col="${c}" style="background:${c}"></div>`).join('')}</div></div>`);
      if (s.type !== 'off') el.querySelector('.cv').appendChild(dossier(this.imgs[a.id], s.color, 240, 300));
      box.appendChild(el);
    });
    this.drawMapCards();
    $$('[data-halls]').forEach((b) => b.classList.toggle('on', +b.dataset.halls === this.setup.halls));
    $$('[data-sh]').forEach((b) => b.classList.toggle('on', (b.dataset.sh === '1') === this.setup.startHall));
    $$('[data-ev]').forEach((b) => b.classList.toggle('on', (b.dataset.ev === '1') === (this.setup.events !== false)));
    $$('[data-dr]').forEach((b) => b.classList.toggle('on', (b.dataset.dr === '1') === !!this.setup.draft));
    this.focusFirst(true);
  }

  titleHolo(av) { this._th = this._th || {}; return this._th[av.id] || (this._th[av.id] = holoBust(this.imgs[av.id], av.color, 184, 216).toDataURL('image/png')); }

  async startGame() {
    const act = this.setup.slots.filter((s) => s.type !== 'off');
    if (act.length < 2) return this.toast('Need at least two commanders');
    if (!act.some((s) => s.type === 'human')) this.toast('All-CPU battle: sit back and watch');
    const map = await this.getMap(this.setup.map);
    const players = act.map((s) => { const a = this.avatars[s.avatar]; return { name: a.name || a.callsign, callsign: a.callsign, avatarId: a.id, color: s.color, ai: s.type === 'human' ? null : s.type, powerups: a.powerups || [] }; });
    const rules = { ...(this.data.rules || {}), townHallsToWin: this.setup.halls, startingTownHall: this.setup.startHall, events: this.setup.events !== false };
    this.game = Game.create({ map, players, rules, catalog: this.catalog, setup: this.setup.draft ? 'draft' : 'deal' });
    this.saveId = 'campaign-' + Date.now().toString(36);
    this.audio.play('turn'); this.audio.say('Uplink established. Welcome to the Charleston theater, commanders.');
    this.enterGame(map, false);
  }

  enterGame(map, resumed, initialEvents) {
    this.setScreen('game', null);
    this.war.load(map); this.map = map;
    this.war.portraitTex = {}; this.dossiers = {}; this.holoURL = {}; this.focus = null; this.shopHolo = {};
    for (const p of this.game.s.players) {
      const img = this.imgs[p.avatarId]; const t = new THREE.CanvasTexture(holoBust(img, p.color, 256, 300)); t.colorSpace = THREE.SRGBColorSpace;
      this.war.portraitTex[p.id] = t; this.dossiers[p.id] = dossier(img, p.color, 236, 296).toDataURL('image/jpeg', 0.85);
      this.holoURL = this.holoURL || {}; this.holoURL[p.id] = holoBust(img, p.color, 220, 260).toDataURL('image/png');
    }
    this.war.sync(this.game); this.buildHUD(); this.sel = null; this.mode = null;
    this.war.overviewCam();
    const ev = resumed === 'online' ? initialEvents : this.game.flush();
    (async () => { this.netPlaying = resumed === 'online'; await this.play(resumed === true ? [] : ev); this.netPlaying = false; this.refresh(); if (resumed === 'online') this.pumpNet(); else this.next(); })();
  }

  showVictory() {
    const st = this.game.s; const p = st.players[st.winner];
    this.audio.play('win'); this.audio.say(quip('win', { name: p.callsign, map: this.game.s.mapId === 'charleston' || !this.game.s.mapId ? 'the Holy City' : this.mapName() }));
    this.autosave();
    if (!this.online && !this._recorded?.has(st.gameId || this.saveId)) { (this._recorded = this._recorded || new Set()).add(st.gameId || this.saveId); api.recordStats(st, this.map?.name); }
    const rows = st.players.map((x) => `<tr><td style="color:${x.color}">${esc(x.callsign)}</td><td>${this.game.owned(x.id).length}</td><td>${x.stats.captured}</td><td>${x.stats.kills}</td><td>${x.stats.lost}</td><td>${x.stats.battles}</td></tr>`).join('');
    const el = h(`<div class="screen scrim victory"><div class="panel card" style="--c:${p.color}"><div class="pv"></div><div>
      <div class="lbl">Operation complete · Round ${st.round}</div><h1>VICTORY</h1><h2>${esc(p.callsign)}</h2><p style="font-size:17px;color:#bfe3f7">${esc(st.log.at(-1)?.m || '')}</p>
      <table class="st"><tr><th>Commander</th><th>Districts</th><th>Captured</th><th>Kills</th><th>Losses</th><th>Battles</th></tr>${rows}</table>
      <div class="row" style="margin-top:18px">${this.online ? (this.isHost ? '<button class="btn primary" data-f data-act="relobby">Back to war room</button>' : '<span class="hint">The host can start a rematch.</span>') : '<button class="btn primary" data-f data-act="again">Rematch</button>'}<button class="btn" data-f data-act="stats">All-Time Stats</button><button class="btn" data-f data-act="title">Main Menu</button></div></div></div></div>`);
    el.querySelector('.pv').appendChild(dossier(this.imgs[p.avatarId], p.color, 300, 375));
    el.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'again') this.showSetup(); if (a === 'relobby') this.net.send({ t: 'reset' }); if (a === 'title') { if (this.online) this.leaveOnline(); this.showTitle(); } if (a === 'stats') { if (this.online) this.leaveOnline(); this.showStats(); } });
    $('#hud').classList.add('hidden'); this.setScreen('victory', el);
    if (!this.fireworks) this.fireworks = new Fireworks(el, { colors: [p.color, p.color, '#ffd27a', '#ffffff', '#3fc4ff'], audio: this.audio });
  }


  // =============================================================== ONLINE
  showOnline() {
    const el = h(`<div class="screen scrim"><div class="panel" style="padding:18px 26px 24px;min-width:460px">
      <div class="lbl">Multiplayer</div><h1 style="margin:2px 0 10px;font:400 38px 'Black Ops One'">ONLINE BATTLE</h1>
      <p style="font:500 16px Rajdhani;color:#b6dcf2;max-width:520px">Host a war room on this computer and send friends the invite link, or join a friend's game with their 4-letter code. Friends only need a web browser.</p>
      <div class="menu" style="margin-top:14px;width:auto">
        <button class="btn primary" data-f data-act="host">Host a War Room</button>
        <div class="row"><input id="joinCode" maxlength="4" placeholder="CODE" style="font:400 26px 'Black Ops One';width:140px;text-align:center;letter-spacing:.2em;text-transform:uppercase;background:rgba(0,10,20,.7);border:1px solid #2a5878;color:#fff;padding:6px">
        <button class="btn" data-f data-act="join" style="flex:1">Join</button></div>
        <button class="btn" data-f data-act="back">Back</button></div>
      <p class="note" style="font:500 13px Rajdhani;color:#7fb8d8;margin-top:14px">Same Wi-Fi: just share the link. Different houses: start the game with “Host Online Game.command” to get an internet link.</p></div></div>`);
    el.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (!a) return; this.audio.init(); this.audio.play('click');
      if (a === 'host') this.hostOnline(); if (a === 'back') this.showTitle();
      if (a === 'join') { const c = $('#joinCode').value.trim().toUpperCase(); if (c.length === 4) this.joinOnline(c); else this.toast('Enter the 4-letter code'); } });
    el.querySelector('#joinCode').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') el.querySelector('[data-act="join"]').click(); });
    this.setScreen('online', el);
  }
  hostOnline() { session.clear(); this.startNet({ t: 'hello', create: true }); }
  joinOnline(code) { this.startNet(() => { const s = session.get(); return { t: 'hello', code, token: s?.code === code.toUpperCase() ? s.token : undefined }; }); }
  startNet(hello) {
    if (!api.wsUrl()) return this.toast('Online battles need the game running on a computer: open Host Online Game.command there and share its link');
    this.net?.close(); this.netQueue = []; this.room = null; this.online = null;
    let first = typeof hello === 'function' ? hello : () => hello;
    this.net = new Net((m) => this.onNet(m), (s) => { this.netStatus = s; if (s === 'reconnecting') this.toast('Connection lost — reconnecting…'); }, api.wsUrl());
    // after the first hello, always rejoin with our token
    this.net.connect(() => { const s = session.get(); const h0 = first(); if (s && h0.create && s.code) { return { t: 'hello', code: s.code, token: s.token }; } return h0; });
  }
  leaveOnline() { this.net?.close(); this.net = null; session.clear(); this.online = null; this.room = null; history.replaceState(null, '', location.pathname); }
  onNet(m) {
    if (m.t === 'welcome') { session.set({ code: m.code, token: m.token }); this.me = m.id; this.isHost = m.host; history.replaceState(null, '', `?room=${m.code}`); }
    if (m.t === 'room') { this.room = m.room; if (!m.room.started && (this.screen === 'victory' || (this.screen === 'game' && this.online))) { this.online = null; this.game = null; this.war.load(this.titleMap); this.paintZones(this.titleMap); this.showLobby(); return; }
      if (!m.room.started && this.screen !== 'lobby' && this.screen !== 'game') this.showLobby(); else if (this.screen === 'lobby') this.renderLobby(); if (this.screen === 'game') { this._rosterKey = null; this.refresh(); } }
    if (m.t === 'err') { this.toast(m.error); this.busy = false; if (m.fatal) { this.leaveOnline(); this.showTitle(); } }
    if (m.t === 'start') {
      this.online = { seat: m.seat }; this.netQueue = []; this.netPlaying = false;
      this.maps[m.map.id] = m.map; this.catalog = m.catalog || this.catalog;
      this.game = new Game(m.state, m.map, this.catalog); this.saveId = null;
      this.enterGame(m.map, 'online', m.events || []);
      if (m.seat < 0) this.toast('Watching as a spectator');
    }
    if (m.t === 'ev') { this.netQueue.push(m); this.pumpNet(); }
  }
  async pumpNet() {
    if (this.netPlaying || !this.game) return; this.netPlaying = true;
    while (this.netQueue.length) {
      const m = this.netQueue.shift();
      this.game.s = m.state; this.game.events = [];
      this.fastForward = this.netQueue.length > 1;
      await this.play(m.events);
    }
    this.fastForward = false; this.netPlaying = false; this.busy = false;
    if (this._modalKind && !(this.isHumanTurn() && this.game.s.pending?.type === this._modalKind)) this.closeModal();
    if (this.sel && this.game.s.d[this.sel]?.owner !== this.game.s.cur) this.select(null);
    this.refresh(); this.next();
  }
  showLobby() {
    this.screen = 'lobby'; $('#hud').classList.add('hidden');
    const el = h(`<div class="screen scrim"><div class="setup panel"><div class="head"><div><div class="lbl">Online war room</div><h1>CODE <span style="color:var(--amber)" id="lCode"></span></h1></div>
      <div class="row"><button class="btn" data-f data-act="leave">Leave</button><button class="btn primary" data-f data-act="start" id="lStart">Deploy ▸</button></div></div>
      <div id="lInvite" style="padding:0 18px"></div><div class="slots" id="lSlots"></div><div class="opts" id="lOpts"></div></div></div>`);
    el.addEventListener('click', (e) => this.onLobbyClick(e));
    $('#screens').innerHTML = ''; $('#screens').appendChild(el); this.renderLobby(); this.focusFirst();
    clearInterval(this._invitePoll); this._invitePoll = setInterval(() => { if (this.screen !== 'lobby') return clearInterval(this._invitePoll); if (!this._hasPublic) this.renderInvite(); }, 3000);
  }
  renderLobby() {
    const r = this.room; if (!r || !$('#lSlots')) return;
    const host = this.isHost; const byId = Object.fromEntries(this.avatars.map((a) => [a.id, a]));
    $('#lCode').textContent = r.code;
    this.renderInvite(); this.renderLobbyCards(); }
  renderInvite() {
    const r = this.room; if (!r) return;
    // on the website, invites are just the website's own address with the room code
    const site = api.cloud ? Promise.resolve({ net: { public: location.origin + location.pathname.replace(/index\.html$/, '').replace(/\/$/, '') } }) : api.bootstrap();
    site.then((b) => { const net = b.net || {}; this._hasPublic = !!net.public; const links = [...(net.public ? [[net.public + '/?room=' + r.code, 'Internet']] : []), ...(net.lan || []).map((u) => [u + '/?room=' + r.code, 'Same Wi-Fi'])];
      const box = $('#lInvite'); if (!box) return;
      box.innerHTML = links.length ? `<div class="lbl" style="margin-bottom:4px">Invite links</div>${links.map(([u, l]) => `<div class="row" style="margin-bottom:4px"><span class="tag" style="color:#9fe6ff;border-color:#2c5f80">${l}</span><span class="mono" style="font-size:15px;user-select:text">${esc(u)}</span><button class="btn sm" data-copy="${esc(u)}">Copy</button></div>`).join('')}${net.public || !this.isHost ? '' : '<div class="note" style="font:500 13px Rajdhani;color:#7fb8d8">For friends in other houses, quit and launch “Host Online Game.command” to get an internet link.</div>'}` : `<div class="mono">Share the code <b>${r.code}</b> with friends on this computer's network.</div>`; });
  }
  renderLobbyCards() {
    const r = this.room; const host = this.isHost; const byId = Object.fromEntries(this.avatars.map((a) => [a.id, a]));
    const cards = [];
    for (const mb of r.members) {
      const a = byId[mb.avatar] || {}; const mine = mb.id === this.me;
      cards.push(`<div class="slot" style="--c:${mb.color}" data-member="${mb.id}"><span class="btn sm ${mine ? 'primary' : ''}">${mine ? 'YOU' : 'HUMAN'}${mb.host ? ' · HOST' : ''}${mb.connected ? '' : ' · OFFLINE'}</span>
        <div class="cv" data-av="${esc(mb.avatar || '')}" data-col="${mb.color}"></div><div class="cs">${esc(a.callsign || '—')}</div>
        <div class="pw">${(a.powerups || []).map((p) => `<span title="${esc(this.catalog[p]?.name || p)}">${this.catalog[p]?.icon || '•'}</span>`).join('')}</div>
        ${mine ? `<div class="nav"><button class="btn sm" data-f data-me="-1">◀</button><button class="btn sm" data-f data-me="1">▶</button></div><div class="swatches">${COLORS.map((c) => `<div class="sw ${c === mb.color ? 'on' : ''}" data-mecol="${c}" style="background:${c}"></div>`).join('')}</div>` : ''}</div>`);
    }
    r.cpus.forEach((c, i) => { const a = byId[c.avatar] || {};
      cards.push(`<div class="slot" style="--c:${c.color}"><button class="btn sm" ${host ? `data-f data-cpulvl="${i}"` : ''}>CPU · ${c.level.toUpperCase()}${c.level === 'extreme' ? ' ☠' : ''}</button>
        <div class="cv" data-av="${esc(c.avatar)}" data-col="${c.color}"></div><div class="cs">${esc(a.callsign || '—')}</div>
        ${host ? `<div class="nav"><button class="btn sm" data-f data-cpuav="${i}" data-dir="-1">◀</button><button class="btn sm" data-f data-cpuav="${i}" data-dir="1">▶</button></div><button class="btn sm danger" data-f data-cpurm="${i}">Remove</button>` : ''}</div>`); });
    if (host && r.members.length + r.cpus.length < 6) cards.push(`<div class="slot off" style="justify-content:center;opacity:1"><button class="btn" data-f data-cpuadd="1">+ Add CPU</button><div class="note" style="font:500 13px Rajdhani;text-align:center;color:#7fb8d8">or wait for friends to join with the link</div></div>`);
    $('#lSlots').innerHTML = cards.join('');
    $$('#lSlots .cv').forEach((cv) => { const a = byId[cv.dataset.av]; if (a) cv.appendChild(dossier(this.imgs[a.id], cv.dataset.col, 240, 300)); });
    const S = r.settings;
    $('#lOpts').innerHTML = `<div class="opt mapopt"><span class="lbl">Theater</span>${this.mapCard(S.mapId, host)}</div>
      <div class="opt"><span class="lbl">Town Halls to win</span><div class="seg-ctl">${[0, 2, 3, 4, 5, 6].map((v) => `<button class="btn ${+S.halls === v ? 'on' : ''}" ${host ? `data-f data-set="halls" data-v="${v}"` : 'disabled'}>${v || 'Domination'}</button>`).join('')}</div></div>
      <div class="opt"><span class="lbl">Start with a Town Hall</span><div class="seg-ctl">${[[true, 'Yes'], [false, 'No']].map(([v, l]) => `<button class="btn ${!!S.startHall === v ? 'on' : ''}" ${host ? `data-f data-set="startHall" data-v="${v}"` : 'disabled'}>${l}</button>`).join('')}</div></div>
      <div class="opt"><span class="lbl">Districts</span><div class="seg-ctl">${[['deal', 'Auto-deal'], ['draft', 'Draft']].map(([v, l]) => `<button class="btn ${(S.setup || 'deal') === v ? 'on' : ''}" ${host ? `data-f data-set="setup" data-v="${v}"` : 'disabled'}>${l}</button>`).join('')}</div></div>
      <div class="opt"><span class="lbl">Random events</span><div class="seg-ctl">${[[true, 'On'], [false, 'Off']].map(([v, l]) => `<button class="btn ${(S.events !== false) === v ? 'on' : ''}" ${host ? `data-f data-set="events" data-v="${v}"` : 'disabled'}>${l}</button>`).join('')}</div></div>
      <div class="opt"><span class="lbl">CPU speed</span><div class="seg-ctl">${[[1, 'Normal'], [2, 'Fast']].map(([v, l]) => `<button class="btn ${+S.speed === v ? 'on' : ''}" ${host ? `data-f data-set="speed" data-v="${v}"` : 'disabled'}>${l}</button>`).join('')}</div></div>`;
    $('#lStart').style.display = host ? '' : 'none';
    this.drawMapCards();
    const mc = $('#lOpts [data-act="maps"]'); if (mc && host) mc.onclick = () => this.chooseMap(S.mapId, (id) => this.net?.send({ t: 'settings', settings: { mapId: id } }));
    if (!host && !$('#lWait')) $('.head .row', $('#screens')).insertAdjacentHTML('afterbegin', '<span id="lWait" class="hint">Waiting for the host to deploy…</span>');
    this.focusFirst(true);
  }
  onLobbyClick(e) {
    const t = e.target.closest('[data-act],[data-me],[data-mecol],[data-cpuadd],[data-cpulvl],[data-cpuav],[data-cpurm],[data-set],[data-copy]'); if (!t) return;
    this.audio.init(); this.audio.play('click'); const d = t.dataset; const r = this.room;
    if (d.act === 'leave') { this.leaveOnline(); return this.showTitle(); }
    if (d.act === 'start') return this.net.send({ t: 'start' });
    if (d.copy) { navigator.clipboard?.writeText(d.copy).then(() => this.toast('Invite link copied'), () => this.toast(d.copy)); return; }
    if (d.me) { const mine = r.members.find((x) => x.id === this.me); const used = new Set([...r.members.filter((x) => x.id !== this.me).map((x) => x.avatar), ...r.cpus.map((c) => c.avatar)]);
      let i = this.avatars.findIndex((a) => a.id === mine.avatar); for (let k = 0; k < this.avatars.length; k++) { i = (i + +d.me + this.avatars.length) % this.avatars.length; if (!used.has(this.avatars[i].id)) break; }
      return this.net.send({ t: 'pick', avatar: this.avatars[i].id }); }
    if (d.mecol) return this.net.send({ t: 'pick', color: d.mecol });
    if (d.cpuadd) return this.net.send({ t: 'cpu', op: 'add', level: 'hard' });
    if (d.cpulvl) { const lv = AI_LEVELS; const c = r.cpus[+d.cpulvl]; return this.net.send({ t: 'cpu', op: 'level', i: +d.cpulvl, level: lv[(lv.indexOf(c.level) + 1) % lv.length] }); }
    if (d.cpuav) return this.net.send({ t: 'cpu', op: 'avatar', i: +d.cpuav, dir: +d.dir });
    if (d.cpurm) return this.net.send({ t: 'cpu', op: 'remove', i: +d.cpurm });
    if (d.set) { let v = d.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; return this.net.send({ t: 'settings', settings: { [d.set]: v } }); }
  }

  // =============================================================== HUD
  buildHUD() {
    const hud = $('#hud'); hud.classList.remove('hidden');
    hud.innerHTML = `
      <div class="roster panel"><div class="ptitle"><span>Commanders</span><span class="mono" id="hRound"></span></div><div id="hRoster"></div></div>
      <div class="topbar panel"><div class="seg"><span class="lbl">Round</span><span class="big mono" id="tRound">1</span></div>
        <div class="seg"><span class="lbl" id="tWho">Commander</span><div class="phases" id="tPhases"></div></div>
        <div class="seg" id="tReinfSeg"><span class="lbl">To deploy</span><span class="big" id="tReinf">0</span></div>
        <div class="seg"><span class="lbl">Stars</span><span class="big stars" id="tStars">0</span></div>
        <div class="seg"><span class="lbl">Town halls</span><span class="big" id="tHalls">0</span></div></div>
      <div class="fxbar hidden" id="tFxSeg"><span class="lbl">This round</span><div id="tFx" class="fxrow"></div></div>
      <div class="sysbtns"><button class="btn sm" id="bMenu" title="Menu (Esc)">☰</button><button class="btn sm" id="bCam" title="Overview (V)">⌖</button><button class="btn sm" id="bSpeed" title="Speed">▸</button></div>
      <div class="intel panel"><div class="ptitle"><span>Intel</span><span id="iTag"></span></div><div id="holoBox" class="holo-box hidden"></div><div class="body" id="iBody"></div></div>
      <div class="cmdbar panel"><div class="cmd-portrait" id="cPortrait"></div><div class="cmd-main"><div class="hint" id="cHint"></div><div class="row" id="cPowers"></div><div class="row" id="cActions"></div></div></div>
      <div class="ticker panel"><div class="ptitle"><span>Comms</span><span>●</span></div><div class="lines" id="tLog"></div></div>`;
    $('#bMenu').onclick = () => this.pauseMenu();
    $('#bCam').onclick = () => this.war.overviewCam();
    $('#bSpeed').onclick = () => { this.settings.speed = this.settings.speed >= 4 ? 1 : this.settings.speed * 2; this.saveSettings(); this.toast(`Speed ×${this.settings.speed}`); this.refresh(); };
    hud.addEventListener('click', (e) => this.onHudClick(e));
    hud.addEventListener('mouseover', (e) => this.onHudHover(e));
    hud.addEventListener('mouseout', () => this.tip(null));
  }

  kb(key, btn) { return this.padMode ? XB[btn] : `<span class="k">${key}</span>`; }

  isHumanTurn() {
    const g = this.game; if (!g || g.s.winner !== null || g.cur.ai || this.busy) return false;
    if (this.online) return g.cur.id === this.online.seat && !this.netPlaying && !this.netQueue?.length;
    return true;
  }
  isMine(pid) { return this.online ? pid === this.online.seat : !this.game.s.players[pid].ai; }

  refresh() {
    const g = this.game; if (!g || !$('#hRoster')) return; const st = g.s; const p = g.cur;
    document.documentElement.style.setProperty('--c', p.color);
    $('#tRound').textContent = st.round;
    $('#tWho').textContent = p.callsign + (p.ai ? ' · CPU' : '');
    $('#tPhases').innerHTML = st.phase === 'claim' ? `<span class="phase on">DISTRICT DRAFT</span><span class="phase-sep">·</span><span class="phase done">${Object.values(st.d).filter((x) => x.owner < 0).length} LEFT</span>` : ['deploy', 'attack', 'fortify'].map((ph, i, a) => `<span class="phase ${st.phase === ph ? 'on' : a.indexOf(st.phase) > i ? 'done' : ''}">${PHASE_NAMES[ph]}</span>${i < 2 ? '<span class="phase-sep">▸</span>' : ''}`).join('');
    $('#tReinf').textContent = st.reinforcements; $('#tReinfSeg').style.opacity = st.phase === 'deploy' ? 1 : 0.35;
    $('#tStars').textContent = '★ ' + p.stars;
    $('#tHalls').innerHTML = `${g.townHalls(p.id)}<span style="font-size:14px;color:#7fb8d8"> / ${st.rules.townHallsToWin || '∞'}</span>`;
    document.body.dataset.phase = st.winner === null ? st.phase : 'over';
    const FX = { bridges_closed: ['🌉', 'Bridges closed', 'No attacks or fortifying across bridges this round'], blackout: ['⚡', 'Blackout', 'No commander powers or missile launches this round'], income: ['❄️', 'Supply cut', 'Fewer reinforcements this round'] };
    const fx = (st.effects || []).filter((x) => FX[x.type]);
    $('#tFxSeg').classList.toggle('hidden', !fx.length);
    $('#tFx').innerHTML = fx.map((x) => `<span class="fx" title="${esc(FX[x.type][2])}">${FX[x.type][0]} ${FX[x.type][1]}${x.cut ? ' −' + x.cut : ''}</span>`).join('');
    this.war.setBridgesClosed?.(g.bridgesClosed());
    $('#bSpeed').textContent = '▸'.repeat(Math.log2(this.settings.speed) + 1);
    const logKey = st.log.length + ':' + (st.log.at(-1)?.m || '');
    if (logKey !== this._logKey) { this._logKey = logKey; $('#tLog').innerHTML = st.log.slice(-8).map((l) => `<div style="--c:${st.players[l.p]?.color || '#3fc4ff'}">${esc(l.m)}</div>`).join(''); }
    const rosterKey = JSON.stringify([this.room?.members.map((mb) => mb.connected), st.cur, st.mayor, st.outlaw?.p, st.players.map((x) => [x.stars, x.alive, x.commander.alive, g.owned(x.id).length, g.troopsOf(x.id), g.townHalls(x.id)])]);
    if (rosterKey === this._rosterKey) return this.refreshCmd();
    this._rosterKey = rosterKey;
    // roster
    $('#hRoster').innerHTML = st.players.map((x) => {
      const halls = g.townHalls(x.id);
      return `<div class="pcard ${x.id === st.cur ? 'active' : ''} ${x.alive ? '' : 'dead'}" style="--c:${x.color}" data-find="${x.id}">
        <div class="holo-frame" data-find="${x.id}" title="Show ${esc(x.callsign)}'s commander"><img src="${this.holoURL[x.id]}"></div><div><div class="nm">${esc(x.callsign)}</div><div class="sub">${x.alive ? `${g.owned(x.id).length} districts · ${g.troopsOf(x.id)} troops` : 'ELIMINATED'}</div>
        <div class="stats"><span class="stars">★${x.stars}</span><span class="halls">${'🏛'.repeat(halls) || '<span style="opacity:.35">🏛×0</span>'}</span>${x.commander.alive ? '' : '<span style="color:#ff6a6a">✝ CMDR</span>'}</div></div>
        <div class="tags">${this.online && !x.ai && this.room?.members.some((mb) => mb.seat === x.id && !mb.connected) ? '<span class="tag outlaw" title="Autopilot plays their turns until they reconnect">OFFLINE</span>' : ''}${this.online && x.id === this.online.seat ? '<span class="tag ai" style="color:#fff">YOU</span>' : ''}${st.mayor === x.id ? '<span class="tag mayor">MAYOR</span>' : ''}${st.outlaw?.p === x.id ? '<span class="tag outlaw">OUTLAW</span>' : ''}${x.ai ? `<span class="tag ai">${x.ai.toUpperCase()}</span>` : ''}</div></div>`;
    }).join('');
    this.refreshCmd();
  }
  refreshCmd() {
    const g = this.game; const st = g.s; const p = g.cur;
    const cp = $('#cPortrait'); if (cp.dataset.p !== String(p.id)) { cp.dataset.p = p.id; cp.innerHTML = `<div class="holo-frame big" style="--c:${p.color}"><img src="${this.holoURL[p.id]}"></div><div class="cs">${esc(p.callsign)}</div>`; }
    const human = this.isHumanTurn();
    $('#cPowers').innerHTML = p.powerups.map((id, i) => {
      const a = this.catalog[id] || { name: id, type: 'active' }; const cd = p.cooldowns[id] || 0; const pass = a.type === 'passive';
      const armed = this.mode?.kind === 'ability' && this.mode.id === id;
      const ready = !pass && !cd && human && g.abilityState(id).usable;
      return `<div class="power ${pass ? 'passive' : ''} ${cd ? 'cool' : ''} ${armed ? 'armed' : ''} ${ready ? 'ready' : ''}" data-f data-pow="${id}" data-i="${i}" style="--pc:${p.color}">${badge(id, p.color, 58, { passive: pass })}${cd ? `<span class="cd">${cd}</span>` : ''}<span class="pn">${esc(a.name)}</span>${!pass && !this.padMode ? `<span class="pk">${i + 1}</span>` : ''}</div>`;
    }).join('') + (p.powerups.length ? '' : '<div class="hint" style="margin-left:6px;font-size:13px;color:#7fb8d8">No powers assigned</div>');
    const acts = [];
    if (human) {
      if (st.phase === 'deploy') acts.push(`<button class="btn" data-f data-a="shop">Command Shop <span class="stars">★${p.stars}</span> ${this.kb('Y', 'Y')}</button>`);
      if (st.phase === 'attack') acts.push(`<div class="rollmode" title="How attacks roll. Stays set until you change it."><span class="lbl">Roll</span>${[['once', 'Once'], ['auto', 'Auto'], ['safe', 'Auto · keep 3']].map(([v, l]) => `<button class="btn sm ${this.settings.attackMode === v ? 'on' : ''}" data-f data-roll="${v}">${l}</button>`).join('')}<span class="k2">${this.kb('R', 'X')}</span></div>`);
      const silos = this.readySilos();
      if (silos.length) acts.push(`<button class="btn missile ${this.mode?.kind === 'silo' ? 'on' : ''}" data-f data-a="missile" title="Fire your Rocket Silo at an enemy district up to ${st.rules.siloRange} hops away">🚀 Launch Missile${silos.length > 1 ? ` (${silos.length})` : ''} ${this.kb('M', 'Y')}</button>`);
      const halls = g.hallZones(p.id);
      if (halls.length && !st.pending && ['deploy', 'attack', 'fortify'].includes(st.phase)) acts.push(`<button class="btn hallbtn" data-f data-a="hall" title="You hold all of ${esc(halls.map((z) => g.zones[z].name).join(', '))}: place a free Town Hall there">🏛️ Place Town Hall · ${esc(g.zones[halls[0]].name)}${halls.length > 1 ? ` +${halls.length - 1}` : ''} ${this.kb('H', 'Y')}</button>`);
      if (st.phase === 'attack' && this.sel && this.war.hover && g.attackTargets(this.sel).includes(this.war.hover)) acts.push(`<button class="btn danger" data-f data-a="roll">${this.settings.attackMode === 'once' ? 'Attack' : 'Auto-attack'} ${this.kb('Space', 'A')}</button>`);
      if (st.phase === 'fortify' && p.commander.alive && !st.turn.commanderMoved && g.fortifyTargets(p.commander.d).length) acts.push(`<button class="btn cmdbtn ${this.mode?.kind === 'cmdmove' ? 'on' : ''}" data-f data-a="cmdmove" title="Move your commander to any connected district you hold (once per turn)">⭐ Move Commander ${this.kb('C', 'Y')}</button>`);
      if (this.mode) acts.push(`<button class="btn" data-f data-a="cancel">Cancel ${this.kb('Esc', 'B')}</button>`);
      const nextPh = { deploy: 'attack', attack: 'fortify' }[st.phase];
      if (nextPh) acts.push(`<button class="btn primary nextph" data-ph="${nextPh}" data-f data-a="end" title="Move on to the ${PHASE_NAMES[nextPh]} phase">${st.phase === 'deploy' && st.reinforcements ? 'Auto-deploy · ' : ''}Next: ${PHASE_NAMES[nextPh]} ▸ ${this.kb('Enter', 'MENU')}</button>`);
      acts.push(`<button class="btn endturn" data-f data-a="endturn" title="${nextPh ? 'Finish your whole turn now (skips ' + (st.phase === 'deploy' ? 'attacking and fortifying' : 'fortifying') + ')' : 'Hand over to the next commander'}">⏹ END TURN ${nextPh ? this.kb('T', 'Y') : this.kb('Enter', 'MENU')}</button>`);
    } else if (st.winner === null) acts.push(`<span class="hint">${esc(p.callsign)} is planning… <span style="color:#7fb8d8">(menu: ${this.padMode ? XB.VIEW : 'Esc'})</span></span>`);
    $('#cActions').innerHTML = acts.join('');
    $('#cHint').innerHTML = this.hintText();
    this.renderIntel();
  }

  hintText() {
    const g = this.game; const st = g.s; const p = g.cur;
    if (!this.isHumanTurn()) return st.winner !== null ? 'Operation complete.' : this.online && this.online.seat < 0 ? `Spectating · <em>${esc(p.callsign)}</em> is moving troops…` : `<em>${esc(p.callsign)}</em> ${st.phase === 'claim' ? 'is choosing a district…' : 'is moving troops…'}`;
    if (st.phase === 'claim') return `District draft: click an <em>unclaimed</em> district to claim it (${Object.values(st.d).filter((x) => x.owner < 0).length} left). ${p.commander.d ? '' : 'Your first pick becomes your <em>HQ</em>.'}`;
    if (this.mode?.kind === 'build' && this.mode.item === 'townhall') return `Free <em>Town Hall</em>: click a highlighted territory in the district you hold (one per district).`;
    if (this.mode?.kind === 'build') return `Choose one of your districts for the <em>${STRUCTURES[this.mode.item]?.name || 'Commander'}</em>.`;
    if (this.mode?.kind === 'ability') return this.mode.first ? `Airlift: now pick the <em>destination</em> district.` : `<em>${esc(this.catalog[this.mode.id]?.name)}</em>: choose a highlighted district.`;
    if (this.mode?.kind === 'silo') return `🚀 Missile armed in <em>${esc(g.dmeta[this.mode.from].name)}</em>: click an <em>orange</em> enemy district (up to ${st.rules.siloRange} hops). Roll 1 = silo explodes · 2-3 = 1 kill · 4-5 = 2 · 6 = 3.${this.readySilos().length > 1 ? ' Press M again for your next silo.' : ''}`;
    if (this.mode?.kind === 'cmdmove') return 'Choose a connected district to move your <em>commander</em> to.';
    if (st.phase === 'deploy') return st.reinforcements ? `Deploy <em>${st.reinforcements}</em> troops: click your districts (${this.padMode ? XB.A + ' +1 · ' + XB.X + ' +5' : 'Shift-click = +5'}). Spend stars in the shop.` : 'All troops deployed. Shop, use a power, or begin the attack.';
    if (st.phase === 'attack' && !this.sel && this.readySilos().length) return `Select one of your districts to attack, or press <em>🚀 Launch Missile</em> (${this.padMode ? XB.Y : 'M'}) to fire your silo.`;
    if (st.phase === 'attack') return this.sel ? `Attacking from <em>${esc(g.dmeta[this.sel].name)}</em>: ${this.padMode ? `aim at a red target: ${XB.A} roll · ${XB.X} blitz · ${XB.LB}${XB.RB} cycle targets` : 'click a red target to roll, Shift-click to blitz'}.` : `Select one of your districts with 2+ troops to launch an attack${this.padMode ? ` (${XB.LB}${XB.RB} cycle, ${XB.DPAD} hop)` : ''}.`;
    if (st.phase === 'fortify') return (p.commander.alive && !st.turn.commanderMoved && !this.sel ? `⭐ Press <em>Move Commander</em> (${this.padMode ? XB.Y : 'C'}) to reposition your commander. ` : '') + (this.sel ? `Move troops from <em>${esc(g.dmeta[this.sel].name)}</em> to a connected district.` : `Fortify: ${st.turn.fortifyLeft > 50 ? 'unlimited moves' : st.turn.fortifyLeft + ' move'} left. Select a source district.`);
    return '';
  }

  renderIntel() {
    const g = this.game; const id = this.war.hover || this.sel || this.focus; const body = $('#iBody'); if (!body) return;
    const fid = this.sel || this.focus; const hb = $('#holoBox');
    if (fid && hb) { hb.classList.remove('hidden'); this.projector.mount(hb, 276, 180); this.projector.show(fid, g, this.war.portraitTex); }
    else if (hb) { hb.classList.add('hidden'); this.projector.hide(); }
    if (!id) { body.innerHTML = `<p style="color:#8fb8d0;font-weight:500">Hover or select a district for intel.</p>${this.zoneSummary()}`; $('#iTag').textContent = ''; return; }
    const st = g.s; const d = g.dmeta[id]; const D = st.d[id]; const own = st.players[D.owner] || { callsign: 'UNCLAIMED', color: '#7f9ab3' }; const z = g.zones[d.zone]; const zo = g.zoneOwner(d.zone);
    const mods = g.diceMods(this.sel && this.sel !== id ? this.sel : id, id, -1).def;
    const cmdr = g.commanderAt(id);
    const acts = [];
    if (this.isHumanTurn() && D.owner === st.cur && id === this.sel) {
      if (st.phase === 'attack' && D.st === 'silo' && !st.turn.silos.includes(id)) acts.push('<button class="btn missile" data-f data-a="silo">🚀 Launch Missile from here</button>');
      if (st.phase === 'fortify' && cmdr?.id === st.cur && !st.turn.commanderMoved) acts.push('<button class="btn" data-f data-a="cmdmove">⭐ Move Commander</button>');
      if (st.phase === 'deploy' && !D.st) acts.push('<button class="btn" data-f data-a="shop">🏗️ Build here</button>');
    }
    $('#iTag').innerHTML = `<span style="color:${own.color}">${esc(own.callsign)}</span>`;
    body.innerHTML = `<h2>${esc(d.name)}</h2><div class="zone" style="color:${z?.color}">${esc(z?.name || '')} · +${z?.bonus || 0} bonus ${zo !== null ? `· held by ${esc(st.players[zo].callsign)}` : ''}</div>
      <div class="kv"><span>Troops</span><b>${D.troops}</b><span>Stars on capture</span><b class="stars">★${d.worth || 1}<small style="font:500 11px Rajdhani;color:#8fb8d0"> · max ${st.rules.captureStarsPerTurn ?? '∞'}/turn</small></b>
      ${d.landmark ? `<span>Landmark</span><b style="font-family:Rajdhani">${esc(d.landmark)}</b>` : ''}
      ${D.st ? `<span>Structure</span><b style="font-family:Rajdhani">${ICON[D.st]} ${STRUCTURES[D.st].name}</b>` : ''}
      ${cmdr ? `<span>Commander</span><b style="color:${cmdr.color};font-family:Rajdhani">${esc(cmdr.callsign)}</b>` : ''}</div>
      ${mods.length ? `<div class="mods">${mods.map((m) => `<span class="mod">🛡 ${esc(m.src)} +${m.n}${m.scope === 'all' ? ' all' : ''}</span>`).join('')}</div>` : ''}
      ${D.st ? `<p style="font:500 13px Rajdhani;color:#8fb8d0;margin:8px 0 0">${STRUCTURES[D.st].desc}</p>` : ''}
      <div class="actions">${acts.join('')}</div>`;
  }
  zoneSummary() {
    const g = this.game; return `<div class="kv" style="margin-top:6px">${Object.values(g.zones).map((z) => { const o = g.zoneOwner(z.id); return `<span style="color:${z.color}">${esc(z.name)}</span><b style="color:${o !== null ? g.s.players[o].color : '#4d6a82'}">+${z.bonus}</b>`; }).join('')}</div>`;
  }

  tip(el, x, y) {
    let t = $('.tip'); if (!el) { t?.remove(); return; }
    if (!t) { t = h('<div class="tip"></div>'); document.body.appendChild(t); }
    t.innerHTML = el; t.style.left = Math.min(innerWidth - 300, x + 14) + 'px'; t.style.top = Math.max(10, y - 110) + 'px';
  }
  onHudHover(e) {
    const pw = e.target.closest('[data-pow]');
    if (pw) { const a = this.catalog[pw.dataset.pow] || {}; const p = this.game.cur; const s = this.game.abilityState(pw.dataset.pow); const r = pw.getBoundingClientRect();
      this.tip(`<div class="tiprow">${badge(pw.dataset.pow, p.color, 40, { passive: a.type === 'passive' })}<b>${esc(a.name)}</b></div>${esc(a.desc || '')}<br><small>${a.type === 'passive' ? 'PASSIVE · always on' : `ACTIVE · recharge ${a.cooldown ?? 3} turns${s.usable ? ' · READY' : ' · ' + esc(s.why)}`}</small>`, r.left, r.top); }
  }

  onHudClick(e) {
    this.audio.init();
    const find = e.target.closest('[data-find]')?.dataset.find;
    if (find !== undefined) { const p = this.game.s.players[+find]; const d = p.commander.alive ? p.commander.d : this.game.owned(p.id)[0]; if (d) { this.war.flyTo(d, 70); this.war.ring(d, p.color, 16); this.focus = d; this.renderIntel(); } this.audio.play('select'); if (!e.target.closest('[data-a],[data-pow]')) return; }
    const rm = e.target.closest('[data-roll]')?.dataset.roll; if (rm) { this.settings.attackMode = rm; this.saveSettings(); this.audio.play('click'); this.toast(`Attacks now roll: ${{ once: 'once per click', auto: 'automatically until captured', safe: 'automatically, keeping 3 troops back' }[rm]}`); return this.refresh(); }
    const a = e.target.closest('[data-a]')?.dataset.a; const pw = e.target.closest('[data-pow]')?.dataset.pow;
    if (pw) return this.activatePower(pw);
    if (!a) return;
    this.audio.play('click');
    if (a === 'end') return this.endPhase();
    if (a === 'endturn') return this.endTurnNow();
    if (a === 'shop') return this.openShop(this.sel);
    if (a === 'cancel') return this.cancel();
    if (a === 'roll' || a === 'blitz') return this.doAttack(this.sel, this.war.hover, a === 'blitz');
    if (a === 'silo') return this.armMissile(this.sel);
    if (a === 'missile') return this.armMissile();
    if (a === 'hall') return this.placeHall();
    if (a === 'cmdmove') return this.armCmdMove();
  }
  armCmdMove() {
    const g = this.game; const p = g.cur; const st = g.s;
    if (st.phase !== 'fortify') return this.toast('Your commander can move during the FORTIFY phase');
    if (!p.commander.alive) return this.toast('Your commander is down: rehire one in the Command Shop');
    if (st.turn.commanderMoved) return this.toast('Your commander already moved this turn');
    if (this.mode?.kind === 'cmdmove') return this.cancel();
    const t = g.fortifyTargets(p.commander.d); if (!t.length) return this.toast('No connected district to move to');
    this.select(null); this.mode = { kind: 'cmdmove' }; this.war.setTargets(t, '#ffd27a'); this.war.setSelected(p.commander.d); this.war.flyTo(p.commander.d, 110); this.audio.play('select'); this.refresh();
  }
  endTurnNow(confirmed) {
    if (!this.isHumanTurn()) return; const st = this.game.s;
    if (st.phase === 'deploy' && !confirmed) return this.modal(`<h3>End your turn?</h3><p>You haven't attacked yet.${st.reinforcements ? ` Your ${st.reinforcements} remaining troops will be auto-deployed.` : ''}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-f data-close>Keep playing</button><button class="btn endturn" data-f data-yes>⏹ End turn</button></div>`, (e, close) => { if (e.target.closest('[data-yes]')) { close(); this.endTurnNow(true); } });
    this.auto = null; this.theater.close(); this.cancel(); this.act({ a: 'endturn' });
  }

  readySilos() {
    const g = this.game; const st = g.s; if (!this.isHumanTurn() || st.phase !== 'attack' || st.pending) return [];
    return g.owned(st.cur).filter((k) => st.d[k].st === 'silo' && !st.turn.silos.includes(k));
  }
  // arm a missile: from the given silo, or the next ready one (pressing again cycles silos)
  armMissile(from) {
    const g = this.game; const silos = this.readySilos();
    if (!silos.length) return this.toast(g.s.phase === 'attack' ? 'No missile ready: build a Rocket Silo in the shop (deploy phase)' : 'Missiles launch during your ATTACK phase');
    if (!from) from = this.mode?.kind === 'silo' ? silos[(silos.indexOf(this.mode.from) + 1) % silos.length] : silos[0];
    const t = g.siloTargets(from);
    this.select(null); this.mode = { kind: 'silo', from }; this.war.setTargets(t, '#ff8a30'); this.war.setSelected(from); this.war.flyTo(from, 110); this.audio.play('power');
    if (!t.length) this.toast(`No enemy district with 2+ troops within ${g.s.rules.siloRange} hops of ${g.dmeta[from].name}`);
    this.refresh();
  }
  placeHall() {
    const g = this.game; const st = g.s; const p = g.cur; if (!this.isHumanTurn()) return;
    const spots = g.hallSpots(p.id);
    if (!spots.length) return this.toast(g.hallZones(p.id).length ? 'No free spot: every district there already has a structure' : 'Hold every territory of a district to earn a free Town Hall');
    this.select(null); this.mode = { kind: 'build', item: 'townhall' }; this.war.setTargets(spots, '#ffd27a'); this.war.flyTo(spots[0], 120); this.refresh();
  }

  // =============================================================== INPUT
  bindInput() {
    const cv = $('#gl'); let down = null;
    cv.addEventListener('pointerdown', (e) => { if (this.padMode) { this.padMode = false; this.refresh(); } down = { x: e.clientX, y: e.clientY, b: e.button, moved: false }; cv.setPointerCapture(e.pointerId); this.audio.init(); });
    cv.addEventListener('pointermove', (e) => {
      if (down) { const dx = e.clientX - down.x, dy = e.clientY - down.y; if (Math.hypot(dx, dy) > 5) down.moved = true;
        if (down.moved) { if (down.b === 2 || e.altKey) this.war.orbit(-dx * 0.004, dy * 0.003); else this.war.pan(-dx * 0.35, -dy * 0.35); down.x = e.clientX; down.y = e.clientY; } }
      this.onPointerMove(e);
    });
    cv.addEventListener('pointerup', (e) => { const d = down; down = null; if (!d || d.moved) return; if (d.b === 2) return this.cancel(); this.onDistrictClick(this.war.pick(e.clientX, e.clientY), e.shiftKey); });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.war.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    addEventListener('keydown', (e) => this.onKey(e));
    const keys = new Set(); addEventListener('keydown', (e) => keys.add(e.key.toLowerCase())); addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
    const pan = () => { if (this.screen === 'game' && $('#modal').classList.contains('hidden')) {
      const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0), z = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
      if (x || z) this.war.pan(x * 2, z * 2); if (keys.has('q')) this.war.orbit(0.02, 0); if (keys.has('e')) this.war.orbit(-0.02, 0); }
      requestAnimationFrame(pan); }; pan();
  }

  onPointerMove(e) {
    if (this.screen !== 'game' || !this.game) return;
    const id = this.war.pick(e.clientX, e.clientY);
    if (id === this.war.hover) return;
    this.war.setHover(id); if (id && this.isHumanTurn()) this.audio.play('hover');
    const g = this.game;
    if (this.isHumanTurn() && this.sel && id) {
      if (g.s.phase === 'attack' && !this.mode && g.attackTargets(this.sel).includes(id)) this.war.setArrow(this.sel, id, '#ff3a3a');
      else if (g.s.phase === 'fortify' && !this.mode && g.fortifyTargets(this.sel).includes(id)) this.war.setArrow(this.sel, id, '#3dffa0');
      else this.war.setArrow(null);
    } else if (this.mode?.kind === 'silo' && id && this.war.targets?.has(id)) this.war.setArrow(this.mode.from, id, '#ff8a30');
    else this.war.setArrow(null);
    if (this.mode?.kind === 'build' && this.mode.item !== 'commander') this.war.setGhost(id && this.war.targets?.has(id) ? id : null, this.mode.item, g.cur.color); else if (this.war.ghost) this.war.setGhost(null);
    this.refresh();
  }

  onKey(e) {
    const k = e.key.toLowerCase();
    if (this.padMode && !['shift', 'alt', 'meta', 'control'].includes(k)) { this.padMode = false; this.refresh(); }
    if (!$('#modal').classList.contains('hidden')) { if (k === 'escape') this.closeModal(); if (k === 'enter') $('#modal .btn.primary')?.click(); return; }
    if (this.screen !== 'game') { if (k === 'enter') $('.btn.focus, .btn.primary', $('#screens'))?.click(); if (k === 'escape' && this.screen === 'stats') $('[data-act="back"]')?.click(); return; }
    if (this.auto && (k === 'escape' || k === 'b')) return this.stopAuto();
    if (k === 'escape') { if (this.mode || this.sel) this.cancel(); else this.pauseMenu(); }
    if (!this.isHumanTurn()) return;
    if (k === 'enter') this.endPhase();
    if (k === ' ' && this.sel && this.war.hover) { e.preventDefault(); this.onDistrictClick(this.war.hover, false); }
    if (k === 'b' && this.sel && this.war.hover) this.doAttack(this.sel, this.war.hover, true);
    if (k === 'r' && this.game.s.phase === 'attack') this.cycleRollMode();
    if (k === 'm') this.armMissile();
    if (k === 'c') this.armCmdMove();
    if (k === 't') this.endTurnNow();
    if (k === 'h') this.placeHall();
    if (k === 'y' || k === 'g') this.openShop(this.sel);
    if (k === 'v') this.war.overviewCam();
    if (k === 'tab') { e.preventDefault(); this.cycle(e.shiftKey ? -1 : 1); }
    if (/^[1-3]$/.test(k)) { const id = this.game.cur.powerups[+k - 1]; if (id) this.activatePower(id); }
    if (k === '=' || k === '+') this.war.zoom(0.85); if (k === '-') this.war.zoom(1.18);
  }

  onPad(b) {
    this.audio.init();
    if (!this.padMode) { this.padMode = true; this.refresh(); }
    const modalOpen = !$('#modal').classList.contains('hidden');
    if (modalOpen || this.screen !== 'game') {
      if (b === B.UP || b === B.DOWN || b === B.LEFT || b === B.RIGHT) {
        const slider = $('#modal input[type=range]');
        if (slider && (b === B.LEFT || b === B.RIGHT)) { slider.value = +slider.value + (b === B.RIGHT ? 1 : -1); slider.dispatchEvent(new Event('input')); return; }
        return this.navFocus(b);
      }
      if (b === B.A) { const f = $('.focus'); (f || $('#modal .btn.primary, #screens .btn.primary'))?.click(); this.audio.play('click'); return; }
      if (b === B.B) { if (modalOpen) this.closeModal(); else if (this.screen === 'setup') this.showTitle(); else if (this.screen === 'stats') $('[data-act="back"]')?.click(); return; }
      if (b === B.START && this.screen === 'setup') return this.startGame();
      if (b === B.START && this.screen === 'title') return this.showSetup();
      return;
    }
    const cur = this.pads.cursor; const id = this.pads.visible ? this.war.pick(cur.x, cur.y) : this.war.hover;
    if (b === B.BACK) return this.pauseMenu();
    if (b === B.LS) return this.war.overviewCam();
    if (b === B.RS && (this.sel || id)) return this.war.flyTo(this.sel || id, 70);
    if (b === B.B && this.auto) return this.stopAuto();
    if (!this.isHumanTurn()) return;
    if (b === B.A) return this.onDistrictClick(id, false);
    if (b === B.X) { if (this.game.s.phase === 'deploy') return this.onDistrictClick(id, true); if (this.game.s.phase === 'attack') return this.cycleRollMode(); }
    if (b === B.B) return this.cancel();
    if (b === B.Y) return this.commandMenu();
    if (b === B.START) return this.endPhase();
    if (b === B.LB || b === B.RB) return this.cycle(b === B.RB ? 1 : -1);
    if (b >= B.UP && b <= B.RIGHT) return this.snap(b);
  }
  // move reticle to the neighbouring district in a direction (D-pad)
  snap(b) {
    const g = this.game; const from = this.war.hover || this.sel || g.owned(g.s.cur)[0]; const fc = this.war.screenOf(from);
    const dir = { [B.UP]: [0, -1], [B.DOWN]: [0, 1], [B.LEFT]: [-1, 0], [B.RIGHT]: [1, 0] }[b];
    let best = null, bs = Infinity;
    for (const id of Object.keys(g.s.d)) { if (id === from) continue; const p = this.war.screenOf(id); const dx = p.x - fc.x, dy = p.y - fc.y; const along = dx * dir[0] + dy * dir[1]; if (along <= 10) continue; const s = along + Math.abs(dx * dir[1] - dy * dir[0]) * 2.2; if (s < bs) { bs = s; best = id; } }
    if (best) this.pointAt(best);
  }
  pointAt(id) { const p = this.war.screenOf(id, 1.2); this.pads.cursor.x = p.x; this.pads.cursor.y = p.y; this.pads.setVisible(true); $('#reticle').style.transform = `translate(${p.x}px, ${p.y}px)`; this.onPointerMove({ clientX: p.x, clientY: p.y }); }
  cycle(dir) {
    const g = this.game; const st = g.s; let list;
    if (this.mode && this.war.targets?.size) list = [...this.war.targets];
    else if (this.sel && st.phase === 'attack') list = g.attackTargets(this.sel);
    else if (this.sel && st.phase === 'fortify') list = g.fortifyTargets(this.sel);
    else list = g.owned(st.cur).filter((k) => st.phase !== 'attack' || st.d[k].troops > 1);
    if (!list.length) return;
    this.cycleIdx = ((this.cycleIdx ?? -1) + dir + list.length) % list.length;
    const id = list[this.cycleIdx]; this.pointAt(id); if (!this.war.screenOf(id).x) this.war.flyTo(id);
  }
  navFocus(b) {
    const root = !$('#modal').classList.contains('hidden') ? $('#modal') : $('#screens');
    const els = $$('[data-f]', root).filter((x) => x.offsetParent !== null); if (!els.length) return;
    const cur = $('.focus', root) || els[0]; const r0 = cur.getBoundingClientRect(); const c0 = [r0.x + r0.width / 2, r0.y + r0.height / 2];
    const dir = { [B.UP]: [0, -1], [B.DOWN]: [0, 1], [B.LEFT]: [-1, 0], [B.RIGHT]: [1, 0] }[b];
    let best = null, bs = Infinity;
    for (const el of els) { if (el === cur) continue; const r = el.getBoundingClientRect(); const dx = r.x + r.width / 2 - c0[0], dy = r.y + r.height / 2 - c0[1]; const along = dx * dir[0] + dy * dir[1]; if (along <= 2) continue; const s = along + Math.abs(dx * dir[1] - dy * dir[0]) * 3; if (s < bs) { bs = s; best = el; } }
    if (best) { $$('.focus').forEach((x) => x.classList.remove('focus')); best.classList.add('focus'); best.scrollIntoView?.({ block: 'nearest' }); this.audio.play('hover'); }
  }
  focusFirst(keep) {
    if (!this.pads?.active) return;
    requestAnimationFrame(() => { const root = !$('#modal').classList.contains('hidden') ? $('#modal') : $('#screens'); if (keep && $('.focus', root)) return; $$('.focus').forEach((x) => x.classList.remove('focus')); ($('.btn.primary[data-f]', root) || $('[data-f]', root))?.classList.add('focus'); });
  }

  // =============================================================== ACTIONS (human)
  cancel() { this.mode = null; this.select(null); this.war.setArrow(null); this.war.setGhost(null); this.refresh(); }
  select(id) {
    this.sel = id; this.war.setSelected(id); const g = this.game;
    if (!id) { this.war.setTargets([]); return; }
    if (g.s.phase === 'attack') this.war.setTargets(g.attackTargets(id), '#ff3040');
    else if (g.s.phase === 'fortify') this.war.setTargets(g.fortifyTargets(id), '#3dffa0');
    else this.war.setTargets([]);
  }

  async onDistrictClick(id, shift) {
    if (id && this.game) { this.focus = id; this.war.setZoneFocus(id); this.renderIntel(); }
    if (!id) this.war.setZoneFocus(null);
    if (!this.isHumanTurn()) return;
    const g = this.game; const st = g.s;
    if (!id) { this.focus = null; return this.cancel(); }
    const mine = st.d[id].owner === st.cur;
    if (st.phase === 'claim') { if (st.d[id].owner >= 0) { this.audio.play('deny'); return this.toast('Already claimed — pick a grey district'); } return this.act({ a: 'claim', d: id }); }
    if (this.mode) return this.modeClick(id);
    if (st.phase === 'deploy') {
      if (!mine) { this.audio.play('deny'); return this.toast('Deploy only to your own districts'); }
      if (!st.reinforcements) return this.toast('No troops left — open the shop (Y) for reinforcements');
      return this.act({ a: 'deploy', d: id, n: shift ? 5 : 1 });
    }
    if (st.phase === 'attack') {
      if (this.sel && g.attackTargets(this.sel).includes(id)) return this.doAttack(this.sel, id, shift);
      if (mine) { this.audio.play('select'); this.select(id); this.refresh(); return; }
      this.audio.play('select'); this.refresh(); return;
    }
    if (st.phase === 'fortify') {
      if (this.sel && g.fortifyTargets(this.sel).includes(id)) return this.fortifyDialog(this.sel, id);
      if (mine) { this.audio.play('select'); this.select(id); this.refresh(); }
    }
  }

  async modeClick(id) {
    const g = this.game; const m = this.mode;
    if (m.kind === 'build') {
      const r = g.canBuy(m.item, id); if (r) { this.audio.play('deny'); return this.toast(r); }
      this.mode = null; this.war.setTargets([]); this.war.setGhost(null); return this.act({ a: 'buy', item: m.item, d: id });
    }
    if (m.kind === 'silo') { if (!this.war.targets.has(id)) return this.toast('Out of range'); this.mode = null; this.war.setTargets([]); this.war.setArrow(null); return this.act({ a: 'silo', from: m.from, to: id }); }
    if (m.kind === 'cmdmove') { if (!this.war.targets.has(id)) return this.toast('Not connected'); this.mode = null; this.war.setTargets([]); return this.act({ a: 'cmdmove', to: id }); }
    if (m.kind === 'ability') {
      if (m.id === 'airlift') {
        if (!m.first) { if (!this.war.targets.has(id)) return this.toast('Pick a district with 2+ troops'); m.first = id; this.war.setSelected(id); this.war.setTargets(g.owned(g.s.cur).filter((k) => k !== id), '#3dffa0'); return this.refresh(); }
        if (!this.war.targets.has(id)) return; const from = m.first; this.mode = null; this.war.setTargets([]);
        const n = await this.countDialog('Airlift', `Fly troops from ${g.dmeta[from].name} to ${g.dmeta[id].name}`, 1, g.s.d[from].troops - 1, g.s.d[from].troops - 1);
        if (n) return this.act({ a: 'ability', id: 'airlift', t: from, t2: id, n }); return this.cancel();
      }
      if (!this.war.targets.has(id)) return this.toast('Choose a highlighted district');
      this.mode = null; this.war.setTargets([]); return this.act({ a: 'ability', id: m.id, t: id });
    }
  }

  activatePower(id) {
    if (!this.isHumanTurn()) return;
    const g = this.game; const a = this.catalog[id] || {}; const s = g.abilityState(id);
    if (a.type === 'passive') return this.toast(`${a.name} is always active`);
    if (!s.usable) { this.audio.play('deny'); return this.toast(s.why); }
    const t = g.abilityTargets(id);
    if (t === null) return this.act({ a: 'ability', id });
    if (!t.length) { this.audio.play('deny'); return this.toast('No valid targets right now'); }
    this.select(null); this.mode = { kind: 'ability', id }; this.war.setTargets(t, '#ffd23a'); this.audio.play('power'); this.refresh();
  }

  // attacks roll one round at a time; in Auto modes the next round fires by itself until captured, out of troops or stopped
  doAttack(from, to, forceAuto) {
    if (!from || !to || !this.game.attackTargets(from).includes(to)) return;
    const mode = forceAuto && this.settings.attackMode === 'once' ? 'auto' : this.settings.attackMode;
    this.auto = mode === 'once' ? null : { from, to, keep: mode === 'safe' ? 3 : 1, n: 1 };
    this.act({ a: 'attack', from, to, ...(this.auto ? { auto: true } : {}) });
  }
  autoContinues() {
    const a = this.auto; const g = this.game; if (!a || !g) return false; const st = g.s;
    return st.phase === 'attack' && !st.pending && st.d[a.from].owner === st.cur && st.d[a.to].owner !== st.cur && st.d[a.from].troops > a.keep && st.d[a.from].troops >= 2 && g.attackTargets(a.from).includes(a.to);
  }
  stopAuto() { if (!this.auto) return; this.auto = null; this.toast('Auto-roll stopped'); this.theater.setAuto(false); if (!this.busy) { this.theater.close(); this.refresh(); } }
  cycleRollMode() { const o = ['once', 'auto', 'safe']; this.settings.attackMode = o[(o.indexOf(this.settings.attackMode) + 1) % 3]; this.saveSettings(); this.toast(`Roll mode: ${{ once: 'once', auto: 'auto', safe: 'auto · keep 3' }[this.settings.attackMode]}`); this.refresh(); }
  endPhase() { if (!this.isHumanTurn()) return; this.auto = null; this.theater.close(); this.cancel(); this.act({ a: 'endphase' }); }

  async act(action) {
    if (this.busy) return;
    if (this.online) { if (!this.isHumanTurn()) return; this.busy = true; if (!this.net.send({ t: 'act', action })) { this.busy = false; this.toast('Not connected — retrying…'); } return; }
    const r = this.game.perform(action);
    if (!r.ok) { this.audio.play('deny'); return this.toast(r.error); }
    this.busy = true;
    try { await this.play(r.events); } catch (err) { console.error('playback', err); try { this.theater.close(); } catch {} }
    this.busy = false;
    if (this.sel && this.game.s.d[this.sel]?.owner !== this.game.s.cur) this.select(null);
    else if (this.sel) this.select(this.sel);
    this.refresh(); this.next();
  }

  // decides what happens after every action: pending orders, AI turns, victory
  async next() {
    const g = this.game; if (!g) return;
    if (g.s.winner !== null) { this.theater.close(); return this.showVictory(); }
    if (this.auto) {
      if (this.busy) return; // an action is still playing; it calls next() itself when done
      if (this.isHumanTurn() && this.autoContinues()) { this.auto.n++; return this.act({ a: 'attack', from: this.auto.from, to: this.auto.to, auto: true }); }
      this.auto = null;
    }
    if (this.theater.isOpen && !this.busy) this.theater.close();
    const p = g.cur;
    if (this.online) { if (this.isHumanTurn()) { if (g.s.pending?.type === 'decree') return this.decreeDialog(); if (g.s.pending?.type === 'movein') return this.moveInDialog(); } return this.refresh(); }
    if (p.ai) return this.runAI();
    if (g.s.pending?.type === 'decree') return this.decreeDialog();
    if (g.s.pending?.type === 'movein') return this.moveInDialog();
    this.refresh();
  }
  async runAI() {
    if (this.aiRunning) return; this.aiRunning = true; this.busy = true; this.cancel(); this.refresh();
    const g = this.game;
    while (this.game === g && g.s.winner === null && g.cur.ai) {
      while (this.paused) await sleep(200);
      const a = nextAction(g);
      let r = g.perform(a); if (!r.ok) r = g.perform({ a: 'endphase' });
      try { await this.play(r.events || []); } catch (err) { console.error('playback', err); try { this.theater.close(); } catch {} }
      this.refresh();
      await sleep((a.a === 'deploy' ? 120 : a.a === 'claim' ? 60 : 260) / this.settings.speed);
    }
    this.aiRunning = false; this.busy = false;
    if (this.game === g) this.next();
  }

  // =============================================================== EVENT PLAYBACK
  async play(events) { const g = this.game; for (const e of events) { if (this.game !== g) return; await this.playEvent(e); } if (events.length && this.game === g) { this.war.sync(this.game); this.refresh(); } }
  async playEvent(e) {
    const g = this.game; const st = g.s; const W = this.war; const sp = this.settings.speed * (this.fastForward ? 3 : 1); const ai = this.online ? g.cur.id !== this.online.seat : !!g.cur.ai;
    const w = (ms) => sleep(ms / sp); const P = (i) => st.players[i];
    W.speed = Math.min(2.5, sp);
    switch (e.type) {
      case 'turn': {
        W.sync(g); this.refresh(); const p = P(e.p);
        this.banner(`ROUND ${e.round}`, `${p.callsign} · ${e.reinforcements} reinforcements`, p.color); this.audio.play('turn');
        if (!p.ai && (!this.online || p.id === this.online.seat)) { const q = turnQuip(g, p, this.mapName()); this.audio.say(q.text); const hq = p.commander.alive ? p.commander.d : g.owned(p.id)[0]; if (hq) W.flyTo(hq, 150); }
        this.autosave(); await w(p.ai ? 1100 : 1500); break;
      }
      case 'phase': if (!ai) this.toast(`${PHASE_NAMES[e.phase] || e.phase} PHASE`); this.audio.play('click'); this.audio.intensity = e.phase === 'attack' ? 1 : 0; break;
      case 'deploy': W.sync(g); W.pulseChip(e.d); W.floatText(e.d, `+${e.n}`, '#3dffa0'); this.audio.play('deploy'); if (ai) { W.flyTo(e.d, 95); await w(160); } break;
      case 'buy': this.toast(e.msg); this.audio.play('coin'); break;
      case 'build': W.sync(g); W.ring(e.d, '#ffd27a'); this.toast(e.msg); this.audio.play('power');
        if (e.kind === 'silo' && this.isMine(e.p)) setTimeout(() => this.toast('Silo ready next ATTACK phase: press 🚀 Launch Missile (M) to fire it'), 900); if (ai) { W.flyTo(e.d, 80); await w(600); } break;
      case 'commander': W.sync(g); W.ring(e.d, P(e.p).color); this.toast(e.msg); this.audio.play('power'); break;
      case 'battle': await this.playBattle(e); if (!e.captured && this.isMine(e.att) && st.d[e.from].troops <= 1 && this.quipOK(0.5)) this.audio.say(quip('battleLost', {})); break;
      case 'event': await this.playWorldEvent(e); break;
      case 'capture': {
        W.sync(g); const c = P(e.by).color; W.ring(e.d, c, 18); if (e.stars) W.floatText(e.d, `+★${e.stars}`, '#ffb43a');
        if (e.lost) setTimeout(() => W.floatText(e.d, `${P(e.from).callsign} −★${e.lost}`, '#ff7a7a'), 450);
        W.explosion(W.dist[e.d].center.clone().setY(1.6), 0.8, c); this.audio.play('capture');
        if (e.from >= 0 && this.isMine(e.from) && !this.isMine(e.by) && this.quipOK(0.55)) this.audio.say(quip('lostDistrict', { district: g.dmeta[e.d].name }));
        else if (Math.random() < 0.3 && !ai && this.quipOK()) this.audio.say(Math.random() < 0.5 ? `${g.dmeta[e.d].name} secured.` : quip('captured', {}));
        await w(500); break;
      }
      case 'zone': {
        const z = g.zones[e.z]; const mine = this.isMine(e.p);
        W.sync(g); for (const k of z.members) W.ring(k, z.color, 10);
        this.banner('DISTRICT SECURED', `${z.name} · +${z.bonus} troops a turn`, P(e.p).color); this.audio.play('capture');
        if (mine && e.hall) this.toast(`You hold all of ${z.name}: place your free Town Hall there (${this.padMode ? 'Y menu' : 'H, or the 🏛️ button'})`);
        else this.toast(e.msg);
        await w(1300); break;
      }
      case 'seize': this.banner('TOWN HALL SEIZED', g.dmeta[e.d].name, P(e.by).color); this.audio.play('alarm'); await w(1200); break;
      case 'commander_killed': {
        W.explosion(W.dist[e.d].center.clone().setY(3), 2.2, '#ffe0a0'); this.banner('COMMANDER DOWN', `${P(e.p).callsign} falls in ${g.dmeta[e.d].name}`, P(e.p).color);
        this.audio.play('alarm'); this.audio.say(this.isMine(e.p) && Math.random() < 0.6 ? quip('cmdDown', {}) : `${P(e.p).callsign}'s commander is down.`); this.pads.rumble(0, 400, 1); await w(1700); break;
      }
      case 'eliminated': this.banner('ELIMINATED', `${P(e.p).callsign} is out of the war`, P(e.p).color); this.audio.play('boom'); this.audio.say(!P(e.p).ai && Math.random() < 0.7 ? quip('lose', { name: P(e.p).callsign }) : `${P(e.p).callsign} has been eliminated.`); await w(2000); break;
      case 'movein': W.sync(g); W.pulseChip(e.to); break;
      case 'silo': {
        W.flyBetween(e.from, e.to); this.audio.play('launch'); await w(300);
        if (e.exploded && !e.kills) { await this.theater.strike({ title: 'ROCKET SILO', icon: 'silo', P: P(e.p), L: this.side(e.p, e.from, st.d[e.from].troops + 1, { structure: 'silo' }), R: this.side(st.d[e.to].owner, e.to, st.d[e.to].troops), dice: e.shots.map((s) => s.roll), rule: '1 = silo explodes', results: e.shots.map((s) => ({ good: s.roll > 1, label: s.roll === 1 ? '💥' : '' })), summary: 'SILO DESTROYED ON THE PAD', bad: true }); W.explosion(W.dist[e.from].center.clone().setY(2), 2, '#ff5030'); this.audio.play('boom'); this.toast(e.msg); await w(900); break; }
        if (sp < 4 || this.isMine(e.p) || this.isMine(st.d[e.to].owner)) await this.theater.strike({ title: 'ROCKET SILO', icon: 'silo', P: P(e.p), L: this.side(e.p, e.from, st.d[e.from].troops + (e.exploded ? 1 : 0), { structure: 'silo' }), R: this.side(st.d[e.to].owner, e.to, st.d[e.to].troops + e.kills), dice: e.shots.map((s) => s.roll), rule: '1 = silo explodes · 2-3 = 1 kill · 4-5 = 2 · 6 = 3', results: e.shots.map((s) => ({ good: s.roll > 1, label: s.roll === 1 ? '💥' : `−${s.kills}` })), summary: e.exploded ? 'SILO DESTROYED ON THE PAD' : `${e.kills} DESTROYED`, bad: e.exploded, kills: e.kills });
        await W.missile(e.from, e.to); this.audio.play('boom', 1.2); W.sync(g); W.floatText(e.to, `-${e.kills}`, '#ff5a5a'); this.toast(e.msg); this.pads.rumble(0, 250, 0.8);
        if (e.exploded) { W.explosion(W.dist[e.from].center.clone().setY(2), 2, '#ff5030'); this.toast('…and the silo blew up on the pad!'); if (this.isMine(e.p)) this.audio.say(quip('siloBoom', {})); }
        await w(700); break;
      }
      case 'ability': await this.playAbility(e); break;
      case 'stars': if (e.reason !== 'income') { this.toast(e.msg || `+${e.n}★`); this.audio.play('coin'); } break;
      case 'mayor': this.toast(e.msg); if (e.p !== null) { this.banner('NEW MAYOR', P(e.p).callsign, P(e.p).color); this.audio.say(e.msg); await w(1500); } break;
      case 'decree': this.banner(e.kind === 'bounty' ? 'BOUNTY ISSUED' : 'TAX LEVIED', e.msg.replace(/^Mayor /, ''), e.kind === 'bounty' ? '#ff3a4a' : '#ffd27a'); this.audio.play(e.kind === 'bounty' ? 'alarm' : 'coin'); this.audio.say(e.msg); W.sync(g); await w(1800); break;
      case 'fortify': { const c = P(e.p).color; for (let i = 0; i < Math.min(5, e.n); i++) W.tracer(e.from, e.to, c, i * 70, 2); this.audio.play('deploy'); await w(500); W.sync(g); W.floatText(e.to, `+${e.n}${e.bonus ? ` (+${e.bonus} supply)` : ''}`, '#3dffa0'); break; }
      case 'commander_move': W.sync(g); this.audio.play('select'); await w(400); break;
      case 'draft_start': W.sync(g); W.overviewCam(); this.banner('DISTRICT DRAFT', 'Take turns claiming districts · first pick is your HQ', '#3fc4ff'); this.audio.play('turn'); this.audio.say('District draft. Commanders, claim your ground.'); await w(1800); break;
      case 'claim': {
        W.sync(g); const c = P(e.p).color; W.ring(e.d, c, e.hq ? 16 : 8); W.pulseChip(e.d); this.audio.play(e.hq ? 'capture' : 'deploy');
        if (e.hq) { this.toast(e.msg); W.explosion(W.dist[e.d].center.clone().setY(2), 0.7, c); }
        await w(this.isMine(e.p) ? 250 : 170); break;
      }
      case 'troops_dealt': await this.playDeal(e); break;
      case 'commander_retreat': {
        const p = P(e.p); W.sync(g); W.tracer(e.from, e.to, p.color, 0, 6); W.ring(e.to, p.color, 12);
        this.banner('COMMANDER RETREATS', `${p.callsign} falls back to ${g.dmeta[e.to].name}`, p.color); this.audio.play('alarm');
        if (this.isMine(e.p)) this.audio.say(`Commander, fall back to ${g.dmeta[e.to].name}.`); await w(1500); break;
      }
      case 'win': W.sync(g); this.banner('VICTORY', P(e.p).callsign, P(e.p).color); await w(2400); break;
    }
  }

  quipOK(p = 1) { const now = performance.now(); if (now - (this._lastQuip || 0) < 9000 || Math.random() > p) return false; this._lastQuip = now; return true; }
  mapName() { return this.game?.map?.name?.replace(/\s*(theater|theatre)$/i, '') || 'the city'; }
  async playWorldEvent(e) {
    const g = this.game; const st = g.s; const W = this.war; const sp = this.settings.speed * (this.fastForward ? 3 : 1); const w = (ms) => sleep(ms / sp);
    const LOOK = { storm: ['🌀', '#7fb8ff'], flood: ['🌊', '#3fa8ff'], fog: ['🌫️', '#b8c8d8'], quake: ['💥', '#ff9a4a'], frost: ['❄️', '#bfe8ff'], blackout: ['⚡', '#ffe14a'], festival: ['🎉', '#ff7ad1'], windfall: ['💰', '#ffd27a'], highstorm: ['⛈️', '#9a7fff'] };
    const [ic, col] = LOOK[e.kind] || ['⚠️', '#ffd27a'];
    W.sync(g); W.setBridgesClosed?.(g.bridgesClosed());
    this.banner(`${ic} ${e.name.toUpperCase()}`, e.text, col); this.audio.play(['festival', 'windfall'].includes(e.kind) ? 'coin' : 'alarm');
    this.audio.say(Math.random() < 0.5 ? `${e.name}. ${e.text}` : quip('event', { event: `${e.name}. ${e.text}`, map: this.mapName() }));
    if (e.z && g.zones[e.z]) for (const k of g.zones[e.z].members) W.ring(k, col, 10);
    const hits = e.hits.slice(0, 14);
    if (hits.length && (e.kind === 'quake' || e.kind === 'storm' || e.kind === 'highstorm' || e.kind === 'flood')) { W.overviewCam(); W.shake(e.kind === 'quake' ? 1.2 : 0.5); this.pads.rumble(0, 500, e.kind === 'quake' ? 1 : 0.5); }
    else if (hits[0]) W.flyTo(hits[0].d, 110);
    await w(500);
    for (const h of hits) {
      if (!W.dist[h.d]) continue;
      if (h.n) W.floatText(h.d, h.n > 0 ? `+${h.n}` : `${h.n}`, h.n > 0 ? '#3dffa0' : '#ff6a6a');
      W.ring(h.d, col, 9); if (h.wrecked) { W.explosion(W.dist[h.d].center.clone().setY(1.5), 0.9, '#ffb060'); W.floatText(h.d, `${STRUCTURES[h.wrecked]?.name || h.wrecked} destroyed`, '#ffb060'); }
      await w(110);
    }
    if (e.closed) this.toast('🌉 Bridges are closed this round: no attacking or fortifying across them');
    if (e.kind === 'blackout') this.toast('⚡ Blackout: no commander powers or missile launches this round');
    if (e.kind === 'frost') this.toast(`❄️ Everyone gets ${e.cut} fewer reinforcements this round`);
    if (e.kind === 'windfall' && this.isMine(e.p)) this.toast(`💰 That's you, ${st.players[e.p].callsign}: +${e.hits[0]?.n || 0} troops${e.stars ? ` and +${e.stars}★` : ''}`);
    await w(1900); this.refresh();
  }

  side(pid, did, troops, extra = {}) {
    const g = this.game; const p = g.s.players[pid]; const D = g.s.d[did];
    return { name: p?.callsign || '—', where: g.dmeta[did]?.name, color: p?.color || '#7f9ab3', troops: Math.max(0, troops), structure: extra.structure !== undefined ? extra.structure : D?.st, cmdTex: this.war.portraitTex[pid], cmdHere: extra.cmdHere ?? (p?.commander.alive && p.commander.d === did) };
  }
  async playBattle(e) {
    const g = this.game; const st = g.s; const W = this.war; const sp = this.settings.speed * (this.fastForward ? 3 : 1); const w = (ms) => sleep(ms / sp);
    const A = st.players[e.att], D = st.players[e.def];
    const showDice = sp < 4 || this.isMine(A.id) || this.isMine(D.id);
    if (!this.isMine(A.id)) W.flyBetween(e.from, e.to);
    W.setArrow(e.from, e.to, A.color); this.audio.intensity = 1;
    const fire = async (r, quick) => {
      const shots = [];
      for (let i = 0; i < r.dL; i++) shots.push(W.tracer(e.from, e.to, A.color, i * 90).then((p) => { W.explosion(p, 0.6); this.audio.play('shot'); }));
      for (let i = 0; i < r.aL; i++) shots.push(W.tracer(e.to, e.from, D.color, 60 + i * 90).then((p) => { W.explosion(p, 0.5, '#9fd8ff'); this.audio.play('shot'); }));
      if (!quick) await Promise.all(shots); this.pads.rumble(0, 90, 0.4);
    };
    let tot;
    const sumA = e.rounds.reduce((x, r) => x + r.aL, 0), sumD = e.rounds.reduce((x, r) => x + r.dL, 0);
    if (showDice) {
      const L = this.side(A.id, e.from, st.d[e.from].troops + sumA, { cmdHere: e.rounds[0].attMods.some((m) => m.src === 'Commander') });
      const R = this.side(D.id, e.to, (e.captured ? 0 : st.d[e.to].troops) + sumD, { cmdHere: e.rounds[0].defMods.some((m) => m.src === 'Commander') });
      const auto = !!this.auto && this.auto.from === e.from && this.auto.to === e.to;
      const keepOpen = auto && !e.captured && this.autoContinues();
      this.theater.dieMax = st.rules.dieMax ?? 6;
      const p = this.theater.battle(e, { A, D, L, R, auto, keepOpen, roundNo: this.auto?.n || 1, fast: !!e.fast });
      for (const r of e.rounds.slice(-3)) fire(r, true);
      await p; tot = { totA: sumA, totD: sumD };
    }
    else { for (const r of e.rounds.slice(-3)) await fire(r, false); tot = e.rounds.reduce((a, r) => ({ totA: a.totA + r.aL, totD: a.totD + r.dL }), { totA: 0, totD: 0 }); }
    W.floatText(e.from, `−${tot.totA}`, '#ff7a7a'); W.floatText(e.to, `−${tot.totD}`, '#ff7a7a');
    W.sync(g); await w(e.captured ? 150 : 300);
    W.setArrow(null);
    if (this.isMine(A.id) && !e.captured && st.d[e.from].troops < 2) this.select(null);
  }

  // animated district deal (auto setup) and starting-troop drop (both setups)
  async playDeal(e) {
    const g = this.game; const st = g.s; const W = this.war; const sp = Math.min(3, this.settings.speed); const P = st.players;
    W.overviewCam(); W.markers.visible = false;
    if (st.dealOrder && st.round === 1 && st.turnCount <= 1) {
      this.banner('DEALING DISTRICTS', `${P.length} commanders · ${st.dealOrder.length} districts`, '#3fc4ff'); this.audio.say('Assigning districts.');
      const owners = {}; W.applyColors(owners, false); for (const id of st.dealOrder) W.setChip(id, '·', '#5f7896');
      await sleep(700 / sp);
      for (const id of st.dealOrder) { const c = P[st.d[id].owner].color; owners[id] = c; W.applyColors(owners, false); W.setChip(id, 1, c); W.ring(id, c, 5); this.audio.play('hover'); await sleep(65 / sp); }
    }
    const ids = Object.keys(st.d); const fin = Object.fromEntries(ids.map((id) => [id, st.d[id].troops]));
    this.toast('Starting troops deploying…');
    for (let s = 1; s <= 12; s++) { for (const id of ids) W.setChip(id, Math.max(1, Math.round(1 + (fin[id] - 1) * s / 12)), P[st.d[id].owner]?.color); if (s % 3 === 0) this.audio.play('deploy'); await sleep(85 / sp); }
    W.markers.visible = true; W.sync(g);
    for (const p of P) if (p.commander.d) W.ring(p.commander.d, p.color, 14);
    this.audio.play('capture'); await sleep(900 / sp);
  }

  async playAbility(e) {
    const g = this.game; const W = this.war; const p = g.s.players[e.p]; const w = (ms) => sleep(ms / this.settings.speed);
    this.audio.play('power'); this.banner(e.name?.toUpperCase() || 'POWER', p.callsign, p.color);
    const q = this.avatars.find((a) => a.id === p.avatarId)?.quote; if (q && Math.random() < 0.6) this.audio.say(q);
    await w(400);
    const st = g.s; const cd = p.commander.d; const own = (d, t, x) => this.side(p.id, d, t, x);
    const enemy = (d, t, x) => this.side(st.d[d].owner, d, t, x);
    const scenes = {
      loaded_dice: () => [own(cd, st.d[cd].troops)], paradrop: () => [own(cd, st.d[cd].troops - (e.add || 0))],
      rally: () => [own(e.d, st.d[e.d].troops - (e.add || 0))], sandbags: () => [own(e.d, st.d[e.d].troops)],
      mortar: () => [own(e.from, st.d[e.from].troops), enemy(e.d, st.d[e.d].troops + e.kills)],
      sabotage: () => [own(cd, st.d[cd].troops), enemy(e.d, st.d[e.d].troops + (e.kills || 0), { structure: e.kind || null })],
      defection: () => [own(e.d, st.d[e.d].troops - 2), enemy(e.from, st.d[e.from].troops + 2)],
      airlift: () => [own(e.from, st.d[e.from].troops + e.n), own(e.d, st.d[e.d].troops - e.n - (e.add || 0))],
      wildcard: () => [own(cd, st.d[cd].troops - (e.add || 0))],
    };
    if (scenes[e.id] && (this.settings.speed < 4 || this.isMine(p.id))) {
      const [L, R] = scenes[e.id]();
      await this.theater.abilityScene(e.id, { ...e, side: 'L' }, { P: p, title: (e.name || e.id).toUpperCase(), L, R: R || null });
    }
    if (e.id === 'mortar') { W.flyBetween(e.from, e.d);
      await Promise.all([0, 1, 2].map((i) => sleep(i * 180).then(() => W.missile(e.from, e.d)))); this.audio.play('boom', 1.4); W.sync(g); W.floatText(e.d, `-${e.kills}`, '#ff5a5a'); }
    else if (e.id === 'sabotage') { W.explosion(W.dist[e.d].center.clone().setY(2), 2.4, '#ff8040'); this.audio.play('boom'); if (e.kills) { W.sync(g); W.floatText(e.d, `-${e.kills}`, '#ff5a5a'); } }
    else if (e.id === 'defection') { await Promise.all([W.tracer(e.from, e.d, '#3dffa0', 0), W.tracer(e.from, e.d, '#3dffa0', 150)]); W.floatText(e.d, '+2', '#3dffa0'); }
    else if (e.id === 'airlift') { for (let i = 0; i < 4; i++) W.tracer(e.from, e.d, p.color, i * 120, 14); await w(700); W.floatText(e.d, `+${e.n + (e.add || 0)}`, '#3dffa0'); }
    else if (e.d) { W.ring(e.d, p.color, 16); W.floatText(e.d, e.id === 'sandbags' ? 'DUG IN' : e.add ? `+${e.add}` : '✦', '#ffd23a'); }
    this.toast(e.msg); W.sync(g); await w(600);
  }

  // =============================================================== DIALOGS
  modal(html, onClick, opts = {}) {
    const m = $('#modal'); m.innerHTML = `<div class="panel ${opts.cls || ''}">${html}</div>`; m.classList.remove('hidden');
    const close = () => this.closeModal(); this._modalCancel = opts.onCancel;
    m.onclick = (e) => { if (e.target === m && !opts.sticky) return close(); if (e.target.closest('[data-close]')) return close(); onClick?.(e, close); };
    this.focusFirst();
  }
  closeModal() { this._modalKind = null; const m = $('#modal'); if (m.classList.contains('hidden')) return; m.classList.add('hidden'); m.innerHTML = ''; const c = this._modalCancel; this._modalCancel = null; c?.(); }

  countDialog(title, text, min, max, def) {
    return new Promise((res) => {
      let done = false; const fin = (v) => { if (done) return; done = true; res(v); };
      this.modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="count" id="mCount">${def}</div><input class="slider" type="range" min="${min}" max="${max}" value="${def}" id="mRange">
        <div class="row" style="justify-content:space-between;margin-top:12px"><div class="row"><button class="btn sm" data-f data-v="min">Min</button><button class="btn sm" data-f data-v="max">Max</button></div><div class="row"><button class="btn" data-f data-close>Cancel</button><button class="btn primary" data-f data-v="ok">Confirm</button></div></div>`,
      (e, close) => { const v = e.target.closest('[data-v]')?.dataset.v; const r = $('#mRange'); if (v === 'min') r.value = min; if (v === 'max') r.value = max; r.dispatchEvent(new Event('input')); if (v === 'ok') { const n = +r.value; fin(n); close(); } }, { onCancel: () => fin(0) });
      $('#mRange').addEventListener('input', (e) => { $('#mCount').textContent = e.target.value; });
    });
  }
  async fortifyDialog(from, to) {
    const g = this.game; const max = g.s.d[from].troops - 1; if (max < 1) return this.toast('Need at least 2 troops to move');
    const n = await this.countDialog('Fortify', `Move troops from ${g.dmeta[from].name} to ${g.dmeta[to].name}`, 1, max, max);
    if (n) { this.select(null); this.act({ a: 'fortify', from, to, n }); }
  }
  moveInDialog() {
    const g = this.game; const pm = g.s.pending;
    if (pm.min >= pm.max && !pm.canCommander) return this.act({ a: 'movein', n: pm.min, cmd: false });
    if (this._modalKind === 'movein') return;
    this.modal(`<h3>District Captured</h3><p>Advance troops from ${esc(g.dmeta[pm.from].name)} into ${esc(g.dmeta[pm.to].name)}</p>
      <div class="count" id="mCount">${pm.max}</div><input class="slider" type="range" min="${pm.min}" max="${pm.max}" value="${pm.max}" id="mRange">
      ${pm.canCommander ? '<label class="row" style="margin-top:10px;font:600 16px Rajdhani"><input type="checkbox" id="mCmd" checked> ⭐ Commander advances with the troops</label>' : ''}
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sm" data-f data-v="min">Min</button><button class="btn sm" data-f data-v="max">Max</button><button class="btn primary" data-f data-v="ok">Advance</button></div>`,
    (e, close) => { const v = e.target.closest('[data-v]')?.dataset.v; const r = $('#mRange'); if (v === 'min') r.value = pm.min; if (v === 'max') r.value = pm.max; r.dispatchEvent(new Event('input')); if (v === 'ok') { const cmd = $('#mCmd')?.checked; const n = +r.value; close(); this.act({ a: 'movein', n, cmd }); } }, { sticky: true });
    this._modalKind = 'movein';
    $('#mRange').addEventListener('input', (e) => { $('#mCount').textContent = e.target.value; });
  }
  decreeDialog() {
    if (this._modalKind === 'decree') return;
    const g = this.game; const me = g.cur; const rivals = g.alivePlayers().filter((p) => p.id !== me.id);
    const pick = (attr) => rivals.map((p) => `<button class="btn sm" data-f data-${attr}="${p.id}" style="--c:${p.color};border-color:${p.color}">${esc(p.callsign)} ★${p.stars}</button>`).join('');
    let tax = {};
    this.modal(`<h3>🏛️ Mayor's Decree</h3><p>As Mayor of Charleston you may issue one decree this turn.</p>
      <div class="lbl">Issue a bounty — rivals earn extra stars for every district they take from the Outlaw; the top bounty hunter gets +${g.s.rules.outlawBonus}★</div><div class="choices">${pick('bounty')}</div>
      <div class="lbl">Or levy a tax — take up to ${g.s.rules.mayorTax}★ from…</div><div class="choices" id="taxFrom">${pick('tfrom')}</div>
      <div class="lbl">…and hand it to</div><div class="choices" id="taxTo">${pick('tto')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-f data-v="skip">No decree</button><button class="btn primary" data-f data-v="tax">Levy Tax</button></div>`,
    (e, close) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.bounty) { close(); return this.act({ a: 'decree', kind: 'bounty', x: +b.dataset.bounty }); }
      if (b.dataset.tfrom) { tax.x = +b.dataset.tfrom; $$('#taxFrom .btn').forEach((x) => x.classList.toggle('primary', x === b)); }
      if (b.dataset.tto) { tax.y = +b.dataset.tto; $$('#taxTo .btn').forEach((x) => x.classList.toggle('primary', x === b)); }
      if (b.dataset.v === 'skip') { close(); return this.act({ a: 'decree', kind: 'skip' }); }
      if (b.dataset.v === 'tax') { if (tax.x === undefined || tax.y === undefined || tax.x === tax.y) return this.toast('Pick two different rivals'); close(); this.act({ a: 'decree', kind: 'tax', x: tax.x, y: tax.y }); }
    }, { sticky: true });
    this._modalKind = 'decree';
  }
  openShop(pre) {
    if (!this.isHumanTurn()) return;
    const g = this.game; const st = g.s; const p = g.cur; const C = Object.fromEntries(Object.keys(st.rules.costs).map((k) => [k, g.cost(k, p)]));
    if (st.phase !== 'deploy') { if (g.hallSpots(p.id).length) return this.placeHall(); return this.toast('The Command Shop is open during the deploy phase'); }
    const items = [['bunker', 'Bunker', STRUCTURES.bunker.desc], ['relay', 'Comms Relay', STRUCTURES.relay.desc], ['silo', 'Rocket Silo', STRUCTURES.silo.desc + ' Fire it in your attack phase with 🚀 Launch Missile (M).']];
    const halls = g.hallZones(p.id);
    if (halls.length) items.unshift(['townhall', 'Town Hall · FREE', `You hold all of ${halls.map((z) => g.zones[z].name).join(', ')}. ${STRUCTURES.townhall.desc}`]);
    if (!p.commander.alive) items.push(['commander', 'Rehire Commander', 'Bring your commander back to one of your districts.']);
    const valid = pre && st.d[pre]?.owner === p.id ? pre : null;
    const sweet = g.starsForMax(); let n = Math.max(1, Math.min(p.stars, sweet));
    const T = (k) => g.starTroops(k);
    const scale = () => Array.from({ length: sweet }, (_, i) => i + 1).map((k) => `<div class="sc ${k === n ? 'on' : ''} ${k > p.stars ? 'off' : ''}" data-f data-cn="${k}"><b>${k}★</b><span>${T(k)}</span></div>`).join('');
    const cashBox = () => `<div class="cashin ${p.stars ? '' : 'disabled'}"><div class="ci-top"><div class="ic">${badge('reinforce', p.color, 54)}</div><div><b>Cash in stars for troops</b><span>The more stars you cash in at once, the more troops each star is worth, up to ${T(sweet)} troops for ${sweet}★ (the most one cash-in gives).</span></div>
      <div class="ci-pick"><button class="btn sm" data-f data-cs="-1">−</button><div class="ci-n"><b>${p.stars ? n : 0}★</b><i>→ ${p.stars ? T(n) : 0} troops</i></div><button class="btn sm" data-f data-cs="1">+</button><button class="btn primary" data-f data-cash ${p.stars ? '' : 'disabled'}>Cash in</button></div></div>
      <div class="ci-scale">${scale()}</div></div>`;
    this.modal(`<h3>Command Shop</h3><p>Stars: <span class="stars">★${p.stars}</span>${valid ? ` · building in <b>${esc(g.dmeta[valid].name)}</b>` : ''}</p>
      <div id="cashBox">${cashBox()}</div>
      <div class="shop">${items.map(([k, nm, d]) => { const why = k === 'townhall' ? (g.hallSpots(p.id).length ? null : 'No free spot') : (p.stars < C[k] ? `Needs ${C[k]} stars` : null); const art = ['bunker', 'relay', 'silo', 'townhall'].includes(k) ? `<img class="holo-shot" src="${this.shopHolo[k + p.color] || (this.shopHolo[k + p.color] = this.projector.snapshot(k, p.color))}">` : `<div class="ic">${badge('commander', p.color, 54)}</div>`;
        return `<div class="item ${why ? 'disabled' : ''} ${k === 'townhall' ? 'free' : ''}" data-f data-item="${k}">${art}<b>${nm}</b><span>${esc(d)}</span><div class="cost">${k === 'townhall' ? 'FREE' : '★' + C[k]}${why ? ' · ' + esc(why) : ''}</div></div>`; }).join('')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn primary" data-f data-close>Close</button></div>`,
    (e, close) => {
      const cs = e.target.closest('[data-cs]')?.dataset.cs; const cn = e.target.closest('[data-cn]')?.dataset.cn;
      if (cs || cn) { n = cn ? Math.min(p.stars, sweet, +cn) || 1 : Math.max(1, Math.min(p.stars, sweet, n + +cs)); $('#cashBox').innerHTML = cashBox(); this.audio.play('click'); const f = $(`#cashBox [data-cs="${cs}"]`) || $(`#cashBox [data-cn="${n}"]`); if (f) { $$('.focus').forEach((x) => x.classList.remove('focus')); f.classList.add('focus'); } return; }
      if (e.target.closest('[data-cash]')) { if (!p.stars) return; close(); return this.act({ a: 'buy', item: 'reinforce', n }); }
      const it = e.target.closest('[data-item]')?.dataset.item; if (!it) return;
      if (it === 'townhall') { close(); return this.placeHall(); }
      close();
      if (valid && !g.canBuy(it, valid)) return this.act({ a: 'buy', item: it, d: valid });
      this.select(null); this.mode = { kind: 'build', item: it };
      this.war.setTargets(g.owned(p.id).filter((k) => !g.canBuy(it, k)), '#ffd27a'); this.refresh();
    });
  }
  commandMenu() { // controller catch-all (Y)
    const g = this.game; const p = g.cur; const st = g.s;
    const pw = p.powerups.filter((id) => this.catalog[id]?.type === 'active').map((id) => { const s = g.abilityState(id); return `<button class="btn ${s.usable ? '' : 'disabled'}" data-f data-pow2="${id}">${this.catalog[id].icon} ${esc(this.catalog[id].name)}${s.usable ? '' : ' · ' + esc(s.why)}</button>`; }).join('');
    const silos = st.phase === 'attack' ? g.owned(p.id).filter((k) => st.d[k].st === 'silo' && !st.turn.silos.includes(k)) : [];
    this.modal(`<h3>Command Menu</h3><div class="choices" style="flex-direction:column">
      ${st.phase === 'deploy' ? '<button class="btn" data-f data-m="shop">🏗️ Command Shop</button>' : ''}${pw}
      ${silos.map((k) => `<button class="btn missile" data-f data-silo="${k}">🚀 Launch missile · ${esc(g.dmeta[k].name)}</button>`).join('')}
      ${g.hallSpots(p.id).length && !st.pending ? '<button class="btn hallbtn" data-f data-m="hall">🏛️ Place free Town Hall</button>' : ''}
      ${st.phase === 'fortify' && p.commander.alive && !st.turn.commanderMoved ? '<button class="btn cmdbtn" data-f data-m="cmd">⭐ Move commander</button>' : ''}
      <button class="btn" data-f data-m="view">⌖ Overview camera</button><button class="btn endturn" data-f data-m="endturn">⏹ End turn now</button><button class="btn primary" data-f data-close>Back</button></div>`,
    (e, close) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.m === 'shop') { close(); return this.openShop(this.sel); }
      if (b.dataset.pow2) { close(); return this.activatePower(b.dataset.pow2); }
      if (b.dataset.silo) { close(); return this.armMissile(b.dataset.silo); }
      if (b.dataset.m === 'hall') { close(); return this.placeHall(); }
      if (b.dataset.m === 'cmd') { close(); return this.armCmdMove(); }
      if (b.dataset.m === 'endturn') { close(); return this.endTurnNow(); }
      if (b.dataset.m === 'view') { close(); this.war.overviewCam(); }
    });
  }
  pauseMenu() {
    if (this.screen !== 'game') return; this.paused = true;
    this.modal(`<h3>Paused</h3><div class="choices" style="flex-direction:column;min-width:300px">
      <button class="btn primary" data-f data-close>Resume</button><button class="btn" data-f data-m="opts">Options</button>
      <button class="btn" data-f data-m="help">How to play</button>${this.online ? '<button class="btn danger" data-f data-m="leave">Leave online game</button>' : '<button class="btn danger" data-f data-m="quit">Save & quit to title</button>'}</div>`,
    (e, close) => {
      const m = e.target.closest('[data-m]')?.dataset.m;
      if (m === 'opts') { close(); this.showOptions(); this.paused = true; this._modalCancel = () => { this.paused = false; }; }
      if (m === 'help') { close(); this.help(); }
      if (m === 'leave') { close(); this.paused = false; this.leaveOnline(); this.game = null; this.showTitle(); return; }
      if (m === 'quit') { this.autosave(); close(); this.paused = false; const g = this.game; this.game = null; this.aiRunning = false; this.busy = false; setTimeout(() => { this.game = g; this.showTitle(); }, 50); }
    }, { onCancel: () => { this.paused = false; } });
  }
  help() {
    this.paused = true;
    this.modal(`<h3>Field Manual</h3><div style="font:500 15px Rajdhani;color:#cfeaf8;max-width:680px;line-height:1.45">
      <p><b>Each turn:</b> DEPLOY reinforcements (and spend ★ stars in the Command Shop) → ATTACK neighbouring districts → FORTIFY with one troop move. The screen tint shows the phase (blue, red, green). <b>Next ▸</b> (Enter) goes to the next phase; <b>⏹ END TURN</b> (T) finishes the whole turn. Glowing arcs are bridges you can attack across.</p>
      <p><b>Reinforcements:</b> 1 troop per ${this.game?.s.rules.worthDivisor ?? 3} districts you hold (at least ${this.game?.s.rules.minReinforce ?? 3}), plus a zone's bonus <b>only when you hold all of it</b>, plus Town Halls and powers. A district's ★ number is the stars it pays when captured.</p>
      <p><b>Powers</b> recharge every turn. <b>Random events</b> (floods, fog, storms, festivals…) can open a round: watch the banner and the "This round" strip under the top bar.</p>
      <p><b>Dice:</b> the attacker rolls up to 3, the defender up to 2. Highest dice are compared; ties go to the defender. Your commander adds +1 to your best die where it stands (watch for the gold ★ chip and the hologram). Bunkers and Town Halls add +1 for defenders.</p>
      <p><b>Commanders:</b> if your commander's district falls, the commander retreats to an adjacent district you still hold. If none touches it, the commander is cut off and captured (rehire in the shop). In the fortify phase press <b>⭐ Move Commander</b> (C, or ${XB.Y}) to move it once through a connected chain of your own districts.</p>
      <p><b>Stars:</b> captured districts pay their ★ worth, up to ${this.game?.s.rules.captureStarsPerTurn ?? 2}★ a turn, and you lose ${this.game?.s.rules.starsLostPerDistrict ?? 1}★ whenever one of your districts falls. Cash stars in for troops in the shop: the more you cash in at once, the better the rate (${[2, 3, 4, 5].map((k) => `${k}★→${this.game ? this.game.starTroops(k) : '?'}`).join(', ')}), up to ${this.game?.s.rules.starTroopsMax ?? 10} troops per cash-in. Stars also buy bunkers, comms relays (+1★/turn) and rocket silos.</p>
      <p><b>Town Halls:</b> hold every territory of a district (a coloured zone, like East Cooper) and you earn one free Town Hall there: press H or the 🏛️ button. One per district.</p>
      <p><b>Missiles:</b> build a Rocket Silo in the shop. In your ATTACK phase press 🚀 <b>Launch Missile</b> (M, or ${XB.Y} on the controller), then click an orange enemy district up to 2 hops away. Roll 1 = the silo blows up, 2-3 = 1 kill, 4-5 = 2, 6 = 3. Once per silo per turn.</p>
      <p><b>Dice cap:</b> no die can go above 6, so 6 + 1 is still 6 and a defender's 6 can't be beaten.</p>
      <p><b>Mayor:</b> whoever holds the most Town Halls becomes Mayor and may tax a rival or put a bounty on one (Outlaw). <b>Win</b> by holding the target number of Town Halls for a full round, or by taking the whole map.</p>
      <p><b>Mouse:</b> click to select/act · Shift-click = auto-attack or +5 · M = missile · H = Town Hall · R = roll mode · drag/WASD to pan · right-drag/Q·E to rotate · wheel to zoom · Enter ends the phase · Esc cancels.</p>
      <p><b>Xbox controller:</b> left stick aims the reticle · ${XB.A} select / attack / +1 · ${XB.X} blitz / +5 · ${XB.B} cancel · ${XB.Y} command menu (shop, powers, missiles, Town Halls) · ${XB.LB}${XB.RB} cycle targets · ${XB.DPAD} hop between districts · ${XB.LT}${XB.RT} zoom · right stick pans · click the left stick for the overview · ${XB.MENU} ends the phase · ${XB.VIEW} pauses.</p></div>
      <button class="btn primary" data-f data-close>Got it</button>`, null, { onCancel: () => { this.paused = false; } });
  }

  // =============================================================== UTIL
  banner(t1, t2, color) { const b = $('#banner'); b.style.setProperty('--c', color || '#3fc4ff'); $('.b1', b).textContent = t1; $('.b2', b).textContent = t2 || ''; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
  toast(msg) { const t = h(`<div class="toast">${esc(msg)}</div>`); $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3300); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove(); }
  saveBlob() { return { state: this.game.s, mapId: this.map.id, mapName: this.map.name, map: this.map, catalog: this.catalog }; }
  autosave() { if (this.game && this.saveId && !this.online) api.writeSave(this.saveId, this.saveBlob()); }
}

const app = new App(); window.hcs = app;
app.init().catch((e) => { console.error(e); const l = $('#loading'); if (l) l.textContent = 'UPLINK FAILED: ' + e.message; });
