// Full-screen dice: real 3D cubes thrown across the whole screen, bouncing and tumbling until they
// settle on the rolled values, then flying into their slots in the battle panel.
// The motion is scripted rather than simulated, so each die always lands on the value the engine rolled.
import * as THREE from 'three';

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
// BoxGeometry material order: +x, -x, +y, -y, +z, -z. +y faces up at rest, so it carries the rolled value.
const LAYOUT = (v) => { const opp = 7 - v; const rest = [1, 2, 3, 4, 5, 6].filter((n) => n !== v && n !== opp); return [rest[0], 7 - rest[0], v, opp, rest[1], 7 - rest[1]]; };
const ease = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

function roundedCube(size, r, seg = 5) {
  const g = new THREE.BoxGeometry(size, size, size, seg, seg, seg); const h = size / 2 - r;
  const p = g.attributes.position, n = g.attributes.normal; const v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); c.set(THREE.MathUtils.clamp(v.x, -h, h), THREE.MathUtils.clamp(v.y, -h, h), THREE.MathUtils.clamp(v.z, -h, h));
    d.subVectors(v, c); if (d.lengthSq() < 1e-9) continue; d.normalize(); v.copy(c).addScaledVector(d, r); p.setXYZ(i, v.x, v.y, v.z); n.setXYZ(i, d.x, d.y, d.z);
  }
  return g;
}

