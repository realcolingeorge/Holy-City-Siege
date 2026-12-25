// Computer commanders. nextAction() returns one action at a time so the UI can animate between them.
// Levels: easy · normal · hard · extreme. Extreme plays the odds exactly, concentrates force,
// denies Town Hall wins, and forms a coalition against human players.
const LEVELS = {
  easy: { margin: 3, ratio: 2.0, blunder: 0.3, maxAttacks: 5, smart: false },
  normal: { margin: 2, ratio: 1.5, blunder: 0.08, maxAttacks: 12, smart: false },
  hard: { minP: 0.68, chaseP: 0.5, maxAttacks: 24, smart: true, coalition: false, concentrate: 0.8 },
  extreme: { minP: 0.58, chaseP: 0.4, maxAttacks: 40, smart: true, coalition: true, concentrate: 1 },
};
export const AI_LEVELS = Object.keys(LEVELS);
const isHuman = (p) => !!(p.human || !p.ai);

// ------------------------------------------------------------ exact dice odds (with modifiers)
const roundCache = new Map();
function roundOutcomes(na, nd, m) { // m = [attHigh, attAll, defHigh, defAll], returns [[aLoss, dLoss, prob], ...]
  const key = `${na}${nd}${m.join('')}`; if (roundCache.has(key)) return roundCache.get(key);
  const out = new Map(); const n = na + nd; const total = 6 ** n;
  const a = new Array(na), d = new Array(nd);
  for (let i = 0; i < total; i++) {
    let x = i; for (let k = 0; k < na; k++) { a[k] = (x % 6) + 1; x = (x / 6) | 0; } for (let k = 0; k < nd; k++) { d[k] = (x % 6) + 1; x = (x / 6) | 0; }
    const as = [...a].sort((p, q) => q - p), ds = [...d].sort((p, q) => q - p);
    const av = as.map((v, j) => Math.min(6, v + m[1] + (j === 0 ? m[0] : 0))), dv = ds.map((v, j) => Math.min(6, v + m[3] + (j === 0 ? m[2] : 0)));
    av.sort((p, q) => q - p); dv.sort((p, q) => q - p);
    let aL = 0, dL = 0; for (let j = 0; j < Math.min(na, nd); j++) { if (av[j] > dv[j]) dL++; else aL++; }
    const k2 = aL * 10 + dL; out.set(k2, (out.get(k2) || 0) + 1);
  }
  const res = [...out].map(([k, c]) => [Math.floor(k / 10), k % 10, c / total]); roundCache.set(key, res); return res;
}
const winCache = new Map();
export function winProb(a, d, m = [0, 0, 0, 0]) { // a = troops that can roll (army - 1), d = defenders
  a = Math.min(a, 60); d = Math.min(d, 60); if (d <= 0) return 1; if (a <= 0) return 0;
  const key = `${a},${d},${m.join('')}`; if (winCache.has(key)) return winCache.get(key);
  let p = 0; for (const [aL, dL, pr] of roundOutcomes(Math.min(3, a), Math.min(2, d), m)) p += pr * winProb(a - aL, d - dL, m);
  winCache.set(key, p); return p;
}
function modsFor(g, from, to, me) {
  const { att, def } = g.diceMods(from, to, me); const s = (arr, scope) => Math.min(2, arr.filter((x) => x.scope === scope).reduce((t, x) => t + x.n, 0));
  return [s(att, 'high'), s(att, 'all'), s(def, 'high'), s(def, 'all')];
}

