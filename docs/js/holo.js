// Hologram projector: click a territory and a rotating holographic model of it appears in the Intel
// panel: its city blocks, structure, army and commander. Also renders structure holograms for the shop.
import * as THREE from 'three';
import { kinds as buildingKinds, landmarkGeo } from './styles.js';

const VERT = `varying vec3 vN; varying vec3 vV; varying float vY;
  void main(){ vec4 p = vec4(position,1.0); vec3 n = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
  #endif
  vec4 w = modelMatrix * p; vY = w.y; vN = normalize(mat3(modelMatrix) * n); vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = `uniform vec3 uC; uniform float uT; uniform float uA; varying vec3 vN; varying vec3 vV; varying float vY;
  void main(){ float f = pow(1.0 - abs(dot(normalize(vN), vV)), 2.0);
    float scan = 0.55 + 0.45 * sin(vY * 9.0 - uT * 4.0);
    float flick = 0.92 + 0.08 * sin(uT * 37.0) * sin(uT * 11.0);
    vec3 c = uC * (0.35 + 1.4 * f) * scan * flick + vec3(0.15) * f;
    gl_FragColor = vec4(c, (0.18 + 0.7 * f) * uA * flick); }`;

export class HoloProjector {
  constructor(war) {
    this.war = war; this.visible = false;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'holo-canvas';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(34, 1.4, 0.1, 200);
    this.camera.position.set(0, 13, 21); this.camera.lookAt(0, 2.2, 0);
    this.mats = new Set(); this.t = 0; this.clock = new THREE.Clock();
    const loop = () => { requestAnimationFrame(loop); if (!this.visible || !this.model) return; const dt = Math.min(0.05, this.clock.getDelta()); this.t += dt;
      this.model.rotation.y += dt * 0.35; for (const m of this.mats) m.uniforms.uT.value = this.t; this.renderer.render(this.scene, this.camera); };
    loop();
  }
  holoMat(color, a = 1) { const m = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(color) }, uT: { value: 0 }, uA: { value: a } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); this.mats.add(m); return m; }
  lineMat(color) { return new THREE.LineBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }); }
  // convert one of the war-room models (structures, tanks) into hologram materials
  holoize(group, color) {
    const hm = this.holoMat(color), lm = this.lineMat(color);
    group.traverse((o) => { if (o.isLineSegments || o.isLine) o.material = lm; else if (o.isMesh) o.material = hm; else if (o.isSprite) { o.material = o.material.clone(); o.material.color = new THREE.Color(color); } });
    return group;
  }
  mount(el, w = 276, h = 190) { if (this.canvas.parentNode !== el) el.appendChild(this.canvas); if (this.w !== w || this.h !== h) { this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h; } }
  clear() { if (this.model) { this.scene.remove(this.model); this.model.traverse((o) => { o.geometry?.dispose(); }); this.model = null; } this.mats.clear(); }
  hide() { this.visible = false; this.key = null; }

  base(group, color, R) { // projector emitter under the model
    const lm = this.lineMat(color);
    for (const r of [R * 0.55, R * 0.8, R]) { const pts = []; for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, -0.05, Math.sin(a) * r)); } group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lm)); }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.95, R * 0.35, 3.2, 40, 1, true), this.holoMat(color, 0.25)); beam.position.y = -1.7; group.add(beam);
  }

  show(id, game, portraitTex) {
    const st = game.s; const D = st.d[id]; if (!D) return this.hide();
    const owner = st.players[D.owner]; const color = owner?.color || '#3fc4ff';
    const cmd = game.commanderAt(id);
    const key = [id, D.owner, D.st, Math.min(3, Math.ceil(D.troops / 4)), cmd?.id].join('|');
    this.visible = true; if (key === this.key) return; this.key = key;
    this.clear();
    const W = this.war; const dd = W.dist[id].d; const g = new THREE.Group();
    const [x0, y0, x1, y1] = W.dist[id].bbox; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; const s = 13 / Math.max(x1 - x0, y1 - y0, 1);
    const shapes = dd.poly.map((r) => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2((x - cx) * s, (y - cy) * s))));
    const geo = new THREE.ExtrudeGeometry(shapes, { depth: 0.7, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, 0.7, 0);
    g.add(new THREE.Mesh(geo, this.holoMat(color, 0.8)));
    g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), this.lineMat(color)));
    // city blocks
    const items = (W.bItems || []).filter((b) => b.d === id);
    // the landmark replaces the tallest building in its district (so it stands on real ground inside the outline)
    const lmItem = dd.landmark && items.length ? items.reduce((a, b) => (b.h > a.h ? b : a)) : null;
    if (items.length) {
      const KG = buildingKinds(); const byKind = {};
      for (const it of items) if (it !== lmItem) (byKind[it.kind || 'box'] = byKind[it.kind || 'box'] || []).push(it);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const k = s / 0.2; // building sizes are in world units (0.2 per map unit)
      const mat = this.holoMat(color, 0.9);
      for (const [kind, list] of Object.entries(byKind)) {
        const inst = new THREE.InstancedMesh(KG[kind] || KG.box, mat, list.length);
        list.forEach((it, i) => { P.set((it.x - cx) * s, 0.7, (it.y - cy) * s); Q.setFromAxisAngle(up, it.r); S.set(it.w * k, Math.min(7, it.h * k * 1.2), it.l * k); M.compose(P, Q, S); inst.setMatrixAt(i, M); });
        g.add(inst);
      }
    }
    if (dd.landmark) {
      const lg = landmarkGeo(dd.landmark, W.map?.style); const lm = new THREE.Mesh(lg, this.holoMat('#ffe7a8', 1.0));
      lm.add(new THREE.LineSegments(new THREE.EdgesGeometry(lg, 30), this.lineMat('#ffe7a8')));
      const at = lmItem ? [(lmItem.x - cx) * s, (lmItem.y - cy) * s] : [(dd.center[0] - cx) * s - 2.4, (dd.center[1] - cy) * s - 1.8];
      lm.scale.setScalar(Math.max(0.9, Math.min(1.6, s * 0.9))); lm.position.set(at[0], 0.7, at[1]); lm.rotation.y = lmItem ? lmItem.r : 0.4;
      g.add(lm); this.landmark = lm;
    }
    // structure, army, commander
    const c0 = new THREE.Vector3((dd.center[0] - cx) * s, 0.7, (dd.center[1] - cy) * s); const ms = Math.max(1, Math.min(2, s / 0.2));
    if (D.st) { const m = this.holoize(W.makeStructure(D.st, color), D.st === 'townhall' ? '#ffd27a' : color); const off = W.structOffset(id); m.scale.setScalar(ms * 1.1); m.position.set(c0.x + off.x * ms, 0.7, c0.z + off.z * ms); g.add(m); }
    const tier = D.troops >= 10 ? 3 : D.troops >= 5 ? 2 : 1;
    const army = this.holoize(W.makeArmy(tier, color), color); army.scale.setScalar(ms); army.position.copy(c0); g.add(army);
    if (cmd && portraitTex?.[cmd.id]) {
      const tex = portraitTex[cmd.id]; const asp = tex.image.width / tex.image.height;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.center.set(0.5, 0); sp.scale.set(5.5 * asp, 5.5, 1); sp.position.set(c0.x - 2.6, 1.2, c0.z - 1.2); g.add(sp);
    }
    this.base(g, color, 8.2);
    g.position.y = 0.6; this.model = g; this.scene.add(g);
  }

  // one-off hologram picture of a structure (shop cards)
  snapshot(kind, color = '#3fc4ff', w = 150, h = 110) {
    const prevVis = this.visible, prevModel = this.model, prevKey = this.key, prevW = this.w, prevH = this.h;
    if (prevModel) this.scene.remove(prevModel);
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const g = new THREE.Group(); const m = this.holoize(this.war.makeStructure(kind, color), kind === 'townhall' ? '#ffd27a' : color); m.scale.setScalar(2.4); m.position.y = 0.2; g.add(m);
    this.base(g, color, 6); g.rotation.y = 0.6; g.position.y = 0.2; this.scene.add(g);
    for (const mm of this.mats) mm.uniforms.uT.value = 1.3;
    this.camera.position.set(0, 9, 17); this.camera.lookAt(0, 3, 0);
    this.renderer.render(this.scene, this.camera); const url = this.canvas.toDataURL('image/png');
    this.scene.remove(g); g.traverse((o) => o.geometry?.dispose());
    this.camera.position.set(0, 13, 21); this.camera.lookAt(0, 2.2, 0);
    if (prevW) { this.renderer.setSize(prevW, prevH); this.camera.aspect = prevW / prevH; this.camera.updateProjectionMatrix(); }
    if (prevModel) this.scene.add(prevModel); this.visible = prevVis; this.key = prevKey;
    return url;
  }
}

// ======================================================================================
// Battle stage: the hologram battlefield inside the dice theater. Two armies face off, commanders
// stand behind them, structures and fortifications appear, and every casualty explodes.
const glowTex = (() => { let t = null; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); t = new THREE.CanvasTexture(c); return t; }; })();
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

export class BattleStage extends HoloProjector {
  constructor(war) {
    super(war);
    this.canvas.className = 'stage-canvas'; this.camera.fov = 34; this.camera.position.set(0, 10, 20.5); this.camera.lookAt(0, 1.4, 0);
    this.tweens = []; this.sideX = { L: -1, R: 1 };
    const loop = () => { requestAnimationFrame(loop); if (!this.active) return; const dt = Math.min(0.05, this.clk.getDelta()) * (this.speed?.() || 1); this.t += dt;
      for (const m of this.mats) m.uniforms.uT.value = this.t;
      for (let i = this.tweens.length - 1; i >= 0; i--) { const w = this.tweens[i]; w.e += dt; const k = Math.min(1, w.e / w.d); w.f(k, dt); if (k >= 1) { this.tweens.splice(i, 1); w.done?.(); } }
      for (const s of Object.values(this.sides || {})) for (const u of s.units) { if (!u.dead) u.g.position.y = u.baseY + Math.sin(this.t * 3 + u.ph) * 0.04; }
      this.renderer.render(this.scene, this.camera); };
    this.clk = new THREE.Clock(); loop();
  }
  tw(d, f) { return new Promise((res) => this.tweens.push({ e: 0, d, f, done: res })); }
  wait(s) { return this.tw(s, () => {}); }
  stop() { this.active = false; }
  reset() { if (this.root) { this.scene.remove(this.root); this.root.traverse((o) => o.geometry?.dispose()); } this.mats.clear(); this.tweens = []; this.root = new THREE.Group(); this.scene.add(this.root); this.sides = {}; }
  sprite(color, size = 1) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(size); return s; }

  // side: { color, troops, structure, cmdTex, cmdHere, sandbags, highGround }
  setup(L, R) {
    this.reset(); this.active = true; this.clk.getDelta();
    const root = this.root; const lm = this.lineMat('#3fc4ff');
    // floor grid + center line
    const grid = new THREE.GridHelper(40, 40, 0x1d6fa8, 0x0d3555); grid.material.transparent = true; grid.material.opacity = 0.35; grid.position.y = -0.02; root.add(grid);
    const mid = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 9), new THREE.MeshBasicMaterial({ color: '#ffb43a', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false })); mid.rotation.x = -Math.PI / 2; root.add(mid);
    for (const [k, S] of [['L', L], ['R', R]]) if (S) this.buildSide(k, S);
    void lm;
  }
  buildSide(k, S) {
    const sx = this.sideX[k]; const g = new THREE.Group(); this.root.add(g);
    const side = { k, sx, color: S.color, troops: S.troops, units: [], group: g, S };
    this.sides[k] = side;
    // pad
    const lm = this.lineMat(S.color);
    for (const r of [4.6, 5.4]) { const pts = []; for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; pts.push(new THREE.Vector3(sx * 8 + Math.cos(a) * r, 0.01, Math.sin(a) * r * 0.75)); } g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lm)); }
    side.y0 = 0;
    if (S.highGround) this.platform(side, true);
    const n = Math.max(0, Math.min(10, S.troops));
    for (let i = 0; i < n; i++) this.addUnit(side, i, false);
    if (S.structure) { const m = this.holoize(this.war.makeStructure(S.structure, S.color), S.structure === 'townhall' ? '#ffd27a' : S.color); m.scale.setScalar(1.25); m.position.set(sx * 12.3, 0, -2.6); m.rotation.y = -sx * 0.5; g.add(m); side.structure = m; }
    if (S.sandbags) this.sandbags(side, true);
    if (S.cmdTex) {
      const asp = S.cmdTex.image.width / S.cmdTex.image.height;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.cmdTex, transparent: true, depthWrite: false, opacity: S.cmdHere ? 1 : 0.5 }));
      sp.center.set(0.5, 0); sp.scale.set(7 * asp, 7, 1); sp.position.set(sx * 14.6, 0.2, 1.2); g.add(sp); side.cmd = sp;
      if (S.cmdHere) { const b = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 0.3, 6), this.holoMat(S.color, 1)); b.position.set(sx * 14.6, 0.1, 1.2); g.add(b); side.cmdBase = b; }
    }
  }
  slot(side, i) { const col = i % 5, row = Math.floor(i / 5); return new THREE.Vector3(side.sx * (4.6 + col * 1.75 + row * 0.6), side.y0, (row - 0.5) * 2.6 + (col % 2) * 0.5 - 0.2); }
  addUnit(side, i, warp) {
    const t = this.holoize(this.war.makeTank(side.color), side.color); t.scale.setScalar(0.62); const p = this.slot(side, i);
    t.position.copy(p); t.rotation.y = side.sx > 0 ? Math.PI : 0; side.group.add(t);
    const u = { g: t, baseY: p.y, ph: Math.random() * 6 }; side.units.push(u);
    if (warp) { t.scale.setScalar(0.01); const beam = this.sprite(side.color, 1); beam.scale.set(1.2, 8, 1); beam.position.set(p.x, 4, p.z); this.root.add(beam);
      this.tw(0.6, (k) => { t.scale.setScalar(0.62 * easeOut(k)); beam.material.opacity = 1 - k; }).then(() => this.root.remove(beam)); }
    return u;
  }
  alive(side) { return side.units.filter((u) => !u.dead); }
  boom(pos, scale = 1, color = '#ffb060') {
    const s = this.sprite(color, 0.5); s.position.copy(pos); this.root.add(s);
    const n = 14, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { arr.set([pos.x, pos.y, pos.z], i * 3); vel.push(new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 6 + 2, (Math.random() - 0.5) * 6).multiplyScalar(scale)); }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.35 * scale, map: glowTex(), color: '#ffd090', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.root.add(pts);
    this.tw(0.55, (k) => { s.scale.setScalar(scale * (0.6 + 4 * easeOut(k))); s.material.opacity = 1 - k; }).then(() => this.root.remove(s));
    this.tw(0.8, (k, dt) => { const a = geo.attributes.position; for (let i = 0; i < n; i++) { vel[i].y -= 18 * dt; a.setXYZ(i, a.getX(i) + vel[i].x * dt, Math.max(0, a.getY(i) + vel[i].y * dt), a.getZ(i) + vel[i].z * dt); } a.needsUpdate = true; pts.material.opacity = 1 - k; }).then(() => this.root.remove(pts));
  }
  // one troop lost: a unit explodes (and vanishes once the army is smaller than the formation)
  damage(side) {
    side.troops = Math.max(0, side.troops - 1); this.onCount?.(side.k, side.troops);
    const al = this.alive(side); if (!al.length) return;
    const u = al[Math.floor(Math.random() * al.length)]; const p = u.g.position.clone().setY(0.6);
    this.boom(p, 1, '#ffb060');
    if (al.length > side.troops) { u.dead = true; this.tw(0.4, (k) => { u.g.scale.setScalar(0.62 * (1 - k)); u.g.rotation.z = k * 0.8 * side.sx; }).then(() => side.group.remove(u.g)); }
  }
  shot(from, to, color, delay = 0, arc = 1.4) {
    return new Promise((res) => setTimeout(() => {
      const A = from.clone().setY(0.9), B = to.clone().setY(0.6); const mid = A.clone().lerp(B, 0.5); mid.y += arc;
      const c = new THREE.QuadraticBezierCurve3(A, mid, B); const s = this.sprite(color, 0.8); this.root.add(s);
      const flash = this.sprite('#ffffff', 1.4); flash.position.copy(A); this.root.add(flash);
      this.tw(0.12, (k) => { flash.material.opacity = 1 - k; }).then(() => this.root.remove(flash));
      this.tw(0.32, (k) => { s.position.copy(c.getPoint(k)); }).then(() => { this.root.remove(s); res(B); });
    }, delay / (this.speed?.() || 1)));
  }
  pick(side) { const al = this.alive(side); return al.length ? al[Math.floor(Math.random() * al.length)].g.position.clone() : new THREE.Vector3(side.sx * 6, 0, 0); }
  // a round of fire: hits on the target side, blocked shots stopped by a shield
  async volley(fromK, toK, hits, blocked = 0) {
    const F = this.sides[fromK], T = this.sides[toK]; if (!F || !T) return;
    const jobs = [];
    for (let i = 0; i < hits + blocked; i++) {
      const isBlock = i >= hits;
      jobs.push(this.shot(this.pick(F), isBlock ? new THREE.Vector3(T.sx * 3.4, 0.8, (Math.random() - 0.5) * 3) : this.pick(T), F.color, i * 110).then((p) => {
        if (isBlock) { this.shield(T, 0.5); this.boom(p, 0.5, '#9fe6ff'); } else this.damage(T);
      }));
    }
    await Promise.all(jobs);
  }
  shield(side, dur = 0.9) {
    const geo = new THREE.SphereGeometry(4.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2); const m = new THREE.Mesh(geo, this.holoMat('#9fe6ff', 1)); m.position.set(side.sx * 7.4, 0, 0); m.scale.set(0.5, 0.75, 1); this.root.add(m);
    return this.tw(dur, (k) => { m.material.uniforms.uA.value = Math.sin(k * Math.PI) * 1.4; }).then(() => this.root.remove(m));
  }
  platform(side, instant) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.4, 0.9, 6), this.holoMat(side.color, 0.9)); m.position.set(side.sx * 8, -0.45, 0); m.scale.z = 0.75; side.group.add(m);
    const up = (k) => { m.position.y = lerp(-0.45, 0.45, k); side.y0 = lerp(0, 0.9, k); for (const u of side.units) { u.baseY = side.y0; } };
    if (instant) { up(1); return Promise.resolve(); } return this.tw(0.7, (k) => up(easeOut(k)));
  }
  sandbags(side, instant) {
    const g = new THREE.Group(); const hm = this.holoMat('#d9c28a', 1);
    for (let i = 0; i < 7; i++) for (let j = 0; j < 2; j++) { const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 3, 6), hm); b.rotation.z = Math.PI / 2; b.rotation.y = Math.PI / 2; b.position.set(side.sx * 3.5, 0.3 + j * 0.5, -3 + i * 1 + j * 0.5); g.add(b); }
    side.group.add(g);
    if (instant) return Promise.resolve(); g.position.y = -1.4; return this.tw(0.6, (k) => { g.position.y = lerp(-1.4, 0, easeOut(k)); });
  }
  sparkle(side, color, n = 18, height = 4) {
    const jobs = []; for (let i = 0; i < n; i++) { const s = this.sprite(color, 0.5); const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 4; s.position.set(side.sx * 7.2 + Math.cos(a) * r, 0.2, Math.sin(a) * r * 0.7); this.root.add(s);
      jobs.push(this.tw(0.9 + Math.random() * 0.5, (k) => { s.position.y = 0.2 + k * height; s.material.opacity = 1 - k; }).then(() => this.root.remove(s))); }
    return Promise.all(jobs);
  }
  pulse(side, color = '#ffd27a') { // commander beam flare
    const b = this.sprite(side.color, 1); b.scale.set(3, 12, 1); b.position.set(side.sx * 14.6, 5, 1.2); this.root.add(b);
    if (side.cmd) { const s0 = side.cmd.scale.clone(); this.tw(0.6, (k) => { const f = 1 + Math.sin(k * Math.PI) * 0.12; side.cmd.scale.set(s0.x * f, s0.y * f, 1); }); }
    return this.tw(0.7, (k) => { b.material.opacity = Math.sin(k * Math.PI); }).then(() => this.root.remove(b));
  }
  async advance(fromK) { // attackers roll forward to take the district
    const S = this.sides[fromK], T = this.sides[fromK === 'L' ? 'R' : 'L']; if (!S || !T) return;
    for (const u of T.units) if (!u.dead) { u.dead = true; T.group.remove(u.g); }
    if (T.structure) T.structure.traverse((o) => { if (o.material?.uniforms?.uC) o.material.uniforms.uC.value = new THREE.Color(S.color); });
    const al = this.alive(S); const start = al.map((u) => u.g.position.x); const dx = (T.sx - S.sx) * 8 * 0.85;
    await this.tw(0.8, (k) => al.forEach((u, i) => { u.g.position.x = start[i] + dx * easeOut(k); }));
  }

  // -------------------------------------------------------------- ability scenes
  async ability(id, e) {
    const L = this.sides.L, R = this.sides.R;
    switch (id) {
      case 'commander': return this.pulse(L);
      case 'loaded_dice': return Promise.all([this.sparkle(L, '#ffd27a', 22), this.pulse(L)]);
      case 'bunker': case 'townhall': { const side = e?.side ? this.sides[e.side] : R; if (!side?.structure) return this.shield(side, 0.8); const s = side.structure; const s0 = s.scale.x; return this.tw(0.6, (k) => s.scale.setScalar(s0 * (1 + Math.sin(k * Math.PI) * 0.25))).then(() => this.shield(side, 0.6)); }
      case 'sandbags': return this.sandbags(e?.side ? this.sides[e.side] : R, false);
      case 'iron_curtain': return this.platform(e?.side ? this.sides[e.side] : R, false);
      case 'second_strike': { const F = e?.side ? this.sides[e.side] : L; return this.sparkle(F, '#ffffff', 10, 2); }
      case 'deflector': return this.shield(e?.side ? this.sides[e.side] : R, 1);
      case 'mortar': {
        const kills = e?.kills ?? 2; const jobs = [];
        for (let i = 0; i < 3; i++) jobs.push(this.shot(new THREE.Vector3(L.sx * 9, 1, 0), i < kills ? this.pick(R) : new THREE.Vector3(R.sx * (4 + Math.random() * 6), 0, (Math.random() - 0.5) * 6), '#ff8a3a', i * 260, 7).then((p) => { if (i < kills) this.damage(R); else this.boom(p, 0.7); }));
        return Promise.all(jobs);
      }
      case 'paradrop': {
        const jobs = []; for (let i = 0; i < 4; i++) { const g = new THREE.Group(); const can = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), this.holoMat(L.color, 1)); can.position.y = 1.1; g.add(can);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.4), this.holoMat(L.color, 1)); g.add(box); const x = (R ? R.sx : 1) * (4 + i * 1.6), z = (i % 2 - 0.5) * 2.4; g.position.set(x, 9, z); this.root.add(g);
          jobs.push(this.tw(1.2 + i * 0.15, (k) => { g.position.y = lerp(9, 0.3, easeOut(k)); g.rotation.z = Math.sin(k * 8) * 0.15; }).then(() => { can.visible = false; this.boom(g.position.clone(), 0.4, L.color); })); }
        return Promise.all(jobs);
      }
      case 'sabotage': {
        if (!R?.structure) return this.boom(new THREE.Vector3(R.sx * 12, 1, -2.6), 2);
        const s = R.structure; for (let i = 0; i < 5; i++) { setTimeout(() => this.boom(s.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2)), 0.5, '#ffd27a'), i * 120); }
        await this.wait(0.7); this.boom(s.position.clone().setY(1.5), 2.6); return this.tw(0.5, (k) => s.scale.setScalar(1.25 * (1 - k)));
      }
      case 'rally': { const base = this.alive(L).length; const jobs = []; for (let i = 0; i < 4; i++) jobs.push(this.wait(i * 0.18).then(() => { L.troops++; this.onCount?.('L', L.troops); if (base + i < 10) this.addUnit(L, base + i, true); })); await Promise.all(jobs); return this.wait(0.6); }
      case 'defection': {
        const al = this.alive(R).slice(0, 2); const jobs = [];
        al.forEach((u, i) => { u.dead = true; const p0 = u.g.position.clone(); const tgt = this.slot(L, Math.min(9, this.alive(L).length + i)); R.troops--; this.onCount?.('R', R.troops);
          jobs.push(this.tw(1.1, (k) => { u.g.position.set(lerp(p0.x, tgt.x, easeOut(k)), Math.sin(k * Math.PI) * 2.4, lerp(p0.z, tgt.z, easeOut(k))); u.g.rotation.y = lerp(Math.PI, 0, k); }).then(() => { R.group.remove(u.g); L.troops++; this.onCount?.('L', L.troops); this.addUnit(L, Math.min(9, this.alive(L).length), true); })); });
        return Promise.all(jobs);
      }
      case 'airlift': {
        const heli = new THREE.Group(); const hm = this.holoMat(L.color, 1);
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.6, 4, 8), hm); body.rotation.z = Math.PI / 2; heli.add(body);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 0.25), hm); tail.position.x = -1.9; heli.add(tail);
        const rotor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.05, 0.25), hm); rotor.position.y = 0.85; heli.add(rotor);
        heli.position.set(L.sx * 8, 6, 0); this.root.add(heli); const n = e?.n || 3;
        await this.tw(1.6, (k) => { heli.position.x = lerp(L.sx * 8, (R ? R.sx : 1) * 8, k); heli.position.y = 6 + Math.sin(k * Math.PI) * 1.2; rotor.rotation.y += 0.9; });
        for (let i = 0; i < Math.min(4, n); i++) { L.troops = Math.max(0, L.troops - 1); this.onCount?.('L', L.troops); const al = this.alive(L); if (al.length > L.troops && al.length) { const u = al[al.length - 1]; u.dead = true; L.group.remove(u.g); }
          if (R) { R.troops++; this.onCount?.('R', R.troops); if (this.alive(R).length < 10) this.addUnit(R, this.alive(R).length, true); } }
        if (n > 4) { L.troops = Math.max(0, L.troops - (n - 4)); if (R) R.troops += n - 4; this.onCount?.('L', L.troops); if (R) this.onCount?.('R', R.troops); }
        await this.tw(0.6, (k) => { heli.position.y = 6 + k * 6; rotor.rotation.y += 0.9; }); this.root.remove(heli); return;
      }
      case 'wildcard': {
        const cup = new THREE.Group(); const hm = this.holoMat('#ff6a3a', 1);
        const c = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 2.6, 16, 1, true), hm); cup.add(c); const lid = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 16), hm); lid.position.y = 1.35; cup.add(lid);
        const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), hm); straw.position.set(0.3, 2.2, 0); straw.rotation.z = -0.3; cup.add(straw);
        cup.position.set(0, 2.5, 2); this.root.add(cup);
        await this.tw(1.4, (k) => { cup.rotation.y = k * 12; cup.position.y = 2.5 + Math.sin(k * Math.PI) * 1.2; });
        this.root.remove(cup); this.boom(new THREE.Vector3(0, 3, 2), 1.6, '#ffd27a');
        const pick = e?.pick; if (pick === 'rally' || pick === 'troops') return this.ability('rally', e); if (pick === 'loaded') return this.ability('loaded_dice', e); if (pick === 'dig') return this.sandbags(L, false); return this.sparkle(L, '#ffd27a', 24);
      }
      default: return this.sparkle(L, '#ffffff', 12);
    }
  }
}
