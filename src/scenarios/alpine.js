import * as THREE from 'three';
import { unitIco, unitCone, unitBox, M4, portalFront } from '../kit.js';
import { modelBatch, placeModel, pieceInfo, clearSpot } from './modelos3d.js';
import { makeRng } from '../utils.js';
import { propModel } from '../props.js';
import { shapeTerrain, buildFantasy, drawVillagePaths, reserved, linkDist } from './nivoria_fantasy.js';
import { CFG, terrainH, setTerrain, smoothstep, lerp, n2, pathDist, pathPoint, refugeHeight, startFlat, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';

export const seed = 7707;

// LUZ DE NIVORIA: aire frío y limpio. Niebla azul grisácea y menos densa (antes casi blanca: lo aplanaba todo),
// cielo más profundo, sol algo cálido y rasante que marca relieve y sombras, menos exposición y menos resplandor sobre
// la nieve (bloomMul). Así la nieve no se quema y se leen las formas, los colores y los personajes.
const look = {
  horizon: 0x8a9cc0, zenith: 0x24335e, cloudLo: [0.36, 0.4, 0.48], cloudHi: [0.82, 0.86, 0.92], cover: 0.6, fog: 0x8fa6bd, fogD: 0.0034,
  hemi: [0xc8d8ea, 0x4a5a70, 0.7], sun: [0xfff2e0, 2.1], exposure: 0.82, bloomMul: 0.45, lightning: false, birds: false,
  precip: { color: [0.95, 0.97, 1.0], alpha: 0.22, speed: 7, len: 0.18, wind: [7, 0, 2.5] }, // nevada visible pero ligera
};

const LAKE = { x: 16, z: -14, r: 26 };
const ROAD = [[0, 68], [-14, 44], [-34, 20], [-38, -12], [-24, -44], [0, -62], [34, -70], [62, -70]];

function alpineTerrain(x, z) {
  let h = 2 + 6 * n2(x, z, 0.02) - 2.6 + 2.4 * n2(x + 40, z, 0.06, 3);
  // ladera de nieve del borde del mapa; se rebaja delante del refugio y en el camino hacia él para que el portal de rescate
  // y los personajes que lo cruzan se vean bien (antes un banco de nieve tapaba el portal)
  let rise = smoothstep(56, 112, Math.hypot(x * 0.8, z + 6)) * (26 + 16 * n2(x, z, 0.03));
  {
    const S = CFG.SAFE, T = CFG.START;
    let ux = T.x - S.x, uz = T.z - S.z; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
    const rx = x - S.x, rz = z - S.z, d = rx * ux + rz * uz, lat = Math.abs(rx * uz - rz * ux);
    const near = smoothstep(30, 16, Math.hypot(rx, rz));
    const fan = smoothstep(-6, 2, d) * smoothstep(48, 32, d) * smoothstep(12 + d * 0.5, 6 + d * 0.35, lat);
    rise *= 1 - Math.max(near, fan);
  }
  h += rise;
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = lerp(h, 0.2, smoothstep(LAKE.r + 8, LAKE.r - 2, ld));
  const pd = pathDist(x, z, ROAD);
  h = lerp(h, 1.2 + 0.6 * pd.t * 6, smoothstep(9, 3.5, pd.d) * 0.7);
  h = shapeTerrain(x, z, h); // desfiladero, rellanos del puente y meseta del castillo (solo en la cresta norte)
  h = refugeHeight(h, x, z);
  h = startFlat(h, x, z, 0.5);
  return h;
}

export function build(K, { scene }) {
  setStartSafe({ x: 0, z: 68 }, { x: 62, z: -70, y: 6.4, r: 8 });
  setTerrain(alpineTerrain);
  const rng = K.rng;
  const T = CFG.START, S = CFG.SAFE;
  const rr = (a, b) => a + rng.next() * (b - a);
  const onLake = (x, z, m = 0) => Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + m;
  const free = (x, z) => Math.hypot(x - T.x, z - T.z) > 13 && Math.hypot(x - S.x, z - S.z) > 15;

  // ---- chalets y estación de esquí ----
  const spots = [], chalets = [];
  for (let i = 0; i < 12; i++) {
    const t = 0.1 + (i / 12) * 0.78;
    const p = pathPoint(ROAD, t);
    const side = i % 2 ? 1 : -1;
    // perpendicular al tramo de carretera: antes se desplazaban en x y, en los tramos este-oeste, quedaban encima del
    // camino (una tapaba la entrada al Refugio Montaña)
    const p0 = pathPoint(ROAD, Math.max(0, t - 0.01)), p1 = pathPoint(ROAD, Math.min(1, t + 0.01));
    let tx = p1[0] - p0[0], tz = p1[1] - p0[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz * side, nz = tx * side, off = rr(12, 16), along = rr(-3, 3);
    const x = p[0] + nx * off + tx * along, z = p[1] + nz * off + tz * along;
    if (!free(x, z) || Math.hypot(x - S.x, z - S.z) < 26 || reserved(x, z) || pathDist(x, z, ROAD).d < 9 || linkDist(x, z, ROAD, pathPoint) < 9 || onLake(x, z, 4) || terrainH(x, z) > 12 || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 13)) continue;
    spots.push([x, z]);
    const g = terrainH(x, z);
    const hw = rr(8, 10), hd = rr(6, 8), hc = rng.pick([0x6b4428, 0x7a4e2c, 0x5e3a22]); // madera oscura de chalé
    const fdx = -nx, fdz = -nz, facing = Math.atan2(fdx, fdz); // la puerta mira a la carretera
    // CASA DE NIEVE (modelo 3D de la carpeta MUNDOS) en lugar del chalé de cajas: cuerpo 1,27 × 1,45 de su altura,
    // puerta (+z del modelo) hacia la carretera, sobre su base de nieve y con un bloque de colisión con la forma del cuerpo
    const SH = propModel('casa_nieve');
    if (SH) {
      const H = hw / 1.27, bw = 1.27 * H, bd = 1.45 * H, c = Math.cos(facing), sn = Math.sin(facing);
      const ox = -0.015 * H, oz = -0.125 * H, bx = x + c * ox + sn * oz, bz = z - sn * ox + c * oz;
      // apoyo en la ladera: la base baja hasta el punto más bajo de su huella (la casa no flota por el lado cuesta abajo) y
      // se hunde un poco en la nieve; la colisión y las plataformas usan esa misma altura
      let gLow = g;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const lx = (a / 2) * bw * 0.5, lz = (b / 2) * bd * 0.5; gLow = Math.min(gLow, terrainH(bx + c * lx + sn * lz, bz - sn * lx + c * lz)); }
      const gb = Math.min(g, gLow) - 0.12;
      SH.scale.setScalar(H); SH.position.set(x, gb, z); SH.rotation.y = facing;
      SH.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(SH);
      const e = (Math.abs(c) * bw + Math.abs(sn) * bd) * 0.46, f = (Math.abs(sn) * bw + Math.abs(c) * bd) * 0.46;
      K.solid(bx - e, bx + e, gb - 2, gb + 0.12 + H * 0.72, bz - f, bz + f, 'building');
      K.buildings.push({ x: bx, z: bz, w: e * 2, d: f * 2, h: H * 0.6, roofY: gb + 0.12 + H * 0.6, kind: 'chalets', solid: null });
      const front = 0.6 * H + 1.2, px = bx + fdx * front, pz = bz + fdz * front;
      K.cand('balcony', px, terrainH(px, pz) + 0.02, pz, { zone: 'chalets' });
    } else {
      K.house({ x, z, w: hw, d: hd, h: 3.4, color: hc, roofColor: 0x3f4854, roof: 'gable', facing, chimney: true, base: g, cand: 'chalets' });
      chalets.push({ x, z, w: hw, d: hd, g, h: 3.4 });
      const px = x + fdx * (Math.max(hw, hd) / 2 + 1.6), pz = z + fdz * (Math.max(hw, hd) / 2 + 1.6);
      K.box(px, g, pz, 3.2, 0.5, 3.2, 0x9a7048, { tag: 'porch' });
      K.cand('balcony', px, g + 0.52, pz, { zone: 'chalets' });
    }
    const sx = x + fdx * 8 + tx * rr(-2, 2), sz = z + fdz * 8 + tz * rr(-2, 2);
    K.cand('street', sx, terrainH(sx, sz), sz, { zone: 'chalets', type: 'ground' });
  }
  // remonte / estación con torres
  for (let i = 0; i < 4; i++) {
    const x = -60 + i * 7, z = 40 - i * 22, g = terrainH(x, z);
    K.cyl(x, g, z, 0.35, 9, 0x4a4a52, { solid: true, tag: 'pylon' });
    K.box(x, g + 9, z, 2.8, 0.3, 0.3, 0x4a4a52, { solid: false });
    K.box(x, g + 9.3, z, 0.8, 0.4, 0.8, 0xc0392b, { solid: false });
  }
  // lago helado: sin cabañas ni iglú (el espacio de la orilla oeste queda vacío a propósito)
  const huts = [];
  const iglu = null;
  for (let i = 0; i < 12; i++) {
    const a = rr(0, 6.28), r = rr(4, LAKE.r - 6);
    const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
    K.cand('street', x, terrainH(x, z), z, { zone: 'lago helado', type: 'ground' });
  }
  // carretera helada
  for (let i = 0; i < 44; i++) {
    const p = pathPoint(ROAD, 0.02 + (i / 44) * 0.95);
    const x = p[0] + rr(-3, 3), z = p[1] + rr(-3, 3);
    K.cand('street', x, terrainH(x, z), z, { zone: 'carretera helada', type: 'ground' });
    if (i % 3 === 0) K.site('road', x + rr(-1.5, 1.5), z + rr(-1.5, 1.5), rr(0, 3.14));
  }
  // puntos de rescate en riscos (piolet / cuerda)
  for (let i = 0; i < 8; i++) {
    const a = rr(0, 6.28), rad = rr(50, 76);
    const x = Math.cos(a) * rad * 1.05, z = -6 + Math.sin(a) * rad;
    if (!free(x, z) || onLake(x, z, 6) || terrainH(x, z) > 20) continue;
    const g = terrainH(x, z);
    K.box(x, g - 0.5, z, 4.2, 3.8, 4.2, 0xdde6ee, { tag: 'rock' });
    K.cand('ledge', x, g + 3.32, z, { zone: 'riscos nevados', needsTool: i % 2 ? 'piolet' : 'rope' });
    K.cand('street', x + 5, terrainH(x + 5, z), z, { zone: 'riscos nevados', type: 'ground' });
  }
  // bosque nevado y rocas
  // abetos nevados de tres formas y tamaños variados (la forma sale de la posición: el sorteo del mapa no cambia)
  const FIRS = ['snowfir1', 'snowfir1', 'snowfir2', 'snowfir3'];
  // DENSIDAD INTELIGENTE: los abetos se agrupan en arboledas (ruido de baja frecuencia) y dejan claros abiertos
  // para correr y usar habilidades; las laderas del borde siguen pobladas (fondo)
  const grove = (x, z) => n2(x + 31, z - 17, 0.045) > 0.47 || Math.hypot(x * 0.8, z + 6) > 74;
  // PINO_NIEVE1 y PINO_NIEVE2 (carpeta MUNDOS) sustituyen a los abetos: se reparten al final (ver plantPines). Aquí solo
  // se consume el mismo sorteo que antes para que el resto del mapa no cambie de sitio.
  const newPines = !!(pieceInfo('pino_nieve1', '*') && pieceInfo('pino_nieve2', '*'));
  for (const p of K.scatter(340, { x0: -108, x1: 108, z0: -108, z1: 108 }, { minDist: 3.6, accept: (x, z, h) => free(x, z) && !reserved(x, z) && !onLake(x, z, 4) && Math.hypot(x - S.x, z - S.z) > 24 && pathDist(x, z, ROAD).d > 9.5 && linkDist(x, z, ROAD, pathPoint) > 6 && h < 22 && grove(x, z) && spots.every((s) => Math.hypot(s[0] - x, s[1] - z) > 10) })) {
    const s0 = rr(0.9, 1.4), hsh = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1;
    if (newPines) { if (!portalFront(p.x, p.z)) { rng.range(0, Math.PI * 2); rng.range(0.85, 1.12); } continue; }
    K.tree(FIRS[Math.floor(hsh * 4)], p.x, p.z, 0.72 + (s0 - 0.9) * 1.6);
  }
  for (const p of K.scatter(24, { x0: -100, x1: 100, z0: -100, z1: 100 }, { minDist: 8, accept: (x, z) => free(x, z) && !reserved(x, z) && !onLake(x, z, 3) && pathDist(x, z, ROAD).d > 8 && linkDist(x, z, ROAD, pathPoint) > 6 })) K.rock(p.x, p.z, rr(0.9, 2.4), 0xdfe6ec);
  placeSigns(K, [[4, 62], [-16, 40], [-36, 10], [-30, -30], [-8, -56], [34, -66]]);

  // hogueras (calor): junto a chalets y refugio
  const warm = [[6, 58], [-24, 34]];
  spots.slice(0, 5).forEach((s) => warm.push([s[0] + 5, s[1] + 5]));
  warm.push([LAKE.x - 20, LAKE.z + 4]);

  const paint = () => K.paintGround({ grain: false, res: 512,
    colorAt: (x, z, h, sl) => {
      const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
      if (ld < LAKE.r * 0.42) { const v = n2(x, z, 0.2); return [78 + 18 * v, 128 + 20 * v, 178 + 18 * v]; } // hielo fino (peligro): azul oscuro
      if (ld < LAKE.r - 1) { const v = n2(x, z, 0.12); return [120 + 26 * v, 172 + 22 * v, 210 + 14 * v]; } // hielo del lago
      if (ld < LAKE.r + 2) return [196, 218, 234];
      const pd = pathDist(x, z, ROAD);
      const big = n2(x, z, 0.035), fine = n2(x + 50, z, 0.18), sh = 1 - 0.16 * Math.min(1, sl); // sombra en las laderas
      const snow = [(212 + 22 * big + 8 * fine) * sh, (222 + 18 * big + 6 * fine) * sh, (236 + 12 * big) * Math.min(1, sh + 0.06)];
      // laderas empinadas: la roca asoma en vetas entre la nieve (transición suave, sin manchas oscuras de golpe)
      const streak = 0.5 + 0.5 * Math.sin(x * 0.35 + z * 0.22 + 6 * n2(x, z, 0.06));
      const rk = smoothstep(1.0, 2.4, sl) * (0.55 + 0.45 * streak);
      const rock = [132 + 18 * fine, 142 + 16 * fine, 160 + 12 * fine];
      return snow.map((v, i) => v + (rock[i] - v) * rk);
    },
    draw: (g, px, sz) => {
      g.strokeStyle = 'rgba(255,255,255,.55)';
      g.lineWidth = sz(0.3);
      for (let i = 0; i < 26; i++) {
        const a = rr(0, 6.28), r = rr(2, LAKE.r - 3);
        const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
        g.beginPath();
        g.moveTo(px(x), px(z));
        for (let k = 0; k < 4; k++) g.lineTo(px(x + rr(-8, 8)), px(z + rr(-8, 8)));
        g.stroke();
      }
      // grietas del hielo fino: más marcadas (zona peligrosa)
      g.strokeStyle = 'rgba(30,60,100,.6)';
      g.lineWidth = sz(0.22);
      for (let i = 0; i < 22; i++) {
        const a = rr(0, 6.28), r = rr(0, LAKE.r * 0.45);
        const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
        g.beginPath(); g.moveTo(px(x), px(z));
        for (let k = 0; k < 5; k++) g.lineTo(px(x + rr(-5, 5)), px(z + rr(-5, 5)));
        g.stroke();
      }
      // borde del hielo fino: anillo discontinuo de aviso
      g.setLineDash([sz(1.4), sz(1)]); g.strokeStyle = 'rgba(40,80,130,.55)'; g.lineWidth = sz(0.45);
      g.beginPath(); g.arc(px(LAKE.x), px(LAKE.z), sz(LAKE.r * 0.43), 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      // fisuras sueltas en la nieve de las laderas (relieve)
      g.strokeStyle = 'rgba(120,140,170,.45)'; g.lineWidth = sz(0.18);
      for (let i = 0; i < 0; i++) {
        const x = rr(-100, 100), z = rr(-100, 100);
        if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 4 || pathDist(x, z, ROAD).d < 5) continue;
        g.beginPath(); g.moveTo(px(x), px(z));
        for (let k = 0; k < 3; k++) g.lineTo(px(x + rr(-3, 3)), px(z + rr(-3, 3)));
        g.stroke();
      }
      // carretera principal: trazo nítido con borde suave (nieve pisada, ancha y legible)
      g.lineJoin = 'round'; g.lineCap = 'round';
      const road = () => { g.beginPath(); g.moveTo(px(ROAD[0][0]), px(ROAD[0][1])); for (const [x, z] of ROAD.slice(1)) g.lineTo(px(x), px(z)); g.stroke(); };
      g.strokeStyle = 'rgb(190,205,222)'; g.lineWidth = sz(10.4); road();
      g.strokeStyle = 'rgb(156,174,196)'; g.lineWidth = sz(7.6); road();
      drawVillagePaths(g, px, sz, ROAD, pathPoint);
      paintRefugeAndStart(g, px, sz, '#dfe8f0');
    },
  });

  // ---- relieve 3D y lectura del tablero: seracs de hielo, ventisqueros, hielo brillante del lago y avisos ----
  const deco = new THREE.Group(); deco.name = 'glaciar';
  scene.add(deco);
  // HIELO DEL LAGO: superficie con textura propia (profundidad azul hacia el centro, escarcha, grietas, burbujas
  // atrapadas y el anillo de aviso del hielo fino), con un brillo moderado: se lee como hielo sin deslumbrar
  const sheen = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r - 0.6, 72), new THREE.MeshStandardMaterial({ map: iceTexture(LAKE.r), roughness: 0.32, metalness: 0.04, transparent: true, opacity: 0.96, depthWrite: false }));
  sheen.rotation.x = -Math.PI / 2; sheen.position.set(LAKE.x, terrainH(LAKE.x, LAKE.z) + 0.04, LAKE.z); sheen.receiveShadow = true; sheen.renderOrder = 1;
  deco.add(sheen);
  // seracs y bloques de hielo azul (contrastan con la nieve blanca); los grandes son sólidos
  const iceGeo = new THREE.IcosahedronGeometry(1, 0);
  const iceMat = new THREE.MeshStandardMaterial({ color: 0x8cc6e8, roughness: 0.18, metalness: 0.08, emissive: 0x1a4a70, emissiveIntensity: 0.05, flatShading: true }); // sin apenas brillo propio
  const iceMat2 = new THREE.MeshStandardMaterial({ color: 0xbfe2f6, roughness: 0.25, metalness: 0.05, flatShading: true });
  const seracs = [];
  for (const p of K.scatter(26, { x0: -100, x1: 100, z0: -100, z1: 100 }, { minDist: 12, accept: (x, z, h) => free(x, z) && !reserved(x, z) && pathDist(x, z, ROAD).d > 10 && linkDist(x, z, ROAD, pathPoint) > 8 && h < 18 && Math.hypot(x - LAKE.x, z - LAKE.z) > LAKE.r * 0.55 && spots.every((s) => Math.hypot(s[0] - x, s[1] - z) > 9) })) seracs.push(p);
  // también una corona de bloques alrededor del lago helado
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + rr(-0.1, 0.1), r = LAKE.r + rr(2.5, 4.5); const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r; if (free(x, z) && pathDist(x, z, ROAD).d > 10 && linkDist(x, z, ROAD, pathPoint) > 8 && i % 2 === 0) seracs.push({ x, z, small: true }); }
  const n = seracs.length * 3;
  const im = new THREE.InstancedMesh(iceGeo, iceMat, n), im2 = new THREE.InstancedMesh(iceGeo, iceMat2, n);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3();
  let c1 = 0, c2 = 0;
  for (const p of seracs) {
    const g = terrainH(p.x, p.z), big = p.small ? 0.55 : rr(0.8, 1.5);
    for (let j = 0; j < 3; j++) {
      const ox = rr(-1.2, 1.2) * big, oz = rr(-1.2, 1.2) * big, h = (j === 0 ? rr(1.6, 2.6) : rr(0.6, 1.4)) * big, w = rr(0.6, 1.1) * big;
      E.set(rr(-0.25, 0.25), rr(0, 6.28), rr(-0.25, 0.25)); Q.setFromEuler(E);
      V.set(p.x + ox, g + h * 0.55, p.z + oz); Sc.set(w, h, w * rr(0.7, 1.1));
      M.compose(V, Q, Sc);
      if (j === 1) im2.setMatrixAt(c2++, M); else im.setMatrixAt(c1++, M);
      if (j === 0 && !p.small) K.solid(p.x + ox - w * 0.7, p.x + ox + w * 0.7, g - 1, g + h * 1.4, p.z + oz - w * 0.7, p.z + oz + w * 0.7, 'rock');
    }
    // ventisquero: montón de nieve al pie del serac, del lado del viento
    K.ico(p.x - 1.2 * big, g - 0.1, p.z - 0.8 * big, 2.2 * big, 0.45 * big, 1.5 * big, 0xe6eef6);
  }
  im.count = c1; im2.count = c2;
  for (const m of [im, im2]) { m.castShadow = true; m.receiveShadow = true; deco.add(m); }
  // ventisqueros sueltos con dos tonos de nieve (relieve suave que proyecta sombra)
  for (const p of K.scatter(30, { x0: -104, x1: 104, z0: -104, z1: 104 }, { minDist: 10, accept: (x, z, h) => free(x, z) && !reserved(x, z) && pathDist(x, z, ROAD).d > 8 && linkDist(x, z, ROAD, pathPoint) > 6 && h < 20 && Math.hypot(x - LAKE.x, z - LAKE.z) > LAKE.r + 2 })) {
    const g = terrainH(p.x, p.z), s = rr(1.2, 2.6);
    K.ico(p.x, g - 0.15, p.z, s * rr(1.2, 2), s * rr(0.25, 0.4), s, rng.next() < 0.5 ? 0xeef4fa : 0xd6e2ee, { ry: rr(0, 6.28) });
  }
  // avisos de hielo fino: postes con banderolas alrededor de la zona peligrosa del lago
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = LAKE.r * 0.47, x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r, g = terrainH(x, z);
    K.cyl(x, g, z, 0.06, 1.5, 0x4a4a52);
    K.box(x + 0.22, g + 1.2, z, 0.42, 0.26, 0.03, i % 2 ? 0xc0392b : 0xf0f4f8, { solid: false });
  }

  decorate(K, { LAKE, ROAD, free, chalets, huts, scene });
  buildFantasy(K, scene, { LAKE, ROAD, free, sheen, pathPoint }); // reino de hielo: auroras, árbol, castillo, puente, aldeas, flora

  if (newPines) plantPines(K, scene, { free: (x, z) => free(x, z) && !reserved(x, z) && !onLake(x, z, 4) && Math.hypot(x - S.x, z - S.z) > 24 && Math.hypot(x - T.x, z - T.z) > 14 && pathDist(x, z, ROAD).d > 9.5 && linkDist(x, z, ROAD, pathPoint) > 6 && spots.every((q) => Math.hypot(q[0] - x, q[1] - z) > 10) });

  return makeDescriptor(K, scene, {
    noDecor: (x, z) => reserved(x, z) || pathDist(x, z, ROAD).d < 9 || onLake(x, z, 6), // cristales y torre: fuera de aldeas, monumentos, carretera y lago
    id: 'ice', look, paint, refugeStyle: 'nivoria', groundDetail: 'snow', mapView: { cx: 0, cz: -15, half: 105 }, windAmp: 1.6,
    extra: { warmSpots: warm, lake: LAKE, medals: iglu ? [iglu] : [] },
  });
}

