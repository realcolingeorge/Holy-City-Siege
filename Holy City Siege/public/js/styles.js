// Local architecture: building kinds, per-city style mixes and landmark models.
// Building kinds are unit-footprint (1×1), unit-height geometries with a baked dark→light vertex gradient,
// instanced on the map and in the hologram projector. Landmarks are small procedural models picked from
// the landmark's name (a dome for a basilica, minarets for a mosque, a bowl for a stadium…).
import * as THREE from 'three';

const B = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const prism = (pts, depth, z0 = -depth / 2) => { const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, z0); };
const cyl = (rt, rb, h, seg, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y + h / 2, z);
const cone = (r, h, seg, x = 0, y = 0, z = 0, rot = 0) => new THREE.ConeGeometry(r, h, seg).rotateY(rot).translate(x, y + h / 2, z);
const sphereCap = (r, x = 0, y = 0, z = 0) => new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y, z);

// merge parts into one non-indexed geometry with a vertical brightness gradient (roof parts brighter)
export function merge(parts, top = 1) {
  const pos = [], nor = [], col = [];
  for (const [g0, bright = 0] of parts.map((p) => (Array.isArray(p) ? p : [p, 0]))) {
    const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      const v = Math.min(1, 0.12 + 0.58 * Math.max(0, Math.min(1, p.getY(i) / top)) + bright); col.push(v, v, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

let KINDS = null;
export function kinds() {
  if (KINDS) return KINDS;
  const ruin = (() => { const g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 3).translate(0, 0.5, 0); const p = g.attributes.position; let s = 7; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.99) p.setY(i, 0.45 + r() * 0.55); return g; })();
  KINDS = {
    box: merge([B(1, 1, 1)]),
    gable: merge([B(1, 0.68, 1), [prism([[-0.56, 0.66], [0.56, 0.66], [0, 1]], 1.04), 0.1]]),
    hip: merge([B(1, 0.7, 1), [cone(0.76, 0.3, 4, 0, 0.7, 0, Math.PI / 4), 0.12]]),
    spire: merge([B(0.55, 0.42, 0.55), B(0.36, 0.18, 0.36, 0, 0.42), [cone(0.25, 0.4, 4, 0, 0.6, 0, Math.PI / 4), 0.15]]),
    dome: merge([B(1, 0.5, 1), cyl(0.36, 0.36, 0.1, 16, 0, 0.5), [sphereCap(0.36, 0, 0.6), 0.15], cyl(0.05, 0.05, 0.1, 6, 0, 0.92)]),
    gothic: merge([B(1, 0.72, 1), ...[[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]].map(([x, z]) => [B(0.14, 0.28, 0.14, x, 0.72, z), 0.1]), [prism([[-0.4, 0.72], [0.4, 0.72], [0, 0.9]], 0.8), 0.08]]),
    minaret: merge([cyl(0.13, 0.16, 0.82, 10), cyl(0.2, 0.2, 0.04, 10, 0, 0.62), [cone(0.13, 0.18, 10, 0, 0.82), 0.15]]),
    sky: merge([B(1, 0.72, 1), B(0.74, 0.2, 0.74, 0, 0.72), [B(0.42, 0.06, 0.42, 0, 0.92), 0.1], cyl(0.02, 0.02, 0.06, 4, 0, 0.98)]),
    ruin: merge([ruin]),
    factory: merge([B(1, 0.32, 0.7, 0, 0, 0.1), ...[0, 1, 2].map((k) => [prism([[-0.5, 0.32], [0.5, 0.32], [0.5, 0.42]], 0.22, -0.25 + k * 0.23), 0.06]), [cyl(0.07, 0.1, 1, 8, 0.35, 0, -0.35), 0.05]]),
    block: merge([cyl(0.66, 0.66, 1, 8).rotateY(Math.PI / 8)]),
    dutch: merge([B(1, 0.55, 0.8), [prism([[-0.5, 0.55], [0.5, 0.55], [0, 0.85]], 0.84), 0.12], [prism([[-0.22, 0.55], [0.22, 0.55], [0.22, 0.85], [0.12, 0.95], [0, 1], [-0.12, 0.95], [-0.22, 0.85]], 0.06, 0.4), 0.2]]),
    favela: merge([B(1, 0.45, 1), B(0.7, 0.35, 0.6, 0.12, 0.45, -0.1), [B(0.4, 0.2, 0.4, -0.15, 0.8, 0.15), 0.08]]),
    rock: merge([new THREE.DodecahedronGeometry(0.62).scale(1, 0.75, 1).translate(0, 0.35, 0)]),
    crystal: merge([[new THREE.OctahedronGeometry(0.3).scale(1, 1.7, 1).translate(0, 0.5, 0), 0.25], [new THREE.OctahedronGeometry(0.16).scale(1, 1.6, 1).translate(0.28, 0.25, 0.1), 0.2]]),
    pagoda: merge([B(1, 0.35, 1), [cone(0.8, 0.18, 4, 0, 0.35, 0, Math.PI / 4), 0.1], B(0.6, 0.25, 0.6, 0, 0.5), [cone(0.55, 0.18, 4, 0, 0.75, 0, Math.PI / 4), 0.12]]),
  };
  return KINDS;
}

// [kind, weight] mixes for core (very urban) / mid / outer districts, height multipliers, footprint shapes
const S = (core, mid, outer, o = {}) => ({ core, mid, outer, h: 1, hOuter: 1, foot: [1, 1], ...o });
export const STYLES = {
  lowcountry: S([['box', 4], ['gable', 4], ['hip', 2], ['spire', 1]], [['gable', 6], ['hip', 3], ['box', 2], ['spire', 0.4]], [['gable', 5], ['hip', 4], ['box', 1]], { h: 0.55, label: 'Lowcountry & Holy City steeples' }),
  gothic: S([['gothic', 5], ['box', 2], ['spire', 1], ['gable', 2]], [['gable', 5], ['box', 3], ['gothic', 1], ['hip', 2]], [['gable', 5], ['hip', 4], ['box', 1]], { h: 0.7, label: 'Collegiate Gothic' }),
  campus: S([['gable', 5], ['box', 3], ['gothic', 1], ['spire', 0.5]], [['gable', 5], ['hip', 3], ['box', 2]], [['gable', 4], ['hip', 5], ['box', 1]], { h: 0.5, label: 'Brick campus halls' }),
  dome: S([['gable', 4], ['box', 3], ['gothic', 2], ['spire', 1], ['dome', 0.5]], [['gable', 5], ['hip', 3], ['box', 2]], [['gable', 4], ['hip', 5], ['box', 1]], { h: 0.55, label: 'Gothic revival campus' }),
  bay: S([['sky', 5], ['box', 3], ['gable', 2]], [['gable', 6], ['box', 3], ['hip', 1]], [['hip', 5], ['gable', 3], ['box', 2]], { h: 1.25, label: 'Victorians & glass towers' }),
  brownstone: S([['box', 5], ['sky', 2], ['spire', 0.6], ['dome', 0.3]], [['box', 6], ['gable', 2], ['spire', 0.4]], [['gable', 4], ['hip', 4], ['box', 2]], { h: 0.95, label: 'Brownstones & steeples' }),
  georgian: S([['box', 7], ['spire', 0.6], ['dome', 0.3], ['gable', 2]], [['box', 5], ['gable', 4], ['spire', 0.3]], [['gable', 5], ['hip', 4], ['box', 1]], { h: 0.6, label: 'Georgian terraces' }),
  roman: S([['hip', 6], ['box', 3], ['dome', 1], ['spire', 0.5]], [['hip', 6], ['box', 4], ['dome', 0.3]], [['hip', 6], ['box', 3]], { h: 0.6, label: 'Terracotta roofs & domes' }),
  eixample: S([['block', 8], ['box', 1], ['spire', 0.3]], [['block', 5], ['box', 4], ['hip', 1]], [['box', 4], ['hip', 4], ['block', 1]], { h: 0.6, foot: [1.25, 1.25], label: 'Eixample blocks' }),
  stalingrad: S([['ruin', 7], ['box', 2], ['factory', 1]], [['ruin', 6], ['factory', 3], ['box', 1]], [['ruin', 3], ['gable', 4], ['factory', 1]], { h: 0.8, label: 'Ruins & factory halls' }),
  harbour: S([['sky', 5], ['box', 4]], [['hip', 4], ['box', 4], ['gable', 2]], [['hip', 6], ['gable', 3], ['box', 1]], { h: 1.25, label: 'Harbour towers & bungalows' }),
  andes: S([['sky', 4], ['box', 5]], [['box', 5], ['hip', 4]], [['hip', 6], ['box', 3]], { h: 1.1, label: 'Towers below the cordillera' }),
  rio: S([['favela', 5], ['sky', 3], ['box', 2]], [['favela', 6], ['box', 3], ['hip', 1]], [['favela', 3], ['hip', 4], ['box', 2]], { h: 0.9, label: 'Favelas & beachfront towers' }),
  cape: S([['sky', 3], ['box', 4], ['dutch', 2]], [['dutch', 4], ['box', 4], ['hip', 2]], [['dutch', 4], ['hip', 4], ['box', 2]], { h: 0.85, label: 'Cape Dutch gables' }),
  hk: S([['sky', 9], ['box', 1]], [['sky', 6], ['box', 4]], [['box', 4], ['sky', 3], ['hip', 2]], { h: 2.0, hOuter: 1.4, foot: [0.7, 0.7], label: 'Super-tall towers' }),
  saigon: S([['box', 6], ['sky', 2], ['dome', 0.3]], [['box', 7], ['hip', 2]], [['hip', 5], ['box', 4]], { h: 0.9, foot: [0.45, 1.25], label: 'Tube houses & towers' }),
  lion: S([['sky', 5], ['box', 3]], [['box', 7], ['sky', 2]], [['box', 5], ['hip', 3]], { h: 1.4, foot: [0.6, 1.9], label: 'HDB slabs & skyline' }),
  ottoman: S([['hip', 5], ['box', 3], ['dome', 1.2], ['minaret', 0.8]], [['hip', 6], ['box', 3], ['dome', 0.4], ['minaret', 0.3]], [['hip', 6], ['box', 3]], { h: 0.65, label: 'Domes & minarets' }),
  roshar: S([['rock', 4], ['box', 3], ['crystal', 2]], [['rock', 5], ['crystal', 3]], [['rock', 5], ['crystal', 4]], { h: 0.6, label: 'Stone warcamps & gemhearts' }),
  modern: S([['sky', 4], ['box', 6]], [['box', 6], ['gable', 3]], [['gable', 5], ['hip', 4]], {}),
};
export const styleOf = (map) => STYLES[map?.style] || STYLES[map?.id === 'charleston' ? 'lowcountry' : 'modern'];

export function pickKind(style, urban, r) {
  const mix = urban > 0.75 ? style.core : urban > 0.45 ? style.mid : style.outer;
  let t = r * mix.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of mix) { if ((t -= w) <= 0) return k; }
  return mix[0][0];
}
// height per kind relative to the generic building height
export const KIND_H = { box: 1, gable: 0.75, hip: 0.75, spire: 1.6, dome: 1.1, gothic: 1.15, minaret: 2.2, sky: 1.6, ruin: 1, factory: 0.9, block: 0.9, dutch: 0.7, favela: 0.6, rock: 0.7, crystal: 1.4, pagoda: 1 };

