// NIVORIA · REINO DE HIELO — piezas de fantasía del mundo de nieve (geometría 3D propia, sin modelos externos):
// cielo con auroras animadas, lago de auroras (grietas luminosas y reflejo de la aurora), Árbol Ancestral de Hielo,
// Castillo de Cristal en la cresta norte con escalinata, desfiladero con el Puente Ancestral (transitable) y cascadas
// heladas, hierba de hielo y flores de escarcha, y tres asentamientos: leñadores, cristaleros y la aldea abandonada
// bajo el hielo. Todo usa su propio generador aleatorio y comprueba caminos, zonas de rescate y portal: no cambia la
// jugabilidad. Los brillos son contenidos (poco resplandor) para no perder visibilidad.
import * as THREE from 'three';
import { WIND } from '../wind.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unitBox, unitCyl, unitCone, unitIco, M4 } from '../kit.js';
import { terrainH, smoothstep, lerp, pathDist } from './common.js';
import { makeRng } from '../utils.js';
import { propModel } from '../props.js';
import { modelBatch, placeModel, pieceInfo } from './modelos3d.js';

/* ---------------------------------------------------------------- */
/*  Ubicaciones (fuera de caminos, rescates y portal)               */
/* ---------------------------------------------------------------- */
export const CASTLE = { x: 6, z: -121, y: 22 };            // meseta del castillo (cresta norte)
export const BRIDGE = { x: 6, zS: -87, zN: -101, y: 13, w: 6.4 };
export const GORGE = { x: 6, z: -94, len: 46, bottom: 2 };
export const TREE = { x: 44, z: 22 };
export const VILLAGES = { wood: { x: -74, z: 4 }, crystal: { x: 70, z: -24 }, ruins: { x: -58, z: -52 } };

// Zonas reservadas: ni abetos, ni rocas, ni bloques de hielo del valle se colocan encima de los monumentos
export function reserved(x, z) {
  if (z < -82 && Math.abs(x - GORGE.x) < GORGE.len + 4) return true;               // cresta del castillo, desfiladero y puente
  if (z < -60 && Math.abs(x - GORGE.x) < 9) return true;                             // rampa de subida desde la carretera
  if (Math.hypot(x - TREE.x, z - TREE.z) < 9) return true;
  for (const v of Object.values(VILLAGES)) if (Math.hypot(x - v.x, z - v.z) < 21) return true;
  return false;
}

// SENDEROS: de cada aldea (y del árbol) a su punto de la carretera. Se pintan en el suelo y se dejan libres de
// árboles, casas y obstáculos para que la ruta se lea y se recorra sin rodeos.
export const LINKS = [[VILLAGES.wood, 0.36], [VILLAGES.ruins, 0.62], [VILLAGES.crystal, 0.93], [TREE, 0.08]];
export function linkDist(x, z, ROAD, pathPoint) {
  let best = Infinity;
  for (const [v, t] of LINKS) {
    const p = pathPoint(ROAD, t), ax = v.x, az = v.z, bx = p[0] - ax, bz = p[1] - az, l2 = bx * bx + bz * bz || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l2));
    best = Math.min(best, Math.hypot(x - ax - bx * u, z - az - bz * u));
  }
  return best;
}

// Relieve propio: desfiladero ante el castillo, rellanos a los dos lados del puente y meseta del castillo.
// Solo actúa en la cresta norte (z < -86): no toca la zona jugable del valle ni sus puntos de rescate.
export function shapeTerrain(x, z, h) {
  const dx = Math.abs(x - GORGE.x), dz = Math.abs(z - GORGE.z);
  h = lerp(h, GORGE.bottom, smoothstep(8, 4.6, dz) * smoothstep(GORGE.len, GORGE.len - 8, dx));
  { // salida del desfiladero: rampa suave (~8°) desde el fondo, al este del puente, hasta el valle del sureste
    const ax = GORGE.x + 30, az = GORGE.z, vx = 26, vz = 16, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(x - ax - vx * u, z - az - vz * u), fl = GORGE.bottom + 3 * u;
    h = lerp(h, fl, smoothstep(9, 4.5, d)); // rasante continua (sin escalón con el fondo del desfiladero)
  }
  const pad = (z0, z1) => smoothstep(2.5, 0, Math.max(dx - 6, Math.max(z - z1, z0 - z)));
  h = lerp(h, BRIDGE.y, pad(-89.5, -86));     // rellano sur
  // rampa suave de subida desde la carretera hasta el rellano sur (~25°): se sube andando, sin saltos
  if (z < -60) { const k = Math.min(1, Math.max(0, (-64 - z) / 22)); h = lerp(h, 3.5 + (BRIDGE.y - 3.5) * k, smoothstep(3, 0, Math.max(dx - 5, Math.max(z + 64, -87.5 - z)))); }
  // rellano norte y rampa bajo la escalinata (de 17 m a la explanada de 22 m): sin lomos de terreno por encima de los escalones
  const ramp = BRIDGE.y + (CASTLE.y - BRIDGE.y) * Math.min(1, Math.max(0, (-98.5 - z) / 11));
  h = lerp(h, ramp, smoothstep(2.5, 0, Math.max(dx - 6, Math.max(z + 98.5, -111 - z))));
  h = lerp(h, CASTLE.y, smoothstep(4, 0, Math.max(dx - 30, z + 109)));
  return h;
}

/* ---------------------------------------------------------------- */
/*  Materiales propios                                               */
/* ---------------------------------------------------------------- */
const timeU = { value: 0 };
const tick = (o) => { o.onBeforeRender = () => { timeU.value = performance.now() / 1000; }; };
function crystalMat(col = 0x8fd2f5, em = 0x2a78c0, ei = 0.28, op = 0.86) {
  return new THREE.MeshStandardMaterial({ color: col, roughness: 0.14, metalness: 0.12, emissive: em, emissiveIntensity: ei, transparent: true, opacity: op, flatShading: true });
}
function iceMat(op = 0.55) { return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.05, transparent: true, opacity: op, depthWrite: false, emissive: 0x16466e, emissiveIntensity: 0.12, flatShading: true }); }
const toon = (params) => new THREE.MeshToonMaterial(params);

// Geometrías base
const hexPrism = new THREE.CylinderGeometry(1, 1, 1, 6); hexPrism.translate(0, 0.5, 0);
const hexTip = new THREE.ConeGeometry(1, 1, 6); hexTip.translate(0, 0.5, 0);
const octo = new THREE.CylinderGeometry(1, 1, 1, 8); octo.translate(0, 0.5, 0);
const octoCone = new THREE.ConeGeometry(1, 1, 8); octoCone.translate(0, 0.5, 0);
const ico1 = new THREE.IcosahedronGeometry(1, 1);

// Colector de piezas con color de vértice para una malla propia (cristal, hielo...)
function collector() {
  const list = [];
  return {
    add(geo, m, hex) {
      let g = geo.clone(); if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(m);
      const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
      list.push(g);
    },
    build(scene, mat, { cast = true, receive = true, order = 0 } = {}) {
      if (!list.length) return null;
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive; mesh.renderOrder = order;
      list.forEach((g) => g.dispose());
      scene.add(mesh);
      return mesh;
    },
  };
}

