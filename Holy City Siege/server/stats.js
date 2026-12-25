// All-time stats: one record per finished game (local or online), kept in data/stats.json.
// The first time it runs it backfills from finished saves, so games played before stats existed count too.
import fs from 'fs';
import path from 'path';

export function makeStats({ DATA, readJSON, writeJSON }) {
  const file = path.join(DATA, 'stats.json');

  const summarize = (state, { id, date, map, online } = {}) => {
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
  };

  function load() {
    let s = readJSON(file, null);
    if (s && Array.isArray(s.games)) return s;
    s = { v: 1, games: [] };
    const dir = path.join(DATA, 'saves');
    try {
      for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
        const save = readJSON(path.join(dir, f), null); const st = save?.state;
        if (!st || st.winner === null || st.winner === undefined || !Array.isArray(st.players)) continue;
        const rec = summarize(st, { id: 'save:' + path.parse(f).name, date: save.saved || fs.statSync(path.join(dir, f)).mtimeMs, map: save.mapName, online: f.startsWith('online-') });
        if (!s.games.some((g) => g.id === rec.id)) s.games.push(rec);
      }
    } catch { /* no saves yet */ }
    s.games.sort((a, b) => a.date - b.date);
    writeJSON(file, s);
    return s;
  }

  function record(state, meta = {}) {
    if (!state || state.winner === null || state.winner === undefined) return { ok: false, error: 'game not finished' };
    const s = load(); const rec = summarize(state, meta);
    if (!rec.id) rec.id = 'g' + Date.now().toString(36);
    if (s.games.some((g) => g.id === rec.id)) return { ok: true, duplicate: true };
    s.games.push(rec); if (s.games.length > 2000) s.games = s.games.slice(-2000);
    writeJSON(file, s);
    return { ok: true };
  }

  function reset() { writeJSON(file, { v: 1, games: [], resetAt: Date.now() }); return { ok: true }; }

  return { load, record, reset };
}