export class ScreenDice {
  constructor({ speed }) {
    this.speed = speed || (() => 1);
    this.cv = document.createElement('canvas'); this.cv.className = 'screen-dice'; document.body.appendChild(this.cv);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.cv, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a4f66', 1.6));
    const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(-300, 900, -500); this.scene.add(key);
    const rim = new THREE.DirectionalLight('#7fd4ff', 0.8); rim.position.set(400, 300, 600); this.scene.add(rim);
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); this.ray = new THREE.Raycaster();
    this.tex = {}; this.dice = []; this.running = false;
    this.shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const W = innerWidth, H = innerHeight; this.W = W; this.H = H; this.renderer.setSize(W, H, false);
    Object.assign(this.camera, { left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2 });
    // tilted a little off vertical so the dice read as cubes, not flat squares
    this.camera.position.set(0, 1600, 1600 * Math.tan(0.36)); this.camera.up.set(0, 0, -1); this.camera.lookAt(0, 0, 0); this.camera.updateProjectionMatrix();
  }
  faceTex(kind, n) {
    const key = kind + n; if (this.tex[key]) return this.tex[key];
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const att = kind === 'a';
    const gr = g.createLinearGradient(0, 0, 128, 128); gr.addColorStop(0, att ? '#ff5a66' : '#ffffff'); gr.addColorStop(1, att ? '#a30f1e' : '#a9c0d6');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = att ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.8)'; g.lineWidth = 5; g.strokeRect(5, 5, 118, 118);
    for (const [x, y] of PIPS[n]) {
      const px = 64 + x * 31, py = 64 + y * 31;
      g.beginPath(); g.arc(px, py, 11, 0, Math.PI * 2); g.fillStyle = att ? '#ffffff' : '#0b1a2a'; g.fill();
      if (att) { g.beginPath(); g.arc(px - 3, py - 3, 4, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill(); }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return (this.tex[key] = t);
  }
  // screen point → world point on the table plane at height y
  toWorld(x, y, h = 0) {
    this.plane.constant = -h; this.ray.setFromCamera(new THREE.Vector2((x / this.W) * 2 - 1, -(y / this.H) * 2 + 1), this.camera);
    const out = new THREE.Vector3(); this.ray.ray.intersectPlane(this.plane, out); return out;
  }

  makeDie(kind, v, size) {
    const geo = roundedCube(size, size * 0.17);
    const mats = LAYOUT(v).map((n) => new THREE.MeshStandardMaterial({ map: this.faceTex(kind, n), roughness: 0.38, metalness: 0.05, emissive: kind === 'a' ? '#3a0006' : '#0c1824', emissiveIntensity: 0.6 }));
    const mesh = new THREE.Mesh(geo, mats);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(size * 1.7, size * 1.7), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh, sh); return { mesh, sh, size };
  }

  // throw: att / def are arrays of die values; slots are DOM elements the dice fly into at the end.
  // Resolves once every die has landed in its slot.
  async roll({ att = [], def = [], attSlots = [], defSlots = [], size = 92, onLand, onArrive, onHit }) {
    this.clear();
    const sp = Math.min(1.6, Math.max(0.6, this.speed())); // the throw stays watchable even at high game speed
    const W = this.W, H = this.H; const cy = H * 0.6;
    const T = 1250 / sp, settle = 420 / sp, fly = 380 / sp; const gap = size * 1.25;
    const plan = [];
    const add = (vals, kind, slots) => vals.forEach((v, i) => {
      const fromLeft = kind === 'a';
      const tx = W / 2 + (fromLeft ? -1 : 1) * (size * 1.3 + i * gap), ty = cy + (i % 2 ? 0.28 : -0.12) * size + (Math.random() - 0.5) * 16;
      const sx = fromLeft ? -size * 2 : W + size * 2, sy = H * (0.35 + Math.random() * 0.5);
      const d = this.makeDie(kind, v, size);
      const dir = new THREE.Vector3(tx - sx, 0, ty - sy).normalize();
      const axis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.8);
      const spin = Math.PI * 2 * (2.5 + Math.random() * 1.5) * (Math.random() < 0.5 ? 1 : 1);
      const yaw = (Math.random() - 0.5) * 0.5; // settles slightly crooked, squares up on the way to its slot
      const slot = slots[i]; let to = null;
      if (slot) { const r = slot.getBoundingClientRect(); to = { x: r.left + r.width / 2, y: r.top + r.height / 2, s: r.width / size }; }
      plan.push({ d, el: slot, sx, sy, tx, ty, axis, spin, yaw, delay: i * 70 + (fromLeft ? 0 : 50), to, wobAxis: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(), landed: false });
    });
    add(att, 'a', attSlots); add(def, 'd', defSlots);
    this.dice = plan; this.cv.classList.add('on');
    const t0 = performance.now(); const total = T + settle + fly + 160;
    const bounces = [[0, 0.42, 2.6], [0.42, 0.7, 1.05], [0.7, 0.87, 0.42], [0.87, 0.96, 0.12]]; // [start, end, height in die sizes]
    const Q = new THREE.Quaternion(), Qy = new THREE.Quaternion(), Qw = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
    let lastHit = 0;
    await new Promise((res) => {
      const frame = () => {
        const now = performance.now() - t0;
        for (const p of plan) {
          const t = Math.max(0, now - p.delay); const { mesh, sh, size: s } = p.d;
          let x, y, h, sc = 1, qa = 0, wob = 0, yaw = p.yaw;
          if (t < T) {
            const u = t / T; const e = ease(Math.min(1, u * 1.08));
            x = lerp(p.sx, p.tx, e); y = lerp(p.sy, p.ty, e);
            h = 0; for (const [a, b, ht] of bounces) if (u >= a && u < b) { const k = (u - a) / (b - a); h = 4 * ht * k * (1 - k) * s; }
            if (u < 0.08) h = Math.max(h, (1 - u / 0.08) * 2.6 * s);
            // angular speed drops at each bounce, reaching rest exactly at the end of the throw
            const f = u < 0.42 ? 1 - u / 0.42 * 0.55 : u < 0.7 ? 0.45 - (u - 0.42) / 0.28 * 0.3 : u < 0.87 ? 0.15 - (u - 0.7) / 0.17 * 0.11 : 0.04 * (1 - Math.min(1, (u - 0.87) / 0.13));
            qa = p.spin * f;
            const hitNow = bounces.findIndex(([a]) => a > 0 && Math.abs(u - a) < 0.02);
            if (hitNow > 0 && now - lastHit > 90) { lastHit = now; onHit?.(hitNow); }
          } else if (t < T + settle) {
            const k = (t - T) / settle; x = p.tx; y = p.ty; h = 0; wob = Math.sin(k * Math.PI * 3) * 0.06 * (1 - k);
            if (!p.landed) { p.landed = true; onLand?.(); }
          } else if (p.to) {
            const k = ease(Math.min(1, (t - T - settle) / fly)); x = lerp(p.tx, p.to.x, k); y = lerp(p.ty, p.to.y, k); h = Math.sin(k * Math.PI) * s * 0.8; sc = lerp(1, p.to.s, k); yaw = lerp(p.yaw, 0, k);
            if (k >= 1 && !p.done) { p.done = true; onArrive?.(p.el); }
          } else { x = p.tx; y = p.ty; h = 0; if (!p.done) { p.done = true; onArrive?.(p.el); } }
          const w = this.toWorld(x, y, 0);
          mesh.position.set(w.x, s * sc / 2 + h, w.z); mesh.scale.setScalar(sc);
          Q.setFromAxisAngle(p.axis, qa); Qy.setFromAxisAngle(up, yaw); Qw.setFromAxisAngle(p.wobAxis, wob);
          mesh.quaternion.copy(Qy).multiply(Qw).multiply(Q);
          sh.position.set(w.x, 0.5, w.z); const lift = h / (s * 2.6); sh.scale.setScalar(sc * (1 - lift * 0.45)); sh.material.opacity = 0.85 * (1 - lift * 0.7) * (p.done ? 0 : 1);
          mesh.visible = !p.done;
        }
        this.renderer.render(this.scene, this.camera);
        if (now < total + Math.max(...plan.map((p) => p.delay), 0)) requestAnimationFrame(frame); else res();
      };
      requestAnimationFrame(frame);
    });
    this.clear();
  }
  clear() {
    for (const p of this.dice) { this.scene.remove(p.d.mesh, p.d.sh); p.d.mesh.geometry.dispose(); p.d.mesh.material.forEach((m) => m.dispose()); p.d.sh.geometry.dispose(); p.d.sh.material.dispose(); }
    this.dice = []; this.renderer.clear(); this.cv.classList.remove('on');
  }
}
