import * as THREE from 'three';
import { WIND } from './wind.js';
import { makeRng } from './utils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// FONDO EN CAPAS: tres anillos de colinas / montañas redondeadas y nubes esponjosas alrededor del mapa.
// Cada capa se ve más clara y azulada con la distancia (perspectiva atmosférica) y se desplaza con parallax al mover
// la cámara, para dar profundidad como en un escenario 2D de capas. Son siluetas planas sin iluminación: legibles y bonitas.

// Paleta por escenario: [capa cercana, media, lejana]. `shape` = forma de las colinas.
const THEMES = {
  flood:     { shape: 'round', col: [0x4fb866, 0x78c9a2, 0xa8dcd2], cloud: 0xffffff, islands: true }, // Náufora: isla en mar abierto (solo islas lejanas y bajas)
  campfire:  { shape: 'round', col: [0x4f9a52, 0x86b86a, 0xe6b48a], cloud: 0xffe2c4 },
  fire:      { shape: 'cone',  col: [0x2a1e20, 0x4a2e2c, 0x6e4038], cloud: 0x8a6a64, glow: true }, // Cenizara: volcanes humeantes
  quake:     { shape: 'round', col: [0x6cbc68, 0xa4d49c, 0xd0e8d4], cloud: 0xffffff },
  rockslide: { shape: 'peak',  col: [0x5a5b64, 0x7a7b86, 0xa4a6b2], cloud: 0xe2e4ea },
  hurricane: { shape: 'round', col: [0x3a9f9c, 0x66bfc2, 0xa6e0e4], cloud: 0xeaf6ff },
  sandstorm: { shape: 'dune',  col: [0xd8a042, 0xe9c476, 0xf4dcaa], cloud: 0xfff2d6 },
  ice:       { shape: 'peak',  col: [0x86b8e0, 0xb4d6f0, 0xe2f1fb], cloud: 0xdde6f0 }, // Nivoria: cordilleras facetadas (iceRange)
  extreme:   { shape: 'cone',  col: [0x2a1e34, 0x3e2a4a, 0x5a3a5e], cloud: 0x5a3a5a, noHills: true }, // Apocalia: la isla flota sobre el abismo (sin colinas en el horizonte; solo nubes de ceniza)
};

// Capas: radio del anillo, nº de formas, tamaño base, factor de parallax (más lejos = sigue más a la cámara)
const LAYERS = [
  { r: 330, n: 22, size: 46, hMul: 0.95, follow: 0.82, y: -6 },
  { r: 470, n: 20, size: 70, hMul: 1.05, follow: 0.9, y: -10 },
  { r: 620, n: 18, size: 104, hMul: 1.15, follow: 0.96, y: -14 },
];

// Todas las formas son elipsoides redondeados (formas suaves, nada de aristas): solo cambia su proporción
const SHAPE = {
  round: { flat: 0.55, wide: 1.15 },
  dune: { flat: 0.28, wide: 1.7 },
  cone: { flat: 1.0, wide: 0.85 },   // volcanes: más altos y estrechos
  peak: { flat: 1.35, wide: 0.7 },   // montañas nevadas: altas, con la cumbre blanca
};

// NIVORIA (hielo): cordilleras de verdad en vez de siluetas redondeadas. Cada montaña es un pico facetado (cono
// deformado con hombros secundarios) con roca azul grisácea en las paredes empinadas y nieve en las cumbres y las
// repisas; recibe la luz del sol (sombreado facetado) y cada capa se funde con el horizonte según la distancia.
function iceRange(L, li, rng, look) {
  const g = new THREE.Group();
  const horizon = new THREE.Color(look.horizon);
  const fade = [0.12, 0.34, 0.56][li];
  const rock = [new THREE.Color(0x3e4858), new THREE.Color(0x4d5a6b), new THREE.Color(0x333c4a)];
  const snow = new THREE.Color(0xe8eef5), snowSh = new THREE.Color(0xc6d4e4);
  const base = new THREE.ConeGeometry(1, 1, 12, 8, true);
  const parts = [];
  const peak = (cx, cz, w, h, seed) => {
    const geo = base.clone().toNonIndexed();
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + 0.5, ang = Math.atan2(p.getZ(i), p.getX(i));
      const n = Math.sin(ang * 3 + seed) * 0.2 + Math.sin(ang * 7 + seed * 2.3) * 0.12 + Math.sin(ang * 13 + y * 5 + seed) * 0.06 + Math.sin(y * 9 + ang * 2 + seed) * 0.08; // aristas y contrafuertes
      const r = Math.hypot(p.getX(i), p.getZ(i)) * (1 + n * (0.4 + y));
      const lean = y * y * 0.18;
      p.setXYZ(i, Math.cos(ang) * r * w + Math.cos(seed) * lean * w, y * h * (1 + n * 0.25 * (1 - y)), Math.sin(ang) * r * w + Math.sin(seed) * lean * w);
    }
    geo.computeVertexNormals();
    const nor = geo.attributes.normal, col = new Float32Array(p.count * 3), c = new THREE.Color();
    for (let f = 0; f < p.count; f += 3) {
      let ny = 0, yy = 0; for (let k = 0; k < 3; k++) { ny += nor.getY(f + k) / 3; yy += p.getY(f + k) / 3; }
      const t = yy / h, line = 0.62 + Math.sin((p.getX(f) + p.getZ(f)) * 0.08 + seed) * 0.12;
      if (t > line || (ny > 0.78 && t > 0.35)) c.copy(t > line + 0.1 ? snow : snowSh); // nieve en cumbres y repisas; roca en las paredes
      else c.copy(rock[(f / 3 + Math.floor(seed * 7)) % 3]);
      c.lerp(horizon, fade);
      for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (f + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.translate(cx, L.y, cz);
    parts.push(geo);
  };
  for (let i = 0; i < L.n; i++) {
    const a = (i / L.n) * Math.PI * 2 + rng() * 0.25;
    const r = L.r + (rng() - 0.5) * L.r * 0.12;
    const s = L.size * (0.75 + rng() * 0.8);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, h = s * L.hMul * (1.5 + rng() * 0.7) * [0.72, 0.92, 1.1][li]; // la capa cercana, más baja: no tapa el cielo
    peak(cx, cz, s * 0.95, h, rng() * 6.28);
    for (const side of [-1, 1]) { // hombros: cumbres secundarias a los lados
      const a2 = a + side * (0.05 + rng() * 0.05), r2 = r + (rng() - 0.3) * s * 0.6;
      peak(Math.cos(a2) * r2, Math.sin(a2) * r2, s * (0.55 + rng() * 0.25), h * (0.5 + rng() * 0.25), rng() * 6.28);
    }
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose()); base.dispose();
  const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }));
  g.add(mesh);
  return g;
}

