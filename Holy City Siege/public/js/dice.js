// Battle theater: 3D dice over a hologram battlefield. Modifier badges (commander, powers, structures)
// fly onto the dice and play their effect on the field, volleys follow each roll, and every casualty
// explodes on the stage. Auto-roll keeps the theater open between rounds.
import { Vector3 } from 'three';
import { badge, MOD_ICON } from './icons.js';

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const FACE_T = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 5: 'rotateX(90deg)', 2: 'rotateX(-90deg)' };
const SHOW = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 5: [-90, 0], 2: [90, 0] };
const MOD_FX = { Commander: 'commander', 'Loaded Dice': 'loaded_dice', Bunker: 'bunker', 'Town Hall': 'townhall', 'Dug In': 'sandbags', Fortress: 'iron_curtain' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const face = (n) => `<div class="f" style="transform:${FACE_T[n]} translateZ(var(--hz))">${Array.from({ length: 9 }, (_, i) => `<i class="${PIPS[n].includes(i) ? 'p' : ''}"></i>`).join('')}</div>`;

export class DiceTheater {
  constructor(root, { audio, speed, rumble, stage, onStop, screen }) {
    this.root = root; this.audio = audio; this.baseSpeed = speed; this.speed = () => speed() * (this.fast ? 2.6 : 1); this.stage = stage; this.onStop = onStop; this.rumble = rumble || (() => {}); this.screen = screen;
    stage.speed = () => Math.min(this.fast ? 5 : 2.5, this.speed()); stage.onCount = (k, n) => { const el = this.root.querySelector(`.th-count.${k}`); if (el) el.textContent = n; };
  }
  w(ms) { return sleep(ms / this.speed()); }
  get isOpen() { return !this.root.classList.contains('hidden'); }

  // L/R: { name, where, color, troops, structure, cmdTex, cmdHere }
  open({ key, sub, L, R, auto }) {
    if (this.isOpen && this.key === key) { this.setAuto(auto); return false; }
    this.key = key; this.shown = new Set();
    this.root.classList.remove('hidden');
    const tag = (k, S) => S ? `<div class="th-tag ${k}" style="--pc:${S.color}"><b>${esc(S.name)}</b><span>${esc(S.where || '')}</span></div>` : '<div></div>';
    this.root.innerHTML = `<div class="theater panel stagemode"><div class="th-canvas"></div>
      <div class="th-top">${tag('L', L)}<div class="th-sub">${sub || 'ASSAULT'}</div>${tag('R', R)}</div>
      <div class="th-grid"><div class="th-col att"></div><div class="th-links"></div><div class="th-col def"></div></div>
      <div class="th-count L" style="--pc:${L?.color}">${L ? L.troops : ''}</div><div class="th-count R" style="--pc:${R?.color}">${R ? R.troops : ''}</div>
      <div class="th-loss L"></div><div class="th-loss R"></div>
      <div class="th-mods L"></div><div class="th-mods R"></div>
      <div class="th-banner"></div><button class="th-stop hidden">■ STOP AUTO-ROLL <span class="k">B</span></button></div>`;
    this.root.querySelector('.th-stop').onclick = () => this.onStop?.();
    const box = this.root.querySelector('.th-canvas'); const r = box.getBoundingClientRect();
    this.stage.mount(box, Math.round(r.width) || 960, Math.round(r.height) || 330); this.stage.setup(L, R);
    this.root.querySelector('.theater').animate([{ opacity: 0, transform: 'translateY(-16px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 280 / this.speed(), easing: 'ease-out' });
    this.setAuto(auto);
    return true;
  }
  setAuto(on) { this.root.querySelector('.th-stop')?.classList.toggle('hidden', !on); }
  close() { this.root.classList.add('hidden'); this.stage.stop(); this.key = null; }
  sub(text) { const s = this.root.querySelector('.th-sub'); if (s) s.innerHTML = text; }

  die(side, i) {
    const el = document.createElement('div'); el.className = `die3d ${side}`; el.dataset.i = i;
    el.innerHTML = `<div class="cube">${[1, 2, 3, 4, 5, 6].map(face).join('')}</div><div class="dv"></div><div class="dmods"></div><div class="crack">✕</div>`;
    return el;
  }
  async throwDie(el, v, fromLeft, dur) {
    const [rx, ry] = SHOW[v]; const cube = el.querySelector('.cube');
    const sx = (fromLeft ? -1 : 1) * (60 + Math.random() * 60);
    const spinX = rx + 360 * (2 + Math.floor(Math.random() * 2)), spinY = ry + 360 * (fromLeft ? 2 : -2);
    const end = `translate3d(0,0,0) rotateX(${rx}deg) rotateY(${ry}deg)`;
    el.classList.remove('won', 'lost', 'boost', 'idle'); el.querySelector('.dv').textContent = ''; el.querySelector('.dmods').innerHTML = ''; el.dataset.acc = 0;
    const a = cube.animate([
      { transform: `translate3d(${sx}px,-120px,0) rotateX(${Math.random() * 360}deg) rotateY(${Math.random() * 360}deg) rotateZ(${Math.random() * 180}deg)`, offset: 0 },
      { transform: `translate3d(${sx * 0.2}px,8px,0) rotateX(${spinX - 30}deg) rotateY(${spinY - 20}deg)`, offset: 0.62 },
      { transform: `translate3d(0,-14px,0) rotateX(${rx + 12}deg) rotateY(${ry - 8}deg)`, offset: 0.82 },
      { transform: end, offset: 1 },
    ], { duration: dur / this.speed(), easing: 'cubic-bezier(.2,.7,.3,1)' });
    await a.finished.catch(() => {}); cube.style.transform = end; el.dataset.raw = v;
  }
  setVal(el, raw, mod) {
    el.dataset.raw = raw; const dv = el.querySelector('.dv'); const v = raw + mod; const cap = this.dieMax || 6;
    if (mod > 0) { dv.innerHTML = v > cap ? `${cap}<i>MAX</i>` : v; el.classList.add('boost'); el.classList.toggle('maxed', v > cap); } else { dv.textContent = ''; el.classList.remove('boost', 'maxed'); }
  }
  // show a value with no tumble (the full-screen dice did the rolling)
  setFace(el, v) { const [rx, ry] = SHOW[v]; const cube = el.querySelector('.cube'); el.classList.remove('won', 'lost', 'boost', 'idle', 'maxed'); el.querySelector('.dv').textContent = ''; el.querySelector('.dmods').innerHTML = ''; el.dataset.acc = 0; cube.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`; el.dataset.raw = v; }
  // the big roll across the whole screen; the small dice in the panel appear as each big die lands in its slot
  async screenRoll(aEls, dEls, att, def) {
    [...aEls, ...dEls].forEach((el, i) => { this.setFace(el, (i < aEls.length ? att[i] : def[i - aEls.length])); el.style.visibility = 'hidden'; });
    this.audio.play('dice');
    await this.screen.roll({ att, def, attSlots: aEls, defSlots: dEls, size: Math.round(Math.min(104, innerHeight * 0.11)),
      onHit: (n) => { if (n === 1) { this.audio.play('dice'); this.rumble(40, 0.2); } },
      onArrive: (el) => { if (!el) return; el.style.visibility = ''; el.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 200 / this.speed() }); } });
    [...aEls, ...dEls].forEach((el) => (el.style.visibility = ''));
  }

  async modBadge(k, m, color, dice, quick) {
    const icon = MOD_ICON[m.src] || 'commander'; const all = m.scope === 'all';
    const row = document.createElement('div'); row.className = 'thm'; row.innerHTML = `${badge(icon, color, 30)}<span>${esc(m.src)}<b>+${m.n}${all ? ' every die' : ' best die'}</b></span>`;
    this.root.querySelector(`.th-mods.${k}`).appendChild(row);
    if (quick) return;
    row.animate([{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'none' }], { duration: 260 / this.speed(), easing: 'ease-out' });
    this.audio.play('power');
    const fxKey = `${k}:${m.src}`; const fx = !this.shown.has(fxKey) ? this.stage.ability(MOD_FX[m.src] || 'commander', { side: k }) : (m.src === 'Commander' ? this.stage.pulse(this.stage.sides[k]) : null); this.shown.add(fxKey);
    const from = row.querySelector('svg').getBoundingClientRect();
    await Promise.all([fx, ...(all ? dice : dice.slice(0, 1)).map(async (el) => {
      const to = el.getBoundingClientRect(); const chip = document.createElement('div'); chip.className = 'flychip'; chip.innerHTML = `${badge(icon, color, 22)}<b>+${m.n}</b>`;
      document.body.appendChild(chip);
      const a = chip.animate([{ transform: `translate(${from.left}px,${from.top}px) scale(1)`, opacity: 0.2 }, { transform: `translate(${(from.left + to.left) / 2}px,${Math.min(from.top, to.top) - 40}px) scale(1.25)`, opacity: 1, offset: 0.5 }, { transform: `translate(${to.left + 8}px,${to.top - 6}px) scale(.8)`, opacity: 1 }], { duration: 520 / this.speed(), easing: 'cubic-bezier(.3,.6,.3,1)' });
      await a.finished.catch(() => {}); chip.remove();
      el.querySelector('.dmods').insertAdjacentHTML('beforeend', `<span>${badge(icon, color, 18)}</span>`);
      const acc = Math.min(+el.dataset.cap, (+el.dataset.acc || 0) + m.n); el.dataset.acc = acc; this.setVal(el, +el.dataset.raw, acc);
      el.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 240 / this.speed() });
    })]);
    this.audio.play('coin');
  }

  async compare(attEls, defEls, att, def, quick) {
    const links = this.root.querySelector('.th-links'); links.innerHTML = '';
    const n = Math.min(att.length, def.length);
    for (let i = 0; i < n; i++) {
      const aw = att[i].val > def[i].val;
      const ln = document.createElement('div'); ln.className = `lnk ${aw ? 'a' : 'd'}`; ln.style.top = `${i * 60 + 22}px`; ln.innerHTML = `<span>${aw ? '▶' : '◀'}</span>`; links.appendChild(ln);
      ln.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: (quick ? 100 : 220) / this.speed() });
      (aw ? attEls[i] : defEls[i]).classList.add('won'); (aw ? defEls[i] : attEls[i]).classList.add('lost');
      this.audio.play('shot'); await this.w(quick ? 90 : 300);
    }
    for (let i = n; i < att.length; i++) attEls[i].classList.add('idle');
    for (let i = n; i < def.length; i++) defEls[i].classList.add('idle');
  }

  // one battle event (a single roll or several blitz rounds)
  async battle(e, { A, D, L, R, auto, keepOpen, roundNo, fast }) {
    this.fast = !!(fast || e.fast);
    const fresh = this.open({ key: `${e.from}>${e.to}`, sub: 'ASSAULT', L, R, auto });
    const rounds = e.rounds.length > 6 ? [...e.rounds.slice(0, 2), ...e.rounds.slice(-3)] : e.rounds;
    const blitz = e.rounds.length > 1;
    if (fresh) await this.w(350);
    for (let ri = 0; ri < rounds.length; ri++) {
      const r = rounds[ri]; const quick = this.fast || ri > 0 || (!fresh && roundNo > 2); const idx = e.rounds.indexOf(r) + 1;
      this.sub(auto ? `AUTO-ROLL · ROUND ${roundNo || 1}` : blitz ? `BLITZ · ROUND ${idx} / ${e.rounds.length}` : e.paradrop ? 'AIRBORNE ASSAULT' : 'ASSAULT');
      for (const k of ['L', 'R']) { this.root.querySelector(`.th-mods.${k}`).innerHTML = ''; this.root.querySelector(`.th-loss.${k}`).textContent = ''; }
      const colA = this.root.querySelector('.th-col.att'), colD = this.root.querySelector('.th-col.def'); colA.innerHTML = ''; colD.innerHTML = ''; this.root.querySelector('.th-links').innerHTML = '';
      const first = r.rerolled && r.pre ? r.pre : r.att;
      const aEls = first.map((_, i) => this.die('a', i)), dEls = r.def.map((_, i) => this.die('d', i));
      aEls.forEach((el, i) => { el.dataset.cap = (r.att[i] || first[i]).mod; colA.appendChild(el); }); dEls.forEach((el, i) => { el.dataset.cap = r.def[i].mod; colD.appendChild(el); });
      if (this.fast) { // auto-roll: no throw, just the numbers and the casualties
        first.forEach((d, i) => this.setFace(aEls[i], d.raw)); r.def.forEach((d, i) => this.setFace(dEls[i], d.raw)); this.audio.play('click');
      } else if (!quick && this.screen) { await this.screenRoll(aEls, dEls, first.map((d) => d.raw), r.def.map((d) => d.raw)); this.rumble(60, 0.25); }
      else {
        this.audio.play('dice');
        const dur = quick ? 420 : 900;
        await Promise.all([...first.map((d, i) => this.throwDie(aEls[i], d.raw, true, dur + i * 90)), ...r.def.map((d, i) => this.throwDie(dEls[i], d.raw, false, dur + 60 + i * 90))]);
        this.rumble(60, 0.25);
      }
      for (const m of r.attMods) await this.modBadge('L', m, A.color, aEls, quick);
      for (const m of r.defMods) await this.modBadge('R', m, D.color, dEls, quick);
      if (quick) { first.forEach((d, i) => this.setVal(aEls[i], d.raw, d.mod)); r.def.forEach((d, i) => this.setVal(dEls[i], d.raw, d.mod)); }
      if (r.rerolled && r.pre) { // Double Tap: show the miss, then re-roll
        await this.compare(aEls, dEls, r.pre, r.def, quick);
        const tag = document.createElement('div'); tag.className = 'thm big'; tag.innerHTML = `${badge('second_strike', A.color, 34)}<span>DOUBLE TAP<b>re-roll!</b></span>`; this.root.querySelector('.th-mods.L').appendChild(tag);
        this.audio.play('power'); await Promise.all([this.stage.ability('second_strike', { side: 'L' }), this.w(450)]);
        dEls.forEach((el) => el.classList.remove('won', 'lost')); this.root.querySelector('.th-links').innerHTML = '';
        await Promise.all(r.att.map((d, i) => this.throwDie(aEls[i], d.raw, true, 650)));
        r.att.forEach((d, i) => this.setVal(aEls[i], d.raw, d.mod));
      }
      await this.compare(aEls, dEls, r.att, r.def, quick);
      if (r.blocked) {
        const tag = document.createElement('div'); tag.className = 'thm big'; tag.innerHTML = `${badge('shield_block', D.color, 34)}<span>RIOT SHIELDS<b>${r.blocked} hit${r.blocked > 1 ? 's' : ''} blocked</b></span>`; this.root.querySelector('.th-mods.R').appendChild(tag);
        this.audio.play('power');
      }
      // volleys on the battlefield: every casualty explodes
      await Promise.all([this.stage.volley('L', 'R', r.dL, r.blocked || 0), this.stage.volley('R', 'L', r.aL), sleep(10)]);
      for (const [k, n] of [['L', r.aL], ['R', r.dL]]) { const el = this.root.querySelector(`.th-loss.${k}`); el.textContent = n ? `−${n}` : '—'; el.animate([{ transform: 'scale(1.8)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260 / this.speed() }); }
      this.rumble(90, 0.4);
      await this.w(this.fast ? 160 : quick ? 260 : 600);
    }
    const ban = this.root.querySelector('.th-banner');
    if (e.captured) { ban.innerHTML = '<span class="cap">DISTRICT CAPTURED</span>'; ban.animate([{ opacity: 0, letterSpacing: '0.6em' }, { opacity: 1, letterSpacing: '0.12em' }], { duration: 380 / this.speed() }); await this.stage.advance('L'); await this.w(500); }
    if (!keepOpen) { await this.w(e.captured ? 200 : 450); this.close(); } else ban.innerHTML = '';
    this.fast = false;
  }

  // ability cinematic on the battlefield
  async abilityScene(id, e, { P, title, L, R }) {
    this.open({ key: `ability:${id}:${Math.random()}`, sub: `${badge(id, P.color, 26)} ${esc(title)}`, L, R });
    await this.w(300);
    const row = document.createElement('div'); row.className = 'thm big'; row.innerHTML = `${badge(id, P.color, 40)}<span>${esc(title)}<b>${esc(P.callsign)}</b></span>`;
    this.root.querySelector('.th-mods.L').appendChild(row); row.animate([{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'none' }], { duration: 260 / this.speed() });
    this.audio.play('power');
    if (id === 'mortar' && e.roll) { // the barrage roll
      const col = this.root.querySelector('.th-col.att'); const els = e.roll.map((_, i) => this.die('a', i)); els.forEach((el) => col.appendChild(el));
      if (this.screen) await this.screenRoll(els, [], e.roll, []); else { this.audio.play('dice'); await Promise.all(e.roll.map((v, i) => this.throwDie(els[i], v, true, 800 + i * 100))); }
      e.roll.forEach((v, i) => { els[i].classList.add(v >= 4 ? 'won' : 'lost'); els[i].querySelector('.dv').textContent = v >= 4 ? 'HIT' : ''; });
      this.sub(`${badge(id, P.color, 26)} ${esc(title)} · each 4+ destroys a troop`);
    }
    if (id === 'loaded_dice') { const col = this.root.querySelector('.th-col.att'); const els = [6, 6, 6].map((_, i) => this.die('a', i)); els.forEach((el) => { col.appendChild(el); el.classList.add('boost'); }); await Promise.all(els.map((el, i) => this.throwDie(el, [6, 5, 6][i], true, 700))); els.forEach((el) => { el.classList.add('boost'); el.querySelector('.dv').textContent = '+1'; }); }
    await this.stage.ability(id, e);
    if (id === 'mortar' || id === 'sabotage') this.audio.play('boom');
    const ban = this.root.querySelector('.th-banner'); ban.innerHTML = `<span class="cap">${esc(e.msg?.replace(/^.*?: /, '') || title)}</span>`;
    await this.w(1000); this.close();
  }

  // rocket silo roll
  async strike({ P, title, icon, L, R, dice, rule, results, summary, bad, kills }) {
    this.open({ key: `strike:${Math.random()}`, sub: `${badge(icon, P.color, 26)} ${esc(title)}`, L, R });
    const col = this.root.querySelector('.th-col.att'); const els = dice.map((_, i) => this.die('a', i)); els.forEach((el) => col.appendChild(el));
    if (this.screen) await this.screenRoll(els, [], dice, []); else { this.audio.play('dice'); await Promise.all(dice.map((v, i) => this.throwDie(els[i], v, true, 900 + i * 120))); }
    for (let i = 0; i < dice.length; i++) { els[i].classList.add(results[i].good ? 'won' : 'lost'); els[i].querySelector('.dv').textContent = results[i].label || ''; this.audio.play(results[i].good ? 'shot' : 'deny'); await this.w(220); }
    this.sub(`${badge(icon, P.color, 26)} ${esc(rule)}`);
    if (bad) { this.stage.boom(new Vector3(this.stage.sides.L.sx * 12, 1.5, -2.6), 2.6); this.audio.play('boom'); }
    if (kills) { const jobs = []; for (let i = 0; i < kills; i++) jobs.push(this.stage.shot(new Vector3(this.stage.sides.L.sx * 12, 3, -2.6), this.stage.pick(this.stage.sides.R), '#ff8a3a', i * 200, 8).then(() => this.stage.damage(this.stage.sides.R))); await Promise.all(jobs); this.audio.play('boom'); }
    const ban = this.root.querySelector('.th-banner'); ban.innerHTML = `<span class="${bad ? 'bad' : 'cap'}">${esc(summary || '')}</span>`;
    await this.w(900); this.close();
  }
}