// Tela de estandarte violeta con copo de nieve (lienzo)
let _bannerTex = null;
function bannerTex() {
  if (_bannerTex) return _bannerTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#5a2aa8'); gr.addColorStop(1, '#3a1a7a');
  g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(128, 0); g.lineTo(128, 210); g.lineTo(64, 256); g.lineTo(0, 210); g.closePath(); g.fill();
  g.strokeStyle = '#d8b25a'; g.lineWidth = 6; g.stroke();
  g.strokeStyle = '#e8f6ff'; g.lineWidth = 5; g.lineCap = 'round';
  const cx = 64, cy = 110;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2; const ex = cx + Math.cos(a) * 34, ey = cy + Math.sin(a) * 34;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
    for (const s of [-1, 1]) { const bx = cx + Math.cos(a) * 20, by = cy + Math.sin(a) * 20; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + s * 0.8) * 10, by + Math.sin(a + s * 0.8) * 10); g.stroke(); }
  }
  _bannerTex = new THREE.CanvasTexture(c); _bannerTex.colorSpace = THREE.SRGBColorSpace;
  return _bannerTex;
}
function banner(scene, x, y, z, ry, w = 1.4, h = 2.8) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshToonMaterial({ map: bannerTex(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
  m.position.set(x, y - h / 2, z); m.rotation.y = ry;
  const p = m.geometry.attributes.position; // ondea un poco en el borde inferior
  m.onBeforeRender = () => { const t = performance.now() / 1000; m.rotation.x = Math.sin(t * 1.3 + x) * 0.05; };
  scene.add(m);
  return m;
}

/* ================================================================ */
export function buildFantasy(K, scene, { LAKE, ROAD, free, sheen, pathPoint }) {
  const R = makeRng(9191), rr = (a, b) => a + R.next() * (b - a), pick = (a) => a[Math.floor(R.next() * a.length)];
  const flat = (geo, m, c) => K.batch.add(geo, 'flat', m, c);
  const glow = (geo, m, c) => K.batch.add(geo, 'glow', m, c);
  const clearOf = (x, z, d) => K.cands.every((c) => Math.hypot(c.x - x, c.z - z) > d) && K.sites.every((c) => Math.hypot(c.x - x, c.z - z) > d) && K.signs.every((c) => Math.hypot(c.x - x, c.z - z) > d);
  const okSpot = (x, z, d = 4, road = 5) => free(x, z) && clearOf(x, z, d) && pathDist(x, z, ROAD).d > road && linkDist(x, z, ROAD, pathPoint) > 4.5;
  const group = new THREE.Group(); group.name = 'reino_de_hielo'; scene.add(group);
  const cryst = collector(), ice = collector(), bark = collector();
  const solidBox = (cx, cz, hw, hd, y0, y1, tag = 'building') => K.solid(cx - hw, cx + hw, y0, y1, cz - hd, cz + hd, tag);
  const crystalCluster = (x, y, z, s, n = 5, col = [0x7fc8f0, 0x9ad6f6, 0x6ab0e6]) => {
    for (let k = 0; k < n; k++) {
      const r = s * rr(0.18, 0.34), h = s * rr(0.9, 2.2) * (k === 0 ? 1.4 : 1), rx = rr(-0.5, 0.5), rz = rr(-0.5, 0.5), ox = rr(-0.5, 0.5) * s, oz = rr(-0.5, 0.5) * s, ry = rr(0, 6.28);
      cryst.add(hexPrism, M4(x + ox, y - 0.15, z + oz, r, h, r, ry, rx, rz), pick(col));
      const up = new THREE.Vector3(0, h, 0).applyEuler(new THREE.Euler(rx, ry, rz));
      cryst.add(hexTip, M4(x + ox + up.x, y - 0.15 + up.y, z + oz + up.z, r, r * 2.4, r, ry, rx, rz), 0xc6e8fa);
    }
  };

  /* ---------------- CIELO: auroras boreales animadas ---------------- */
  {
    const auroraMat = new THREE.ShaderMaterial({
      uniforms: { uT: timeU }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uT; varying vec2 vUv;
        float h(float x){ return fract(sin(x * 127.1) * 43758.5); }
        float n1(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.0), f * f * (3.0 - 2.0 * f)); }
        void main(){
          float x = vUv.x * 9.0;
          float fold = n1(x * 0.7 + uT * 0.05) * 0.5 + n1(x * 2.3 - uT * 0.09) * 0.35 + n1(x * 6.0 + uT * 0.21) * 0.15;
          float rays = 0.55 + 0.45 * n1(x * 14.0 + uT * 0.35);
          float bottom = smoothstep(0.0, 0.12 + fold * 0.18, vUv.y), top = 1.0 - smoothstep(0.35 + fold * 0.4, 1.0, vUv.y);
          float a = bottom * top * rays * (0.35 + 0.65 * fold) * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          vec3 c = mix(vec3(0.15, 0.95, 0.78), vec3(0.62, 0.35, 0.98), smoothstep(0.25, 0.95, vUv.y + fold * 0.2));
          gl_FragColor = vec4(c * a * 0.55, a * 0.55);
        }` });
    const sky = new THREE.Group(); sky.name = 'auroras';
    for (let i = 0; i < 4; i++) {
      const arc = rr(0.9, 1.4), a0 = -2.2 + i * 1.25 + rr(-0.2, 0.2), rad = 330 + i * 40, segs = 64;
      const geo = new THREE.PlaneGeometry(1, 1, segs, 1), p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const u = p.getX(k) + 0.5, v = p.getY(k) + 0.5, a = a0 + u * arc;
        const wob = Math.sin(u * 7 + i) * 18;
        p.setXYZ(k, Math.cos(a) * (rad + wob), 120 + v * rr(70, 72) + Math.sin(u * 3 + i) * 12, Math.sin(a) * (rad + wob));
      }
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, auroraMat); m.frustumCulled = false; m.renderOrder = -1; sky.add(m);
    }
    sky.children[0].onBeforeRender = (r, s, cam) => { timeU.value = performance.now() / 1000; sky.position.set(cam.position.x * 0.95, 0, cam.position.z * 0.95); };
    scene.add(sky);
  }

  /* ---------------- LAGO DE AURORAS ---------------- */
  if (sheen) {
    // grietas luminosas turquesa (mapa de emisión) que laten despacio y el reflejo de la aurora en el hielo
    const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    const C = S / 2;
    const crack = (x, y, n, len, w, a) => { g.lineWidth = w; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < n; k++) { a += rr(-0.6, 0.6); x += Math.cos(a) * len * rr(0.6, 1.3); y += Math.sin(a) * len * rr(0.6, 1.3); g.lineTo(x, y); if (R.next() < 0.25) crack(x, y, 3, len * 0.7, w * 0.6, a + rr(-1.2, 1.2)); } g.stroke(); };
    g.strokeStyle = '#7ff4ff'; g.shadowColor = '#3fd8ff'; g.shadowBlur = 6;
    for (let i = 0; i < 14; i++) { const a = rr(0, 6.28), r = rr(0.1, 0.85) * C; crack(C + Math.cos(a) * r, C + Math.sin(a) * r, 7, 34, rr(1.5, 3), rr(0, 6.28)); }
    const em = new THREE.CanvasTexture(c); em.colorSpace = THREE.SRGBColorSpace;
    const mat = sheen.material;
    mat.emissiveMap = em; mat.emissive = new THREE.Color(0x46e6ff); mat.emissiveIntensity = 0.55; mat.opacity = 0.97;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = timeU;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance *= 0.75 + 0.25 * sin(uT * 0.9);
          vec2 q = vEmissiveMapUv - 0.5;
          float band = sin(q.x * 7.0 + uT * 0.12 + sin(q.y * 5.0 + uT * 0.2) * 1.6) * 0.5 + 0.5;
          float band2 = sin(q.x * 13.0 - uT * 0.18 + q.y * 3.0) * 0.5 + 0.5;
          vec3 aur = mix(vec3(0.1, 0.75, 0.62), vec3(0.5, 0.3, 0.85), band2) * pow(band, 3.0) * 0.16 * smoothstep(0.5, 0.2, length(q));
          totalEmissiveRadiance += aur;`);
    };
    tick(sheen);
    // témpanos con nieve en el borde del hielo (planos, no estorban)
    for (let i = 0; i < 16; i++) {
      const a = rr(0, 6.28), r = LAKE.r * rr(0.62, 0.92), x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
      if (!clearOf(x, z, 3)) continue;
      const y = terrainH(x, z) + 0.06, s = rr(1.2, 2.6);
      const ry = rr(0, 6.28);
      flat(unitIco, M4(x, y - 0.05, z, s * 1.4, 0.22, s, ry), 0xb8dcf2);
      flat(unitIco, M4(x, y + 0.05, z, s * 1.25, 0.2, s * 0.85, ry + 0.3), 0xf0f5fa);
    }
    // grandes cristales en las orillas
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + rr(-0.15, 0.15), r = LAKE.r + rr(3, 6), x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
      if (!okSpot(x, z, 5, 6)) continue;
      const y = terrainH(x, z), s = rr(1.6, 2.6);
      crystalCluster(x, y, z, s, 6);
      solidBox(x, z, s * 0.4, s * 0.4, y - 1, y + s * 2.2, 'rock');
    }
  }

  /* ---------------- ÁRBOL ANCESTRAL DE HIELO ---------------- */
  {
    const { x, z } = TREE, y0 = terrainH(x, z) - 0.3;
    const twist = (k, turns, r0) => new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => {
      const t = i / 8, a = k * 2.1 + t * turns * Math.PI * 2, r = r0 * (1 - t * 0.55) + Math.sin(t * 3) * 0.2;
      return new THREE.Vector3(x + Math.cos(a) * r + t * t * 1.2, y0 + t * 9.5, z + Math.sin(a) * r);
    }));
    for (let k = 0; k < 3; k++) {
      const tube = new THREE.TubeGeometry(twist(k, 0.55, 1.1), 40, 1.45 - k * 0.15, 10, false);
      bark.add(tube, new THREE.Matrix4(), [0x5a4a50, 0x6a5a5e, 0x4e4048][k]);
      // vena de energía azul siguiendo el tronco
      const vein = new THREE.TubeGeometry(twist(k + 0.5, 0.55, 1.35), 40, 0.09, 5, false);
      glow(vein, new THREE.Matrix4(), 0x4fd8ff);
    }
    // raíces que se agarran a las rocas
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * 6.28 + rr(-0.2, 0.2), L = rr(3.5, 5.5);
      const cv = new THREE.CatmullRomCurve3([new THREE.Vector3(x, y0 + 1.6, z), new THREE.Vector3(x + Math.cos(a) * L * 0.45, y0 + 0.9, z + Math.sin(a) * L * 0.45), new THREE.Vector3(x + Math.cos(a) * L, y0 - 0.2, z + Math.sin(a) * L)]);
      bark.add(new THREE.TubeGeometry(cv, 12, 0.42, 7, false), new THREE.Matrix4(), 0x55464c);
    }
    // ramas hacia las copas
    const pads = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.28 + rr(-0.25, 0.25), L = rr(6.5, 10.5), up = rr(9.5, 14.5);
      const end = new THREE.Vector3(x + Math.cos(a) * L, y0 + up, z + Math.sin(a) * L);
      const cv = new THREE.CatmullRomCurve3([new THREE.Vector3(x + 0.8, y0 + 8.5, z), new THREE.Vector3(x + Math.cos(a) * L * 0.5, y0 + up - 1.5, z + Math.sin(a) * L * 0.5), end]);
      bark.add(new THREE.TubeGeometry(cv, 14, 0.38, 7, false), new THREE.Matrix4(), 0x5e4e54);
      pads.push(end);
    }
    pads.push(new THREE.Vector3(x + 1, y0 + 15.5, z));
    // copas: nubes de follaje helado (blanco arriba, lavanda en los lados, azul violáceo debajo)
    const foliage = [];
    for (const p of pads) {
      for (let j = 0; j < 8; j++) {
        let g = ico1.clone().toNonIndexed();
        const s = rr(1.8, 2.9);
        g.applyMatrix4(M4(p.x + rr(-2.4, 2.4), p.y + rr(-0.3, 1.0), p.z + rr(-2.4, 2.4), s * 1.15, s * 0.78, s * 1.15, rr(0, 6.28)));
        g.computeVertexNormals();
        const n = g.attributes.normal, col = new Float32Array(n.count * 3), cc = new THREE.Color();
        for (let i = 0; i < n.count; i++) { const ny = n.getY(i); cc.set(ny > 0.25 ? 0xf0f4fb : ny > -0.35 ? 0xc6c6f2 : 0x9a9ce0); /* nieve arriba, lavanda a los lados, azul violáceo suave debajo */ col.set([cc.r, cc.g, cc.b], i * 3); }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        foliage.push(g);
        // carámbanos colgando bajo la copa
        for (let q = 0; q < 3; q++) cryst.add(unitCone, M4(p.x + rr(-2.6, 2.6), p.y - s * 0.4, p.z + rr(-2.6, 2.6), 0.16, rr(0.8, 2.0), 0.16, 0, Math.PI), 0xa8dcf6);
      }
      if (R.next() < 0.5) crystalCluster(p.x, p.y + 0.6, p.z, 0.9, 3);
    }
    const fol = new THREE.Mesh(mergeGeometries(foliage, false), toon({ vertexColors: true }));
    fol.castShadow = true; fol.receiveShadow = true; group.add(fol);
    // rocas nevadas, cristales y escarcha al pie
    for (let k = 0; k < 9; k++) {
      const a = rr(0, 6.28), r = rr(2.2, 4.8), rx = x + Math.cos(a) * r, rz = z + Math.sin(a) * r, gy = terrainH(rx, rz), s = rr(0.8, 1.6);
      flat(unitIco, M4(rx, gy + s * 0.2, rz, s * 1.2, s * 0.8, s, rr(0, 6.28)), pick([0x55606f, 0x667282]));
      flat(unitIco, M4(rx, gy + s * 0.68, rz, s, s * 0.28, s * 0.85, rr(0, 6.28)), 0xeef3f8);
    }
    for (let k = 0; k < 5; k++) { const a = rr(0, 6.28), r = rr(2, 4); crystalCluster(x + Math.cos(a) * r, terrainH(x + Math.cos(a) * r, z + Math.sin(a) * r), z + Math.sin(a) * r, rr(0.8, 1.4), 4); }
    solidBox(x + 0.3, z, 1.7, 1.7, y0, y0 + 9, 'tree');
    // luz azul mágica del árbol (sin sombras: barata)
    const L = new THREE.PointLight(0x6ab8ff, 2.2, 24, 1.6); L.position.set(x, y0 + 7, z); group.add(L);
  }

  /* ---------------- CASTILLO DE CRISTAL (cresta norte) ---------------- */
  {
    const { x: cx, z: cz, y: cy } = CASTLE;
    const WALL = 0x8fb0d4, WALL2 = 0x6f92bc, TRIM = 0xc8dcf0, WIN = [0x6fd8ff, 0xa88aff];
    const gz = cz + 8.6;
    // CASTILLO_NIEVE (carpeta MUNDOS) en la meseta de la cresta norte: la puerta mira a la escalinata (sur, +z).
    // Escala uniforme; asentado sobre el basamento de piedra, que se alarga hacia el norte para que no quede al aire.
    const CI = pieceInfo('castillo_nieve', 'castillo');
    if (CI) {
      const CH = 34, cd = CI.d * CH, ccz = cz + 10.5 - 1.2 - cd / 2;      // fachada a 1,2 m del final de la escalinata
      flat(unitBox, M4(cx, cy - 3, ccz, CI.w * CH + 6, 3.1, cd + 6), 0x7896b8);              // basamento
      const MC = modelBatch();
      placeModel(K, MC, 'castillo_nieve', 'castillo', { x: cx, z: ccz, h: CH, y: cy - 0.25, solidK: 0.84, topK: 0.55, tag: 'building' });
      MC.flush(scene);
    } else {
    flat(unitBox, M4(cx, cy - 2, cz, 52, 2.6, 26), 0x7896b8);                                  // basamento
    const tower = (x, z, r, h, spire, crown = false) => {
      flat(octo, M4(x, cy, z, r, h, r), WALL);
      flat(octo, M4(x, cy + h - 0.2, z, r * 1.18, 1.1, r * 1.18), TRIM);                       // cornisa
      for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.28; flat(unitBox, M4(x + Math.cos(a) * r * 1.1, cy + h + 0.9, z + Math.sin(a) * r * 1.1, 0.8, 1.0, 0.8, -a), TRIM); } // almenas
      cryst.add(octoCone, M4(x, cy + h + 0.9, z, r * 0.95, spire, r * 0.95), 0x8fd2f5);         // chapitel de cristal
      if (crown) cryst.add(hexTip, M4(x, cy + h + 0.9 + spire * 0.92, z, r * 0.25, r * 1.4, r * 0.25), 0xe0f4ff);
      for (let k = 0; k < 4; k++) { const a = (k / 4) * 6.28 + 0.4; for (const fy of [0.35, 0.65]) glow(unitBox, M4(x + Math.cos(a) * r * 1.01, cy + h * fy, z + Math.sin(a) * r * 1.01, 0.55, 2.4, 0.55, -a), WIN[k % 2]); }
      solidBox(x, z, r * 0.95, r * 0.95, cy - 2, cy + h);
    };
    tower(cx, cz - 2, 6.2, 30, 17, true);                    // torre del homenaje
    tower(cx - 15, cz + 8, 3.3, 22, 10); tower(cx + 15, cz + 8, 3.3, 22, 10);   // torres de la entrada
    tower(cx - 25, cz - 1, 3.6, 18, 9); tower(cx + 25, cz - 1, 3.6, 18, 9);
    tower(cx - 13, cz - 9, 2.7, 26, 12); tower(cx + 13, cz - 9, 2.7, 26, 12);
    // murallas con almenas
    const wall = (x0, z0, x1, z1, h = 11) => {
      const L = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(z1 - z0, x1 - x0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      flat(unitBox, M4(mx, cy, mz, L, h, 2.4, -a), WALL2);
      for (let t = -L / 2 + 0.8; t < L / 2; t += 1.8) flat(unitBox, M4(mx + Math.cos(a) * t, cy + h, mz + Math.sin(a) * t, 0.9, 0.9, 2.5, -a), TRIM);
      for (let t = -L / 2 + 2.5; t < L / 2 - 1; t += 4.5) glow(unitBox, M4(mx + Math.cos(a) * t - Math.sin(a) * 1.25, cy + h * 0.55, mz + Math.sin(a) * t + Math.cos(a) * 1.25, 0.7, 2.2, 0.1, -a), WIN[1]);
      const ex = Math.abs(Math.cos(a)) * L / 2 + 1.2, ez = Math.abs(Math.sin(a)) * L / 2 + 1.2;
      K.solid(mx - ex, mx + ex, cy - 2, cy + h, mz - ez, mz + ez, 'building');
    };
    wall(cx - 15, cz + 8, cx - 5, cz + 8); wall(cx + 5, cz + 8, cx + 15, cz + 8);
    wall(cx - 25, cz - 1, cx - 15, cz + 8); wall(cx + 15, cz + 8, cx + 25, cz - 1);
    wall(cx - 25, cz - 1, cx - 13, cz - 9, 13); wall(cx + 13, cz - 9, cx + 25, cz - 1, 13);
    // puerta monumental: marco, arco apuntado y hojas violetas
    flat(unitBox, M4(cx - 4.6, cy, gz, 1.8, 13, 2.6), TRIM); flat(unitBox, M4(cx + 4.6, cy, gz, 1.8, 13, 2.6), TRIM);
    cryst.add(hexTip, M4(cx, cy + 12.5, gz, 6, 6.5, 1.4), 0x9ad6f6);
    flat(unitBox, M4(cx, cy, gz + 0.2, 7.4, 10.5, 0.6), 0x3e2478);
    glow(unitBox, M4(cx, cy, gz + 0.55, 0.12, 10.2, 0.05), 0xb89aff);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) glow(unitBox, M4(cx + s * 1.8, cy + 2 + k * 2.2, gz + 0.55, 1.2, 0.08, 0.05), 0x8fe8ff);
    glow(unitBox, M4(cx, cy + 14, gz - 0.2, 3.2, 5, 0.1), 0x7fd8ff);                     // vitral sobre la puerta
    solidBox(cx, gz, 5.6, 1.4, cy - 2, cy + 13);
    // estandartes en la fachada
    banner(group, cx - 8.5, cy + 10, gz + 1.35, 0, 1.8, 4.6); banner(group, cx + 8.5, cy + 10, gz + 1.35, 0, 1.8, 4.6);
    banner(group, cx - 15, cy + 17, cz + 11.4, 0, 1.6, 4); banner(group, cx + 15, cy + 17, cz + 11.4, 0, 1.6, 4);
    }   // (castillo de cristal hecho de piezas: solo si no está el modelo CASTILLO_NIEVE)
    // cristales gigantes alrededor del castillo
    for (const [dx, dz, s] of [[-30, 8, 3.4], [30, 8, 3.4], [-20, 13, 2.2], [20, 13, 2.2], [-34, -8, 4], [36, -6, 4.2]]) crystalCluster(cx + dx, terrainH(cx + dx, cz + dz), cz + dz, s, 6);
    // ESCALINATA: del rellano norte del puente a la explanada del castillo (escalones de 0,45 m: se suben andando)
    const z0 = -99.5, z1 = cz + 10.5, steps = Math.ceil((cy - BRIDGE.y) / 0.45), dz = (z0 - z1) / steps;
    for (let i = 0; i < steps; i++) {
      const top = BRIDGE.y + (i + 1) * ((cy - BRIDGE.y) / steps), zc = z0 - (i + 0.5) * dz;
      flat(unitBox, M4(cx, BRIDGE.y - 3, zc, 7.6, top - (BRIDGE.y - 3), Math.abs(dz) + 0.02), i % 2 ? 0x9cb6d4 : 0xa8c0dc);
      K.solid(cx - 3.8, cx + 3.8, BRIDGE.y - 3, top, zc - Math.abs(dz) / 2, zc + Math.abs(dz) / 2, 'stairs');
    }
    // explanada ante la puerta
    flat(unitBox, M4(cx, cy - 0.6, (z1 + gz) / 2, 12, 0.62, Math.abs(gz - z1) + 0.4), 0xa8c0dc);
    // pebeteros de llama azul a los lados de la escalinata (llama contenida)
    for (const s of [-1, 1]) {
      const bx = cx + s * 5.6, bz = z1 + 1.5;
      flat(octo, M4(bx, cy - 0.2, bz, 0.9, 1.6, 0.9), TRIM); flat(octo, M4(bx, cy + 1.4, bz, 1.3, 0.4, 1.3), WALL2);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x5fd0ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      fl.position.set(bx, cy + 2.8, bz); fl.onBeforeRender = () => { const t = performance.now() / 1000; fl.scale.set(1, 0.85 + 0.15 * Math.sin(t * 7 + s), 1); };
      group.add(fl);
    }
    // corona de energía del homenaje: late despacio
    if (!CI) {
      const crown = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), crystalMat(0xbfe8ff, 0x4aa8ff, 0.6, 0.9));
      crown.position.set(cx, cy + 30 + 0.9 + 17 + 3, cz - 2);
      crown.onBeforeRender = () => { const t = performance.now() / 1000; crown.rotation.y = t * 0.4; crown.material.emissiveIntensity = 0.45 + 0.25 * Math.sin(t * 1.4); };
      group.add(crown);
    }
  }

  /* ---------------- ISLAS DE HIELO FLOTANTES (modelo ICE_ISLAND de la carpeta MUNDOS) ----------------
     Témpanos con raíces de hielo suspendidos en el cielo del reino, a los lados y detrás del castillo, a la altura de sus
     torres: forman parte del paisaje de fondo (no se pisan, no tapan caminos ni el portal). Flotan y giran muy despacio,
     y dejan caer un fino polvo de hielo brillante. */
  if (propModel('isla_hielo')) {
    for (const [x, y, z, h, ry, ph] of [[-46, 44, -128, 11, 0.6, 0], [60, 50, -136, 8, 2.4, 2.1], [-14, 62, -168, 14, 4.1, 4.2], [96, 38, -92, 6, 1.3, 1.1], [-92, 40, -100, 7, 5.2, 3.3]]) {
      const m = propModel('isla_hielo');
      m.scale.setScalar(h); m.position.set(x, y, z); m.rotation.y = ry;
      m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.material = o.material.clone(); o.material.emissive = new THREE.Color(0x3a8ad8); o.material.emissiveIntensity = 0.18; } });
      let mesh = null; m.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      // el grupo no se dibuja: la animación va en su malla (se aplica en el siguiente fotograma)
      if (mesh) mesh.onBeforeRender = () => { const t = performance.now() / 1000; m.position.y = y + Math.sin(t * 0.35 + ph) * 0.9; m.rotation.y = ry + t * 0.02; };
      group.add(m);
    }
  }

  /* ---------------- DESFILADERO: PUENTE ANCESTRAL y cascadas heladas ---------------- */
  // PUENTE DE PIEDRA HELADA (modelo ICE_STONE_BRIDGE de la carpeta MUNDOS) ante el castillo: arco de piedra con lomo y
  // barandillas de madera. Su tramo largo (x del modelo) cruza el desfiladero de sur a norte; sus plataformas de los extremos
  // quedan a ras de los dos rellanos y los pies del arco se hunden en las paredes. El tablero transitable sigue el lomo
  // real del modelo (se mide con rayos tras colocarlo) en franjas de 0,5 m: se sube y se baja andando.
  const newBridge = () => {
    if (!propModel('puente_hielo')) return false;
    const { x: bx, zS, zN, y, w } = BRIDGE, mz = (zS + zN) / 2, half = (zS - zN) / 2 + 1.5;
    const H = half / 0.8, ZS = 0.55, y0 = y - 0.45 * H;
    const m = propModel('puente_hielo');
    m.scale.set(H, H, H * ZS); m.rotation.y = Math.PI / 2; m.position.set(bx, y0, mz);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(m);
    m.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), dn = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    const deckAt = (x, z) => { o.set(x, y0 + H * 1.2, z); ray.set(o, dn); const h = ray.intersectObject(m, true); return h.length ? h[0].point.y : null; };
    const hw = Math.min(w / 2, 0.42 * H * ZS);
    // franjas de 0,25 m: el arco es empinado y así cada escalón queda por debajo de lo que el héroe sube andando (0,5 m)
    let k = 0;
    for (let t = -half - 1; t < half + 1; t += 0.25, k++) {
      const z = mz + t + 0.125, ys = [deckAt(bx, z), deckAt(bx - hw * 0.6, z), deckAt(bx + hw * 0.6, z)].filter((v) => v != null).sort((a, b) => a - b);
      if (!ys.length) continue;
      const top = Math.max(ys[Math.floor(ys.length / 2)], Math.abs(t) > half - 0.5 ? y : -1e9); // a ras del rellano en los extremos
      K.solid(bx - hw, bx + hw, top - 1.4, top, z - 0.125, z + 0.125, 'bridge');
      if (k % 2 === 0) for (const sgn of [-1, 1]) K.solid(bx + sgn * hw - 0.25, bx + sgn * hw + 0.25, top - 1, top + 1.1, z - 0.125, z + 0.375, 'rail');
    }
    return true;
  };
  if (!newBridge()) {
    const { x: bx, zS, zN, y, w } = BRIDGE, L = zS - zN, mz = (zS + zN) / 2, STONE = 0x7c8aa0, STONE2 = 0x66748a, TRIM = 0xaebdd2;
    // tablero transitable (se apoya en los dos rellanos: sin huecos)
    flat(unitBox, M4(bx, y - 1.4, mz, w, 1.4, L + 3), STONE);
    K.solid(bx - w / 2, bx + w / 2, y - 1.4, y, zN - 1.5, zS + 1.5, 'bridge');
    // nieve parcial sobre el tablero (muy fina: no cambia la altura)
    // arco de piedra bajo el tablero
    const shape = new THREE.Shape(); const H = y - 1.4 - GORGE.bottom, half = L / 2 + 1.5;
    shape.moveTo(-half, 0); shape.lineTo(-half, H); shape.lineTo(half, H); shape.lineTo(half, 0); shape.lineTo(half - 1.6, 0);
    shape.absarc(0, 0, half - 1.6, 0, Math.PI, false); shape.lineTo(-half, 0);
    const arch = new THREE.ExtrudeGeometry(shape, { depth: w - 0.6, bevelEnabled: false }); arch.translate(0, 0, -(w - 0.6) / 2); arch.rotateY(Math.PI / 2);
    flat(arch, M4(bx, GORGE.bottom, mz), STONE2);
    { // colisión del arco: la piedra por encima del vano (nadie la atraviesa y la cámara no se mete dentro)
      const ro = half - 1.6, hw = (w - 0.6) / 2;
      for (let t = -half; t < half; t += 1) { const tc = t + 0.5, y0 = Math.abs(tc) < ro ? GORGE.bottom + Math.sqrt(ro * ro - tc * tc) : GORGE.bottom - 1; K.solid(bx - hw, bx + hw, y0, y - 1.4, mz + t, mz + t + 1, 'bridge'); }
    }
    // barandillas ornamentadas (sólidas) con balaustres
    for (const s of [-1, 1]) {
      const rx = bx + s * (w / 2 - 0.25);
      flat(unitBox, M4(rx, y + 1.05, mz, 0.5, 0.22, L + 3), TRIM);
      flat(unitBox, M4(rx, y, mz, 0.5, 0.18, L + 3), STONE2);
      for (let t = -L / 2 - 1; t <= L / 2 + 1; t += 0.9) flat(unitCyl, M4(rx, y + 0.15, mz + t, 0.13, 0.9, 0.13), TRIM);
      K.solid(rx - 0.25, rx + 0.25, y - 1, y + 1.2, zN - 1.5, zS + 1.5, 'rail');
      // runas cian en el costado del tablero
      for (let t = -L / 2; t <= L / 2; t += 2.2) glow(unitBox, M4(bx + s * (w / 2 + 0.02), y - 0.75, mz + t, 0.04, 0.5, 0.5, 0, 0, 0.785), 0x3fe0e8);
      // carámbanos bajo el borde
      for (let t = -L / 2; t <= L / 2; t += 0.7) if (R.next() < 0.6) cryst.add(unitCone, M4(bx + s * (w / 2 - 0.1), y - 1.4, mz + t, 0.1, rr(0.4, 1.4), 0.1, 0, Math.PI), 0xb4e0f6);
    }
    // pilares con cristal y estandarte en los cuatro extremos y en el centro
    for (const pz of [zS + 1.2, mz, zN - 1.2]) for (const s of [-1, 1]) {
      const px = bx + s * (w / 2 + 0.2);
      flat(unitBox, M4(px, y - 0.2, pz, 1.2, 3.4, 1.2), STONE);
      flat(unitBox, M4(px, y + 3.2, pz, 1.5, 0.35, 1.5), TRIM);
      crystalCluster(px, y + 3.5, pz, 0.7, 2);
      glow(unitBox, M4(px + s * 0.61, y + 0.9, pz, 0.04, 1.2, 0.5, 0, 0, 0.785), 0x3fe0e8);
      K.solid(px - 0.6, px + 0.6, y - 1, y + 3.4, pz - 0.6, pz + 0.6, 'rail');
      if (pz !== mz) banner(group, px + s * 0.66, y + 3.0, pz, s > 0 ? Math.PI / 2 : -Math.PI / 2, 1.1, 2.4);
    }
  }
  {
    const bx = BRIDGE.x;
    // cascadas heladas: en la pared norte del desfiladero y junto al castillo
    const fallMat = new THREE.ShaderMaterial({
      uniforms: { uT: timeU }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uT; varying vec2 vUv;
        float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
        void main(){
          float col = floor(vUv.x * 46.0); float s = h(col);
          float streak = 0.55 + 0.45 * sin(vUv.y * (8.0 + s * 10.0) + s * 6.0);
          float shimmer = 0.85 + 0.15 * sin(vUv.y * 30.0 - uT * (0.6 + s) + s * 9.0);
          vec3 c = mix(vec3(0.55, 0.78, 0.92), vec3(0.88, 0.96, 1.0), streak) * shimmer;
          c = mix(c, vec3(0.42, 0.66, 0.86), smoothstep(0.6, 1.0, 1.0 - vUv.y) * 0.4);
          float a = 0.9 * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          gl_FragColor = vec4(c, a);
        }` });
    const icefall = (x, z, top, bottom, width, face = 1) => {
      const geo = new THREE.PlaneGeometry(width, top - bottom, 8, 6), p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin((p.getX(k) / width + 0.5) * Math.PI) * 0.8 + (p.getY(k) / (top - bottom) + 0.5) * -0.6);
      const m = new THREE.Mesh(geo, fallMat); m.position.set(x, (top + bottom) / 2, z); m.rotation.y = face > 0 ? 0 : Math.PI; tick(m); group.add(m);
      // base de hielo acumulado
      cryst.add(unitIco, M4(x, bottom, z + face * 0.8, width * 0.55, 1.4, 2.2), 0xb8e0f6);
      K.solid(x - width * 0.45, x + width * 0.45, bottom - 1, bottom + 1.1, z + face * 0.8 - 1.7, z + face * 0.8 + 1.7, 'static');
    };
    icefall(bx - 14, GORGE.z - 4.2, BRIDGE.y + 2, GORGE.bottom, 7, 1);
    icefall(bx + 18, GORGE.z - 4.2, BRIDGE.y + 2, GORGE.bottom, 6, 1);
    icefall(CASTLE.x - 33, CASTLE.z + 4, CASTLE.y + 16, CASTLE.y - 2, 6, 1);
    icefall(CASTLE.x + 34, CASTLE.z + 4, CASTLE.y + 16, CASTLE.y - 2, 6, 1);
    // cristales en el fondo del desfiladero
    for (let k = 0; k < 8; k++) { // junto a las paredes: el centro del túnel queda libre
      const px = bx + rr(-30, 26), pz = GORGE.z + (k % 2 ? 1 : -1) * rr(4.6, 5.4), s = rr(1, 2);
      if (Math.abs(px - bx) < 9 || Math.abs(px - (bx - 14)) < 5 || Math.abs(px - (bx + 18)) < 5) continue;
      const gy = terrainH(px, pz); crystalCluster(px, gy, pz, s, 4); K.solid(px - s * 0.45, px + s * 0.45, gy - 1, gy + s * 1.6, pz - s * 0.45, pz + s * 0.45, 'static');
    }
  }

  /* ---------------- ALDEAS ---------------- */
  const lanterns = [];
  const chimneys = [];
  // pieza girada alrededor del centro de un edificio
  const rot = (cx, cz, ry, lx, lz) => [cx + Math.cos(ry) * lx + Math.sin(ry) * lz, cz - Math.sin(ry) * lx + Math.cos(ry) * lz];
  const footprint = (cx, cz, ry, w, d) => { const e = Math.abs(Math.cos(ry)) * w / 2 + Math.abs(Math.sin(ry)) * d / 2, f = Math.abs(Math.sin(ry)) * w / 2 + Math.abs(Math.cos(ry)) * d / 2; return [e, f]; };
  const groundOf = (cx, cz, ry, w, d) => Math.max(...[[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([a, b]) => { const [x, z] = rot(cx, cz, ry, a * w / 2, b * d / 2); return terrainH(x, z); }));
  const canPlace = (cx, cz, ry, w, d) => { const [e, f] = footprint(cx, cz, ry, w, d); return [[0, 0], [e, f], [-e, f], [e, -f], [-e, -f], [e, 0], [-e, 0], [0, f], [0, -f]].every(([a, b]) => okSpot(cx + a, cz + b, 4.5, 6)); };
  // casa de aldea: piedra abajo, madera/entramado arriba, tejado empinado con nieve, ventanas cálidas
  const house = (cx, cz, ry, w, d, { wall = 0xb8b0a4, wood = 0x5a3a22, roof = 0x3f4854, stone = 0x6f7884, floors = 1, warm = true, ruined = false, spire = false } = {}) => {
    if (!ruined) { const sh = snowHouse(cx, cz, ry, w, d); if (sh !== undefined) return sh; } // casa de nieve 3D (las ruinas siguen igual)
    if (!canPlace(cx, cz, ry, w + 1, d + 1)) return null;
    const g = groundOf(cx, cz, ry, w, d), H = floors === 2 ? 6.2 : 3.6;
    flat(unitBox, M4(cx, g - 2, cz, w, 2 + 1.2, d, ry), stone);                                   // planta baja de piedra
    if (!ruined) flat(unitBox, M4(cx, g + 1.2, cz, w - 0.1, H - 1.2, d - 0.1, ry), wall);
    else flat(unitBox, M4(cx, g + 1.2, cz, w - 0.1, (H - 1.2) * 0.45, d - 0.1, ry, 0, 0.06), wall);
    // entramado de madera
    if (!ruined) for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) { const [x, z] = rot(cx, cz, ry, lx, lz); flat(unitBox, M4(x, g, z, 0.32, H + 0.1, 0.32, ry), wood); }
    if (!ruined) for (const yy of [1.2, H]) { const [x1, z1] = rot(cx, cz, ry, 0, d / 2 + 0.04), [x2, z2] = rot(cx, cz, ry, 0, -d / 2 - 0.04); flat(unitBox, M4(x1, g + yy - 0.1, z1, w + 0.1, 0.2, 0.12, ry), wood); flat(unitBox, M4(x2, g + yy - 0.1, z2, w + 0.1, 0.2, 0.12, ry), wood); }
    // ventanas (cálidas o apagadas) y puerta en la fachada (+z local)
    const front = (lx, ly, lw, lh, col, key = 'flat', out = 0.06) => { const [x, z] = rot(cx, cz, ry, lx, d / 2 + out); K.batch.add(unitBox, key, M4(x, g + ly, z, lw, lh, 0.1, ry), col); };
    const pane = (lx, ly, lw, lh, col, key) => { front(lx, ly - 0.08, lw + 0.2, lh + 0.16, wood, 'flat', 0.04); front(lx, ly, lw, lh, col, key, 0.1); if (key === 'glow') { front(lx, ly, 0.07, lh, wood, 'flat', 0.13); front(lx, ly + lh / 2 - 0.035, lw, 0.07, wood, 'flat', 0.13); } };
    front(0, 0, 1.1, 2.1, ruined ? 0x2a2420 : 0x4a2a16);
    for (const lx of [-w * 0.3, w * 0.3]) pane(lx, 1.65, 0.75, 0.8, ruined ? 0x1c2430 : warm ? 0xffb760 : 0x2a3a50, ruined || !warm ? 'flat' : 'glow');
    if (floors === 2 && !ruined) for (const lx of [-w * 0.25, 0, w * 0.25]) pane(lx, 4.3, 0.7, 0.8, warm ? 0xffc070 : 0x2a3a50, warm ? 'glow' : 'flat');
    // tejado a dos aguas con nieve acumulada (la cumbrera va a lo largo de x local)
    if (!ruined) {
      const rh = Math.min(w, d) * 0.62;
      K.batch.add(PRISM, 'flat', M4(cx, g + H, cz, d + 1.1, rh, w + 1.0, ry + Math.PI / 2), roof);
      K.batch.add(PRISM, 'flat', M4(cx, g + H + 0.2, cz, (d + 1.1) * 0.92, rh * 0.97, (w + 1.0) * 1.04, ry + Math.PI / 2), 0xeef3f8);
      // carámbanos bajo los aleros
      for (const s of [-1, 1]) for (let t = -w / 2; t <= w / 2; t += 0.8) if (R.next() < 0.55) { const [x, z] = rot(cx, cz, ry, t, s * (d + 1.1) / 2); cryst.add(unitCone, M4(x, g + H + 0.02, z, 0.07, rr(0.3, 0.8), 0.07, 0, Math.PI), 0xc4e2f4); }
      // chimenea de piedra
      const [chx, chz] = rot(cx, cz, ry, w * 0.28, -d * 0.18);
      flat(unitBox, M4(chx, g + H, chz, 0.9, rh + 1.4, 0.9, ry), stone);
      flat(unitBox, M4(chx, g + H + rh + 1.4, chz, 1.05, 0.14, 1.05, ry), 0xeef3f8);
      if (warm) chimneys.push([chx, g + H + rh + 1.6, chz]);
      if (spire) { cryst.add(hexPrism, M4(cx, g + H + rh * 0.8, cz, 0.35, 2.4, 0.35), 0x8fd2f5); cryst.add(hexTip, M4(cx, g + H + rh * 0.8 + 2.4, cz, 0.35, 1.1, 0.35), 0xd0ecfa); }
    } else {
      // tejado hundido: vigas rotas y hielo que lo cubre todo
      for (let k = 0; k < 4; k++) { const [x, z] = rot(cx, cz, ry, rr(-w / 3, w / 3), rr(-d / 3, d / 3)); flat(unitBox, M4(x, g + H * 0.45, z, 0.25, 0.25, d * rr(0.6, 1.1), ry + rr(-0.4, 0.4), rr(-0.4, 0.4), rr(-0.3, 0.3)), 0x3a2a20); }
      for (let k = 0; k < 4; k++) { const [x, z] = rot(cx, cz, ry, rr(-w / 3, w / 3), rr(-d / 3, d / 3)); ice.add(unitIco, M4(x, g + rr(0.2, 1.6), z, w * rr(0.32, 0.5), H * rr(0.45, 0.8), d * rr(0.32, 0.5), rr(0, 6.28), rr(-0.3, 0.3), rr(-0.3, 0.3)), pick([0xa8d8f4, 0x94c8ec, 0xbce2f8])); }
    }
    const [e, f] = footprint(cx, cz, ry, w, d);
    K.solid(cx - e, cx + e, g - 2, g + H + (ruined ? 0 : 1), cz - f, cz + f, 'building');
    return { g, H };
  };
  // CASA DE NIEVE (modelo 3D de la carpeta MUNDOS): cabaña de madera con tejado nevado sobre su propia base de nieve.
  // Medidas del modelo (altura 1): cuerpo 1,27 de ancho (x) × 1,45 de fondo (z), centrado en (−0,015, −0,125); puerta en +z.
  // Se escala para que su ancho sea el de la casa que sustituye y conserva un bloque de colisión con la forma del cuerpo.
  // Devuelve undefined si el modelo no está cargado (se construye la casa de antes) y null si no cabe.
  const snowHouse = (cx, cz, ry, w, d) => {
    const H = w / 1.27, bw = 1.27 * H, bd = 1.45 * H;
    const [ox, oz] = rot(0, 0, ry, -0.015 * H, -0.125 * H), bx = cx + ox, bz = cz + oz;
    if (!propModel('casa_nieve')) return undefined;
    if (!canPlace(cx, cz, ry, w + 1, d + 1)) return null; // mismo hueco que la casa de antes (las aldeas no pierden casas)
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => { const [x, z] = rot(bx, bz, ry, a * bw / 2, b * bd / 2); return terrainH(x, z); });
    const g = corners.reduce((a, b) => a + b, 0) / 4;
    const m = propModel('casa_nieve');
    m.scale.setScalar(H); m.position.set(cx, g - 0.12, cz); m.rotation.y = ry;
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(m);
    const [e, f] = footprint(bx, bz, ry, bw * 0.92, bd * 0.92);
    K.solid(bx - e, bx + e, g - 2, g + H * 0.72, bz - f, bz + f, 'building');
    return { g, H: H * 0.6 };
  };
  const PRISM = (() => { const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); return g; })();
  // FAROLES_NIEVE (carpeta MUNDOS): faroles de piedra nevados junto a las casas y a lo largo de los caminos
  const FM = modelBatch(), hasFarol = !!pieceInfo('faroles_nieve', 'farol');
  const farol = (x, z, h = 2.7) => {
    const p = placeModel(K, FM, 'faroles_nieve', 'farol', { x, z, h, ry: R.next() * 6.28, sink: 0.1, solidK: 0.6, topK: 0.95, tag: 'static' });
    if (!p) return false;
    glow(unitBox, M4(x, p.y + h * 0.66, z, 0.34, 0.34, 0.34), 0xffc070);     // brillo de la llama (contenido)
    lanterns.push([x, p.y + h * 0.66, z]);
    return true;
  };
  const lantern = (x, z, col = 0xffb760) => {
    if (!okSpot(x, z, 2.5, 3)) return;
    if (hasFarol && farol(x, z)) return;
    const g = terrainH(x, z);
    flat(unitCyl, M4(x, g, z, 0.09, 2.6, 0.09), 0x2a2420);
    flat(unitBox, M4(x, g + 2.6, z, 0.42, 0.08, 0.42), 0x2a2420);
    glow(unitBox, M4(x, g + 2.15, z, 0.3, 0.42, 0.3), col);
    lanterns.push([x, g + 2.3, z]);
  };
  const plaza = (x, z, r) => {               // plaza empedrada (losas planas: se pisan)
    for (let k = 0; k < 0; k++) { /* las losas sueltas parecían manchas: la plaza se pinta en el suelo */ const a = R.next() * 6.28, rad = Math.sqrt(R.next()) * r, px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad; flat(hexPrism, M4(px, terrainH(px, pz) - 0.08, pz, rr(0.6, 1.1), 0.12, rr(0.6, 1.1), rr(0, 6)), pick([0x8a96a8, 0x7a8698, 0x96a2b2])); }
  };
  const woodpile = (x, z, ry) => { if (!okSpot(x, z, 3, 4)) return; const g = terrainH(x, z); for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) { const [px, pz] = rot(x, z, ry, (c - (3 - r) / 2) * 0.5, 0); flat(unitCyl, M4(px, g + 0.25 + r * 0.42, pz, 0.24, 2.2, 0.24, ry, Math.PI / 2), pick([0x6a4a2a, 0x7a5a36])); } flat(unitBox, M4(x, g + 1.4, z, 2.4, 0.12, 2.0, ry), 0xeef3f8); K.solid(x - 1.2, x + 1.2, g - 1, g + 1.3, z - 1.2, z + 1.2, 'static'); };

  // 1) ALDEA DE LEÑADORES (bosque del oeste): cabañas de troncos, aserradero, leña apilada
  {
    const V = VILLAGES.wood;
    plaza(V.x, V.z, 6);
    const homes = [[-9, -7, 0.4], [8, -9, -0.5], [-11, 8, 2.6], [10, 9, -2.4], [0, 14, 3.14]];
    for (const [lx, lz, ry] of homes) house(V.x + lx, V.z + lz, ry, rr(6, 7.5), rr(5, 6), { wall: pick([0x6b4428, 0x7a4e2c]), wood: 0x3a2414, roof: 0x4a3a30, stone: 0x6a6f78 });
    // aserradero: cobertizo abierto con tejado, troncos y sierra
    { const sx = V.x - 16, sz = V.z - 1, g = terrainH(sx, sz);
      if (okSpot(sx, sz, 5, 6)) {
        for (const [a, b] of [[-3, -2.5], [3, -2.5], [-3, 2.5], [3, 2.5]]) flat(unitBox, M4(sx + a, g, sz + b, 0.35, 3.4, 0.35), 0x3a2414);
        K.batch.add(PRISM, 'flat', M4(sx, g + 3.4, sz, 6.6, 1.6, 7.4, Math.PI / 2), 0x4a3a30); K.batch.add(PRISM, 'flat', M4(sx, g + 3.6, sz, 6.1, 1.55, 7.7, Math.PI / 2), 0xeef3f8);
        flat(unitBox, M4(sx, g, sz, 4.2, 0.9, 1.2), 0x6a4a2a); flat(unitCyl, M4(sx, g + 1.2, sz, 0.7, 0.05, 0.7, 0, Math.PI / 2), 0xb0b8c4);
        for (let k = 0; k < 3; k++) flat(unitCyl, M4(sx - 1.5 + k * 1.5, g + 0.35, sz + 2.2, 0.32, 3.4, 0.32, Math.PI / 2, Math.PI / 2), 0x7a5a36);
        K.solid(sx - 3.2, sx + 3.2, g - 1, g + 1.3, sz - 2.8, sz + 2.8, 'static');
      } }
    woodpile(V.x - 5, V.z - 4, 0.3); woodpile(V.x - 5, V.z + 4, 1.2); woodpile(V.x - 4, V.z - 15, -0.6);
    // tocón con hacha
    { const tx = V.x + 2.5, tz = V.z + 2, g = terrainH(tx, tz); if (okSpot(tx, tz, 2, 3)) { flat(unitCyl, M4(tx, g, tz, 0.55, 0.7, 0.55), 0x6a4a2a); flat(unitBox, M4(tx + 0.1, g + 0.7, tz, 0.08, 0.9, 0.08, 0, 0, 0.5), 0x5a3a22); flat(unitBox, M4(tx + 0.42, g + 1.3, tz, 0.35, 0.22, 0.06, 0, 0, 0.5), 0xb0b8c4); } }
    for (const [lx, lz] of [[-4, 0], [4, 0], [0, -5], [0, 6]]) lantern(V.x + lx, V.z + lz);
    // carro con troncos
    { const cx = V.x - 2, cz = V.z + 11, g = terrainH(cx, cz); if (okSpot(cx, cz, 3, 4)) { flat(unitBox, M4(cx, g + 0.6, cz, 1.6, 0.5, 2.8, 0.4), 0x6a4a2a); for (const [a, b] of [[-0.9, -0.8], [0.9, -0.8], [-0.9, 0.8], [0.9, 0.8]]) { const [px, pz] = rot(cx, cz, 0.4, a, b); flat(unitCyl, M4(px, g + 0.5, pz, 0.45, 0.12, 0.45, 0.4, 0, Math.PI / 2), 0x3a2414); } for (let k = 0; k < 3; k++) { const [px, pz] = rot(cx, cz, 0.4, -0.45 + k * 0.45, 0); flat(unitCyl, M4(px, g + 1.3, pz, 0.2, 2.6, 0.2, 0.4, Math.PI / 2), 0x7a5a36); } K.solid(cx - 1.5, cx + 1.5, g - 1, g + 1.5, cz - 1.5, cz + 1.5, 'static'); } }
  }

  // 2) ALDEA DE LOS CRISTALEROS MÁGICOS (este): casas de piedra con agujas de cristal, torre taller, molino
  //    de aspas de cristal, mercado y fuente de cristal en la plaza
  {
    const V = VILLAGES.crystal;
    plaza(V.x, V.z, 7);
    const homes = [[-13, 2, 1.2], [11, -10, -0.6], [-11, 11, 2.5], [11, 10, -2.5], [-2, 15, 3.1]];
    for (const [lx, lz, ry] of homes) house(V.x + lx, V.z + lz, ry, rr(6.5, 8), rr(5, 6), { wall: pick([0xb8c4d4, 0xc4ccd8]), wood: 0x4a3a5a, roof: 0x3a3a6a, stone: 0x7a8494, floors: R.next() < 0.5 ? 2 : 1, spire: true });
    // fuente de cristal
    { const g = terrainH(V.x, V.z);
      flat(octo, M4(V.x, g - 0.2, V.z, 2.4, 0.8, 2.4), 0x8a96a8); flat(octo, M4(V.x, g + 0.55, V.z, 2.2, 0.08, 2.2), 0x5ab0e0);
      crystalCluster(V.x, g + 0.6, V.z, 1.3, 5);
      K.solid(V.x - 2.2, V.x + 2.2, g - 1, g + 0.9, V.z - 2.2, V.z + 2.2, 'static'); }
    // torre taller con remate de cristal
    { const tx = V.x + 9, tz = V.z + 19, g = terrainH(tx, tz);
      if (okSpot(tx, tz, 5, 6)) {
        flat(octo, M4(tx, g - 1, tz, 2.6, 13, 2.6), 0xa8b4c6); flat(octo, M4(tx, g + 12, tz, 3.0, 1.0, 3.0), 0x7a8494);
        cryst.add(octoCone, M4(tx, g + 13, tz, 2.6, 5, 2.6), 0x8fd2f5);
        for (let k = 0; k < 4; k++) { const a = k * 1.57; glow(unitBox, M4(tx + Math.cos(a) * 2.62, g + 3 + k * 2.2, tz + Math.sin(a) * 2.62, 0.5, 1.0, 0.5, -a), 0x8fe0ff); }
        K.solid(tx - 2.6, tx + 2.6, g - 1, g + 13, tz - 2.6, tz + 2.6, 'building');
      } }
    // molino con aspas de cristal (giran despacio)
    { const mx = V.x + 17, mz = V.z - 2, g = terrainH(mx, mz);
      if (okSpot(mx, mz, 5, 6)) {
        flat(octo, M4(mx, g - 1, mz, 2.2, 9, 2.2), 0x9aa6b8); flat(octoCone, M4(mx, g + 8, mz, 2.6, 2.6, 2.6), 0x3a3a6a);
        const blades = new THREE.Group(); blades.position.set(mx - 2.4, g + 7.4, mz);
        const bmat = crystalMat(0xb4e2f8, 0x3a8ac0, 0.2, 0.8);
        for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.6, 1.2), bmat); b.position.set(0, 2.3, 0); const pivot = new THREE.Group(); pivot.rotation.x = k * Math.PI / 2; pivot.add(b); blades.add(pivot); }
        blades.children[0].children[0].onBeforeRender = () => { blades.rotation.x = performance.now() / 1000 * 0.5; };
        group.add(blades);
        K.solid(mx - 2.2, mx + 2.2, g - 1, g + 9, mz - 2.2, mz + 2.2, 'building');
      } }
    // puestos del mercado con toldos y cristales a la venta
    for (const [lx, lz, ry] of [[-6, 5, 0.3], [6, 5, -0.3], [0, 8, 0]]) {
      const sx = V.x + lx, sz = V.z + lz; if (!okSpot(sx, sz, 3, 4)) continue; const g = terrainH(sx, sz);
      flat(unitBox, M4(sx, g, sz, 2.4, 0.9, 1.1, ry), 0x6a4a3a);
      for (const a of [-1.1, 1.1]) { const [px, pz] = rot(sx, sz, ry, a, -0.5); flat(unitBox, M4(px, g, pz, 0.12, 2.3, 0.12, ry), 0x3a2414); }
      flat(unitBox, M4(sx, g + 2.25, sz, 2.7, 0.08, 1.6, ry, 0.18), pick([0x5a2aa8, 0x2a6ab0]));
      for (let k = 0; k < 3; k++) { const [px, pz] = rot(sx, sz, ry, -0.7 + k * 0.7, 0); cryst.add(hexPrism, M4(px, g + 0.9, pz, 0.15, rr(0.4, 0.8), 0.15), pick([0x8fd2f5, 0xb08aff])); }
      K.solid(sx - 1.3, sx + 1.3, g - 1, g + 1, sz - 1.3, sz + 1.3, 'static');
    }
    for (const [lx, lz] of [[-5, -1], [5, -1], [0, 8], [-8, 2], [8, 2]]) lantern(V.x + lx, V.z + lz, 0x8fe0ff);
    banner(group, V.x - 3, terrainH(V.x - 3, V.z - 9) + 6, V.z - 9, 0, 1.2, 2.6);
  }

  // 3) ALDEA ABANDONADA BAJO EL HIELO (noroeste): ruinas inclinadas atrapadas en bloques de hielo, una torre caída
  //    y estandartes congelados. Sin luces: solo un cristal que aún late débilmente.
  {
    const V = VILLAGES.ruins;
    const homes = [[-8, -6, 0.3], [9, -5, -0.7], [-9, 9, 2.3], [8, 10, -2.2], [0, -14, 0.1]];
    for (const [lx, lz, ry] of homes) house(V.x + lx, V.z + lz, ry, rr(6, 7.5), rr(5, 6), { wall: 0x8a8a92, wood: 0x3a3030, stone: 0x5a6270, ruined: true, warm: false });
    // torre caída: tramo en pie y tramo tumbado
    { const tx = V.x - 16, tz = V.z + 1, g = terrainH(tx, tz);
      if (okSpot(tx, tz, 5, 6)) {
        flat(octo, M4(tx, g - 1, tz, 2.2, 6, 2.2, 0, 0.04), 0x7a7e88);
        flat(octo, M4(tx - 4.5, g + 1.3, tz + 1, 1.9, 7, 1.9, -0.4, 0, -Math.PI / 2 + 0.12), 0x6e727c);
        for (let k = 0; k < 3; k++) ice.add(unitIco, M4(tx - 2 - k * 1.6, g + 1, tz + rr(-0.5, 1.2), rr(1.8, 2.8), rr(1.6, 2.8), rr(1.6, 2.4), rr(0, 6.28), rr(-0.3, 0.3), 0), 0xa8d8f4);
        K.solid(tx - 2.2, tx + 2.2, g - 1, g + 5, tz - 2.2, tz + 2.2, 'building');
        K.solid(tx - 8.5, tx - 2, g - 1, g + 2.6, tz - 1, tz + 3, 'static');
      } }
    // espinas de hielo que brotan entre las ruinas
    for (let k = 0; k < 10; k++) { const a = R.next() * 6.28, r = rr(4, 16), px = V.x + Math.cos(a) * r, pz = V.z + Math.sin(a) * r; if (okSpot(px, pz, 3, 4)) crystalCluster(px, terrainH(px, pz), pz, rr(0.8, 1.6), 4, [0x9cc8e4, 0xb4d8ee]); }
    // estandarte congelado y roto
    banner(group, V.x - 2, terrainH(V.x - 2, V.z + 6) + 4.4, V.z + 6, 0.5, 1.1, 2.2).material.color.set(0x8a7ab0);
    { const g = terrainH(V.x - 2, V.z + 6); flat(unitCyl, M4(V.x - 2, g, V.z + 6, 0.08, 4.5, 0.08, 0, 0.1), 0x3a3030); }
    // el último cristal que aún late
    { const g = terrainH(V.x, V.z); const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), crystalMat(0x9ad6f6, 0x3a90d0, 0.4, 0.9)); c.position.set(V.x, g + 1.4, V.z); c.onBeforeRender = () => { const t = performance.now() / 1000; c.rotation.y = t * 0.3; c.material.emissiveIntensity = 0.25 + 0.2 * Math.sin(t * 0.8); }; group.add(c); }
  }

  // humo de chimenea: pocas bocanadas suaves que suben despacio (efecto ligero)
  if (chimneys.length) {
    const N = chimneys.length * 6, pos = new Float32Array(N * 3), seeds = new Float32Array(N);
    for (let i = 0; i < N; i++) { const c = chimneys[i % chimneys.length]; pos.set(c, i * 3); seeds[i] = R.next(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, color: 0xc8d0dc, size: 2.2, transparent: true, opacity: 0.32, depthWrite: false }));
    pts.frustumCulled = false;
    pts.onBeforeRender = () => {
      const t = performance.now() / 1000;
      for (let i = 0; i < N; i++) { const c = chimneys[i % chimneys.length], k = (t * 0.12 + seeds[i]) % 1; pos[i * 3] = c[0] + k * 1.6 + Math.sin(t + i) * 0.2; pos[i * 3 + 1] = c[1] + k * 5; pos[i * 3 + 2] = c[2] + k * 0.6; }
      geo.attributes.position.needsUpdate = true;
    };
    group.add(pts);
  }

  /* ---------------- HIERBA DE HIELO y FLORES DE ESCARCHA ---------------- */
  {
    // mata de hierba: hojas largas, puntiagudas y algo curvadas (azul, turquesa y violeta)
    const blades = [];
    const BL = [0x6fd8ff, 0x4aa8f0, 0x9a82f0, 0xbfefff, 0x5ac8e8];
    for (let k = 0; k < 9; k++) {
      let b = new THREE.ConeGeometry(0.09, 1, 3, 3).toNonIndexed(); b.translate(0, 0.5, 0);
      const p = b.attributes.position, bend = rr(0.15, 0.45), a = (k / 9) * 6.28;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + bend * y * y); }
      b.applyMatrix4(M4(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15, rr(0.8, 1.3), rr(0.6, 1.3), rr(0.8, 1.3), a, 0, rr(-0.25, 0.25)));
      const c = new THREE.Color(BL[k % BL.length]), col = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) col.set([c.r, c.g, c.b], i * 3);
      b.setAttribute('color', new THREE.BufferAttribute(col, 3)); b.deleteAttribute('uv'); b.computeVertexNormals(); blades.push(b);
    }
    const grassGeo = mergeGeometries(blades, false);
    // flor: tallo, hojas y cinco pétalos cristalinos
    const fparts = [];
    const addP = (geo, m, hex) => { let g = geo.clone(); if (g.index) g = g.toNonIndexed(); g.applyMatrix4(m); const c = new THREE.Color(hex), col = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < g.attributes.position.count; i++) col.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); fparts.push(g); };
    addP(unitCyl, M4(0, 0, 0, 0.035, 0.9, 0.035), 0x5ab0e0);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.28; addP(unitCone, M4(Math.cos(a) * 0.16, 0.9, Math.sin(a) * 0.16, 0.12, 0.38, 0.05, -a + Math.PI / 2, 0, -1.1), k % 2 ? 0xb8c8ff : 0x9ab8f8); }
    addP(unitCone, M4(0.1, 0.1, 0, 0.08, 0.5, 0.03, 0, 0, -0.6), 0x4aa8d8);
    const flowerGeo = mergeGeometries(fparts, false);
    const sway = (mat) => { mat.onBeforeCompile = (sh) => { sh.uniforms.uT = timeU; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = 0.0;
      #ifdef USE_INSTANCING
        ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5;
      #endif
      transformed.x += sin(uT * 1.4 + ph) * 0.06 * position.y * uWindK; transformed.z += cos(uT * 1.1 + ph) * 0.04 * position.y * uWindK;`).replace('uniform float uT;', 'uniform float uT;\nuniform float uWindK;'); sh.uniforms.uWindK = { get value() { return WIND.k; } }; }; return mat; };
    const grassMat = sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.88, emissive: 0x0e3a5a, emissiveIntensity: 0.35 }));
    const flowerMat = sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.9, emissive: 0x1a2a6a, emissiveIntensity: 0.3 }));
    // lugares: alrededor del árbol, rocas, lago, cristales y aldeas, en grupos pequeños
    const anchors = [[TREE.x, TREE.z, 9], [LAKE.x, LAKE.z, LAKE.r + 5], [VILLAGES.crystal.x, VILLAGES.crystal.z, 18], [VILLAGES.wood.x, VILLAGES.wood.z, 18], [VILLAGES.ruins.x, VILLAGES.ruins.z, 16]];
    const gpos = [], fpos = [];
    const dens = K.mobile ? 0.55 : 1;
    for (let i = 0; i < 70 * dens; i++) {
      const an = pick(anchors), a = R.next() * 6.28, r = an === anchors[1] ? an[2] + rr(-1, 4) : rr(2, an[2]);
      const cx = an[0] + Math.cos(a) * r, cz = an[1] + Math.sin(a) * r;
      if (!free(cx, cz) || pathDist(cx, cz, ROAD).d < 4 || !clearOf(cx, cz, 2)) continue;
      const n = 3 + Math.floor(R.next() * 4);
      for (let k = 0; k < n; k++) { const x = cx + rr(-1.6, 1.6), z = cz + rr(-1.6, 1.6); (R.next() < 0.7 ? gpos : fpos).push([x, terrainH(x, z) - 0.05, z, rr(0.6, 1.4), rr(0, 6.28)]); }
    }
    const inst = (geo, mat, list) => { if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(); list.forEach((p, i) => { M.copy(M4(p[0], p[1], p[2], p[3], p[3] * rr(0.8, 1.2), p[3], p[4])); m.setMatrixAt(i, M); }); m.castShadow = false; m.receiveShadow = true; tick(m); group.add(m); };
    inst(grassGeo, grassMat, gpos); inst(flowerGeo, flowerMat, fpos);
    // centros luminosos de las flores (azul eléctrico, pequeños)
    if (fpos.length) { const c = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 4), new THREE.MeshBasicMaterial({ color: 0x7fe8ff }), fpos.length), M = new THREE.Matrix4(); fpos.forEach((p, i) => { M.copy(M4(p[0], p[1] + 0.92 * p[3], p[2], p[3], p[3], p[3])); c.setMatrixAt(i, M); }); group.add(c); }
  }

  // mallas propias: cristal translúcido, hielo, corteza
  // faroles a lo largo de la carretera (alternando lados, a 4,5 m del eje) y flush de todos los faroles de modelo
  if (hasFarol) {
    for (let i = 0, side = 1; i < 26; i++, side = -side) {
      const t = 0.04 + (i / 26) * 0.9, p = pathPoint(ROAD, t), q = pathPoint(ROAD, Math.min(1, t + 0.01));
      const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1, x = p[0] - (dz / l) * 4.6 * side, z = p[1] + (dx / l) * 4.6 * side;
      if (okSpot(x, z, 2.5, 3.6)) farol(x, z);
    }
    FM.flush(scene);
  }
  cryst.build(group, crystalMat(), { order: 1 });
  ice.build(group, iceMat(), { order: 2, cast: false });
  bark.build(group, toon({ vertexColors: true }));
  return { group };
}