/* Pinos nevados repartidos por todo el mapa: uno como mucho por celda, desplazado al azar (ni arboledas apretadas ni
   filas), alternando los dos modelos y con tamaños variados. */
function plantPines(K, scene, { free }) {
  const R = makeRng(9393), rr = (a, b) => a + R.next() * (b - a), M = modelBatch();
  const cell = K.mobile ? 13.5 : 11;
  for (let cz = -104; cz < 104; cz += cell) for (let cx = -104; cx < 104; cx += cell) {
    if (R.next() < 0.12) continue; // claros
    const file = R.next() < 0.5 ? 'pino_nieve1' : 'pino_nieve2', h = rr(5.5, 9.5), ry = rr(0, Math.PI * 2);
    for (let k = 0; k < 5; k++) {
      const x = cx + rr(0.15, 0.85) * cell, z = cz + rr(0.15, 0.85) * cell, g = terrainH(x, z);
      if (g > 22 || portalFront(x, z) || !free(x, z) || !clearSpot(K, x, z, h * 0.3)) continue;
      placeModel(K, M, file, '*', { x, z, h, ry, sink: 0.2, solid: false });
      K.solid(x - 0.5, x + 0.5, g - 1, g + h * 0.7, z - 0.5, z + 0.5, 'tree');
      break;
    }
  }
  M.flush(scene);
}

