// Headless AI-vs-AI simulation.
//   node tools/sim.mjs [games] [levels]          e.g.  node tools/sim.mjs 20 extreme,hard,normal,easy
//   prefix a level with "h:" to mark that seat as a human (played by that AI) — tests the Extreme coalition
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Game } from '../public/js/engine.js';
import { nextAction } from '../public/js/ai.js';
const root = fileURLToPath(new URL('..', import.meta.url));
const map = JSON.parse(fs.readFileSync(root + 'data/maps/charleston.json'));
const cat = JSON.parse(fs.readFileSync(root + 'data/powerups.json'));
const av = JSON.parse(fs.readFileSync(root + 'data/avatars.json'));
const games = +process.argv[2] || 20;
const seats = (process.argv[3] || 'extreme,hard,normal,easy').split(',');
const res = { wins: {}, reasons: {}, stuck: 0, errors: {}, rounds: 0 };
for (let gi = 0; gi < games; gi++) {
  const order = seats.map((s, i) => [s, i]).sort(() => Math.random() - 0.5); // shuffle seats so turn order isn't a factor
  const players = order.map(([s], i) => { const human = s.startsWith('h:'); const lvl = s.replace('h:', ''); const a = av[(gi + i) % av.length];
    return { name: a.callsign, callsign: `${human ? 'HUMAN-' : ''}${lvl}#${order[i][1]}`, avatarId: a.id, color: a.color, ai: lvl, human, powerups: a.powerups }; });
  const g = Game.create({ map, players, catalog: cat, seed: gi * 7919 + 13, setup: process.env.DRAFT ? 'draft' : 'deal' });
  let steps = 0;
  while (g.s.winner === null && steps < 80000 && g.s.round <= 150) {
    const r = g.perform(nextAction(g));
    if (!r.ok) { res.errors[r.error] = (res.errors[r.error] || 0) + 1; g.perform({ a: 'endphase' }); }
    steps++;
  }
  if (g.s.winner === null) res.stuck++;
  else { const w = g.s.players[g.s.winner].callsign.replace(/#\d+$/, ''); res.wins[w] = (res.wins[w] || 0) + 1; const why = /Town Halls/.test(g.s.log.at(-1)?.m) ? 'townhalls' : 'domination'; res.reasons[why] = (res.reasons[why] || 0) + 1; }
  res.rounds += g.s.round / games;
  for (const [k, d] of Object.entries(g.s.d)) if (d.troops < 1) { console.log('BAD troops', k, d); break; }
}
res.rounds = +res.rounds.toFixed(1);
console.log(seats.join(' vs '), JSON.stringify(res));
