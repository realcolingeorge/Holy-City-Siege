// Talks to the local server. Falls back to static files + browser storage when there is no server.
let online = true;
let cloud = null; // website version: online rooms + shared stats on Cloudflare (data/cloud.json, written by Deploy Online.command)
let staticBoot = null;
const local = (u) => (typeof u === 'string' && u.startsWith('/uploads/') ? 'data' + u : u); // server paths → static paths
async function j(url, opts) { const r = await fetch(url, opts); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText); return r.json(); }
const put = (url, body) => j(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const api = {
  get online() { return online; },
  get cloud() { return cloud; },
  // where online play connects: this computer's game server, or the Cloudflare Worker on the website
  wsUrl() { return online ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws` : cloud ? cloud.replace(/^http/, 'ws') + '/ws' : null; },
  async bootstrap() {
    if (staticBoot) return staticBoot;
    try { return await j('/api/bootstrap'); } catch {
      // static copy (e.g. GitHub Pages, built by tools/build-static.mjs): plain files next to index.html
      online = false;
      const [avatars, powerups, rules, index, map, cfg] = await Promise.all(['data/avatars.json', 'data/powerups.json', 'data/rules.json', 'data/maps/index.json', 'data/maps/charleston.json', 'data/cloud.json'].map((u) => j(u).catch(() => null)));
      for (const av of avatars || []) av.photo = local(av.photo);
      cloud = typeof cfg?.api === 'string' && /^https?:\/\//.test(cfg.api) ? cfg.api.replace(/\/$/, '') : null;
      return staticBoot = { maps: index || [{ id: map.id, name: map.name, subtitle: map.subtitle }], avatars, powerups, rules, settings: JSON.parse(localStorage.getItem('hcs-settings') || '{}'), _map: map };
    }
  },
  map: (id) => (online ? j('/api/maps/' + id) : j('data/maps/' + id + '.json').then((m) => { if (m?.image) m.image = local(m.image); return m; })),
  saveMap: (m) => put('/api/maps/' + m.id, m),
  deleteMap: (id) => j('/api/maps/' + id, { method: 'DELETE' }),
  saveAvatars: (a) => put('/api/avatars', a),
  savePowerups: (p) => put('/api/powerups', p),
  saveRules: (r) => put('/api/rules', r),
  saveSettings: (s) => (online ? put('/api/settings', s) : (localStorage.setItem('hcs-settings', JSON.stringify(s)), Promise.resolve())),
  upload: (name, data) => j('/api/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, data }) }),
  stats: () => (online ? j('/api/stats') : cloud ? j(cloud + '/api/stats') : Promise.resolve(JSON.parse(localStorage.getItem('hcs-stats') || '{"games":[]}'))),
  recordStats: (state, map) => {
    const base = online ? '' : cloud; if (base === null) return Promise.resolve();
    return j(base + '/api/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state, map }) }).catch(() => {});
  },
  resetStats: () => (online ? j('/api/stats', { method: 'DELETE' }) : cloud ? Promise.reject(new Error('Shared stats can only be reset on Cloudflare')) : (localStorage.removeItem('hcs-stats'), Promise.resolve())),
  saves: () => (online ? j('/api/saves') : Promise.resolve(JSON.parse(localStorage.getItem('hcs-saves') || '[]'))),
  loadSave: (id) => (online ? j('/api/saves/' + id) : Promise.resolve(JSON.parse(localStorage.getItem('hcs-save-' + id)))),
  writeSave: (id, s) => {
    if (online) return put('/api/saves/' + id, s).catch(() => {});
    localStorage.setItem('hcs-save-' + id, JSON.stringify(s));
    const list = JSON.parse(localStorage.getItem('hcs-saves') || '[]').filter((x) => x.id !== id);
    list.unshift({ id, saved: Date.now(), map: s.mapName, round: s.state.round, players: s.state.players.map((p) => p.callsign) });
    localStorage.setItem('hcs-saves', JSON.stringify(list.slice(0, 10))); return Promise.resolve();
  },
};