/* ====================================================================================================== */
/*  NIVORIA · DETALLE DEL ESCENARIO (solo decoración: no cambia caminos, zonas de rescate ni interactivos) */
/*  Usa su propio generador aleatorio para no alterar la distribución del mapa.                           */
/* ====================================================================================================== */
const STONE = [0x6a7380, 0x7c8592, 0x5d6672], ROCK = [0x55606f, 0x667282, 0x4a5462], SNOW = 0xe9eff6, SNOW2 = 0xd8e2ee;
function decorate(K, { LAKE, ROAD, free, chalets, huts, scene }) {
  const R = makeRng(4242), rr = (a, b) => a + R.next() * (b - a), pick = (a) => a[Math.floor(R.next() * a.length)];
  const add = (geo, m, c) => K.batch.add(geo, 'flat', m, c);
  const clearOf = (x, z, d) => K.cands.every((c) => Math.hypot(c.x - x, c.z - z) > d) && K.sites.every((c) => Math.hypot(c.x - x, c.z - z) > d);

  // ---- CHALÉS: zócalo de piedra, troncos en las esquinas y vigas, nieve en el tejado, chimenea de piedra y carámbanos ----
  for (const c of chalets) {
    const { x, z, w, d, g, h } = c;
    add(unitBox, M4(x, g - 0.2, z, w + 0.5, 0.75, d + 0.5), pick(STONE));                  // zócalo de piedra
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(unitBox, M4(x + sx * (w / 2 + 0.06), g, z + sz * (d / 2 + 0.06), 0.34, h + 0.1, 0.34), 0x3c2716); // troncos de esquina
    for (const yy of [1.25, 2.45]) {                                                              // vigas horizontales
      add(unitBox, M4(x, g + yy, z + d / 2 + 0.05, w + 0.1, 0.16, 0.12), 0x3c2716); add(unitBox, M4(x, g + yy, z - d / 2 - 0.05, w + 0.1, 0.16, 0.12), 0x3c2716);
      add(unitBox, M4(x + w / 2 + 0.05, g + yy, z, 0.12, 0.16, d + 0.1), 0x3c2716); add(unitBox, M4(x - w / 2 - 0.05, g + yy, z, 0.12, 0.16, d + 0.1), 0x3c2716);
    }
    const rh = Math.min(w, d) * 0.42, along = w >= d, roofY = g + h;
    // nieve sobre el tejado: misma forma, algo levantada y más estrecha, deja ver el alero oscuro
    if (along) K.prism(x, roofY + 0.18, z, (d + 1.0) * 0.94, rh * 0.97, (w + 1.0) * 1.04, SNOW, Math.PI / 2);
    else K.prism(x, roofY + 0.18, z, (w + 1.0) * 0.94, rh * 0.97, (d + 1.0) * 1.04, SNOW, 0);
    // chimenea de piedra con remate y nieve (sobre la de la casa)
    add(unitBox, M4(x + w * 0.25, roofY, z - d * 0.2, 0.95, 2.4, 0.95), pick(STONE));
    add(unitBox, M4(x + w * 0.25, roofY + 2.4, z - d * 0.2, 1.15, 0.22, 1.15), 0x4a525e);
    add(unitBox, M4(x + w * 0.25, roofY + 2.62, z - d * 0.2, 1.0, 0.16, 1.0), SNOW);
    // carámbanos bajo los aleros largos
    const L = (along ? w : d) + 1.0, n = Math.round(L / 0.9);
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
      if (R.next() < 0.35) continue;
      const t = -L / 2 + (i + 0.5) * (L / n), ln = rr(0.25, 0.7);
      const ex = along ? x + t : x + side * ((w + 1.0) / 2 - 0.05), ez = along ? z + side * ((d + 1.0) / 2 - 0.05) : z + t;
      add(unitCone, M4(ex, roofY + 0.02, ez, 0.07, ln, 0.07, 0, Math.PI), 0xc4e2f4);
    }
  }
  // cabañas de pesca: troncos de esquina
  for (const hu of huts) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(unitBox, M4(hu.x + sx * 1.52, hu.g, hu.z + sz * 1.52, 0.22, 2.25, 0.22), 0x3c2716);
  }

  // ---- ACANTILADOS Y FORMACIONES ROCOSAS en las laderas del borde: bloques de roca facetados con estratos
  //      inclinados y nieve en las repisas (no tapan caminos, zonas de rescate ni puntos interactivos) ----
  let cliffs = 0;
  for (let i = 0; i < 260 && cliffs < 46; i++) {
    const a = rr(0, 6.28), rad = rr(70, 112), x = Math.cos(a) * rad, z = -6 + Math.sin(a) * rad;
    if (Math.abs(x) > 116 || Math.abs(z) > 116) continue;
    const hgt = terrainH(x, z);
    if (hgt < 13 || reserved(x, z) || !free(x, z) || pathDist(x, z, ROAD).d < 10 || !clearOf(x, z, 9)) continue;
    cliffs++;
    const big = rr(2.4, 4.6), tilt = rr(-0.35, 0.35), ry = rr(0, 6.28);
    for (let k = 0; k < 4; k++) {
      const ox = rr(-1.4, 1.4) * big, oz = rr(-1.4, 1.4) * big, s = big * (k === 0 ? 1 : rr(0.45, 0.8));
      const gy = terrainH(x + ox, z + oz), hh = s * rr(1.1, 1.9);
      add(unitIco, M4(x + ox, gy + hh * 0.35, z + oz, s * rr(0.8, 1.1), hh, s * rr(0.7, 1.0), ry + k, tilt, rr(-0.2, 0.2)), pick(ROCK));
      add(unitIco, M4(x + ox, gy + hh * 1.0, z + oz, s * 0.8, hh * 0.26, s * 0.72, ry + k, tilt * 0.6, 0), k % 2 ? SNOW2 : SNOW); // nieve en la repisa
      if (k === 0) K.solid(x + ox - s * 0.7, x + ox + s * 0.7, gy - 1, gy + hh * 1.1, z + oz - s * 0.7, z + oz + s * 0.7, 'rock');
    }
  }
  // rocas nevadas sueltas por el valle (pequeñas: no estorban)
  let rocks = 0;
  for (let i = 0; i < 200 && rocks < 18; i++) {
    const x = rr(-100, 100), z = rr(-100, 100);
    if (!free(x, z) || reserved(x, z) || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 3 || pathDist(x, z, ROAD).d < 9 || linkDist(x, z, ROAD, pathPoint) < 6 || !clearOf(x, z, 6) || terrainH(x, z) > 20) continue;
    rocks++;
    const s = rr(0.6, 1.3), gy = terrainH(x, z);
    add(unitIco, M4(x, gy + s * 0.25, z, s * 1.2, s * 0.8, s, rr(0, 6.28)), pick(ROCK));
    add(unitIco, M4(x, gy + s * 0.75, z, s * 1.0, s * 0.3, s * 0.85, rr(0, 6.28)), SNOW);
  }
  // ---- CRISTALES DE HIELO: grupos de prismas hexagonales con punta, azules, sin brillo propio ----
  const prism6 = new THREE.CylinderGeometry(1, 1, 1, 6); prism6.translate(0, 0.5, 0);
  const tip6 = new THREE.ConeGeometry(1, 1, 6); tip6.translate(0, 0.5, 0);
  let crystals = 0;
  const BUSH = modelBatch();
  for (let i = 0; i < 160 && crystals < 14; i++) {
    const near = R.next() < 0.5, a = rr(0, 6.28), r0 = near ? LAKE.r + rr(3, 8) : rr(40, 90);
    const x = near ? LAKE.x + Math.cos(a) * r0 : Math.cos(a) * r0, z = near ? LAKE.z + Math.sin(a) * r0 : -6 + Math.sin(a) * r0;
    if (!free(x, z) || reserved(x, z) || pathDist(x, z, ROAD).d < 9 || linkDist(x, z, ROAD, pathPoint) < 6 || !clearOf(x, z, 6) || terrainH(x, z) > 18) continue;
    crystals++;
    const gy = terrainH(x, z);
    // (los grupos de prismas azules se sustituyen por ARBUSTO_NIEVE: se hacen las mismas tiradas de azar sin dibujarlos)
    const bushOk = !!pieceInfo('arbusto_nieve', '*');
    for (let k = 0; k < 4; k++) {
      const s = rr(0.22, 0.5), h = rr(1.2, 3.2) * (k === 0 ? 1.3 : 1), rx = rr(-0.45, 0.45), rz = rr(-0.45, 0.45);
      const ox = rr(-0.8, 0.8), oz = rr(-0.8, 0.8), col = pick([0x7fb8e0, 0x9ccbea, 0x6aa6d6]);
      const ryb = rr(0, 6.28);
      if (bushOk) {
        if (k < 3) placeModel(K, BUSH, 'arbusto_nieve', '*', { x: x + ox * 1.6, z: z + oz * 1.6, h: 0.9 + h * 0.4 * (k === 0 ? 1.2 : 0.8), ry: ryb, sink: 0.1, solidK: 0.5, topK: 0.7, tag: 'tree' });
        continue;
      }
      add(prism6, M4(x + ox, gy - 0.2, z + oz, s, h, s, rr(0, 6.28), rx, rz), col);
      // punta: sobre el extremo del prisma (misma inclinación)
      const up = new THREE.Vector3(0, h, 0).applyEuler(new THREE.Euler(rx, 0, rz));
      add(tip6, M4(x + ox + up.x, gy - 0.2 + up.y, z + oz + up.z, s, s * 2.2, s, 0, rx, rz), 0xc2e2f6);
    }
  }
  BUSH.flush(scene);
}