// ------------------------------------------------------------ main entry
export function nextAction(g) {
  const st = g.s, p = g.cur, me = p.id, L = LEVELS[p.ai] || LEVELS.normal, R = st.rules;
  const mem = (st.turn.ai = st.turn.ai || { attacks: 0, tried: {}, fortified: false });
  const D = st.d, adj = g.adj;
  const enemyAdj = (k) => [...adj[k]].filter((n) => D[n].owner !== me);
  const threat = (k) => enemyAdj(k).reduce((a, n) => a + D[n].troops, 0) - D[k].troops;
  const mine = g.owned(me);
  const borders = mine.filter((k) => enemyAdj(k).length);
  const ctx = context(g, me, L);

  if (st.phase === 'claim') return { a: 'claim', d: draftPick(g, me, L) };
  // ----- pending orders
  if (st.pending?.type === 'decree') return decree(g, me, L, ctx);
  if (st.pending?.type === 'movein') {
    const pm = st.pending; const srcBorder = enemyAdj(pm.from).length > 0; const dstBorder = enemyAdj(pm.to).length > 0;
    let n = pm.max;
    if (srcBorder && dstBorder) n = Math.max(pm.min, Math.round(pm.max * (L.smart ? (threat(pm.from) > 0 ? 0.5 : 0.8) : 0.6)));
    if (!dstBorder) n = pm.min;
    return { a: 'movein', n, cmd: pm.canCommander && dstBorder && n >= pm.max * 0.5 };
  }
  const tryAbility = (id, pick) => {
    if (!g.has(p, id) || mem.tried[id]) return null; mem.tried[id] = true;
    if (!g.abilityState(id).usable) return null;
    const c = pick(g.abilityTargets(id)); if (c === false || c === undefined) return null;
    return { a: 'ability', id, ...c };
  };
  const val = (t) => targetValue(g, t, me, L, ctx);

  // a whole district held → place its free Town Hall right away, in the safest spot
  if (!st.pending && ['deploy', 'attack', 'fortify'].includes(st.phase)) {
    const spots = g.hallSpots(me);
    if (spots.length) {
      const safe = (k) => threat(k) - (L.smart ? [...adj[k]].filter((n) => D[n].owner === me).length * 2 : 0);
      const spot = spots.slice().sort((x, y) => safe(x) - safe(y))[0];
      if (!g.canBuy('townhall', spot)) return { a: 'buy', item: 'townhall', d: spot };
    }
  }

  // ================================================== DEPLOY
  if (st.phase === 'deploy') {
    const can = (item, d) => !g.canBuy(item, d);
    if (!p.commander.alive && can('commander', borders[0] || mine[0])) {
      const spot = (borders.length ? borders : mine).slice().sort((a, b) => D[b].troops - D[a].troops)[0];
      return { a: 'buy', item: 'commander', d: spot };
    }
    const halls = mine.filter((k) => D[k].st === 'townhall').sort((a, b) => threat(b) - threat(a));
    if (L.smart && halls.length && threat(halls[0]) > -3) {
      const r = tryAbility('sandbags', (t) => (t.includes(halls[0]) ? { t: halls[0] } : false)); if (r) return r;
    }
    const savingForHall = false;
    const relays = mine.filter((k) => D[k].st === 'relay').length;
    if (!savingForHall && relays < (L.smart ? 3 : 2) && st.round <= (L.smart ? 10 : 8)) {
      const spot = mine.filter((k) => !D[k].st && !enemyAdj(k).length)[0] || (L.smart ? null : mine.find((k) => !D[k].st));
      if (spot && can('relay', spot)) return { a: 'buy', item: 'relay', d: spot };
    }
    const gunner = g.has(p, 'artillery_expert');
    if ((L.smart || gunner) && !savingForHall && p.stars >= g.cost('silo', p) + (gunner ? 0 : 2) && mine.filter((k) => D[k].st === 'silo').length < (gunner ? 2 : 1)) {
      const spot = borders.filter((k) => !D[k].st).sort((a, b) => D[b].troops - D[a].troops)[0];
      if (spot && can('silo', spot)) return { a: 'buy', item: 'silo', d: spot };
    }
    // stars cash in on a sliding scale, so hold them for a bigger payout unless it's an emergency
    const sweet = g.starsForMax(); // past this many stars a cash-in gives nothing extra
    const cashAt = Math.min(sweet, L.smart ? 7 : L === LEVELS.easy ? 3 : 5);
    if ((p.stars >= cashAt || (ctx.emergency && p.stars >= 2)) && can('reinforce')) return { a: 'buy', item: 'reinforce', n: Math.min(p.stars, sweet) };
    let r = tryAbility('rally', () => ({})); if (r) return r;
    r = tryAbility('wildcard', () => ({})); if (r) return r;

    if (st.reinforcements > 0) {
      let best = null, bs = -1e9;
      for (const k of borders) {
        let s;
        if (L.smart) {
          const a = D[k].troops - 1 + st.reinforcements;
          s = 0; for (const n of enemyAdj(k)) s = Math.max(s, val(n) * winProb(a, D[n].troops, modsFor(g, k, n, me)));
          if (D[k].st === 'townhall') s += Math.max(0, threat(k) + 3) * 1.2;
          if (p.commander.d === k) s += 1.5;
          s += Math.max(0, threat(k)) * 0.3;
        } else {
          s = 0; for (const n of enemyAdj(k)) s = Math.max(s, val(n) * 2 - D[n].troops * 0.6);
          s += Math.max(0, threat(k)) * 0.8 + (D[k].st === 'townhall' ? 6 : 0) + (p.commander.d === k ? 2 : 0) + D[k].troops * 0.15;
          if (Math.random() < L.blunder) s += Math.random() * 6;
        }
        if (s > bs) { bs = s; best = k; }
      }
      best = best || mine[0];
      const share = L.smart ? L.concentrate : 0.7;
      const n = st.reinforcements > 5 && borders.length > 1 && share < 1 ? Math.ceil(st.reinforcements * share) : st.reinforcements;
      return { a: 'deploy', d: best, n };
    }
    return { a: 'endphase' };
  }

  // ================================================== ATTACK
  if (st.phase === 'attack') {
    let r = tryAbility('mortar', (t) => t.length ? { t: t.sort((a, b) => val(b) * D[b].troops - val(a) * D[a].troops)[0] } : false); if (r) return r;
    r = tryAbility('sabotage', (t) => { const sc = (k) => (D[k].st === 'townhall' ? 100 : D[k].st ? 40 : 0) + val(k) + Math.min(2, D[k].troops - 1) * 3; const x = t.sort((a, b) => sc(b) - sc(a))[0]; return x ? { t: x } : false; }); if (r) return r;
    r = tryAbility('defection', (t) => (t.length ? { t: t.sort((a, b) => val(b) - val(a) || D[b].troops - D[a].troops)[0] } : false)); if (r) return r;
    for (const k of mine) if (D[k].st === 'silo' && !st.turn.silos.includes(k)) {
      const t = g.siloTargets(k).sort((a, b) => D[b].troops + val(b) * 2 - D[a].troops - val(a) * 2)[0];
      if (t && D[t].troops >= 3) return { a: 'silo', from: k, to: t };
    }
    if (mem.attacks < L.maxAttacks) {
      if (p.commander.alive && D[p.commander.d].troops >= 6) {
        r = tryAbility('paradrop', () => {
          const h = g.hops(p.commander.d, 2);
          return Object.keys(h).some((k) => h[k] === 2 && D[k].owner !== me && (D[k].st === 'townhall' || val(k) > 4) && D[k].troops * 1.5 < D[p.commander.d].troops) ? {} : false;
        }); if (r) return r;
      }
      let best = null, bs = -1e9;
      for (const k of mine) {
        if (D[k].troops < 2) continue;
        for (const t of g.attackTargets(k)) {
          const a = D[k].troops - 1, d = D[t].troops;
          let s;
          if (L.smart) {
            const pw = winProb(a, d, modsFor(g, k, t, me)); const v = val(t);
            const need = ctx.denyTargets.has(t) ? 0.2 : v >= 8 ? L.chaseP : L.minP;
            if (pw < need) continue;
            const exposure = D[k].st === 'townhall' && threat(k) > -2 ? 3 : 0;
            s = pw * v - (1 - pw) * 1.5 - exposure + pw * 0.5;
          } else {
            if (a < d + L.margin && a / d < L.ratio) continue;
            s = val(t) * 3 + (a - d) * 0.5 + a / d;
          }
          if (s > bs) { bs = s; best = [k, t]; }
        }
      }
      if (best) {
        if (D[best[0]].troops >= 6) { r = tryAbility('loaded_dice', () => ({})); if (r) return r; }
        mem.attacks++;
        const stop = L.smart ? (ctx.denyTargets.has(best[1]) ? 1 : Math.max(1, Math.floor(D[best[0]].troops * 0.15))) : Math.max(1, Math.floor(D[best[0]].troops * 0.2));
        return { a: 'attack', from: best[0], to: best[1], blitz: true, stopAt: stop };
      }
    }
    return { a: 'endphase' };
  }

  // ================================================== FORTIFY
  if (st.phase === 'fortify') {
    let r;
    if (p.commander.alive && !st.turn.commanderMoved) {
      const cd = p.commander.d;
      if (L.smart) {
        const safety = (k) => D[k].troops * 2 - Math.max(0, threat(k) + D[k].troops) - (enemyAdj(k).length ? 0 : 4) + (D[k].st === 'townhall' ? 4 : 0);
        const want = g.fortifyTargets(cd).sort((a, b) => safety(b) - safety(a))[0];
        if (want && safety(want) > safety(cd) + 3) return { a: 'cmdmove', to: want };
      } else {
        const want = g.fortifyTargets(cd).filter((k) => enemyAdj(k).length).sort((a, b) => D[b].troops - D[a].troops)[0];
        if (want && D[want].troops > D[cd].troops + 2 && (!enemyAdj(cd).length || threat(cd) > 0)) return { a: 'cmdmove', to: want };
      }
    }
    if (st.turn.fortifyLeft > 0 && !mem.fortified) {
      const front = (k) => threat(k) + (D[k].st === 'townhall' ? 6 : 0) + (L.coalition ? enemyAdj(k).filter((n) => ctx.focus.has(D[n].owner)).length * 3 : 0);
      const interior = mine.filter((k) => !enemyAdj(k).length && D[k].troops > 1).sort((a, b) => D[b].troops - D[a].troops);
      for (const src of interior) {
        const dst = g.fortifyTargets(src).filter((k) => enemyAdj(k).length).sort((a, b) => front(b) - front(a))[0];
        if (dst) { if (st.turn.fortifyLeft < 50) mem.fortified = true; return { a: 'fortify', from: src, to: dst, n: D[src].troops - 1 }; }
      }
      mem.fortified = true;
      r = tryAbility('airlift', (t) => {
        const dst = borders.slice().sort((a, b) => front(b) - front(a))[0];
        // interior troops first; otherwise any spare district (the 2 volunteers make even a small lift worth it)
        const src = t.filter((k) => k !== dst && !enemyAdj(k).length).sort((a, b) => D[b].troops - D[a].troops)[0]
          || t.filter((k) => k !== dst && D[k].troops >= 2).sort((a, b) => front(a) - front(b))[0];
        return src && dst && src !== dst ? { t: src, t2: dst, n: enemyAdj(src).length ? 1 : D[src].troops - 1 } : false;
      }); if (r) return r;
    }
    return { a: 'endphase' };
  }
  return { a: 'endphase' };
}

