// COMMAND CENTER — editor for maps/districts, commanders, power-ups and rules. Saves to the local server.
import { DEFAULT_RULES } from './engine.js';
import { badge } from './icons.js';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'item';
async function api(method, url, body) { const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; }
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3200); }
const readFile = (f) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
function pickFile(accept) { return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files[0]); i.click(); }); }
async function upload(file) { const data = await readFile(file); return (await api('POST', '/api/upload', { name: file.name, data })).url; }
const STRUCT = ['', 'bunker', 'relay', 'silo', 'townhall'];

let B; let dirty = false;
const setDirty = (v = true) => { dirty = v; $('#status').textContent = v ? '● unsaved changes' : 'saved'; $('#status').style.color = v ? '#ffb43a' : '#3dffa0'; };
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

async function boot() {
  try { B = await api('GET', '/api/bootstrap'); } catch { $('#main').innerHTML = '<p class="note">The Command Center needs the game server. Start it with “Start Game.command” and open http://localhost:4280/admin</p>'; return; }
  B.rules = { ...DEFAULT_RULES, ...B.rules, costs: { ...DEFAULT_RULES.costs, ...(B.rules.costs || {}) }, startingTroops: { ...DEFAULT_RULES.startingTroops, ...(B.rules.startingTroops || {}) } };
  // retired rules: stars are cashed in on a sliding scale, and Town Halls are earned by holding a whole district
  for (const k of ['reinforcePack', 'districtsPerTownHall']) delete B.rules[k];
  for (const k of ['reinforce', 'townhall']) delete B.rules.costs[k];
  if (!Array.isArray(B.rules.starTroops)) B.rules.starTroops = DEFAULT_RULES.starTroops.slice();
  $('#tabs').onclick = (e) => { const t = e.target.closest('[data-tab]'); if (!t) return; if (dirty && !confirm('Discard unsaved changes?')) return; setDirty(false); $$('#tabs .btn').forEach((b) => b.classList.toggle('on', b === t)); TABS[t.dataset.tab](); };
  TABS.maps(); setDirty(false);
}

