// All sound is synthesized live (no audio files): war-room drone, drums, UI blips, dice, explosions.
// The narrator ("OVERWATCH") uses the browser's built-in speech voice.
export class Audio {
  constructor() { this.ctx = null; this.music = 0.5; this.sfx = 0.8; this.narrator = true; this.started = false; }
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.mus = this.ctx.createGain(); this.mus.gain.value = this.music * 0.5; this.mus.connect(this.master);
    this.fx = this.ctx.createGain(); this.fx.gain.value = this.sfx; this.fx.connect(this.master);
    const len = this.ctx.sampleRate * 2; this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startMusic();
  }
  setVolumes(m, s) { this.music = m; this.sfx = s; if (this.mus) { this.mus.gain.value = m * 0.5; this.fx.gain.value = s; } }
  noise(dur, freq = 1000, q = 1, type = 'lowpass', gain = 0.5, t0 = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + t0;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.fx); src.start(t, Math.random()); src.stop(t + dur + 0.05);
    return f;
  }
  tone(freq, dur, type = 'sine', gain = 0.2, t0 = 0, slide = 0, dest = null) {
    if (!this.ctx) return; const t = this.ctx.currentTime + t0;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.fx); o.start(t); o.stop(t + dur + 0.05);
  }
  play(name, n = 1) {
    if (!this.ctx) return;
    switch (name) {
      case 'hover': this.tone(1800, 0.04, 'square', 0.025); break;
      case 'click': this.tone(900, 0.05, 'square', 0.06); this.tone(1400, 0.05, 'square', 0.04, 0.03); break;
      case 'select': this.tone(520, 0.12, 'triangle', 0.12); this.tone(780, 0.12, 'triangle', 0.1, 0.06); break;
      case 'deny': this.tone(180, 0.18, 'sawtooth', 0.08); break;
      case 'deploy': this.tone(300, 0.08, 'square', 0.06); this.noise(0.12, 2500, 1, 'bandpass', 0.15); break;
      case 'dice': for (let i = 0; i < 6; i++) this.noise(0.05, 3000 + Math.random() * 2000, 4, 'bandpass', 0.35, i * 0.05 + Math.random() * 0.03); break;
      case 'shot': this.noise(0.25, 1800, 0.7, 'lowpass', 0.5); this.tone(140, 0.2, 'sine', 0.3, 0, 0.4); break;
      case 'boom': this.noise(1.2 * n, 600, 0.5, 'lowpass', 0.9); this.tone(70, 0.9, 'sine', 0.6, 0, 0.3); break;
      case 'capture': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'sawtooth', 0.07, i * 0.07)); this.noise(0.6, 400, 0.6, 'lowpass', 0.4); break;
      case 'alarm': for (let i = 0; i < 3; i++) { this.tone(880, 0.16, 'square', 0.07, i * 0.28); this.tone(660, 0.16, 'square', 0.07, i * 0.28 + 0.14); } break;
      case 'turn': this.tone(220, 0.5, 'sawtooth', 0.08, 0, 1.5); this.tone(330, 0.5, 'sawtooth', 0.06, 0.1, 1.5); break;
      case 'power': this.tone(200, 0.6, 'sawtooth', 0.1, 0, 4); this.noise(0.6, 1200, 2, 'bandpass', 0.2); break;
      case 'launch': this.noise(1.4, 900, 0.8, 'bandpass', 0.5); this.tone(400, 1.3, 'sawtooth', 0.06, 0, 0.3); break;
      case 'whistle': this.tone(700 + Math.random() * 300, 0.7, 'sine', 0.02, 0, 2.2); break;
      case 'pop': this.noise(0.6, 700, 0.6, 'lowpass', 0.3 * n); for (let i = 0; i < 9; i++) this.noise(0.03, 3500 + Math.random() * 3500, 6, 'bandpass', 0.1, 0.18 + Math.random() * 0.6); break;
      case 'coin': this.tone(1320, 0.08, 'square', 0.06); this.tone(1760, 0.14, 'square', 0.06, 0.07); break;
      case 'win': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.6, 'sawtooth', 0.08, i * 0.16)); break;
      case 'radio': this.noise(0.18, 2200, 6, 'bandpass', 0.18); break;
    }
  }
  startMusic() {
    if (this.started || !this.ctx) return; this.started = true;
    const c = this.ctx; const out = c.createBiquadFilter(); out.type = 'lowpass'; out.frequency.value = 900; out.connect(this.mus);
    const lfo = c.createOscillator(); lfo.frequency.value = 0.05; const lg = c.createGain(); lg.gain.value = 350; lfo.connect(lg); lg.connect(out.frequency); lfo.start();
    for (const [f, det] of [[55, 0], [55.4, 7], [82.4, -5], [110, 3]]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      const g = c.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(out); o.start();
    }
    // slow pulse + war drums
    let beat = 0; const tick = () => {
      if (!this.ctx) return; const t = c.currentTime;
      if (this.intensity > 0 || beat % 4 === 0) {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.35);
        const g = c.createGain(); g.gain.setValueAtTime(0.35 * (this.intensity > 0 ? 1 : 0.5), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        o.connect(g); g.connect(this.mus); o.start(t); o.stop(t + 0.45);
      }
      if (this.intensity > 0 && beat % 2 === 1) {
        const s = c.createBufferSource(); s.buffer = this.noiseBuf; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5000;
        const g = c.createGain(); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); s.connect(f); f.connect(g); g.connect(this.mus); s.start(t, Math.random()); s.stop(t + 0.1);
      }
      if (beat % 16 === 0) { const n = [220, 196, 233, 174.6][(beat / 16) % 4]; this.tone(n, 3.5, 'triangle', 0.035, 0, 1, this.mus); this.tone(n * 1.5, 3.5, 'triangle', 0.02, 0.4, 1, this.mus); }
      beat++; setTimeout(tick, this.intensity > 0 ? 430 : 650);
    };
    this.intensity = 0; tick();
  }
  say(text) {
    if (!this.narrator || !window.speechSynthesis) return;
    try {
      speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text);
      const vs = speechSynthesis.getVoices(); const pick = vs.find((v) => /Samantha|Daniel|Google UK English Female|Karen|Moira|Serena/i.test(v.name)) || vs.find((v) => /en/i.test(v.lang));
      if (pick) u.voice = pick; u.rate = 1.04; u.pitch = 0.82; u.volume = 0.9; this.play('radio'); speechSynthesis.speak(u);
    } catch { /* speech not available */ }
  }
}