// draft: build compact clusters, chase small zones nobody else is in, grab landmarks and starting structures
function draftPick(g, me, L) {
  const st = g.s; const free = Object.keys(st.d).filter((k) => st.d[k].owner === -1);
  const first = !st.players[me].commander.d;
  let best = free[0], bs = -1e9;
  for (const k of free) {
    const z = g.zones[g.dmeta[k].zone]; const mem = z ? z.members : [];
    const mineZ = mem.filter((x) => st.d[x].owner === me).length, othersZ = mem.filter((x) => st.d[x].owner >= 0 && st.d[x].owner !== me).length;
    const nb = [...g.adj[k]]; const myNb = nb.filter((x) => st.d[x].owner === me).length; const enemyNb = nb.filter((x) => st.d[x].owner >= 0 && st.d[x].owner !== me).length;
    let s = (g.dmeta[k].worth || 1) * 1.2 + (st.d[k].st ? 2.5 : 0) + myNb * 2.2 - enemyNb * 0.6;
    if (z) { const sz = mem.length; s += othersZ === 0 ? (z.bonus / sz) * (2 + mineZ * 1.5) : -othersZ * 0.7; }
    if (first) s += nb.length * 0.3 + (z ? z.bonus / mem.length : 0) * 2;
    s += Math.random() * ((L.blunder ?? 0.05) * 20 + 0.5);
    if (s > bs) { bs = s; best = k; }
  }
  return best;
}