export function createBackdrop(scene, scenario, look) {
  const theme = THEMES[scenario] || THEMES.flood;
  const R = makeRng(901 + scenario.length * 17);
  const rng = R.next;
  const root = new THREE.Group();
  root.name = 'backdrop';
  const layers = [];
  const geo = new THREE.SphereGeometry(1, 20, 12);
  const sh = SHAPE[theme.shape] || SHAPE.round;
  LAYERS.forEach((L, li) => {
    if (theme.noHills) return;
    if (theme.islands && li === 0) return;   // mar abierto alrededor de la isla: sin el anillo de colinas cercano
    if (scenario === 'ice') { const g = iceRange(L, li, rng, look); root.add(g); layers.push({ g, follow: L.follow }); return; }
    const g = new THREE.Group();
    const col = theme.col[li];
    const mat = new THREE.MeshBasicMaterial({ color: col, fog: false });
    // la cima de las montañas de hielo y el cráter del volcán usan su propio color
    const capMat = new THREE.MeshBasicMaterial({ color: theme.shape === 'peak' ? 0xffffff : 0xffb070, fog: false });
    for (let i = 0; i < L.n; i++) {
      const a = (i / L.n) * Math.PI * 2 + rng() * 0.25;
      const r = L.r + (rng() - 0.5) * L.r * 0.12;
      const s = L.size * (0.7 + rng() * 0.8);
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(s * sh.wide, s * L.hMul * sh.flat * (theme.islands ? 0.4 : 1) * (0.8 + rng() * 0.5), s * sh.wide);
      m.position.set(Math.cos(a) * r, L.y + m.scale.y * 0.4, Math.sin(a) * r);
      m.rotation.y = rng() * 6.28;
      g.add(m);
      if (theme.shape === 'peak') { // nieve en la cumbre
        const cap = new THREE.Mesh(geo, capMat);
        cap.scale.set(m.scale.x * 0.62, m.scale.y * 0.36, m.scale.z * 0.62);
        cap.position.set(m.position.x, m.position.y + m.scale.y * 0.72, m.position.z);
        cap.rotation.y = m.rotation.y;
        g.add(cap);
      }
    }
    if (theme.glow && li === 1) { // un volcán grande al fondo con el cráter encendido
      const v = new THREE.Mesh(geo, mat);
      v.scale.set(90, 120, 90);
      v.position.set(-60, L.y + 70, -L.r * 0.95);
      g.add(v);
      const crater = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshBasicMaterial({ color: 0xff7a2a, fog: false }));
      crater.scale.set(24, 8, 24);
      crater.position.set(-60, L.y + 170, -L.r * 0.95);
      g.add(crater);
    }
    root.add(g);
    layers.push({ g, follow: L.follow });
  });

  // nubes esponjosas: cúmulos de esferas con la base plana, entre las capas
  const cloudMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.cloud), fog: false, transparent: true, opacity: 0.96 });
  const shadeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.cloud).lerp(new THREE.Color(look.horizon), 0.35), fog: false, transparent: true, opacity: 0.96 });
  const sph = new THREE.SphereGeometry(1, 12, 8);
  const clouds = [];
  for (let i = 0; i < 16; i++) {
    const cg = new THREE.Group();
    const parts = 4 + Math.floor(rng() * 3);
    for (let k = 0; k < parts; k++) {
      const p = new THREE.Mesh(sph, k === 0 ? shadeMat : cloudMat);
      const s = 14 + rng() * 16;
      p.scale.set(s * 1.3, s * 0.7, s);
      p.position.set((k - parts / 2) * 18 + rng() * 6, k === 0 ? -3 : rng() * 7, rng() * 8);
      cg.add(p);
    }
    const a = rng() * Math.PI * 2, r = 380 + rng() * 260;
    cg.position.set(Math.cos(a) * r, 75 + rng() * 85, Math.sin(a) * r);
    cg.userData.drift = 0.6 + rng() * 1.2;
    root.add(cg);
    clouds.push(cg);
  }
  scene.add(root);

  return {
    root,
    // La cámara arrastra las capas con distinto factor (parallax) y las nubes avanzan despacio
    update(dt, camPos) {
      for (const L of layers) L.g.position.set(camPos.x * L.follow, 0, camPos.z * L.follow);
      for (const c of clouds) {
        c.position.x += c.userData.drift * dt * WIND.k;
        if (c.position.x - camPos.x * 0.94 > 700) c.position.x -= 1400;
      }
    },
  };
}
