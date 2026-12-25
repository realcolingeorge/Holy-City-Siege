// Controller support (Xbox / PlayStation / Switch Pro via the browser Gamepad API).
// Left stick moves a targeting reticle, right stick pans, triggers zoom, A/✕ confirms, B/○ cancels.
export const BUTTONS = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
export class Pads {
  constructor(handlers) {
    this.h = handlers; this.prev = {}; this.active = false; this.cursor = { x: innerWidth / 2, y: innerHeight / 2 };
    this.reticle = document.getElementById('reticle');
    addEventListener('gamepadconnected', (e) => { this.active = true; this.h.connected?.(e.gamepad); });
    addEventListener('gamepaddisconnected', () => { if (!navigator.getGamepads().some(Boolean)) this.active = false; });
    addEventListener('mousemove', () => { if (this.active) this.setVisible(false); });
    const loop = () => { this.poll(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  setVisible(v) { this.reticle?.classList.toggle('on', v); this.visible = v; }
  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const id = gp.index; const prev = this.prev[id] || []; const now = gp.buttons.map((b) => b.pressed || b.value > 0.5);
      const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
      const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
      if (lx || ly) {
        this.setVisible(true); const sp = 14 * (Math.hypot(lx, ly) ** 1.5);
        this.cursor.x = Math.max(0, Math.min(innerWidth, this.cursor.x + lx * sp)); this.cursor.y = Math.max(0, Math.min(innerHeight, this.cursor.y + ly * sp));
        if (this.reticle) this.reticle.style.transform = `translate(${this.cursor.x}px, ${this.cursor.y}px)`;
        this.h.cursor?.(this.cursor.x, this.cursor.y, id);
        // nudge the camera when the reticle hits the screen edge
        const ex = this.cursor.x < 40 ? -1 : this.cursor.x > innerWidth - 40 ? 1 : 0, ey = this.cursor.y < 40 ? -1 : this.cursor.y > innerHeight - 40 ? 1 : 0;
        if (ex || ey) this.h.pan?.(ex * 1.2, ey * 1.2);
      }
      if (rx || ry) this.h.pan?.(rx * 2.2, ry * 2.2);
      const lt = gp.buttons[6]?.value || 0, rt = gp.buttons[7]?.value || 0;
      if (lt > 0.1 || rt > 0.1) this.h.zoom?.(1 + (lt - rt) * 0.03);
      now.forEach((p, i) => { if (p && !prev[i] && i !== 6 && i !== 7) { this.active = true; this.h.button?.(i, id, this.cursor); } });
      this.prev[id] = now;
    }
  }
  rumble(id = 0, ms = 120, strength = 0.6) {
    const gp = navigator.getGamepads?.()[id]; const a = gp?.vibrationActuator;
    try { a?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength / 2 }); } catch { /* not supported */ }
  }
}