// ======================================================================= MAPS
const E = { map: null, sel: null, tool: 'select', draw: [], view: { s: 1, x: 20, y: 20 }, linkA: null, bg: null, drag: null };
const TABS = {};
TABS.maps = async () => {
  $('#main').innerHTML = `<div class="cols">
    <div class="col panel"><h4>Maps</h4><div class="list" id="mList"></div><div class="row" style="margin-top:8px"><button class="btn sm" id="mNew">New</button><button class="btn sm" id="mDup">Duplicate</button><button class="btn sm danger" id="mDel">Delete</button></div>
      <h4>Zones (regions)</h4><div id="zList"></div><button class="btn sm" id="zAdd" style="margin-top:6px">+ Zone</button>
      <h4>Districts</h4><div class="list" id="dList"></div></div>
    <div class="stage panel" id="stage"><canvas id="cv"></canvas>
      <div class="toolbar">${[['select', 'Select'], ['draw', 'Draw district'], ['vertex', 'Edit shape'], ['link', 'Link / unlink'], ['label', 'Water label']].map(([k, l]) => `<button class="btn sm" data-tool="${k}">${l}</button>`).join('')}
        <button class="btn sm" id="autoLink">Auto-link touching</button><button class="btn sm" id="fit">Fit</button><button class="btn sm primary" id="mSave">Save map</button></div>
      <div class="help" id="help"></div></div>
    <div class="col panel" id="props"></div></div>`;
  const list = await api('GET', '/api/maps');
  const id = E.map?.id && list.some((m) => m.id === E.map.id) ? E.map.id : list[0]?.id;
  $('#mList').innerHTML = list.map((m) => `<div class="li" data-id="${esc(m.id)}">${esc(m.name)}<small>${m.districts} dist</small></div>`).join('');
  $('#mList').onclick = async (e) => { const li = e.target.closest('[data-id]'); if (!li) return; if (dirty && !confirm('Discard unsaved changes?')) return; await loadMap(li.dataset.id); };
  $('#mNew').onclick = () => { const name = prompt('Name for the new map (e.g. "Columbia, SC")'); if (!name) return; E.map = { id: slug(name), name, subtitle: '', width: 1000, height: 700, background: null, bgOpacity: 0.5, zones: [{ id: 'zone_a', name: 'Zone A', bonus: 3, color: '#4ac6c4' }], districts: [], links: [], bridges: [], labels: [], decor: { land: [] }, start: {} }; E.sel = null; E.bg = null; setDirty(); fitView(); renderAll(); toast('New map: upload a background image, then draw districts'); };
  $('#mDup').onclick = () => { if (!E.map) return; const name = prompt('Name for the copy', E.map.name + ' (copy)'); if (!name) return; E.map = JSON.parse(JSON.stringify(E.map)); E.map.id = slug(name); E.map.name = name; setDirty(); renderAll(); };
  $('#mDel').onclick = async () => { if (!E.map || !confirm(`Delete map "${E.map.name}"? (It is kept on disk as a .deleted file.)`)) return; await api('DELETE', '/api/maps/' + E.map.id); E.map = null; setDirty(false); TABS.maps(); };
  $('#zAdd').onclick = () => { const n = E.map.zones.length; E.map.zones.push({ id: 'zone_' + Date.now().toString(36), name: 'New Zone', bonus: 2, color: `hsl(${n * 47 % 360},70%,60%)` }); setDirty(); renderAll(); };
  $$('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('#autoLink').onclick = () => { autoLink(); setDirty(); renderAll(); toast('Linked districts whose borders touch'); };
  $('#fit').onclick = () => { fitView(); draw(); };
  $('#mSave').onclick = saveMap;
  initCanvas();
  if (id) await loadMap(id); else renderAll();
};
async function loadMap(id) { E.map = await api('GET', '/api/maps/' + id); E.sel = null; E.draw = []; E.bg = null; if (E.map.background) loadBg(E.map.background); setDirty(false); fitView(); renderAll(); }
function loadBg(url) { const i = new Image(); i.onload = () => { E.bg = i; draw(); }; i.src = url; }
function setTool(t) { E.tool = t; E.draw = []; E.linkA = null; $$('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t)); helpText(); draw(); }
function helpText() {
  const H = { select: 'Click a district to edit it. Drag empty space to pan, scroll to zoom.', draw: 'Click to place corners. Click the first corner (or press Enter) to finish. Esc cancels.', vertex: 'Drag corners of the selected district. Click an edge to add a corner, Shift-click a corner to delete it.', link: 'Click one district, then another, to connect or disconnect them. Links across water become bridges in 3D.', label: 'Click on water to add a label (rivers, harbors). Click a label to edit or remove it.' };
  $('#help').textContent = H[E.tool];
}
function renderAll() { renderLists(); renderProps(); setTool(E.tool); }
function zoneOf(id) { return E.map.zones.find((z) => z.id === id); }
function renderLists() {
  if (!E.map) return;
  $$('#mList .li').forEach((l) => l.classList.toggle('on', l.dataset.id === E.map.id));
  $('#zList').innerHTML = E.map.zones.map((z, i) => `<div class="row" style="margin-bottom:4px;gap:4px"><input type="color" value="${toHex(z.color)}" data-zi="${i}" data-k="color" style="width:34px"><input value="${esc(z.name)}" data-zi="${i}" data-k="name" style="flex:1;min-width:0"><input type="number" value="${z.bonus}" data-zi="${i}" data-k="bonus" style="width:52px" title="bonus troops"><button class="btn sm" data-zdel="${i}">✕</button></div>`).join('');
  $('#zList').oninput = (e) => { const i = e.target.dataset.zi; if (i === undefined) return; const k = e.target.dataset.k; E.map.zones[i][k] = k === 'bonus' ? +e.target.value : e.target.value; setDirty(); draw(); };
  $('#zList').onclick = (e) => { const i = e.target.dataset.zdel; if (i === undefined) return; const z = E.map.zones[i]; if (E.map.districts.some((d) => d.zone === z.id)) return toast('Move its districts to another zone first'); E.map.zones.splice(i, 1); setDirty(); renderLists(); };
  $('#dList').innerHTML = E.map.zones.map((z) => E.map.districts.filter((d) => d.zone === z.id).map((d) => `<div class="li ${d.id === E.sel ? 'on' : ''}" data-d="${d.id}" style="--c:${z.color}">${esc(d.name)}<small>★${d.worth || 1}</small></div>`).join('')).join('');
  $('#dList').onclick = (e) => { const li = e.target.closest('[data-d]'); if (li) { E.sel = li.dataset.d; renderAll(); } };
}
function toHex(c) { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; return x.fillStyle; }
function renderProps() {
  const P = $('#props'); const m = E.map; if (!m) { P.innerHTML = '<p class="note">Create or pick a map.</p>'; return; }
  const d = m.districts.find((x) => x.id === E.sel);
  if (!d) {
    P.innerHTML = `<h4>Map</h4><label class="f">Name<input id="pName" value="${esc(m.name)}"></label><label class="f">Subtitle<input id="pSub" value="${esc(m.subtitle || '')}"></label>
      <div class="grid2"><label class="f">Width<input type="number" id="pW" value="${m.width}"></label><label class="f">Height<input type="number" id="pH" value="${m.height}"></label></div>
      <h4>Background image</h4><p class="note">Upload a screenshot or scan of any map, then trace districts over it. It also shows faintly under the 3D board.</p>
      <div class="row"><button class="btn sm" id="pBg">Upload image</button>${m.background ? '<button class="btn sm" id="pBgX">Remove</button>' : ''}</div>
      <label class="f" style="margin-top:8px">Opacity in game<input type="range" min="0" max="1" step="0.05" id="pBgO" value="${m.bgOpacity ?? 0.35}"></label>
      <h4>Stats</h4><p class="note">${m.districts.length} districts · ${m.zones.length} zones · ${m.links.length} links · ${(m.bridges || []).length} bridges</p>
      <p class="note">Tip: every district needs at least one link, and the map plays best with 20–45 districts.</p>`;
    $('#pName').oninput = (e) => { m.name = e.target.value; setDirty(); };
    $('#pSub').oninput = (e) => { m.subtitle = e.target.value; setDirty(); };
    $('#pW').onchange = (e) => { m.width = +e.target.value; setDirty(); draw(); };
    $('#pH').onchange = (e) => { m.height = +e.target.value; setDirty(); draw(); };
    $('#pBgO').oninput = (e) => { m.bgOpacity = +e.target.value; setDirty(); };
    $('#pBg').onclick = async () => { const f = await pickFile('image/*'); if (!f) return; const url = await upload(f); m.background = url; const i = new Image(); i.onload = () => { E.bg = i; if (!m.districts.length) { m.width = 1000; m.height = Math.round(1000 * i.height / i.width); } fitView(); renderProps(); draw(); }; i.src = url; setDirty(); };
    if ($('#pBgX')) $('#pBgX').onclick = () => { m.background = null; E.bg = null; setDirty(); renderProps(); draw(); };
    return;
  }
  const nb = m.links.filter((l) => l.includes(d.id)).map((l) => (l[0] === d.id ? l[1] : l[0]));
  P.innerHTML = `<h4>District</h4><label class="f">Name<input id="dName" value="${esc(d.name)}"></label><div class="lbl" style="margin:-4px 0 8px">id: ${esc(d.id)}</div>
    <label class="f">Zone<select id="dZone">${m.zones.map((z) => `<option value="${z.id}" ${z.id === d.zone ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}</select></label>
    <div class="grid2"><label class="f">Worth (★ & troops)<input type="number" min="1" max="5" id="dWorth" value="${d.worth || 1}"></label>
    <label class="f">Starting structure<select id="dStart">${STRUCT.map((s) => `<option value="${s}" ${(m.start || {})[d.id] === s || (!s && !(m.start || {})[d.id]) ? 'selected' : ''}>${s || '— none —'}</option>`).join('')}</select></label></div>
    <label class="f">City density (0 rural → 1 downtown)<input type="range" min="0" max="1" step="0.05" id="dUrban" value="${d.urban ?? 0.5}"></label>
    <label class="f">Landmark<input id="dLm" value="${esc(d.landmark || '')}" placeholder="e.g. Rainbow Row"></label>
    <h4>Links (${nb.length})</h4><div class="list">${nb.map((n) => `<div class="li" data-un="${n}">${esc(m.districts.find((x) => x.id === n)?.name || n)}<small>✕ unlink</small></div>`).join('') || '<p class="note">No links — use the Link tool.</p>'}</div>
    <div class="row" style="margin-top:12px"><button class="btn sm" id="dDone">Done</button><button class="btn sm danger" id="dDel">Delete district</button></div>`;
  const ch = () => { setDirty(); renderLists(); draw(); };
  $('#dName').oninput = (e) => { d.name = e.target.value; ch(); };
  $('#dZone').onchange = (e) => { d.zone = e.target.value; ch(); };
  $('#dWorth').oninput = (e) => { d.worth = Math.max(1, +e.target.value || 1); ch(); };
  $('#dUrban').oninput = (e) => { d.urban = +e.target.value; setDirty(); };
  $('#dLm').oninput = (e) => { d.landmark = e.target.value || null; setDirty(); };
  $('#dStart').onchange = (e) => { m.start = m.start || {}; if (e.target.value) m.start[d.id] = e.target.value; else delete m.start[d.id]; setDirty(); };
  $('#dDone').onclick = () => { E.sel = null; renderAll(); };
  $('#dDel').onclick = () => { if (!confirm(`Delete ${d.name}?`)) return; m.districts = m.districts.filter((x) => x !== d); m.links = m.links.filter((l) => !l.includes(d.id)); delete (m.start || {})[d.id]; E.sel = null; setDirty(); renderAll(); };
  P.querySelector('.list').onclick = (e) => { const u = e.target.closest('[data-un]')?.dataset.un; if (!u) return; m.links = m.links.filter((l) => !(l.includes(d.id) && l.includes(u))); setDirty(); renderProps(); draw(); };
}

// ---------- canvas
let cv, g;
function initCanvas() {
  cv = $('#cv'); g = cv.getContext('2d');
  const ro = new ResizeObserver(() => { const r = cv.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio; draw(); }); ro.observe(cv);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const f = Math.exp(-e.deltaY * 0.0015); const p = mouse(e, true); E.view.x = p.sx - (p.sx - E.view.x) * f; E.view.y = p.sy - (p.sy - E.view.y) * f; E.view.s *= f; draw(); }, { passive: false });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove); addEventListener('pointerup', () => { if (E.drag?.vertex) setDirty(); E.drag = null; });
  addEventListener('keydown', (e) => { if (!E.map || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return; if (e.key === 'Enter' && E.tool === 'draw') finishDraw(); if (e.key === 'Escape') { E.draw = []; E.linkA = null; draw(); } });
}
function fitView() { if (!cv || !E.map) return; const r = cv.getBoundingClientRect(); const s = Math.min((r.width - 40) / E.map.width, (r.height - 90) / E.map.height); E.view = { s, x: (r.width - E.map.width * s) / 2, y: 50 }; }
function mouse(e, screen) { const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; return { sx, sy, x: (sx - E.view.x) / E.view.s, y: (sy - E.view.y) / E.view.s }; }
const T = (x, y) => [x * E.view.s + E.view.x, y * E.view.s + E.view.y];
function pip(x, y, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
const hitDistrict = (x, y) => [...E.map.districts].reverse().find((d) => d.poly.some((r) => pip(x, y, r)));
function segDist(px, py, [ax, ay], [bx, by]) { const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); }

function onDown(e) {
  if (!E.map) return; const p = mouse(e); const tol = 8 / E.view.s;
  if (e.button === 2 || e.button === 1) { E.drag = { pan: true, sx: p.sx, sy: p.sy, vx: E.view.x, vy: E.view.y }; return; }
  const d = E.map.districts.find((x) => x.id === E.sel);
  if (E.tool === 'draw') {
    if (E.draw.length >= 3 && Math.hypot(p.x - E.draw[0][0], p.y - E.draw[0][1]) < tol * 1.5) return finishDraw();
    E.draw.push([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]); return draw();
  }
  if (E.tool === 'vertex' && d) {
    for (const r of d.poly) for (let i = 0; i < r.length; i++) if (Math.hypot(p.x - r[i][0], p.y - r[i][1]) < tol) {
      if (e.shiftKey) { if (r.length > 3) { r.splice(i, 1); d.center = null; setDirty(); draw(); } return; }
      E.drag = { vertex: r[i] }; return;
    }
    for (const r of d.poly) for (let i = 0; i < r.length; i++) if (segDist(p.x, p.y, r[i], r[(i + 1) % r.length]) < tol) { const v = [p.x, p.y]; r.splice(i + 1, 0, v); E.drag = { vertex: v }; d.center = null; setDirty(); return draw(); }
  }
  if (E.tool === 'link') {
    const h = hitDistrict(p.x, p.y); if (!h) return;
    if (!E.linkA) { E.linkA = h.id; return draw(); }
    if (E.linkA !== h.id) { const k = [E.linkA, h.id].sort(); const i = E.map.links.findIndex((l) => l[0] === k[0] && l[1] === k[1]); if (i >= 0) E.map.links.splice(i, 1); else E.map.links.push(k); setDirty(); }
    E.linkA = null; renderProps(); return draw();
  }
  if (E.tool === 'label') {
    const L = E.map.labels = E.map.labels || [];
    const near = L.findIndex((l) => Math.hypot(l.x - p.x, l.y - p.y) < 25 / E.view.s);
    const txt = prompt(near >= 0 ? 'Edit label (empty = remove)' : 'Label text (e.g. ASHLEY RIVER)', near >= 0 ? L[near].text : '');
    if (txt === null) return;
    if (near >= 0) { if (!txt) L.splice(near, 1); else L[near].text = txt.toUpperCase(); }
    else if (txt) { const ang = +prompt('Angle in degrees (0 = flat)', '0') || 0; L.push({ text: txt.toUpperCase(), x: Math.round(p.x), y: Math.round(p.y), size: 0.8, angle: ang }); }
    setDirty(); return draw();
  }
  const h = hitDistrict(p.x, p.y);
  if (h) { E.sel = h.id; renderAll(); } else { if (E.sel) { E.sel = null; renderAll(); } E.drag = { pan: true, sx: p.sx, sy: p.sy, vx: E.view.x, vy: E.view.y }; }
}
function onMove(e) {
  const p = mouse(e); E.mouse = p;
  if (E.drag?.pan) { E.view.x = E.drag.vx + p.sx - E.drag.sx; E.view.y = E.drag.vy + p.sy - E.drag.sy; return draw(); }
  if (E.drag?.vertex) { E.drag.vertex[0] = Math.round(p.x * 10) / 10; E.drag.vertex[1] = Math.round(p.y * 10) / 10; const d = E.map.districts.find((x) => x.id === E.sel); if (d) d.center = null; return draw(); }
  if (E.tool === 'draw' && E.draw.length) draw();
}
function finishDraw() {
  if (E.draw.length < 3) return;
  const n = E.map.districts.length + 1; const name = prompt('District name', `District ${n}`) || `District ${n}`;
  let id = slug(name); while (E.map.districts.some((d) => d.id === id)) id += '_2';
  E.map.districts.push({ id, name, zone: E.map.zones[0]?.id, worth: 1, urban: 0.5, landmark: null, poly: [E.draw], center: null });
  E.draw = []; E.sel = id; setDirty(); renderAll();
}
function draw() {
  if (!g || !E.map) return; const m = E.map; const dpr = devicePixelRatio;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#03101e'; const [x0, y0] = T(0, 0), [x1, y1] = T(m.width, m.height); g.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (E.bg) { g.globalAlpha = 0.75; g.drawImage(E.bg, x0, y0, x1 - x0, y1 - y0); g.globalAlpha = 1; }
  g.strokeStyle = '#1d4562'; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.fillStyle = '#0c1b2b'; for (const r of m.showDecor ? m.decor?.land || [] : []) { g.beginPath(); r.forEach(([x, y], i) => (i ? g.lineTo(...T(x, y)) : g.moveTo(...T(x, y)))); g.fill(); }
  for (const d of m.districts) {
    const z = zoneOf(d.zone); g.beginPath(); for (const r of d.poly) { r.forEach(([x, y], i) => (i ? g.lineTo(...T(x, y)) : g.moveTo(...T(x, y)))); g.closePath(); }
    g.fillStyle = (z?.color || '#567') ; g.globalAlpha = d.id === E.sel ? 0.75 : E.linkA === d.id ? 0.9 : E.bg ? 0.4 : 0.55; g.fill(); g.globalAlpha = 1;
    g.lineWidth = d.id === E.sel ? 3 : 1.2; g.strokeStyle = d.id === E.sel ? '#fff' : 'rgba(255,255,255,0.6)'; g.stroke();
  }
  const cen = {}; for (const d of m.districts) cen[d.id] = d.center || centroid(d);
  const br = new Set((m.bridges || []).map((b) => [b[0], b[1]].sort().join('|')));
  for (const [a, b] of m.links) { if (!cen[a] || !cen[b]) continue; g.beginPath(); g.moveTo(...T(...cen[a])); g.lineTo(...T(...cen[b])); const isB = br.has([a, b].sort().join('|')); g.setLineDash(isB ? [6, 5] : []); g.strokeStyle = isB ? '#ffb43a' : 'rgba(10,20,30,0.7)'; g.lineWidth = isB ? 2 : 1.4; g.stroke(); g.setLineDash([]); }
  g.font = `600 ${Math.max(10, Math.min(15, 11 * E.view.s * 1.4))}px Rajdhani`; g.textAlign = 'center';
  for (const d of m.districts) { const [x, y] = T(...cen[d.id]); g.fillStyle = '#000'; g.fillText(d.name, x + 1, y + 1); g.fillStyle = '#fff'; g.fillText(d.name, x, y); }
  g.fillStyle = '#3db6ff'; g.font = '700 13px Rajdhani'; for (const l of m.labels || []) { g.save(); g.translate(...T(l.x, l.y)); g.rotate((l.angle || 0) * Math.PI / 180); g.fillText(l.text, 0, 0); g.restore(); }
  const d = m.districts.find((x) => x.id === E.sel);
  if (E.tool === 'vertex' && d) for (const r of d.poly) for (const v of r) { const [x, y] = T(...v); g.fillStyle = '#ffb43a'; g.fillRect(x - 4, y - 4, 8, 8); }
  if (E.draw.length) {
    g.beginPath(); E.draw.forEach(([x, y], i) => (i ? g.lineTo(...T(x, y)) : g.moveTo(...T(x, y)))); if (E.mouse) g.lineTo(E.mouse.sx, E.mouse.sy);
    g.strokeStyle = '#ffb43a'; g.lineWidth = 2; g.stroke(); for (const v of E.draw) { const [x, y] = T(...v); g.fillStyle = '#ffb43a'; g.fillRect(x - 3, y - 3, 6, 6); }
  }
}
function centroid(d) { const r = d.poly.reduce((a, b) => (b.length > a.length ? b : a), d.poly[0]); let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }
function bestCenter(d) { // a point well inside the largest ring (simple pole-of-inaccessibility search)
  const r = d.poly.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a), d.poly[0]);
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); const [a, b, c, e] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  let best = centroid(d), bd = -1;
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) { const x = a + (c - a) * i / 24, y = b + (e - b) * j / 24; if (!pip(x, y, r)) continue; let md = Infinity; for (let k = 0; k < r.length; k++) md = Math.min(md, segDist(x, y, r[k], r[(k + 1) % r.length])); if (md > bd) { bd = md; best = [x, y]; } }
  return best.map((v) => Math.round(v * 10) / 10);
}
function polyDist(A, B) { let md = Infinity; for (const ra of A.poly) for (const rb of B.poly) { for (const p of ra) for (let k = 0; k < rb.length; k++) md = Math.min(md, segDist(p[0], p[1], rb[k], rb[(k + 1) % rb.length])); for (const p of rb) for (let k = 0; k < ra.length; k++) md = Math.min(md, segDist(p[0], p[1], ra[k], ra[(k + 1) % ra.length])); } return md; }
function autoLink() { const D = E.map.districts; const have = new Set(E.map.links.map((l) => l.join('|'))); for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) { const k = [D[i].id, D[j].id].sort(); if (!have.has(k.join('|')) && polyDist(D[i], D[j]) < 5) { E.map.links.push(k); have.add(k.join('|')); } } }
async function saveMap() {
  const m = E.map; if (!m) return;
  if (m.districts.length < 2) return toast('A map needs at least 2 districts');
  const lonely = m.districts.filter((d) => !m.links.some((l) => l.includes(d.id)));
  if (lonely.length && !confirm(`${lonely.map((d) => d.name).join(', ')} ha${lonely.length > 1 ? 've' : 's'} no links and can never be attacked. Save anyway?`)) return;
  for (const d of m.districts) { if (!d.center) d.center = bestCenter(d); d.area = Math.round(d.poly.reduce((a, r) => a + ringArea(r), 0)); }
  const byId = Object.fromEntries(m.districts.map((d) => [d.id, d]));
  m.bridges = m.links.filter(([a, b]) => byId[a] && byId[b] && polyDist(byId[a], byId[b]) > 6).map(([a, b]) => { const old = (m.bridges || []).find((x) => [x[0], x[1]].sort().join() === [a, b].sort().join()); return [a, b, old?.[2] || 'Crossing']; });
  m.links = m.links.filter(([a, b]) => byId[a] && byId[b]);
  try { await api('PUT', '/api/maps/' + m.id, m); setDirty(false); toast(`Saved “${m.name}”`); const list = await api('GET', '/api/maps'); $('#mList').innerHTML = list.map((x) => `<div class="li ${x.id === m.id ? 'on' : ''}" data-id="${esc(x.id)}">${esc(x.name)}<small>${x.districts} dist</small></div>`).join(''); draw(); } catch (e) { toast('Save failed: ' + e.message); }
}

// ======================================================================= COMMANDERS
TABS.cmdrs = () => {
  const A = B.avatars; const P = B.powerups; const max = B.rules.maxPowerups || 3;
  const render = () => {
    $('#main').innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><p class="note">Each commander is one of your friends. Click a photo to replace it. Pick up to <b>${max}</b> power-ups each (blue = active ability, amber = passive). Change the limit in Rules.</p>
      <div class="row"><button class="btn sm" id="aAdd">+ Commander</button><button class="btn sm primary" id="aSave">Save commanders</button></div></div>
      <div class="cards">${A.map((a, i) => `<div class="ccard panel" style="--c:${a.color}" data-i="${i}">
        <div class="ph" data-photo style="background-image:url('${esc(a.photo)}')"><span>CHANGE PHOTO</span></div>
        <div><label class="f">Callsign<input data-k="callsign" value="${esc(a.callsign)}"></label><label class="f">Real name<input data-k="name" value="${esc(a.name || '')}" placeholder="optional"></label>
          <label class="f">Battle quote<input data-k="quote" value="${esc(a.quote || '')}"></label><div class="row"><label class="f">Color<input type="color" data-k="color" value="${toHex(a.color)}"></label><button class="btn sm danger" data-del style="margin-left:auto">Remove</button></div></div>
        <div style="grid-column:1/-1" class="pus">${Object.values(P).map((p) => `<span class="pu ${p.type} ${a.powerups.includes(p.id) ? 'on' : ''}" data-pu="${p.id}" title="${esc(p.desc)}">${badge(p.id, p.type === 'passive' ? '#ffb43a' : '#3fc4ff', 22, { passive: p.type === 'passive' })} ${esc(p.name)}</span>`).join('')}</div></div>`).join('')}</div>`;
    $('#aAdd').onclick = () => { A.push({ id: 'c' + Date.now().toString(36), name: '', callsign: 'RECRUIT', photo: '', color: '#3fc4ff', quote: '', powerups: [] }); setDirty(); render(); };
    $('#aSave').onclick = async () => { try { await api('PUT', '/api/avatars', A); setDirty(false); toast('Commanders saved'); } catch (e) { toast('Save failed: ' + e.message); } };
    $$('.ccard').forEach((c) => {
      const a = A[+c.dataset.i];
      c.oninput = (e) => { const k = e.target.dataset.k; if (!k) return; a[k] = k === 'callsign' ? e.target.value.toUpperCase() : e.target.value; if (k === 'color') c.style.setProperty('--c', a.color); setDirty(); };
      c.onclick = async (e) => {
        if (e.target.closest('[data-photo]')) { const f = await pickFile('image/*'); if (!f) return; a.photo = await upload(f); setDirty(); render(); toast('Photo uploaded — tip: a cut-out PNG (transparent background) looks best'); }
        if (e.target.closest('[data-del]')) { if (confirm(`Remove ${a.callsign}?`)) { A.splice(+c.dataset.i, 1); setDirty(); render(); } }
        const pu = e.target.closest('[data-pu]')?.dataset.pu;
        if (pu) { if (a.powerups.includes(pu)) a.powerups = a.powerups.filter((x) => x !== pu); else if (a.powerups.length >= max) return toast(`Max ${max} power-ups per commander`); else a.powerups.push(pu); setDirty(); render(); }
      };
    });
  };
  render();
};

// ======================================================================= POWER-UPS
TABS.powers = () => {
  const P = B.powerups;
  $('#main').innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><p class="note">Rename and retune each power. What a power <i>does</i> is set by the game; names, icons, descriptions, recharge times and phases are yours.</p><button class="btn sm primary" id="pSave">Save power-ups</button></div>
    <div class="panel" style="padding:10px"><table class="ed"><tr><th style="width:60px">Badge</th><th style="width:190px">Name</th><th>Description</th><th style="width:80px">Type</th><th style="width:90px">Recharge</th><th style="width:220px">Usable in</th></tr>
    ${Object.values(P).map((p) => `<tr data-id="${p.id}"><td>${badge(p.id, p.type === 'passive' ? '#ffb43a' : '#3fc4ff', 40, { passive: p.type === 'passive' })}</td><td><input data-k="name" value="${esc(p.name)}"></td><td><textarea data-k="desc" rows="2">${esc(p.desc || '')}</textarea></td><td class="mono">${p.type}</td>
      <td>${p.type === 'active' ? `<input type="number" min="0" max="9" data-k="cooldown" value="${p.cooldown ?? 3}">` : '—'}</td>
      <td>${p.type === 'active' ? ['deploy', 'attack', 'fortify'].map((ph) => `<label class="row" style="display:inline-flex;gap:3px;margin-right:6px;font:600 13px Rajdhani"><input type="checkbox" data-ph="${ph}" ${(p.phases || []).includes(ph) ? 'checked' : ''}>${ph}</label>`).join('') : '—'}</td></tr>`).join('')}</table></div>`;
  $('table.ed').oninput = (e) => { const tr = e.target.closest('tr'); const p = P[tr.dataset.id]; const k = e.target.dataset.k; if (k) p[k] = k === 'cooldown' ? +e.target.value : e.target.value; if (e.target.dataset.ph) p.phases = $$('[data-ph]', tr).filter((x) => x.checked).map((x) => x.dataset.ph); setDirty(); };
  $('#pSave').onclick = async () => { try { await api('PUT', '/api/powerups', P); setDirty(false); toast('Power-ups saved'); } catch (e) { toast('Save failed: ' + e.message); } };
};

// ======================================================================= RULES
TABS.rules = () => {
  const R = B.rules; for (const [k, v] of Object.entries(DEFAULT_RULES)) if (R[k] === undefined) R[k] = JSON.parse(JSON.stringify(v));
  const LABEL = { turnOrderBonus: 'Extra starting troops per seat ahead of last (evens out moving first)', starTroopsMax: 'Most troops from one star cash-in', abilityCooldown: 'Turns before a commander power recharges (1 = every turn)', incomeFrom: 'Base troops come from', events: 'Random location events (floods, fog, festivals…)', eventChance: 'Chance of an event each round (0 to 1)', minReinforce: 'Minimum reinforcements', worthDivisor: 'Districts held per base troop', townHallTroops: 'Troops per Town Hall', starTroopsStep: 'Extra troops per star beyond the table', captureStarsPerTurn: 'Most stars from captures per turn', starsLostPerDistrict: 'Stars lost when a district of yours falls', dieMax: 'Highest a die can reach (6 + 1 = 6)', townHallsToWin: 'Default Town Halls to win (0 = domination)', outlawBonus: 'Bounty prize (stars)', outlawPerCapture: 'Extra stars per Outlaw district', mayorTax: 'Mayor tax (stars)', commanderBonus: 'Commander die bonus', bunkerBonus: 'Bunker defense bonus', townHallDefense: 'Town Hall defense bonus', maxDieMod: 'Max bonus on one die', siloRange: 'Rocket silo range (hops)', startStars: 'Starting stars', commanderKillStars: 'Stars for downing a commander', maxPowerups: 'Max power-ups per commander', startingTownHall: 'Everyone starts with a Town Hall' };
  const num = (k, v, path) => k === 'incomeFrom' ? `<label class="f">${esc(LABEL[k])}<select data-path="${path}" data-str><option value="districts" ${v !== 'worth' ? 'selected' : ''}>Number of districts held</option><option value="worth" ${v === 'worth' ? 'selected' : ''}>Total ★ worth of districts</option></select></label>`
    : `<label class="f">${esc(LABEL[k] || k)}<input type="${typeof v === 'boolean' ? 'checkbox' : 'number'}" ${k === 'eventChance' ? 'step="0.05" min="0" max="1"' : ''} data-path="${path}" ${typeof v === 'boolean' ? (v ? 'checked' : '') : `value="${v}"`}></label>`;
  $('#main').innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><p class="note">House rules. These apply to new campaigns.</p><div class="row"><button class="btn sm" id="rReset">Restore defaults</button><button class="btn sm primary" id="rSave">Save rules</button></div></div>
    <div class="panel"><div class="ptitle">General</div><div class="rules">${Object.entries(R).filter(([, v]) => typeof v !== 'object').map(([k, v]) => num(k, v, k)).join('')}</div>
    <div class="ptitle">Cash in stars for troops · troops for spending this many stars at once</div><div class="rules">${R.starTroops.map((v, i) => i ? `<label class="f">${i}★<input type="number" data-path="starTroops.${i}" value="${v}"></label>` : '').join('')}</div>
    <div class="ptitle">Star prices</div><div class="rules">${Object.entries(R.costs).map(([k, v]) => `<label class="f">${esc(k)}<input type="number" data-path="costs.${k}" value="${v}"></label>`).join('')}</div>
    <div class="ptitle">Starting troops by number of players</div><div class="rules">${Object.entries(R.startingTroops).map(([k, v]) => `<label class="f">${k} players<input type="number" data-path="startingTroops.${k}" value="${v}"></label>`).join('')}</div></div>`;
  $('#main').oninput = $('#main').onchange = (e) => { const p = e.target.dataset.path; if (!p) return; const [a, b] = p.split('.'); const v = e.target.type === 'checkbox' ? e.target.checked : 'str' in e.target.dataset ? e.target.value : +e.target.value; if (b !== undefined) R[a][Array.isArray(R[a]) ? +b : b] = v; else R[a] = v; setDirty(); };
  $('#rSave').onclick = async () => { try { await api('PUT', '/api/rules', R); setDirty(false); toast('Rules saved'); } catch (e) { toast('Save failed: ' + e.message); } };
  $('#rReset').onclick = () => { if (!confirm('Restore all default rules?')) return; B.rules = JSON.parse(JSON.stringify(DEFAULT_RULES)); setDirty(); TABS.rules(); };
};

boot();
