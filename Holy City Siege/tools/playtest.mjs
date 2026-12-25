// Balance playtest: plays every map many times and reports how the games went.
//   node tools/playtest.mjs [gamesPerMap] [rulesOverrideJSON] [seats]
//   seats default: two stand-in humans (played by the Hard AI) + Extreme + Hard CPUs
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Game } from '../public/js/engine.js';
import { nextAction } from '../public/js/ai.js';
const root = fileURLToPath(new URL('..', import.meta.url));
const cat = JSON.parse(fs.readFileSync(root + 'data/powerups.json'));
const av = JSON.parse(fs.readFileSync(root + 'data/avatars.json'));
const baseRules = JSON.parse(fs.readFileSync(root + 'data/rules.json'));
const N = +process.argv[2] || 6;
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const seats = (process.argv[4] || 'h:hard,h:hard,extreme,hard').split(',');
const only = process.env.MAPS ? process.env.MAPS.split(',') : null;
const maps = fs.readdirSync(root + 'data/maps').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(root + 'data/maps/' + f))).filter((m) => !only || only.includes(m.id));
const rules = { ...baseRules, ...over, costs: { ...baseRules.costs, ...(over.costs || {}) } };
const out = []; const all = { games: 0, rounds: 0, why: {}, humanWins: 0, leaderHeld: 0, stuck: 0, peakStars: 0, abil: 0, events: {}, build: {}, cash: 0, cashTroops: 0, firstElim: 0, elims: 0, runaway: 0, close: 0, powerWins: {}, powerSeats: {}, avWins: {}, avSeats: {}, missiles: 0 };
for (const map of maps) {
  const m = { id: map.id, n: map.districts.length, games: 0, rounds: 0, why: {}, humanWins: 0, leaderHeld: 0, stuck: 0, peakStars: 0, events: 0, abil: 0 };
  for (let gi = 0; gi < N; gi++) {
    const order = seats.map((s, i) => [s, i]).sort(() => Math.random() - 0.5);
    const pool = av.slice().sort(() => Math.random() - 0.5);
    const players = order.map(([s], i) => { const human = s.startsWith('h:'); const lvl = s.replace('h:', ''); const a = pool[i];
      return { name: a.name, callsign: a.callsign, avatarId: a.id, color: a.color, ai: lvl, human, powerups: a.powerups }; });
    const g = Game.create({ map, players, catalog: cat, rules, seed: gi * 7919 + map.id.length * 131 + 7, setup: process.env.SETUP || (gi % 2 ? 'draft' : 'deal') });
    let steps = 0; let leaderR4 = null; let firstElim = null; let lastRound = 0; const leadHist = [];
    while (g.s.winner === null && steps < 120000 && g.s.round <= 60) {
      const a = nextAction(g); const r = g.perform(a);
      if (!r.ok) g.perform({ a: 'endphase' });
      for (const e of (r.events || []).concat(g.flush())) {
        if (e.type === 'event') { all.events[e.kind] = (all.events[e.kind] || 0) + 1; m.events++; }
        if (e.type === 'build') all.build[e.kind] = (all.build[e.kind] || 0) + 1;
        if (e.type === 'buy' && e.item === 'reinforce') { all.cash++; all.cashTroops += e.n; all.cashStars = (all.cashStars || 0) + e.stars; }
        if (e.type === 'eliminated' && firstElim === null) firstElim = g.s.round;
        if (e.type === 'eliminated') all.elims++;
      }
      if (g.s.round !== lastRound) { lastRound = g.s.round; const alive = g.alivePlayers(); const L = alive.slice().sort((x, y) => g.owned(y.id).length - g.owned(x.id).length); leadHist.push(L[0].id); if (g.s.round === 4) leaderR4 = L[0].id; }
      steps++;
    }
    m.games++; all.games++;
    if (g.s.winner === null) { m.stuck++; all.stuck++; continue; }
    const W = g.s.players[g.s.winner]; const why = /Town Halls/.test(g.s.log.at(-1)?.m) ? 'halls' : 'dom';
    m.rounds += g.s.round; all.rounds += g.s.round; m.why[why] = (m.why[why] || 0) + 1; all.why[why] = (all.why[why] || 0) + 1;
    if (W.human) { m.humanWins++; all.humanWins++; }
    if (leaderR4 === g.s.winner) { m.leaderHeld++; all.leaderHeld++; }
    const peak = Math.max(...g.s.players.map((p) => p.stats.peakStars || p.stars)); m.peakStars = Math.max(m.peakStars, peak); all.peakStars += peak;
    const ab = g.s.players.reduce((a, p) => a + (p.stats.abilities || 0), 0); m.abil += ab; all.abil += ab;
    all.missiles += g.s.players.reduce((a, p) => a + (p.stats.missiles || 0), 0);
    if (firstElim !== null) all.firstElim += firstElim;
    // a "runaway" game: the winner led on districts in every round from round 3 on
    if (leadHist.slice(2).every((x) => x === g.s.winner) && leadHist.length > 4) all.runaway++;
    if (new Set(leadHist.slice(1)).size >= 3) all.close++;
    all.seatWins = all.seatWins || [0, 0, 0, 0, 0, 0]; all.seatWins[g.s.winner]++;
    for (const p of g.s.players) { all.avSeats[p.callsign] = (all.avSeats[p.callsign] || 0) + 1; if (p.id === g.s.winner) all.avWins[p.callsign] = (all.avWins[p.callsign] || 0) + 1; }
    for (const p of g.s.players) for (const id of p.powerups) { all.powerSeats[id] = (all.powerSeats[id] || 0) + 1; if (p.id === g.s.winner) all.powerWins[id] = (all.powerWins[id] || 0) + 1; }
  }
  out.push(m);
}
const f = (x, n = 1) => (+x).toFixed(n);
console.log('map'.padEnd(12), 'dist', 'rounds', 'halls/dom', 'humanW', 'R4leaderWon', 'peak★', 'events', 'abil/g', 'stuck');
for (const m of out) { const done = m.games - m.stuck; console.log(m.id.padEnd(12), String(m.n).padStart(4), f(m.rounds / Math.max(1, done)).padStart(6), `${m.why.halls || 0}/${m.why.dom || 0}`.padStart(9), String(m.humanWins).padStart(6), String(m.leaderHeld).padStart(11), String(m.peakStars).padStart(5), String(m.events).padStart(6), f(m.abil / Math.max(1, done)).padStart(6), String(m.stuck).padStart(5)); }
const done = all.games - all.stuck;
console.log('\nTOTAL', JSON.stringify({ games: all.games, avgRounds: f(all.rounds / done), why: all.why, humanWinPct: f(100 * all.humanWins / done, 0), round4LeaderWonPct: f(100 * all.leaderHeld / done, 0), runawayPct: f(100 * all.runaway / done, 0), leadSwapsPct: f(100 * all.close / done, 0), avgPeakStars: f(all.peakStars / done), avgFirstElimRound: f(all.firstElim / done), elimsPerGame: f(all.elims / done, 2), abilitiesPerGame: f(all.abil / done), missilesPerGame: f(all.missiles / done), cashInsPerGame: f(all.cash / done), starsPerCash: f((all.cashStars || 0) / Math.max(1, all.cash)), troopsPerCash: f(all.cashTroops / Math.max(1, all.cash)), builds: all.build, events: all.events, stuck: all.stuck }));
console.log('power win rate (seat share = 25%):', Object.entries(all.powerSeats).map(([k, n]) => `${k} ${f(100 * (all.powerWins[k] || 0) / n, 0)}%`).join(' · '));
console.log('commander win rate (fair = ' + f(100 / seats.length, 0) + '%):', Object.entries(all.avSeats).sort((a, b) => (all.avWins[b[0]] || 0) / b[1] - (all.avWins[a[0]] || 0) / a[1]).map(([k, n]) => `${k} ${f(100 * (all.avWins[k] || 0) / n, 0)}%`).join(' · '));
console.log('win rate by turn order:', all.seatWins.slice(0, seats.length).map((w, i) => `#${i + 1} ${f(100 * w / done, 0)}%`).join(' · '));
