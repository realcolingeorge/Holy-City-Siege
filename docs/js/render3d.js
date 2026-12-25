// Holographic war-room renderer (Three.js). Draws any map in the game's generic format.
import * as THREE from 'three';
import { kinds as buildingKinds, styleOf, pickKind, KIND_H } from './styles.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const K = 0.2;          // map units -> world units
const H = 1.1;          // district slab height
const NEUTRAL = '#5f7896';
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function seeded(seed) { let s = seed | 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pip(x, y, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
const inPoly = (x, y, poly) => poly.some((r) => pip(x, y, r));
function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; }

function glowTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class WarRoom {
  constructor(canvas, overlay) {
    this.canvas = canvas; this.overlay = overlay;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#010409');
    this.scene.fog = new THREE.FogExp2('#010409', 0.0042);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 2000);
    this.cam = { target: new THREE.Vector3(), dist: 190, pitch: 1.0, yaw: 0, want: { target: new THREE.Vector3(), dist: 190, pitch: 1.0, yaw: 0 }, shake: 0 };
    this.clock = new THREE.Clock(); this.time = 0;
    this.scene.add(new THREE.HemisphereLight('#7fb6ff', '#081220', 1.1));
    const sun = new THREE.DirectionalLight('#cfe6ff', 1.6); sun.position.set(-60, 120, 40); this.scene.add(sun);
    this.flash = new THREE.PointLight('#ffb070', 0, 60, 1.6); this.scene.add(this.flash);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.75, 0.45, 0.5);
    this.composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c=texture2D(tDiffuse,vUv); bool ok = c.r>=0.0 && c.g>=0.0 && c.b>=0.0 && c.a>=0.0; gl_FragColor = ok ? min(c, vec4(32.0)) : vec4(0.0); }' }));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.quality = 'high';
    this.fxList = []; this.labels = {}; this.dist = {}; this.anims = [];
    this.tex = { glow: glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,220,160,0.9)'], [0.6, 'rgba(255,120,40,0.25)'], [1, 'rgba(255,60,0,0)']]),
      soft: glowTexture([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]) };
    this.keepTex = new Set([this.tex.glow, this.tex.soft]);
    this.resize(); addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }

  setQuality(q) { this.quality = q; this.bloom.enabled = q !== 'low'; this.renderer.setPixelRatio(q === 'low' ? 1 : Math.min(devicePixelRatio, 2)); this.resize(); }
  resize() {
    const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  toWorld(x, y) { return new THREE.Vector3((x - this.map.width / 2) * K, 0, (y - this.map.height / 2) * K); }

  // ------------------------------------------------------------------ build
  load(map, colors) {
    if (this.root) { this.scene.remove(this.root); this.dispose(this.root); this.overlay.innerHTML = ''; }
    this.markerCache = {}; this.matCache = {};
    this.map = map; this.colors = colors; this.game = null; this.zoneFocus = undefined; this.root = new THREE.Group(); this.scene.add(this.root);
    this.dist = {}; this.labels = {};
    const MW = map.width * K, MH = map.height * K; this.MW = MW; this.MH = MH;
    this.bounds = { x: MW / 2 + 10, z: MH / 2 + 10 };
    this.buildTextures();
    this.buildWater();
    this.buildFrame();
    this.buildDecor();
    for (const d of map.districts) this.buildDistrict(d);
    this.buildBuildings();
    this.buildBridges();
    this.buildLabels();
    this.buildDust();
    this.markers = new THREE.Group(); this.root.add(this.markers);
    this.overviewCam(true);
  }

  dispose(obj) {
    const seen = new Set();
    obj.traverse((o) => {
      o.geometry?.dispose?.();
      for (const m of [].concat(o.material || [])) { if (seen.has(m)) continue; seen.add(m); for (const v of Object.values(m)) if (v?.isTexture && !this.keepTex?.has(v)) v.dispose(); for (const u of Object.values(m.uniforms || {})) if (u.value?.isTexture && !this.keepTex?.has(u.value)) u.value.dispose(); m.dispose(); }
    });
    for (const t of [this.colorTex, this.detailTex, this.shoreTex, this.zoneTex]) t?.dispose();
  }

  buildTextures() {
    const m = this.map; const TW = 2048, TH = Math.round(2048 * m.height / m.width); const s = TW / m.width;
    this.texScale = s;
    const mk = () => { const c = document.createElement('canvas'); c.width = TW; c.height = TH; return c; };
    this.colorCanvas = mk(); this.detailCanvas = mk();
    const g = this.detailCanvas.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, TW, TH);
    const path = (ctx, poly) => { ctx.beginPath(); for (const r of poly) { r.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s))); ctx.closePath(); } };
    this.pathFn = path;
    for (const d of m.districts) {
      const rnd = seeded(hashStr(d.id)); const urban = d.urban ?? 0.5;
      g.save(); path(g, d.poly); g.clip();
      // base glow toward center
      const [cx, cy] = d.center; const R = Math.sqrt(d.area || 2000) * s * 0.9;
      const gr = g.createRadialGradient(cx * s, cy * s, 0, cx * s, cy * s, R); gr.addColorStop(0, '#5a5a5a'); gr.addColorStop(1, '#262626');
      g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
      g.restore();
    }
    this.paintStreets(g, s, TW, TH);
    for (const d of m.districts) {
      g.save(); path(g, d.poly); g.clip();
      // inner border glow
      path(g, d.poly); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 14; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 3.5; g.stroke();
      g.restore();
    }
    this.colorTex = new THREE.CanvasTexture(this.colorCanvas); this.colorTex.colorSpace = THREE.SRGBColorSpace;
    this.detailTex = new THREE.CanvasTexture(this.detailCanvas);
    for (const t of [this.colorTex, this.detailTex]) { t.anisotropy = 8; t.generateMipmaps = true; }
    // zone mask: the districts of the clicked territory's zone, used to draw one outline around the whole zone
    this.zoneCanvas = document.createElement('canvas'); this.zoneCanvas.width = 1024; this.zoneCanvas.height = Math.round(1024 * m.height / m.width);
    this.zoneTex = new THREE.CanvasTexture(this.zoneCanvas); this.zoneTex.generateMipmaps = false; this.zoneTex.minFilter = THREE.LinearFilter;
    this.zonePx = new THREE.Vector2(1 / this.zoneCanvas.width, 1 / this.zoneCanvas.height); this.zoneW = { value: 2.5 };
    // shoreline mask (blurred land)
    const sm = document.createElement('canvas'); sm.width = 256; sm.height = Math.round(256 * m.height / m.width);
    const sg = sm.getContext('2d'); const ss = 256 / m.width; sg.fillStyle = '#000'; sg.fillRect(0, 0, sm.width, sm.height); sg.fillStyle = '#fff';
    const fillPoly = (poly) => { sg.beginPath(); for (const r of poly) { r.forEach(([x, y], i) => (i ? sg.lineTo(x * ss, y * ss) : sg.moveTo(x * ss, y * ss))); sg.closePath(); } sg.fill(); };
    m.districts.forEach((d) => fillPoly(d.poly)); if (m.showDecor) (m.decor?.land || []).forEach((r) => fillPoly([r]));
    const blur = document.createElement('canvas'); blur.width = 64; blur.height = Math.round(64 * m.height / m.width);
    const bg = blur.getContext('2d'); bg.imageSmoothingEnabled = true; bg.drawImage(sm, 0, 0, blur.width, blur.height);
    const sh = document.createElement('canvas'); sh.width = sm.width; sh.height = sm.height; const shg = sh.getContext('2d');
    shg.drawImage(blur, 0, 0, sh.width, sh.height); shg.globalAlpha = 0.6; shg.drawImage(sm, 0, 0);
    this.shoreTex = new THREE.CanvasTexture(sh);
  }

  paintColors(owners) {
    const g = this.colorCanvas.getContext('2d'); const s = this.texScale;
    g.clearRect(0, 0, this.colorCanvas.width, this.colorCanvas.height);
    for (const d of this.map.districts) {
      const col = owners[d.id] ?? NEUTRAL;
      this.pathFn(g, d.poly); g.fillStyle = col; g.fill();
    }
    g.lineJoin = 'round'; g.strokeStyle = '#000'; g.lineWidth = 7;
    for (const d of this.map.districts) { this.pathFn(g, d.poly); g.stroke(); }
    this.colorTex.needsUpdate = true;
  }

  buildWater() {
    const geo = new THREE.PlaneGeometry(900, 900, 1, 1); geo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, tShore: { value: this.shoreTex }, uMap: { value: new THREE.Vector2(this.MW, this.MH) } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `varying vec3 vW; uniform float uTime; uniform sampler2D tShore; uniform vec2 uMap;
        void main(){
          vec2 uv = vec2(vW.x/uMap.x+0.5, 1.0-(vW.z/uMap.y+0.5));
          float inside = step(0.0,uv.x)*step(uv.x,1.0)*step(0.0,uv.y)*step(uv.y,1.0);
          float shore = texture2D(tShore, clamp(uv,0.0,1.0)).r*inside;
          vec3 col = mix(vec3(0.004,0.02,0.045), vec3(0.01,0.09,0.16), shore);
          vec2 g = abs(fract(vW.xz/6.0)-0.5); float line = smoothstep(0.47,0.5,max(g.x,g.y));
          vec2 g2 = abs(fract(vW.xz/30.0)-0.5); float line2 = smoothstep(0.485,0.5,max(g2.x,g2.y));
          col += vec3(0.03,0.18,0.3)*line*0.35 + vec3(0.05,0.3,0.5)*line2*0.35;
          float rip = sin(shore*46.0 - uTime*1.4)*0.5+0.5; col += vec3(0.08,0.45,0.65)*rip*shore*(1.0-shore)*1.0;
          float ang = atan(vW.z, vW.x + 0.0001); float sw = fract(ang/6.28318 - uTime*0.04);
          float r = length(vW.xz);
          col += vec3(0.0,0.35,0.45)*pow(1.0-sw, 40.0)*0.35*smoothstep(260.0,40.0,r);
          float ring = abs(fract(r/40.0 - uTime*0.05)-0.5); col += vec3(0.02,0.12,0.18)*smoothstep(0.02,0.0,ring-0.47)*0.5;
          col *= smoothstep(330.0, 90.0, r);
          gl_FragColor = vec4(col,1.0);
        }`,
    });
    const w = new THREE.Mesh(geo, this.waterMat); w.position.y = -0.25; this.root.add(w);
  }

  buildFrame() {
    // corner brackets, tick marks and a coordinate rim around the table
    const MW = this.MW, MH = this.MH, pad = 8, y = 0.05;
    const mat = new THREE.LineBasicMaterial({ color: '#2fa8ff', transparent: true, opacity: 0.75 });
    const pts = []; const x0 = -MW / 2 - pad, x1 = MW / 2 + pad, z0 = -MH / 2 - pad, z1 = MH / 2 + pad; const L = 14;
    const seg = (a, b) => pts.push(new THREE.Vector3(a[0], y, a[1]), new THREE.Vector3(b[0], y, b[1]));
    for (const [cx, cz, sx, sz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x0, z1, 1, -1], [x1, z1, -1, -1]]) { seg([cx, cz], [cx + sx * L, cz]); seg([cx, cz], [cx, cz + sz * L]); }
    for (let x = x0 + 20; x < x1 - 10; x += 10) { seg([x, z0], [x, z0 - 1.5]); seg([x, z1], [x, z1 + 1.5]); }
    for (let z = z0 + 20; z < z1 - 10; z += 10) { seg([x0, z], [x0 - 1.5, z]); seg([x1, z], [x1 + 1.5, z]); }
    const g = new THREE.BufferGeometry().setFromPoints(pts); this.root.add(new THREE.LineSegments(g, mat));
    const thin = new THREE.LineBasicMaterial({ color: '#155a8a', transparent: true, opacity: 0.4 });
    const rect = new THREE.BufferGeometry().setFromPoints([[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]].map(([a, b]) => new THREE.Vector3(a, y, b)));
    this.root.add(new THREE.Line(rect, thin));
    // grid coordinates
    const lab = (text, x, z, rot = 0) => { const m = this.textPlane(text, 2.2, '#2f8fd8', 0.55, 'Share Tech Mono'); m.position.set(x, 0.06, z); m.rotation.z = rot; this.root.add(m); };
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((ch, i) => { const x = x0 + 20 + i * 20; if (x < x1 - 10) lab(ch, x, z0 - 4.5); });
    for (let i = 0, z = z0 + 20; z < z1 - 10; z += 20, i++) lab(String(i + 1).padStart(2, '0'), x0 - 5, z);
    lab('CHS-TAC // HOLY CITY THEATER', x0 + 40, z1 + 5);
  }

  textPlane(text, size, color, opacity = 0.6, font = 'Rajdhani', weight = 700, spacing = 0.18) {
    const c = document.createElement('canvas'); const g = c.getContext('2d'); const px = 96;
    g.font = `${weight} ${px}px "${font}"`; const sp = px * spacing;
    const w = Math.ceil([...text].reduce((a, ch) => a + g.measureText(ch).width + sp, 0)) + 20;
    c.width = w; c.height = px * 1.4; g.font = `${weight} ${px}px "${font}"`; g.fillStyle = color; g.textBaseline = 'middle';
    let x = 10; for (const ch of text) { g.fillText(ch, x, c.height / 2); x += g.measureText(ch).width + sp; }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(size * w / c.height, size); geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity, depthWrite: false }));
  }

  buildDecor() {
    const mat = new THREE.MeshStandardMaterial({ color: '#0b1724', emissive: '#06121e', roughness: 0.9 });
    const edge = new THREE.LineBasicMaterial({ color: '#1d4d73', transparent: true, opacity: 0.5 });
    for (const r of this.map.showDecor ? this.map.decor?.land || [] : []) {
      const shape = new THREE.Shape(r.map(([x, y]) => new THREE.Vector2((x - this.map.width / 2) * K, (y - this.map.height / 2) * K)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, 0.35, 0);
      this.root.add(new THREE.Mesh(geo, mat));
      const lg = new THREE.BufferGeometry().setFromPoints(r.map(([x, y]) => this.toWorld(x, y).setY(0.37))); this.root.add(new THREE.LineLoop(lg, edge));
    }
    if (this.map.background) { // uploaded map image as a ghost layer under custom maps
      new THREE.TextureLoader().load(this.map.background, (t) => {
        t.colorSpace = THREE.SRGBColorSpace; const geo = new THREE.PlaneGeometry(this.MW, this.MH); geo.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: this.map.bgOpacity ?? 0.35, depthWrite: false })); m.position.y = -0.1; this.root.add(m);
      });
    }
  }

  buildDistrict(d) {
    const shapes = d.poly.map((r) => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2((x - this.map.width / 2) * K, (y - this.map.height / 2) * K))));
    const geo = new THREE.ExtrudeGeometry(shapes, { depth: H, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.12, bevelSegments: 1, curveSegments: 1 });
    geo.rotateX(Math.PI / 2); geo.translate(0, H, 0);
    const uni = { uTime: { value: 0 }, uHi: { value: 0 }, uSel: { value: 0 }, uTgt: { value: 0 }, uCol: { value: new THREE.Color(NEUTRAL) }, tColor: { value: this.colorTex }, tDetail: { value: this.detailTex }, uMap: { value: new THREE.Vector2(this.MW, this.MH) }, uTgtCol: { value: new THREE.Color('#ff3040') }, tZone: { value: this.zoneTex }, uZoneOn: { value: 0 }, uZoneCol: { value: new THREE.Color('#ffffff') }, uZPx: { value: this.zonePx }, uZW: this.zoneW };
    const cap = new THREE.ShaderMaterial({ uniforms: uni, transparent: true,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `varying vec3 vW; uniform float uTime,uHi,uSel,uTgt,uZoneOn,uZW; uniform vec3 uCol,uTgtCol,uZoneCol; uniform sampler2D tColor,tDetail,tZone; uniform vec2 uMap,uZPx;
        void main(){ vec2 uv=vec2(vW.x/uMap.x+0.5, 1.0-(vW.z/uMap.y+0.5));
          vec3 c=texture2D(tColor,uv).rgb; float det=texture2D(tDetail,uv).r;
          vec3 col=c*(0.05+0.42*det); col += c*smoothstep(0.82,1.0,det)*1.1;
          float scan=0.5+0.5*sin(vW.z*2.2-uTime*2.5); col*=0.9+0.1*scan;
          col += c*(0.13+0.38*det)*uHi*(0.92+0.1*sin(uTime*6.0));
          col += c*(0.12+0.5*det)*uSel*(1.0+0.6*sin(uTime*5.0));
          col = mix(col, uTgtCol*(0.25+0.9*det), uTgt*(0.35+0.25*sin(uTime*6.0)));
          if (uZoneOn > 0.0) {
            float zm=texture2D(tZone,uv).r; vec2 o=uZPx*uZW;
            float n=texture2D(tZone,uv+vec2(o.x,0.0)).r+texture2D(tZone,uv-vec2(o.x,0.0)).r+texture2D(tZone,uv+vec2(0.0,o.y)).r+texture2D(tZone,uv-vec2(0.0,o.y)).r
                   +texture2D(tZone,uv+o).r+texture2D(tZone,uv-o).r+texture2D(tZone,uv+vec2(o.x,-o.y)).r+texture2D(tZone,uv+vec2(-o.x,o.y)).r;
            float edge=clamp((1.0-n/8.0)*2.4,0.0,1.0)*zm;
            col *= mix(0.78, 1.0, zm); col += uZoneCol*uZoneOn*(edge*0.95*(0.85+0.15*sin(uTime*2.5)) + zm*0.04);
          }
          gl_FragColor=vec4(col,0.94); }` });
    const side = new THREE.ShaderMaterial({ uniforms: uni, transparent: true,
      vertexShader: 'varying float vY; void main(){ vY=position.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying float vY; uniform vec3 uCol; uniform float uHi,uSel;
        void main(){ float t=clamp(vY/${H.toFixed(2)},0.0,1.0); vec3 col=uCol*(0.04+0.55*pow(t,3.0))*(1.0+uHi*1.2+uSel*0.8) + uCol*uHi*0.08; gl_FragColor=vec4(col,0.95); }` });
    const mesh = new THREE.Mesh(geo, [cap, side]); mesh.userData.id = d.id;
    const g = new THREE.Group(); g.add(mesh);
    const edgeMat = new THREE.LineBasicMaterial({ color: NEUTRAL, transparent: true, opacity: 1 });
    for (const r of d.poly) { const lg = new THREE.BufferGeometry().setFromPoints(r.map(([x, y]) => this.toWorld(x, y).setY(H + 0.17))); g.add(new THREE.LineLoop(lg, edgeMat)); }
    this.root.add(g);
    const c = this.toWorld(...d.center);
    const xs = d.poly.flat().map((p) => p[0]), ys = d.poly.flat().map((p) => p[1]);
    this.dist[d.id] = { d, group: g, mesh, uni, edgeMat, center: c, lift: 0, liftWant: 0, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color: new THREE.Color(NEUTRAL) };
  }

  // street angle per zone (or one map-wide grid, e.g. Barcelona's Eixample) so streets line up across borders
  streetAngle(zone) { const a = this.map.streetAngle; if (a !== undefined) return (a * Math.PI) / 180; return ((hashStr('st' + zone) % 900) / 900) * (Math.PI / 2); }
  // roads continue from one district into the next: a lattice in map coordinates (same angle across a zone),
  // denser where it's more urban, then real highways and an arterial through every border
  paintStreets(g, s, TW, TH) {
    const m = this.map; const base = 9 * (s / 2);
    for (const d of m.districts) {
      const urban = d.urban ?? 0.5; const k = urban > 0.8 ? 1 : urban > 0.55 ? 2 : urban > 0.3 ? 3 : 5;
      const ang = this.streetAngle(d.zone); const pf = d.poly.flat(); const x0 = Math.min(...pf.map((p) => p[0])), x1 = Math.max(...pf.map((p) => p[0])), y0 = Math.min(...pf.map((p) => p[1])), y1 = Math.max(...pf.map((p) => p[1]));
      g.save(); this.pathFn(g, d.poly); g.clip();
      g.strokeStyle = `rgba(255,255,255,${0.16 + urban * 0.26})`; g.lineWidth = 1.1;
      const c = Math.cos(ang), sn = Math.sin(ang); const R = Math.hypot(x1 - x0, y1 - y0) * s; const cx = ((x0 + x1) / 2) * s, cy = ((y0 + y1) / 2) * s;
      for (const [ux, uy] of [[c, sn], [-sn, c]]) {
        // lines perpendicular to (ux,uy) at multiples of the global step: identical positions in neighbouring districts
        const p0 = cx * ux + cy * uy; const step = base * k;
        for (let t = Math.floor((p0 - R) / step) * step; t < p0 + R; t += step) {
          const px = ux * t, py = uy * t; g.beginPath(); g.moveTo(px - uy * 4000, py + ux * 4000); g.lineTo(px + uy * 4000, py - ux * 4000); g.stroke();
        }
      }
      g.restore();
    }
    const land = new Path2D(); for (const d of m.districts) for (const rg of d.poly) { rg.forEach(([x, y], i) => (i ? land.lineTo(x * s, y * s) : land.moveTo(x * s, y * s))); land.closePath(); }
    g.save(); g.clip(land); g.lineCap = 'round'; g.lineJoin = 'round';
    const curve = (pts) => { g.beginPath(); g.moveTo(pts[0][0] * s, pts[0][1] * s); if (pts.length === 2) g.lineTo(pts[1][0] * s, pts[1][1] * s); for (let i = 1; i < pts.length - 1; i++) { const [mx, my] = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]; g.quadraticCurveTo(pts[i][0] * s, pts[i][1] * s, i === pts.length - 2 ? pts[i + 1][0] * s : mx * s, i === pts.length - 2 ? pts[i + 1][1] * s : my * s); } g.stroke(); };
    const roads = m.roads || this.synthRoads();
    for (const [kind, w, a] of [['arterial', 3.2, 0.5], ['road', 3.6, 0.6], ['highway', 6, 0.85]]) {
      g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = w * (s / 2);
      for (const rd of roads) if (rd.k === kind && rd.p.length > 1) curve(rd.p);
    }
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1.6 * (s / 2); for (const rd of roads) if (rd.k === 'highway') curve(rd.p); // divided carriageway
    g.restore();
  }
  // maps without road data (e.g. hand-made ones): an arterial from each center to the shared border and on
  synthRoads() {
    const m = this.map; const by = Object.fromEntries(m.districts.map((d) => [d.id, d])); const out = [];
    const br = new Set((m.bridges || []).map(([a, b]) => [a, b].sort().join('|')));
    for (const [a, b] of m.links) {
      const A = by[a], B = by[b]; if (!A || !B) continue;
      let best = null, bd = Infinity;
      for (const ra of A.poly) for (const p of ra) for (const rb of B.poly) for (const q of rb) { const dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (dd < bd) { bd = dd; best = [p, q]; } }
      if (!best) continue;
      if (br.has([a, b].sort().join('|')) || bd > 64) { out.push({ k: 'arterial', p: [A.center, best[0]] }, { k: 'arterial', p: [B.center, best[1]] }); continue; }
      out.push({ k: 'arterial', p: [A.center, [(best[0][0] + best[1][0]) / 2, (best[0][1] + best[1][1]) / 2], B.center] });
    }
    return out;
  }

  buildBuildings() {
    const m = this.map; const total = this.quality === 'low' ? 1600 : 4200;
    const wsum = m.districts.reduce((a, d) => a + (d.area || 1000) * Math.pow(d.urban ?? 0.5, 1.6), 0);
    const KG = buildingKinds(); const style = styleOf(m); this.style = style;
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88 });
    const items = [];
    for (const d of m.districts) {
      const rnd = seeded(hashStr(d.id) + 7); const urban = d.urban ?? 0.5;
      const n = Math.round(total * (d.area || 1000) * Math.pow(urban, 1.6) / wsum);
      const [x0, y0, x1, y1] = this.dist[d.id].bbox; const [cx, cy] = d.center; const keep = 22;
      let placed = 0, tries = 0;
      while (placed < n && tries++ < n * 30) {
        const x = lerp(x0, x1, rnd()), y = lerp(y0, y1, rnd());
        if (!inPoly(x, y, d.poly) || (x - cx) ** 2 + (y - cy) ** 2 < keep * keep) continue;
        const e = 4; if (!inPoly(x + e, y, d.poly) || !inPoly(x - e, y, d.poly) || !inPoly(x, y + e, d.poly) || !inPoly(x, y - e, d.poly)) continue;
        const cd = Math.hypot(x - cx, y - cy) / Math.sqrt(d.area || 1000);
        const kind = pickKind(style, urban, rnd());
        let hgt = urban > 0.75 ? lerp(0.5, 3.6, Math.pow(rnd(), 2.2)) * (1.2 - Math.min(cd, 1) * 0.5) * style.h : lerp(0.25, 1.0 + urban * 1.4, Math.pow(rnd(), 2.5)) * (style.hOuter ?? 1);
        hgt *= KIND_H[kind] || 1; if (kind === 'sky') hgt = Math.max(hgt, 1.2 * style.h);
        const fp = lerp(0.35, 0.95, rnd()) * (urban > 0.6 ? 1 : 0.8);
        const ang = this.streetAngle(d.zone) + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.12;
        const [fx, fz] = ['minaret', 'spire', 'crystal'].includes(kind) ? [0.55, 0.55] : style.foot;
        items.push({ d: d.id, kind, x, y, h: hgt, w: fp * fx, l: fp * lerp(0.7, 1.6, rnd()) * fz, r: ang });
        placed++;
      }
    }
    // one instanced mesh per building kind; `inst` maps a global index to (mesh, local index)
    const byKind = {}; items.forEach((it, i) => (byKind[it.kind] = byKind[it.kind] || []).push(i));
    const meshes = {}; const where = [];
    for (const [k, list] of Object.entries(byKind)) { meshes[k] = new THREE.InstancedMesh(KG[k] || KG.box, mat, list.length); list.forEach((gi, li) => (where[gi] = [meshes[k], li])); }
    const inst = new THREE.Group(); Object.values(meshes).forEach((x) => inst.add(x));
    inst.setColorAt = (i, c) => where[i][0].setColorAt(where[i][1], c);
    Object.defineProperty(inst, 'instanceColor', { get: () => ({ set needsUpdate(v) { Object.values(meshes).forEach((x) => { if (x.instanceColor) x.instanceColor.needsUpdate = v; }); } }) });
    inst.dispose = () => Object.values(meshes).forEach((x) => x.dispose());
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const ranges = {};
    items.forEach((it, i) => {
      const w = this.toWorld(it.x, it.y); P.set(w.x, H + 0.16, w.z); Q.setFromAxisAngle(up, it.r); S.set(it.w, it.h, it.l);
      M.compose(P, Q, S); where[i][0].setMatrixAt(where[i][1], M); inst.setColorAt(i, new THREE.Color(NEUTRAL));
      (ranges[it.d] = ranges[it.d] || []).push(i);
    });
    this.buildings = inst; this.bRanges = ranges; this.bItems = items; this.root.add(inst);
  }

  buildBridges() {
    const cen = Object.fromEntries(this.map.districts.map((d) => [d.id, this.toWorld(...d.center)]));
    this.bridgeMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uClosed: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      // open: flowing cyan dashes · closed: dim red with a gap in the middle that blinks
      fragmentShader: 'varying vec2 vUv; uniform float uTime; uniform float uClosed; void main(){ float d=step(0.5,fract(vUv.x*14.0-uTime*0.8*(1.0-uClosed))); float e=smoothstep(0.0,0.08,vUv.x)*smoothstep(1.0,0.92,vUv.x); float gap=1.0-uClosed*(1.0-smoothstep(0.06,0.1,abs(vUv.x-0.5))); vec3 c=mix(vec3(0.35,0.85,1.0),vec3(1.0,0.25,0.2)*(0.6+0.4*sin(uTime*5.0)),uClosed); gl_FragColor=vec4(c*(0.35+0.65*d)*e*gap,(0.75-0.25*uClosed)*e*gap); }' });
    for (const [a, b, name] of this.map.bridges || []) {
      if (!cen[a] || !cen[b]) continue;
      const A = this.edgePoint(a, b), B = this.edgePoint(b, a);
      const mid = A.clone().add(B).multiplyScalar(0.5); mid.y = H + 2 + A.distanceTo(B) * 0.18;
      const curve = new THREE.QuadraticBezierCurve3(A.setY(H + 0.4), mid, B.setY(H + 0.4));
      this.root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.16, 6, false), this.bridgeMat));
    }
  }
  setBridgesClosed(on) { if (this.bridgeMat) this.bridgeMat.uniforms.uClosed.value = on ? 1 : 0; }
  edgePoint(a, b) { // point near district a's edge, toward b
    const A = this.toWorld(...this.dist[a].d.center), B = this.toWorld(...this.dist[b].d.center);
    const dir = B.clone().sub(A); const L = dir.length(); dir.normalize();
    let t = 0; const step = 0.6;
    while (t < L) { const p = A.clone().addScaledVector(dir, t + step); const mx = p.x / K + this.map.width / 2, my = p.z / K + this.map.height / 2; if (!inPoly(mx, my, this.dist[a].d.poly)) break; t += step; }
    return A.clone().addScaledVector(dir, Math.max(0, t - 1));
  }

  buildLabels() {
    for (const l of this.map.labels || []) {
      const m = this.textPlane(l.text, 3.2 * (l.size || 1), '#3db6ff', 0.42, 'Rajdhani', 700, 0.45);
      const w = this.toWorld(l.x, l.y); m.position.set(w.x, 0.02, w.z); m.rotation.y = -(l.angle || 0) * Math.PI / 180; this.root.add(m);
    }
    // district chips (HTML overlay)
    for (const d of this.map.districts) {
      const el = document.createElement('div'); el.className = 'chip';
      el.innerHTML = '<div class="chip-n"><span class="cmd-star">★</span><b>0</b></div><div class="chip-name"><span class="nm"></span><span class="worth"></span></div>';
      el.querySelector('.nm').textContent = d.name; el.querySelector('.worth').textContent = `★${d.worth || 1}`;
      el.querySelector('.worth').title = `Pays ${d.worth || 1}★ when you capture it. Troop bonuses only come from holding a whole district group.`;
      this.overlay.appendChild(el); this.labels[d.id] = el;
    }
    this.zoneLabels = [];
    for (const z of this.map.zones) {
      const mem = this.map.districts.filter((d) => d.zone === z.id); if (!mem.length) continue;
      let ax = 0, ay = 0, wsum = 0; for (const d of mem) { const w = Math.sqrt(d.area || 1000); ax += d.center[0] * w; ay += d.center[1] * w; wsum += w; }
      const el = document.createElement('div'); el.className = 'zone-label'; el.style.setProperty('--zc', z.color);
      el.innerHTML = `<div class="zn"></div><div class="zb">+${z.bonus} TROOPS</div>`; el.querySelector('.zn').textContent = z.name;
      this.overlay.appendChild(el); this.zoneLabels.push({ el, pos: this.toWorld(ax / wsum, ay / wsum).setY(H + 0.3), id: z.id });
    }
  }

  buildDust() {
    const n = 700, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * this.MW * 1.3; p[i * 3 + 1] = Math.random() * 40 + 2; p[i * 3 + 2] = (Math.random() - 0.5) * this.MH * 1.3; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.35, color: '#6fc8ff', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, map: this.tex.soft }));
    this.root.add(this.dust);
  }

  // ------------------------------------------------------------------ state sync
  applyColors(owners, hideChips = true) {
    this.paintColors(owners);
    const tmp = new THREE.Color();
    for (const [id, D] of Object.entries(this.dist)) {
      const col = new THREE.Color(owners[id] || NEUTRAL);
      D.uni.uCol.value.copy(col); D.edgeMat.color.copy(col).multiplyScalar(1.6); D.color = col;
      for (const i of this.bRanges[id] || []) { tmp.copy(col).multiplyScalar(0.9 + (i % 7) * 0.05); this.buildings.setColorAt(i, tmp); }
      if (hideChips && this.labels[id]) this.labels[id].style.visibility = 'hidden';
    }
    if (this.buildings.instanceColor) this.buildings.instanceColor.needsUpdate = true;
    if (this.hover) this.tintDistrict(this.hover, true);
  }

  sync(game) {
    const st = game.s; this.game = game;
    const owners = {}; const pc = st.players.map((p) => p.color);
    for (const [id, x] of Object.entries(st.d)) owners[id] = pc[x.owner];
    this.applyColors(owners, false);
    for (const [id] of Object.entries(this.dist)) {
      const el = this.labels[id]; const t = st.d[id];
      if (el) {
        el.style.visibility = '';
        el.querySelector('.chip-n b').textContent = t.owner < 0 ? '·' : t.troops; el.classList.toggle('free', t.owner < 0);
        const cmd = game.commanderAt(id); el.classList.toggle('cmd', !!cmd); if (cmd) el.style.setProperty('--cc', cmd.color);
        el.style.setProperty('--c', owners[id] || NEUTRAL);
        el.classList.toggle('outlaw', !!(st.outlaw && st.outlaw.p === t.owner));
      }
    }
    this.syncMarkers(game);
  }

  syncMarkers(game) {
    const st = game.s; const keep = new Set();
    this.markerCache = this.markerCache || {};
    for (const [id, t] of Object.entries(st.d)) {
      if (t.owner < 0) continue;
      const color = st.players[t.owner]?.color || NEUTRAL;
      const tier = t.troops >= 10 ? 3 : t.troops >= 5 ? 2 : 1;
      const key = `u:${id}`; keep.add(key);
      let u = this.markerCache[key];
      if (!u || u.userData.tier !== tier || u.userData.color !== color) {
        if (u) this.markers.remove(u);
        u = this.makeArmy(tier, color); u.userData = { tier, color, id };
        const c = this.dist[id].center; u.position.set(c.x, H + 0.15, c.z);
        u.rotation.y = this.faceAngle(game, id);
        this.markers.add(u); this.markerCache[key] = u;
      }
      if (t.st) {
        const sk = `s:${id}:${t.st}:${color}`; keep.add(sk);
        if (!this.markerCache[sk]) { const s = this.makeStructure(t.st, color); const c = this.dist[id].center; const off = this.structOffset(id); s.position.set(c.x + off.x, H + 0.15, c.z + off.z); this.markers.add(s); this.markerCache[sk] = s; }
      }
    }
    for (const p of st.players) {
      if (!p.alive || !p.commander.alive || !this.dist[p.commander.d]) continue;
      const ck = `c:${p.id}`; keep.add(ck);
      let c = this.markerCache[ck];
      if (!c) { c = this.makeCommander(p); this.markers.add(c); this.markerCache[ck] = c; }
      const w = this.dist[p.commander.d].center; c.userData.want = new THREE.Vector3(w.x - 2.6, H, w.z - 2.2);
      if (!c.userData.placed) { c.position.copy(c.userData.want); c.userData.placed = true; }
    }
    for (const k of Object.keys(this.markerCache)) if (!keep.has(k)) { this.markers.remove(this.markerCache[k]); delete this.markerCache[k]; }
  }
  structOffset(id) { const r = seeded(hashStr(id) + 3); const a = r() * Math.PI * 2; return { x: Math.cos(a) * 3.2, z: Math.sin(a) * 3.2 }; }
  faceAngle(game, id) {
    const st = game.s; const me = st.d[id].owner; let best = null, bt = -1;
    for (const n of game.adj[id]) if (st.d[n].owner !== me && st.d[n].troops > bt) { bt = st.d[n].troops; best = n; }
    if (!best) return 0; const a = this.dist[id].center, b = this.dist[best].center; return Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
  }

  holoMat(color, op = 0.9) {
    this.matCache = this.matCache || {}; const k = color + op;
    if (!this.matCache[k]) {
      const c = new THREE.Color(color);
      this.matCache[k] = { body: new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.35), emissive: c, emissiveIntensity: 0.55, metalness: 0.4, roughness: 0.35, transparent: true, opacity: op }),
        line: new THREE.LineBasicMaterial({ color: c.clone().lerp(new THREE.Color('#ffffff'), 0.45), transparent: true, opacity: 0.9 }) };
    }
    return this.matCache[k];
  }
  part(geo, mat, x, y, z, grp) { const m = new THREE.Mesh(geo, mat.body); m.position.set(x, y, z); grp.add(m); const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), mat.line); e.position.copy(m.position); grp.add(e); return m; }

  makeTank(color) {
    this.geo = this.geo || { hull: new THREE.BoxGeometry(2.4, 0.6, 1.5), tread: new THREE.BoxGeometry(2.6, 0.45, 0.35), tur: new THREE.BoxGeometry(1.15, 0.5, 0.95), gun: new THREE.CylinderGeometry(0.09, 0.11, 1.7, 6).rotateZ(Math.PI / 2) };
    const m = this.holoMat(color); const t = new THREE.Group();
    this.part(this.geo.hull, m, 0, 0.55, 0, t); this.part(this.geo.tread, m, 0, 0.25, 0.62, t); this.part(this.geo.tread, m, 0, 0.25, -0.62, t);
    this.part(this.geo.tur, m, -0.15, 1.08, 0, t); this.part(this.geo.gun, m, 0.95, 1.12, 0, t);
    return t;
  }
  makeArmy(tier, color) {
    const g = new THREE.Group(); const spots = [[[0, 0]], [[-1.1, -0.9], [1.1, 0.9]], [[0, -1.6], [-1.3, 1.1], [1.4, 1.0]]][tier - 1];
    for (const [x, z] of spots) { const t = this.makeTank(color); t.position.set(x, 0, z); t.scale.setScalar(0.85); g.add(t); }
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 2.85, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.y = 0.06; g.add(ring); g.userData.ring = ring;
    return g;
  }
  makeStructure(kind, color) {
    const m = this.holoMat(color, 0.92); const g = new THREE.Group(); const gold = this.holoMat('#ffd27a', 0.95);
    if (kind === 'bunker') {
      this.part(new THREE.SphereGeometry(1.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0, 0, g);
      this.part(new THREE.CylinderGeometry(1.7, 1.8, 0.3, 8), m, 0, 0.15, 0, g);
    } else if (kind === 'silo') {
      this.part(new THREE.CylinderGeometry(0.9, 1.1, 1.0, 10), m, 0, 0.5, 0, g);
      this.part(new THREE.CylinderGeometry(0.35, 0.35, 2.4, 8), m, 0, 2.0, 0, g);
      this.part(new THREE.ConeGeometry(0.35, 0.9, 8), this.holoMat('#ff5a3a'), 0, 3.65, 0, g);
    } else if (kind === 'relay') {
      this.part(new THREE.CylinderGeometry(0.12, 0.4, 5.5, 4), m, 0, 2.75, 0, g);
      const ring = this.part(new THREE.TorusGeometry(0.9, 0.06, 6, 24), m, 0, 4.2, 0, g); ring.rotation.x = Math.PI / 2; g.userData.spin = ring;
      const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: '#ff4040', blending: THREE.AdditiveBlending, depthWrite: false })); tip.position.y = 5.7; tip.scale.setScalar(1.2); g.add(tip); g.userData.blink = tip;
    } else if (kind === 'townhall') {
      this.part(new THREE.BoxGeometry(3.4, 0.4, 2.4), gold, 0, 0.2, 0, g);
      this.part(new THREE.BoxGeometry(3.0, 1.6, 2.0), m, 0, 1.2, 0, g);
      for (let i = 0; i < 4; i++) this.part(new THREE.CylinderGeometry(0.12, 0.12, 1.6, 6), gold, -1.1 + i * 0.73, 1.2, 1.1, g);
      const ped = new THREE.CylinderGeometry(1.9, 1.9, 0.6, 3, 1); ped.rotateZ(Math.PI / 2); ped.scale(1, 0.55, 1.15);
      this.part(ped, gold, 0, 2.25, 0, g);
      this.part(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 8), gold, 0, 2.9, 0, g);
      const flag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: '#ffd27a', blending: THREE.AdditiveBlending, depthWrite: false })); flag.position.y = 3.8; flag.scale.setScalar(2); g.add(flag); g.userData.blink = flag;
    }
    return g;
  }
  makeCommander(p) {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.4, 11, 20, 1, true), new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(p.color) }, uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform vec3 uC; uniform float uTime; void main(){ float a=(1.0-vUv.y)*0.5; a*=0.7+0.3*sin(vUv.y*40.0-uTime*6.0); gl_FragColor=vec4(uC*1.2,a*0.55); }' }));
    beam.position.y = 5.5; g.add(beam); g.userData.beam = beam;
    const tex = (this.portraitTex || {})[p.id] || null;
    const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, color: '#ffffff' });
    const sp = new THREE.Sprite(sm); const asp = tex?.image ? tex.image.width / tex.image.height : 0.85;
    sp.center.set(0.5, 0); sp.scale.set(8.5 * asp, 8.5, 1); sp.position.y = 3.2; g.add(sp); g.userData.sprite = sp; g.userData.aspect = asp;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: p.color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.center.set(0.5, 0.15); halo.scale.set(9, 11, 1); halo.position.y = 2.8; g.add(halo); g.userData.halo = halo;
    const m = this.holoMat(p.color, 0.95);
    this.part(new THREE.CylinderGeometry(1.5, 1.9, 0.5, 6), m, 0, 0.25, 0, g);
    this.part(new THREE.CylinderGeometry(0.9, 1.2, 0.5, 6), m, 0, 0.75, 0, g);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 0.9, 3, 24, 1, true), new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(p.color) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform vec3 uC; void main(){ gl_FragColor=vec4(uC, 0.2*(1.0-abs(vUv.y-0.5)*1.6)); }' }));
    cone.position.y = 2.5; g.add(cone);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.1, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = 0.12; g.add(ring); g.userData.ring = ring;
    return g;
  }

  // ------------------------------------------------------------------ interaction visuals
  // hovering lights up the whole district: flooded top, bright edges and buildings, slight lift
  setHover(id) {
    const prev = this.hover; this.hover = id;
    for (const [k, D] of Object.entries(this.dist)) { D.uni.uHi.value = k === id ? 1 : 0; D.liftWant = k === this.selected ? 0.9 : k === id ? 0.45 : 0; }
    if (prev && prev !== id) this.tintDistrict(prev, false);
    if (id) this.tintDistrict(id, true);
  }
  tintDistrict(id, on) {
    const D = this.dist[id]; if (!D) return;
    D.edgeMat.color.copy(D.color).multiplyScalar(1.6); if (on) D.edgeMat.color.lerp(new THREE.Color('#ffffff'), 0.45);
    if (!this.buildings) return; const tmp = new THREE.Color();
    for (const i of this.bRanges[id] || []) { tmp.copy(D.color).multiplyScalar((0.9 + (i % 7) * 0.05) * (on ? 1.35 : 1)); if (on) tmp.lerp(new THREE.Color('#ffffff'), 0.08); this.buildings.setColorAt(i, tmp); }
    if (this.buildings.instanceColor) this.buildings.instanceColor.needsUpdate = true;
  }
  setSelected(id) { this.selected = id; for (const [k, D] of Object.entries(this.dist)) { D.uni.uSel.value = k === id ? 1 : 0; D.liftWant = k === id ? 0.9 : k === this.hover ? 0.45 : 0; } }
  // outline the whole zone (the troop-bonus group) of a clicked territory; null clears it
  setZoneFocus(id) {
    const zid = id ? this.dist[id]?.d.zone : null; if (zid === this.zoneFocus) return; this.zoneFocus = zid;
    const g = this.zoneCanvas.getContext('2d'); const s = this.zoneCanvas.width / this.map.width;
    g.clearRect(0, 0, this.zoneCanvas.width, this.zoneCanvas.height);
    const z = zid ? this.map.zones.find((q) => q.id === zid) : null;
    if (z) {
      g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.lineJoin = 'round';
      for (const d of this.map.districts) if (d.zone === zid) { g.beginPath(); for (const ring of d.poly) { ring.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s))); g.closePath(); } g.fill(); g.stroke(); }
    }
    this.zoneTex.needsUpdate = true;
    const col = new THREE.Color(z?.color || '#ffffff').lerp(new THREE.Color('#ffffff'), 0.4);
    for (const D of Object.values(this.dist)) { D.uni.uZoneOn.value = z ? 1 : 0; D.uni.uZoneCol.value.copy(col); }
    for (const L of this.zoneLabels || []) L.el.classList.toggle('focus', L.id === zid);
  }
  setChip(id, text, color) { const el = this.labels[id]; if (!el) return; el.style.visibility = ''; el.querySelector('.chip-n b').textContent = text; if (color) el.style.setProperty('--c', color); el.classList.toggle('free', text === '·'); }
  setTargets(ids, color = '#ff3040') {
    const set = new Set(ids || []);
    for (const [k, D] of Object.entries(this.dist)) { D.uni.uTgt.value = set.has(k) ? 1 : 0; D.uni.uTgtCol.value.set(color); }
    for (const [k, el] of Object.entries(this.labels)) el.classList.toggle('target', set.has(k));
    this.targets = set;
  }
  setArrow(from, to, color = '#ff3a3a') {
    if (this.arrow) { this.root.remove(this.arrow); this.arrow = null; }
    if (!from || !to) return;
    const A = this.dist[from].center.clone().setY(H + 1), B = this.dist[to].center.clone().setY(H + 1);
    const mid = A.clone().add(B).multiplyScalar(0.5); mid.y += 4 + A.distanceTo(B) * 0.25;
    const curve = new THREE.QuadraticBezierCurve3(A, mid, B.clone().lerp(mid, 0.12));
    const mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uC: { value: new THREE.Color(color) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float uTime; uniform vec3 uC; void main(){ float s=fract(vUv.x*6.0-uTime*2.0); float a=smoothstep(0.0,0.5,s)*(1.0-smoothstep(0.6,1.0,s)); gl_FragColor=vec4(uC*1.6,(0.35+0.65*a)*smoothstep(0.0,0.1,vUv.x)); }' });
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.38, 8, false), mat));
    const head = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.4, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    const end = curve.getPoint(1), tan = curve.getTangent(1); head.position.copy(end); head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan.normalize());
    g.add(head); g.userData.mat = mat; this.arrow = g; this.root.add(g);
  }

  setGhost(id, kind, color = '#ffd27a') {
    if (this.ghost) { this.root.remove(this.ghost); this.ghost = null; }
    if (!id || !kind || !this.dist[id]) return;
    const g = this.makeStructure(kind, color); g.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.45; } });
    if (!this.dist[id]) return; const c = this.dist[id].center; const off = this.structOffset(id); g.position.set(c.x + off.x, H + 0.2, c.z + off.z); g.userData.ghost = true;
    this.ghost = g; this.root.add(g);
  }

  // ------------------------------------------------------------------ camera
  overviewCam(instant) { const w = this.cam.want; w.target.set(0, 0, 4); w.dist = Math.max(this.MW, this.MH * 1.4) * 1.05; w.pitch = 0.98; w.yaw = 0; if (instant) this.snapCam(); }
  snapCam() { const c = this.cam, w = c.want; c.target.copy(w.target); c.dist = w.dist; c.pitch = w.pitch; c.yaw = w.yaw; }
  flyTo(id, dist = 75) { const D = this.dist[id]; if (!D) return; this.cam.want.target.copy(D.center); this.cam.want.dist = dist; }
  flyBetween(a, b) {
    const A = this.dist[a]?.center, B = this.dist[b]?.center; if (!A || !B) return;
    this.cam.want.target.copy(A).add(B).multiplyScalar(0.5); this.cam.want.dist = Math.max(55, A.distanceTo(B) * 2.4);
  }
  pan(dx, dz) {
    const w = this.cam.want; const s = w.dist / 120; const cy = Math.cos(w.yaw), sy = Math.sin(w.yaw);
    w.target.x += (dx * cy - dz * sy) * s; w.target.z += (dx * sy + dz * cy) * s;
    w.target.x = Math.max(-this.bounds.x, Math.min(this.bounds.x, w.target.x)); w.target.z = Math.max(-this.bounds.z, Math.min(this.bounds.z, w.target.z));
  }
  zoom(f) { const w = this.cam.want; w.dist = Math.max(22, Math.min(Math.max(this.MW, this.MH) * 1.5, w.dist * f)); }
  orbit(dyaw, dpitch) { const w = this.cam.want; w.yaw += dyaw; w.pitch = Math.max(0.55, Math.min(1.35, w.pitch + dpitch)); }
  shake(n) { this.cam.shake = Math.max(this.cam.shake, n); }

  pick(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -H), hit)) return null;
    const mx = hit.x / K + this.map.width / 2, my = hit.z / K + this.map.height / 2;
    for (const [id, D] of Object.entries(this.dist)) { const b = D.bbox; if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) continue; if (inPoly(mx, my, D.d.poly)) return id; }
    return null;
  }
  screenOf(id, y = H + 4) {
    if (!this.dist[id]) return { x: -9999, y: -9999, z: 2 }; const v = this.dist[id].center.clone().setY(y).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, z: v.z };
  }

  // ------------------------------------------------------------------ effects
  tween(dur, fn, done) { this.anims.push({ t: 0, dur, fn, done }); }
  wait(ms) { return new Promise((r) => setTimeout(r, ms / (this.speed || 1))); }

  explosion(pos, scale = 1, color = '#ffb060') {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.position.copy(pos); this.root.add(sp);
    this.tween(0.7, (t) => { sp.scale.setScalar(scale * (2 + 9 * ease(t))); sp.material.opacity = 1 - t; }, () => this.root.remove(sp));
    const n = 26, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), v = [];
    for (let i = 0; i < n; i++) { p.set([pos.x, pos.y, pos.z], i * 3); v.push(new THREE.Vector3((Math.random() - 0.5) * 14, Math.random() * 12 + 3, (Math.random() - 0.5) * 14).multiplyScalar(scale)); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.9 * scale, map: this.tex.soft, color: '#ffcc80', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.root.add(pts);
    this.tween(1.0, (t, dt) => { const a = g.attributes.position; for (let i = 0; i < n; i++) { v[i].y -= 30 * dt; a.setXYZ(i, a.getX(i) + v[i].x * dt, Math.max(H, a.getY(i) + v[i].y * dt), a.getZ(i) + v[i].z * dt); } a.needsUpdate = true; pts.material.opacity = 1 - t; }, () => this.root.remove(pts));
    this.flash.position.copy(pos).setY(pos.y + 4); this.flash.intensity = 120 * scale; this.flash.color.set(color);
    this.shake(0.5 * scale);
  }
  ring(id, color, maxR = 14) {
    if (!this.dist[id]) return; const c = this.dist[id].center; const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(c.x, H + 0.4, c.z); this.root.add(m);
    this.tween(1.1, (t) => { m.scale.setScalar(1 + maxR * ease(t)); m.material.opacity = 1 - t; }, () => this.root.remove(m));
  }
  tracer(from, to, color, delay = 0, arc = 3) {
    return new Promise((res) => setTimeout(() => {
      const A = this.dist[from].center.clone().setY(H + 1.5).add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
      const B = this.dist[to].center.clone().setY(H + 1).add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
      const mid = A.clone().add(B).multiplyScalar(0.5); mid.y += arc + A.distanceTo(B) * 0.15;
      const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color, blending: THREE.AdditiveBlending, depthWrite: false })); sp.scale.setScalar(1.6); this.root.add(sp);
      const trail = [];
      this.tween(0.42, (t) => {
        sp.position.copy(curve.getPoint(t));
        if (Math.random() < 0.8) { const s = new THREE.Sprite(sp.material.clone()); s.position.copy(sp.position); s.scale.setScalar(0.9); this.root.add(s); trail.push(s); this.tween(0.35, (u) => { s.material.opacity = 1 - u; s.scale.setScalar(0.9 * (1 - u)); }, () => this.root.remove(s)); }
      }, () => { this.root.remove(sp); res(B); });
    }, delay));
  }
  async missile(from, to, color = '#ff6a3a') {
    const A = this.dist[from].center.clone().setY(H + 3.5), B = this.dist[to].center.clone().setY(H + 0.5);
    const mid = A.clone().add(B).multiplyScalar(0.5); mid.y += 18 + A.distanceTo(B) * 0.35;
    const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
    const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color, blending: THREE.AdditiveBlending, depthWrite: false })); head.scale.setScalar(3); this.root.add(head);
    await new Promise((res) => this.tween(1.3, (t) => {
      head.position.copy(curve.getPoint(ease(t)));
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: '#ffd0a0', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.position.copy(head.position); s.scale.setScalar(1.4); this.root.add(s);
      this.tween(0.9, (u) => { s.material.opacity = 0.7 * (1 - u); s.scale.setScalar(1.4 + u * 2); }, () => this.root.remove(s));
    }, () => { this.root.remove(head); res(); }));
    this.explosion(B, 2.2);
  }
  floatText(id, text, color = '#fff') {
    const p = this.screenOf(id, H + 6); const el = document.createElement('div'); el.className = 'float-text'; el.textContent = text; el.style.color = color;
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; this.overlay.appendChild(el); setTimeout(() => el.remove(), 1600);
  }
  pulseChip(id) { const el = this.labels[id]; if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }

  // ------------------------------------------------------------------ frame loop
  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta()) * (this.speed || 1); this.time += dt;
    const c = this.cam, w = c.want, k = 1 - Math.pow(0.0025, dt);
    c.target.lerp(w.target, k); c.dist = lerp(c.dist, w.dist, k); c.pitch = lerp(c.pitch, w.pitch, k); c.yaw = lerp(c.yaw, w.yaw, k);
    const sh = c.shake > 0.001 ? new THREE.Vector3((Math.random() - 0.5) * c.shake, (Math.random() - 0.5) * c.shake, (Math.random() - 0.5) * c.shake) : new THREE.Vector3(); c.shake *= Math.pow(0.02, dt);
    this.camera.position.set(c.target.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, c.target.y + Math.sin(c.pitch) * c.dist, c.target.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist).add(sh);
    this.camera.lookAt(c.target.clone().add(sh));
    if (this.waterMat) this.waterMat.uniforms.uTime.value = this.time;
    if (this.bridgeMat) this.bridgeMat.uniforms.uTime.value = this.time;
    this.flash.intensity *= Math.pow(0.02, dt);
    for (const D of Object.values(this.dist)) { D.uni.uTime.value = this.time; D.lift = lerp(D.lift, D.liftWant, k); D.group.position.y = D.lift; }
    if (this.arrow) this.arrow.userData.mat.uniforms.uTime.value = this.time;
    if (this.markers) for (const m of this.markers.children) {
      const u = m.userData;
      if (u.id && this.dist[u.id]) m.position.y = H + 0.15 + this.dist[u.id].lift;
      if (u.ring) u.ring.rotation.y += dt * 0.6;
      if (u.spin) u.spin.rotation.z += dt * 2;
      if (u.blink) u.blink.material.opacity = 0.4 + 0.6 * (Math.sin(this.time * 4) > 0 ? 1 : 0.2);
      if (u.beam) {
        u.beam.material.uniforms.uTime.value = this.time; if (u.want) m.position.lerp(u.want, k * 0.45);
        const big = Math.max(1, Math.min(2.4, c.dist / 95)); m.scale.setScalar(big);
        u.sprite.position.y = 3.2 + Math.sin(this.time * 2) * 0.25; u.sprite.material.opacity = 0.86 + 0.14 * Math.sin(this.time * 23) * Math.sin(this.time * 7);
      }
    }
    if (this.dust) this.dust.rotation.y += dt * 0.004;
    if (this.ghost) { this.ghost.rotation.y += dt * 0.8; this.ghost.position.y = H + 0.4 + Math.sin(this.time * 3) * 0.3; }
    for (let i = this.anims.length - 1; i >= 0; i--) { const a = this.anims[i]; a.t += dt; const t = Math.min(1, a.t / a.dur); a.fn(t, dt); if (t >= 1) { this.anims.splice(i, 1); a.done && a.done(); } }
    // overlay chips
    if (this.map) {
      const zoomed = c.dist < 120;
      for (const [id, el] of Object.entries(this.labels)) {
        const p = this.screenOf(id, H + 0.5 + (this.dist[id].lift || 0));
        if (p.z > 1) { el.style.display = 'none'; continue; }
        el.style.display = ''; el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        el.classList.toggle('named', true); el.classList.toggle('far', !zoomed && id !== this.hover && id !== this.selected);
      }
      const showZones = c.dist > 105 && !!this.game;
      if (this.zoneW) this.zoneW.value = Math.min(5.5, Math.max(2.2, c.dist / 42));
      for (const z of this.zoneLabels || []) {
        const v = z.pos.clone().project(this.camera); const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
        z.el.style.display = v.z > 1 ? 'none' : ''; z.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; z.el.classList.toggle('show', showZones || z.id === this.zoneFocus);
      }
    }
    this.composer.render();
  }
}