// who to focus on, and which districts must fall this turn to stop a Town Hall win
function context(g, me, L) {
  const st = g.s; const goal = st.rules.townHallsToWin;
  const rivals = g.alivePlayers().filter((x) => x.id !== me);
  const humans = rivals.filter(isHuman);
  const score = (x) => g.townHalls(x.id) * 6 + g.owned(x.id).length + g.troopsOf(x.id) / 8;
  const leader = rivals.slice().sort((a, b) => score(b) - score(a))[0];
  const focus = new Set();
  if (L.coalition && humans.length) {
    humans.forEach((h) => focus.add(h.id));
    // an AI runaway still gets checked
    for (const x of rivals) if (!isHuman(x) && goal > 0 && g.townHalls(x.id) >= goal - 1) focus.add(x.id);
  }
  const denyTargets = new Set(); let emergency = false;
  if (goal > 0 && L.smart !== false) {
    for (const x of rivals) {
      const th = g.townHalls(x.id);
      if (th >= goal - 1 && (L.smart || th >= goal)) {
        for (const k of g.owned(x.id)) if (st.d[k].st === 'townhall') denyTargets.add(k);
        if (th >= goal) emergency = true;
      }
    }
  }
  return { focus, humans, leader, denyTargets, emergency };
}

function decree(g, me, L, ctx) {
  const rivals = g.alivePlayers().filter((x) => x.id !== me);
  const score = (x) => g.townHalls(x.id) * 6 + g.owned(x.id).length + g.troopsOf(x.id) / 10;
  rivals.sort((a, b) => score(b) - score(a));
  if (L.coalition && ctx.humans.length) {
    const target = ctx.humans.slice().sort((a, b) => score(b) - score(a))[0];
    const ally = rivals.filter((x) => !isHuman(x)).sort((a, b) => score(a) - score(b))[0];
    if (target.stars >= 2 && ally) return { a: 'decree', kind: 'tax', x: target.id, y: ally.id };
    return { a: 'decree', kind: 'bounty', x: target.id };
  }
  if (rivals.length >= 2 && (g.townHalls(rivals[0].id) >= 1 || score(rivals[0]) > score(rivals[1]) * 1.3)) return { a: 'decree', kind: 'bounty', x: rivals[0].id };
  const rich = rivals.slice().sort((a, b) => b.stars - a.stars)[0];
  const poor = rivals.filter((x) => x.id !== rich.id).sort((a, b) => score(a) - score(b))[0];
  if (rich && poor && rich.stars > 0) return { a: 'decree', kind: 'tax', x: rich.id, y: poor.id };
  return { a: 'decree', kind: 'skip' };
}