// ------------------------------------------------------------------ landmarks
const L = (...geos) => merge(geos);
const ARCH = [
  [/opera/i, () => L(B(2.6, 0.25, 1.4), ...[0, 1, 2, 3].map((i) => new THREE.SphereGeometry(0.55 + i * 0.08, 10, 8, 0, Math.PI, 0, Math.PI / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.6 - i * 0.1, 0.6).translate(-0.9 + i * 0.6, 0.25, 0)))],
  [/sagrada/i, () => L(B(2, 0.9, 1.2), ...[-0.7, -0.25, 0.25, 0.7].map((x, i) => cyl(0.08, 0.14, 2.2 + (i % 3) * 0.4, 8, x, 0.4, -0.3)), cone(0.18, 0.5, 8, 0, 3.0, -0.3), cyl(0.12, 0.2, 2.4, 8, 0, 0.4, 0.3))],
  [/mosque|sophia|süleymaniye|camii|cami|sultan abu bakar|eyüp|fatih|ortaköy|çamlıca/i, () => L(B(2, 0.6, 2), cyl(0.8, 0.8, 0.15, 20, 0, 0.6), sphereCap(0.8, 0, 0.75), ...[[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]].map(([x, z]) => cyl(0.07, 0.09, 2.3, 10, x, 0, z)), ...[[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]].map(([x, z]) => cone(0.09, 0.3, 10, x, 2.3, z)))],
  [/christ the redeemer|virgin|statue|buddha|merlion|monument|memorial|motherland|hill 102/i, () => L(B(0.9, 0.5, 0.9), cyl(0.12, 0.18, 1.6, 8, 0, 0.5), B(1.5, 0.14, 0.18, 0, 1.55), new THREE.SphereGeometry(0.14, 8, 6).translate(0, 2.25, 0))],
  [/stadium|bowl|coliseum|death valley|maracanã|aviva|fenway|field|arena|racecourse|purcell|olímpico|olympic|camp nou|valley/i, () => L(new THREE.CylinderGeometry(1.4, 1.1, 0.6, 24, 1, true).translate(0, 0.3, 0).scale(1.3, 1, 1), new THREE.TorusGeometry(1.25, 0.12, 6, 24).rotateX(Math.PI / 2).scale(1.3, 1, 1).translate(0, 0.62, 0), B(1.6, 0.04, 1, 0, 0.02))],
  [/colosseum|cestius|caracalla/i, () => L(new THREE.CylinderGeometry(1.4, 1.4, 1.1, 24, 3, true).scale(1.3, 1, 1).translate(0, 0.55, 0), new THREE.CylinderGeometry(1.0, 1.0, 0.7, 24, 2, true).scale(1.3, 1, 1).translate(0, 0.35, 0))],
  [/bridge|tsing ma|golden gate/i, () => L(B(0.25, 2.6, 0.25, -0.9), B(0.25, 2.6, 0.25, 0.9), B(2.4, 0.12, 0.5, 0, 0.9), B(2.0, 0.08, 0.3, 0, 2.4))],
  [/light|lighthouse|bonita|baily/i, () => L(cyl(0.22, 0.34, 1.8, 12), cyl(0.3, 0.3, 0.3, 12, 0, 1.8), cone(0.3, 0.3, 12, 0, 2.1))],
  [/fort|castle|fortress|prison|gaol|keep|bunker|seven towers|bastion|kurgan bunker|stronghold|hisarı|moultrie|sumter|independence/i, () => L(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => cyl(0.32, 0.36, 1.1, 10, x, 0, z)), B(2, 0.7, 0.2, 0, 0, -1), B(2, 0.7, 0.2, 0, 0, 1), B(0.2, 0.7, 2, -1, 0, 0), B(0.2, 0.7, 2, 1, 0, 0), B(0.8, 0.9, 0.8))],
  [/pyramid|transamerica/i, () => L(new THREE.ConeGeometry(0.7, 3.6, 4).rotateY(Math.PI / 4).translate(0, 1.8, 0), B(0.2, 0.6, 1.4, 0, 0.4, 0))],
  [/airport|tower sfo|control tower|cpt tower|scl|hkg|gig|kingsford|logan|jewel|tân sơn|tweed|sbn|bcn|fco/i, () => L(cyl(0.18, 0.26, 1.9, 10), cyl(0.5, 0.36, 0.35, 10, 0, 1.9), cyl(0.04, 0.04, 0.3, 4, 0, 2.25), B(2.6, 0.06, 0.4, 0, 0, 1.2))],
  [/mountain|peak|head|rock|table|lion's|devil|sugarloaf|corcovado|tamalpais|east rock|west rock|sleeping giant|pedra|mamayev|hill|morro|gávea|giant/i, () => L(new THREE.ConeGeometry(1.6, 1.8, 7).scale(1.2, 1, 1).translate(0, 0.9, 0), new THREE.ConeGeometry(0.9, 1.1, 6).translate(0.9, 0.55, 0.5))],
  [/elevator|works|factory|steel|cranes|port|refiner|container|distillery|chimneys|power station|gazometro|storehouse/i, () => L(B(2.2, 0.7, 1.2), ...[-0.6, 0, 0.6].map((x) => cyl(0.12, 0.16, 2.2, 8, x, 0, -0.75)), B(0.5, 1.6, 0.5, 1.2, 0, 0.6))],
  [/gemheart|chrysalis|oathgate|parshendi|crystal|warcamp|kholin|sadeas|sebarial/i, () => L(new THREE.OctahedronGeometry(0.55).scale(1, 2.2, 1).translate(0, 1.2, 0), new THREE.OctahedronGeometry(0.3).scale(1, 2, 1).translate(0.6, 0.6, 0.2), new THREE.OctahedronGeometry(0.25).scale(1, 2, 1).translate(-0.5, 0.5, -0.3), new THREE.DodecahedronGeometry(1).scale(1.3, 0.3, 1.3))],
  [/dome|capitol|state house|pantheon|main building|custom house|st\. peter|palace|vittoriano|moneda|haydarpaşa|people's committee|jameson|museum|hall\b(?!.*tower)/i, () => L(B(2.2, 0.8, 1.4), ...[-0.8, -0.4, 0, 0.4, 0.8].map((x) => cyl(0.06, 0.06, 0.8, 6, x, 0, 0.72)), cyl(0.5, 0.5, 0.3, 16, 0, 0.8), sphereCap(0.5, 0, 1.1), cyl(0.06, 0.06, 0.35, 6, 0, 1.55))],
  [/church|cathedral|basilica|chapel|mission|notre|trinità|santa maria|dolores|candelária|abbey|monastery|temple|grace|old north|patriarchate|kirk|steeple|harkness|sather|hoover|tillman|clock/i, () => L(B(1.0, 1.0, 1.8, 0, 0, 0.4), B(0.7, 1.6, 0.7, 0, 0, -0.8), B(0.5, 0.5, 0.5, 0, 1.6, -0.8), new THREE.ConeGeometry(0.4, 1.1, 4).rotateY(Math.PI / 4).translate(0, 2.65, -0.8), prism([[-0.55, 1], [0.55, 1], [0, 1.45]], 1.8, -0.5))],
  [/tower|centre|center|building|plaza|landmark 81|bitexco|salesforce|tribune|prudential|sapphire|glòries|torre|icc|bank of china|lippo|kline|crown|peak tower|sydney tower|costanera|marina bay sands|gran torre/i, (n) => /marina bay sands/i.test(n) ? L(B(0.5, 2.6, 0.6, -0.9), B(0.5, 2.6, 0.6, 0, 0, 0), B(0.5, 2.6, 0.6, 0.9), B(2.8, 0.18, 0.8, 0, 2.6)) : L(B(0.9, 2.4, 0.9), B(0.6, 0.6, 0.6, 0, 2.4), cyl(0.04, 0.04, 0.6, 4, 0, 3.0))],
  [/market|bazaar|square|quay|wharf|pier|steps|street|corso|promenade|beach|boardwalk|commons|green|garden|park|walkway/i, () => L(B(2.2, 0.5, 1.2), prism([[-1.15, 0.5], [1.15, 0.5], [0, 0.95]], 1.3), ...[-0.8, -0.3, 0.2, 0.7].map((x) => B(0.12, 0.5, 0.12, x, 0, 0.75)))],
];
export function landmarkGeo(name, style) {
  const n = name || '';
  for (const [re, f] of ARCH) if (re.test(n)) return f(n);
  // fall back on the city's own signature building
  const k = { ottoman: ARCH[2], roshar: ARCH[13], hk: ARCH[16], stalingrad: ARCH[12] }[style];
  return k ? k[1](n) : ARCH[15][1](n);
}