// Textura del hielo del lago (lienzo): azul profundo hacia el centro (hielo fino), escarcha, grietas con sombra,
// burbujas atrapadas y el anillo discontinuo que avisa del hielo fino (en el mismo radio que el juego usa como peligro)
function iceTexture(radius) {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = makeRng(311), rr = (a, b) => a + R.next() * (b - a), C = S / 2;
  const grd = g.createRadialGradient(C, C, 0, C, C, C);
  grd.addColorStop(0, '#24507e'); grd.addColorStop(0.38, '#2f6496'); grd.addColorStop(0.46, '#5a8fbe'); grd.addColorStop(0.8, '#86b6da'); grd.addColorStop(1, '#bcd8ec');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  // vetas de escarcha (manchas claras alargadas)
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(220,236,248,${rr(0.04, 0.12)})`; g.beginPath(); g.ellipse(rr(0, S), rr(0, S), rr(20, 90), rr(6, 22), rr(0, 3.14), 0, 6.28); g.fill(); }
  // grietas: trazo oscuro + trazo claro desplazado (profundidad)
  const crack = (x, y, n, len, w) => {
    const pts = [[x, y]]; let a = rr(0, 6.28);
    for (let k = 0; k < n; k++) { a += rr(-0.7, 0.7); x += Math.cos(a) * len * rr(0.6, 1.2); y += Math.sin(a) * len * rr(0.6, 1.2); pts.push([x, y]); }
    for (const [col, off, lw] of [['rgba(14,34,62,0.55)', 1.2, w], ['rgba(236,246,255,0.7)', -0.8, w * 0.55]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(pts[0][0] + off, pts[0][1] + off); for (const p of pts) g.lineTo(p[0] + off, p[1] + off); g.stroke();
    }
    return pts;
  };
  for (let i = 0; i < 26; i++) { const a = rr(0, 6.28), r = rr(0.05, 0.9) * C; const pts = crack(C + Math.cos(a) * r, C + Math.sin(a) * r, 6, 26, 2.2); if (R.next() < 0.6) { const p = pts[3]; crack(p[0], p[1], 3, 18, 1.4); } }
  // burbujas atrapadas
  for (let i = 0; i < 260; i++) { const a = rr(0, 6.28), r = rr(0, 0.95) * C; g.fillStyle = `rgba(230,244,255,${rr(0.25, 0.6)})`; g.beginPath(); g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, rr(1, 3.2), 0, 6.28); g.fill(); }
  // aviso del hielo fino: anillo discontinuo (0,43 del radio del lago; el círculo de hielo mide radio - 0,6)
  g.setLineDash([22, 14]); g.strokeStyle = 'rgba(20,46,84,0.75)'; g.lineWidth = 7;
  g.beginPath(); g.arc(C, C, C * 0.43 * radius / (radius - 0.6), 0, 6.28); g.stroke(); g.setLineDash([]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