function targetValue(g, t, me, L, ctx) {
  const st = g.s, D = st.d[t], owner = st.players[D.owner];
  let v = g.dmeta[t].worth || 1;
  if (D.st === 'townhall') v += L.smart ? 9 : 6; else if (D.st) v += 2;
  if (st.outlaw && st.outlaw.p === D.owner) v += 2;
  if (owner.commander.alive && owner.commander.d === t) v += 3;
  if (g.owned(D.owner).length <= 2) v += 5;
  const z = g.zones[g.dmeta[t].zone];
  if (z) {
    const others = z.members.filter((k) => k !== t);
    const noHall = !z.members.some((k) => st.d[k].st === 'townhall'); // completing it earns a free Town Hall
    if (others.every((k) => st.d[k].owner === me)) v += z.bonus * 1.5 + (noHall && L.smart ? 6 : 0);
    if (g.zoneOwner(z.id) === D.owner) v += z.bonus;
  }
  if (ctx?.denyTargets.has(t)) v += ctx.emergency ? 30 : 12;
  if (L.coalition && ctx.focus.size) {
    if (ctx.focus.has(D.owner)) v = v * 1.7 + 2;
    else if (!isHuman(owner)) v *= 0.35; // leave fellow CPUs alone while humans stand
  }
  return v;
}
