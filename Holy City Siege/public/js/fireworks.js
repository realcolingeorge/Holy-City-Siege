// Victory fireworks: rockets climb from the bottom of the screen and burst into the winner's colours,
// gold and white, with trails, glitter and a little gravity. Runs until stop() is called.
const rnd = (a, b) => a + Math.random() * (b - a);

export class Fireworks {
  constructor(host, { colors = ['#ffd27a', '#ffffff'], audio } = {}) {
    this.cv = document.createElement('canvas'); this.cv.className = 'fireworks'; host.appendChild(this.cv);
    this.g = this.cv.getContext('2d'); this.colors = colors; this.audio = audio;
    this.rockets = []; this.sparks = []; this.alive = true; this.t = 0; this.next = 0;
    this.resize = () => { const d = Math.min(devicePixelRatio, 2); this.d = d; this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; };
    this.resize(); addEventListener('resize', this.resize);
    this.last = performance.now(); this.burstFinale = performance.now() + 7000;
    requestAnimationFrame((t) => this.frame(t));
  }
  launch(x) {
    const W = innerWidth, H = innerHeight;
    this.rockets.push({ x: x ?? rnd(W * 0.12, W * 0.88), y: H + 10, vx: rnd(-40, 40), vy: -rnd(H * 0.95, H * 1.25), fuse: rnd(0.85, 1.25), color: this.colors[Math.floor(Math.random() * this.colors.length)], trail: [] });
    if (Math.random() < 0.6) this.audio?.play('whistle');
  }
  burst(r) {
    const n = Math.floor(rnd(90, 150)); const kind = Math.random(); const c2 = this.colors[Math.floor(Math.random() * this.colors.length)];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.05, 0.05);
      const sp = kind < 0.3 ? rnd(220, 260) : kind < 0.6 ? rnd(60, 300) : rnd(140, 280) * (i % 2 ? 1 : 0.55); // ring · peony · double ring
      this.sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(1.1, 1.9), max: 1.9, color: i % 3 ? r.color : c2, glitter: Math.random() < 0.25, px: r.x, py: r.y });
    }
    this.sparks.push({ flash: true, x: r.x, y: r.y, life: 0.18, max: 0.18, color: '#ffffff' });
    this.audio?.play('pop', 0.8 + Math.random() * 0.4);
  }
  frame(now) {
    if (!this.alive) return;
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    if (now > this.next) { this.launch(); if (Math.random() < 0.35) this.launch(); this.next = now + rnd(350, 900); }
    if (now > this.burstFinale) { for (let i = 0; i < 6; i++) setTimeout(() => this.alive && this.launch(innerWidth * (0.15 + i * 0.14)), i * 120); this.burstFinale = now + 9000; }
    const g = this.g; const d = this.d;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, innerWidth, innerHeight); // fading trails
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rockets) {
      r.vy += 380 * dt; r.x += r.vx * dt; r.y += r.vy * dt; r.fuse -= dt;
      g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(r.x, r.y, 2.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,190,90,.5)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(r.x + rnd(-1.5, 1.5), r.y + 6 + k * 5, 1.4, 0, Math.PI * 2); g.fill(); }
      if (r.fuse <= 0 || r.vy > -40) { r.done = true; this.burst(r); }
    }
    this.rockets = this.rockets.filter((r) => !r.done);
    for (const s of this.sparks) {
      s.life -= dt;
      if (s.flash) { const k = s.life / s.max; const gr = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, 90); gr.addColorStop(0, `rgba(255,255,255,${0.5 * k})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(s.x - 90, s.y - 90, 180, 180); continue; }
      s.px = s.x; s.py = s.y; s.vx *= 1 - 1.3 * dt; s.vy = s.vy * (1 - 1.3 * dt) + 120 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const k = Math.max(0, s.life / s.max); if (s.glitter && Math.random() < 0.45) continue;
      g.strokeStyle = s.color; g.globalAlpha = Math.min(1, k * 1.4); g.lineWidth = 2.2 * k + 0.6;
      g.beginPath(); g.moveTo(s.px, s.py); g.lineTo(s.x, s.y); g.stroke();
    }
    g.globalAlpha = 1; this.sparks = this.sparks.filter((s) => s.life > 0);
    requestAnimationFrame((t) => this.frame(t));
  }
  stop() { this.alive = false; removeEventListener('resize', this.resize); this.cv.remove(); }
}