// Senderos que conectan las aldeas con la carretera (se pintan en el suelo)
export function drawVillagePaths(g, px, sz, ROAD, pathPoint) {
  g.strokeStyle = 'rgba(150,168,190,0.75)'; g.lineCap = 'round';
  const link = (x, z, t) => { const p = pathPoint(ROAD, t); g.lineWidth = sz(4.4); g.beginPath(); g.moveTo(px(x), px(z)); g.lineTo(px(p[0]), px(p[1])); g.stroke(); };
  link(VILLAGES.wood.x, VILLAGES.wood.z, 0.36);
  link(VILLAGES.ruins.x, VILLAGES.ruins.z, 0.62);
  link(VILLAGES.crystal.x, VILLAGES.crystal.z, 0.93);
  link(TREE.x, TREE.z, 0.08);
  // del valle a la cresta del castillo (hasta el rellano sur del puente)
  g.lineWidth = sz(3.6); g.beginPath(); g.moveTo(px(0), px(-62)); g.quadraticCurveTo(px(4), px(-76), px(BRIDGE.x), px(BRIDGE.zS)); g.stroke();
  // plazas
  g.fillStyle = 'rgba(150,168,190,0.55)';
  for (const v of Object.values(VILLAGES)) { g.beginPath(); g.arc(px(v.x), px(v.z), sz(8), 0, 6.28); g.fill(); }
}
