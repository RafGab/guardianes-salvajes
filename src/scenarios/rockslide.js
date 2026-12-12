import { modelBatch, modelHouse, pieceInfo, footprint, placeModel, halfSize, clearSpot } from './modelos3d.js';
import { makeRng } from '../utils.js';
import { portalFront } from '../kit.js';
import { slope } from './mundos_decor.js';
import { CFG, terrainH, setTerrain, smoothstep, n2, pathDist, pathPoint, refugeHeight, startFlat, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';

/* ======================================================================
   MUNDO 4 · ROCKSLIDE — avalancha de roca en el valle minero de Pedregal
   · Un valle largo (sur → norte) encajado entre dos paredes de roca gris oscura (#6B6C76), con crestas
     dentadas, pedreras y canales por los que bajan las rocas.
   · El pueblo minero en el fondo del valle: casas de piedra (algunas aplastadas por bloques caídos), la
     entrada de la mina con raíles y vagonetas, redes y barreras de contención (algunas reventadas).
   · Los desprendimientos (hazards3.js) lanzan rocas que bajan rodando por los canales hasta el pueblo.
   · Inicio al sur; el refugio de rescate en el extremo norte del valle.
   ====================================================================== */
export const seed = 5150;

const look = {
  horizon: 0xb4b8c2, zenith: 0x4a5468, cloudLo: [0.42, 0.43, 0.47], cloudHi: [0.82, 0.83, 0.87], cover: 0.72, fog: 0x9c9ea8, fogD: 0.0062,
  hemi: [0xdfe2ea, 0x4a4a54, 1.1], sun: [0xfff2e0, 2.0], exposure: 1.0, lightning: false, birds: true,
  precip: { color: [0.62, 0.62, 0.64], alpha: 0.16, speed: 2.4, len: 0.12, wind: [0.9, 0, 0.3] },
};

const ROCK = 0x6b6c76;                                   // color de identidad del mundo
const cx = (z) => 8 * Math.sin(z * 0.025);              // eje del valle
// canales de las pedreras: de la cresta al fondo del valle (lado oeste -1 y este +1)
const LANES = [];
for (const s of [-1, 1]) for (const z0 of [-38, -12, 14, 40]) {
  const zz = z0 + (s > 0 ? 6 : 0);
  LANES.push([[cx(zz) + s * 60, zz - 4], [cx(zz) + s * 44, zz - 1], [cx(zz + 2) + s * 28, zz + 2], [cx(zz + 5) + s * 15, zz + 5], [cx(zz + 7) + s * 7, zz + 7]]);
}

function rockslideTerrain(x, z) {
  const u = Math.abs(x - cx(z));
  let h = 2 + 1.1 * n2(x, z, 0.05);
  const wall = smoothstep(22, 64, u);
  h += wall * (36 + 10 * n2(x, z, 0.035)) + smoothstep(30, 62, u) * 7 * n2(x, z, 0.14); // paredes con crestas dentadas
  h += smoothstep(-74, -108, z) * 26 + smoothstep(90, 118, z) * 18;                        // cierran el valle
  for (const L of LANES) { const d = pathDist(x, z, L).d; if (d < 5 && u > 12) h -= 2.2 * smoothstep(5, 1.2, d) * smoothstep(12, 24, u); } // canales
  h = refugeHeight(h, x, z);
  h = startFlat(h, x, z, 2);
  return h;
}

export function build(K, { scene }) {
  setStartSafe({ x: 0, z: 76 }, { x: cx(-62), z: -62, y: 3.2, r: 8 });
  setTerrain(rockslideTerrain);
  const rng = K.rng;
  const T = CFG.START, S = CFG.SAFE;
  const rr = (a, b) => a + rng.next() * (b - a);
  const G = (x, z) => terrainH(x, z);
  const road = []; for (let z = 76; z >= -62; z -= 6) road.push([cx(z), z]);
  const laneD = (x, z) => Math.min(...LANES.map((L) => pathDist(x, z, L).d));
  // CORREDOR DE CAÍDA: en los canales por los que bajan las rocas no se coloca nada (piedras, matas, árboles ni modelos)
  const CORREDOR = 3.6;
  K.keepOut = (x, z, s = 0) => laneD(x, z) < CORREDOR + 0.6 + s * 1.1;   // s = tamaño de la roca
  const free = (x, z, r = 6) => Math.hypot(x + 16, z + 20) > 6 + r && /* solar del trono */ Math.hypot(x - T.x, z - T.z) > 13 + r && Math.hypot(x - S.x, z - S.z) > 15 + r && !K.solids.some((s) => s.x0 < x + r && s.x1 > x - r && s.z0 < z + r && s.z1 > z - r && s.y1 > G(x, z) + 0.3);
  const stone = [0x8a8a90, 0x7a7a82, 0x9a9890, 0x6e6e76, 0x8c8478];
  const roofs = [0x3a3c44, 0x4a4c54, 0x2e3036, 0x5a4a40];
  const grays = [0x6b6c76, 0x5c5d66, 0x7a7b84, 0x4e4f58];
  // arena del jefe (la de makeDescriptor: 16 m antes del refugio, sobre la ruta): ninguna pieza dentro
  const ARd = Math.hypot(T.x - S.x, T.z - S.z) || 1, AR = { x: S.x + ((T.x - S.x) / ARd) * 16, z: S.z + ((T.z - S.z) / ARd) * 16, r: 13 };
  const nearCand = (x, z, r) => K.cands.some((c) => Math.hypot(c.x - x, c.z - z) < r);

  // ---- el pueblo minero en el fondo del valle ----
  // Las casas son el modelo «CASA_MUNDO_ROCA.glb» (sustituyen a las de cajas): piedra con musgo, puerta hacia el camino
  const M = modelBatch();
  // CINCO construcciones de MUNDOS reparten el pueblo minero (en este orden): CASA_ROCA_AZUL, CASA_ROCA, CASA_CALAVERA y
  // CASA_MEDIEVAL (el TRONO_ROCA es el punto de interés especial: ver nuevos3d.js). Las casas de fantasía anteriores se retiraron.
  const MODS = [{ file: 'casa_roca_azul', H: 9 }, { file: 'casa_roca_nueva', H: 8 }, { file: 'casa_calavera', H: 9 }, { file: 'casa_medieval', H: 8.5 }];
  const useModel = MODS.every((m) => !!pieceInfo(m.file, '*'));
  const houses = [];
  const prevHouse = K.house; let hi = 0;
  if (useModel) K.house = (slot) => modelHouse(K, M, { ...MODS[hi++ % MODS.length], piece: '*', doorYaw: 0, solidK: 0.8, solidTop: 0.9, sink: 0.2, fit: 0.7 }, slot) || prevHouse(slot);
  try {
  for (let i = 0; i < 40 && houses.length < 16; i++) {
    const z = rr(-44, 62), side = rng.chance(0.5) ? 1 : -1, x = cx(z) + side * rr(10, 17);
    if (!free(x, z, 6) || laneD(x, z) < 9 || houses.some((h) => Math.hypot(h[0] - x, h[1] - z) < 13)) continue;
    houses.push([x, z]);
    const w = rr(7, 9.5), d = rr(6, 7.5), tall = rng.chance(0.3), face = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const hb = K.house({ x, z, w, d, h: tall ? 6 : 3.4, color: rng.pick(stone), roofColor: rng.pick(roofs), roof: tall ? 'flat' : 'gable', facing: face, chimney: rng.chance(0.6), cand: 'casas del pueblo minero' });
    const g = G(x, z), fx = x - side * (w / 2 + 1.6);
    if (!useModel) {
      K.box(fx, g, z, 2, 0.45, 3, 0x6a6058, { tag: 'porch' });
      K.cand('balcony', fx, g + 0.47, z, { zone: 'casas del pueblo minero' });
    }
    K.cand('street', x - side * (w / 2 + 4.5), G(x - side * (w / 2 + 4.5), z), z + rr(-2, 2), { zone: 'calles del pueblo', type: 'ground' });
    // algunas casas, aplastadas por un bloque caído de la montaña
    if (rng.chance(0.35)) {
      const s2 = rr(2.2, 3.2), top = hb && hb.model ? hb.roofY - 0.4 : g + (tall ? 6 : 3.4);
      K.ico(x + side * (hb && hb.model ? rr(1.6, 2.3) : rr(0, 2)), top + s2 * 0.4, z + rr(-1.5, 1.5), s2, s2 * 0.85, s2, rng.pick(grays), { ry: rr(0, 3) });
      for (let k = 0; k < 6; k++) K.ico(x + rr(-5, 5), g + rr(0, 0.4), z + rr(-4, 4), rr(0.4, 1), rr(0.3, 0.7), rr(0.4, 1), rng.pick(grays), { ry: rr(0, 3) });
    }
  }
  } finally { K.house = prevHouse; }
  // plaza con fuente y la báscula de la mina
  { const pz = 22, px = cx(pz) + 6; K.cyl(px, G(px, pz), pz, 2.6, 0.8, 0x8a8a86, { solid: true, tag: 'fountain' }); for (let k = 0; k < 5; k++) K.cand('street', px + rr(-7, 7), G(px, pz), pz + rr(-6, 6), { zone: 'plaza del pueblo', type: 'ground' }); }

  // ---- explanada de la ladera oeste (antes la boca de la mina: la cueva, los raíles, las vagonetas y su valla se
  // retiraron). Se conservan los mismos puntos de rescate, ahora en el suelo ----
  {
    const mz = -24, mx = cx(mz) - 21;
    for (const ox of [4.5, 9.5]) K.cand('street', mx + ox, G(mx + ox, mz + 1.8), mz + 1.8, { zone: 'mina de Pedregal', type: 'ground' });
    for (let k = 0; k < 4; k++) K.cand('street', mx + rr(4, 12), G(mx + 6, mz), mz + rr(-3, 6), { zone: 'mina de Pedregal', type: 'ground' });
  }

  // ---- boca de entrada del valle (detrás del inicio): torres de roca y peñascos (los arcos de piedra se retiraron) ----
  {
    for (const sd of [-1, 1]) {
      if (pieceInfo('rock_tower', '*')) placeModel(K, M, 'rock_tower', '*', { x: cx(88) + sd * 19, z: 88, h: 11, ry: sd * 0.7, sink: 0.5, solidK: 0.6, topK: 0.9, tag: 'rock' });
      if (pieceInfo('rock', 'roca')) for (const [u, z, h] of [[14, 92, 4.2], [24, 80, 3], [29, 96, 5.5]]) placeModel(K, M, 'rock', 'roca', { x: cx(z) + sd * u, z, h, ry: rr(0, 6.28), sink: h * 0.18, solidK: 0.7, topK: 0.85, tag: 'rock' });
    }
  }
  // ---- ROCK_PILE al pie de cada canal, en el fondo del valle (donde caen las rocas), nunca en las laderas ni
  // dentro del canal o del camino ----
  if (pieceInfo('rock_pile', '*')) for (let i = 0; i < LANES.length; i++) {
    const end = LANES[i][LANES[i].length - 1], side = i < 4 ? -1 : 1;
    for (const [du, dz, h] of [[3.5, 6.5, 2.6], [5.5, -6, 1.8]]) {
      const z = end[1] + dz, x = cx(z) + side * (7 + du);
      if (laneD(x, z) < CORREDOR + h * 0.8 || !free(x, z, 1.6) || nearCand(x, z, 2.5) || Math.hypot(x - AR.x, z - AR.z) < AR.r + 3) continue;
      placeModel(K, M, 'rock_pile', '*', { x, z, h, ry: rr(0, 6.28), sink: 0.25, solidK: 0.6, topK: 0.7, tag: 'rock' });
    }
  }

  // ---- LAS TORRES, abajo, en el fondo del valle donde caen las rocas (antes estaban en lo alto de las laderas): las dos
  // ROCK_TOWER y la TORRE_ROCA, junto al final de los canales pero fuera de ellos y del camino. La torre mágica común a
  // todos los mundos (fantasydecor.js) también baja: towerSpot ----
  const towers = [];
  const towerSpot = (r) => {
    // primero junto a la boca de cada canal; si no cabe, en cualquier punto del fondo del valle (cada vez con menos margen)
    for (const [gap, sep, cg] of [[3.5, 24, 2], [2.5, 18, 1], [1.5, 13, 0.5]]) {
      for (let i = 0; i < 700; i++) {
        const L = LANES[(i * 3 + towers.length * 2) % LANES.length], end = L[L.length - 1], side = end[0] > cx(end[1]) ? 1 : -1;
        const z = i < 350 ? end[1] + rr(-12, 12) : rr(-52, 66), x = cx(z) + side * rr(9, 23);
        if (G(x, z) > 14 || slope(x, z, r * 0.7) > 3.5 || laneD(x, z) < r + CORREDOR || pathDist(x, z, road).d < r + gap || portalFront(x, z)) continue;
        if (!free(x, z, r * 0.85) || nearCand(x, z, r + cg) || Math.hypot(x - AR.x, z - AR.z) < AR.r + r || towers.some((t) => Math.hypot(t.x - x, t.z - z) < sep)) continue;
        towers.push({ x, z, r });
        return [x, z];
      }
    }
    return null;
  };
  for (const [file, piece, h, o] of [
    ['rock_tower', '*', 21, { sink: 0.4, solidK: 0.55, topK: 0.9, tag: 'rock' }],
    ['rock_tower', '*', 17, { sink: 0.4, solidK: 0.55, topK: 0.9, tag: 'rock' }],
    ['torre_roca', 'torre', 13, { sink: 0.5, solidK: 0.72, topK: 0.95, tag: 'building' }],
  ]) {
    if (!pieceInfo(file, piece)) continue;
    const p = towerSpot(halfSize(file, piece, h));
    if (p) placeModel(K, M, file, piece, { x: p[0], z: p[1], h, ry: Math.atan2(cx(p[1]) - p[0], 0), ...o }); // mirando al camino
  }
  const magic = towerSpot(5);

  {
    const spotOn = (r, u0, u1, z0, z1, maxH = 14, maxSl = 3) => {
      for (let i = 0; i < 300; i++) {
        const z = rr(z0, z1), x = cx(z) + (rng.chance(0.5) ? 1 : -1) * rr(u0, u1);
        if (G(x, z) > maxH || slope(x, z, r * 0.7) > maxSl || laneD(x, z) < r + CORREDOR + 0.4 || !free(x, z, r) || nearCand(x, z, r + 2) || Math.hypot(x - AR.x, z - AR.z) < AR.r + r + 2) continue;
        return [x, z];
      }
      return null;
    };
    // ROCK: grandes peñascos desprendidos de las paredes
    if (pieceInfo('rock', 'roca')) for (let k = 0; k < (K.mobile ? 6 : 11); k++) { const h = rr(2.4, 4.6), r = halfSize('rock', 'roca', h); const p = spotOn(r, 18, 40, -64, 70, 22, 5); if (p) placeModel(K, M, 'rock', 'roca', { x: p[0], z: p[1], h, ry: rr(0, 6.28), sink: h * 0.15, solidK: 0.72, topK: 0.85, tag: 'rock' }); }
  }

  // ---- redes y barreras de contención en las laderas (algunas reventadas) ----
  for (const L of LANES) {
    const [x, z] = pathPoint(L, 0.55), [x2, z2] = pathPoint(L, 0.6), a = Math.atan2(z2 - z, x2 - x) + Math.PI / 2;
    // (las redes y postes de contención ya no se construyen: tapaban la vista; los sorteos se conservan)
    const broken = rng.chance(0.5), g = G(x, z), skip = () => {};
    if (broken) for (let r = 0; r < 3; r++) skip(x + rr(-1, 1), g, z + rr(-1, 1), rr(3, 5), -a + rr(-0.6, 0.6));
    K.cand('ledge', x + Math.cos(a) * 3.2, g + 0.05, z + Math.sin(a) * 3.2, { zone: 'pedreras', needsTool: 'rope' });
  }
  // ---- salientes rocosos con cuerda y repisas en las paredes ----
  for (let i = 0; i < 10; i++) {
    const z = rr(-60, 66), side = rng.chance(0.5) ? 1 : -1, x = cx(z) + side * rr(30, 42);
    if (!free(x, z, 3) || laneD(x, z) < 6) continue;
    const g = G(x, z);
    K.box(x, g - 0.5, z, 4.2, 3.4, 4.2, rng.pick(grays), { tag: 'rock' });
    K.cand('ledge', x, g + 2.92, z, { zone: 'repisas de la pared', needsTool: 'rope' });
  }
  // ---- bloques caídos, pedregal, helechos y matorrales ----
  for (const p of K.scatter(90, { x0: -100, x1: 100, z0: -90, z1: 90 }, { minDist: 6, accept: (x, z) => free(x, z, 2) && pathDist(x, z, road).d > 4 })) K.rock(p.x, p.z, rr(0.9, 3.2), rng.pick(grays));
  for (const L of LANES) for (let t = 0.1; t < 1; t += 0.12) { const [x, z] = pathPoint(L, t); K.rock(x + rr(-2.5, 2.5), z + rr(-2.5, 2.5), rr(0.4, 1.0), rng.pick([0x9a9ca4, 0x8a8c94]), { solidBox: false }); }
  for (const p of K.scatter(55, { x0: -100, x1: 100, z0: -90, z1: 90 }, { minDist: 7, accept: (x, z, h) => free(x, z, 2) && laneD(x, z) > 6 && pathDist(x, z, road).d > 5 && h < 26 })) {
    // donde había pinos, ahora matas de HELECHO (una grande y a veces otra pequeña al lado)
    const fern = rng.chance(0.65), s = rr(0.8, 1.2);
    if (!fern || !pieceInfo('helecho', '*')) { K.tree('shrub', p.x, p.z, s); continue; }
    const h = 1.9 * s + rr(0, 0.9), ry = rr(0, 6.28);
    placeModel(K, M, 'helecho', '*', { x: p.x, z: p.z, h, ry, y: G(p.x, p.z) - 0.15, solid: false });
    if (rng.chance(0.55)) { const x = p.x + rr(-2.2, 2.2), z = p.z + rr(-2.2, 2.2); if (laneD(x, z) > 4) placeModel(K, M, 'helecho', '*', { x, z, h: h * rr(0.45, 0.65), ry: ry + rr(1, 4), y: G(x, z) - 0.12, solid: false }); }
  }
  // ---- camino de evacuación (sur → norte) ----
  for (let i = 0; i < 30; i++) {
    const p = pathPoint(road, i / 30), x = p[0] + rr(-2.5, 2.5), z = p[1] + rr(-2.5, 2.5);
    if (Math.hypot(x - S.x, z - S.z) < 13) continue;
    K.cand('street', x, G(x, z), z, { zone: 'camino del valle', type: 'ground' });
    if (i % 3 === 0) K.site('road', x + rr(-1.5, 1.5), z + rr(-1.5, 1.5), rr(0, 3.14));
  }
  placeSigns(K, [[cx(70) + 5, 70], [cx(40) + 5, 30], [cx(5) + 5, 5], [cx(-20) + 5, -20], [cx(-44) + 5, -44], [cx(56) - 6, 56]]);

  const paint = () => K.paintGround({
    colorAt: (x, z, h, sl) => {
      const u = Math.abs(x - cx(z)), a = n2(x, z, 0.08);
      if (laneD(x, z) < 3.2 && u > 10) return [118 + 14 * a, 118 + 14 * a, 124 + 12 * a];        // pedrera más clara
      if (pathDist(x, z, road).d < 2.8) return [124, 112, 96];
      if (sl > 0.9 || u > 34) return [62 + 18 * a, 63 + 18 * a, 72 + 18 * a];                 // roca gris oscura (#6B6C76)
      if (u > 22) return [84 + 14 * a, 85 + 14 * a, 94 + 14 * a];
      return [98 + 20 * a, 112 + 18 * a, 88 + 14 * a];                                          // fondo del valle con hierba rala
    },
    draw: (g, px, sz) => paintRefugeAndStart(g, px, sz, '#9a9ca4'),
  });

  // ---- LADERA1 y LADERA2 (carpeta MUNDOS): afloramientos al pie de las dos paredes del valle y cerrando la boca sur, con
  // la cara de piedra hacia el centro. HELECHO al pie de las rocas. Sorteo propio: el resto del mapa no cambia de sitio.
  {
    const R = makeRng(8181), r2 = (a, b) => a + R.next() * (b - a), LD = [];
    const put = (x, z, h, ry, file) => {
      const r = halfSize(file, '*', h, ry);
      if (!r || portalFront(x, z) || laneD(x, z) < r + CORREDOR || pathDist(x, z, road).d < r + 4 || G(x, z) > 24) return false;
      if (Math.hypot(x - AR.x, z - AR.z) < AR.r + r || Math.hypot(x - S.x, z - S.z) < 16 + r || Math.hypot(x - T.x, z - T.z) < 10 + r || !clearSpot(K, x, z, r * 0.6, 2)) return false;
      // la base del modelo es irregular (la de LADERA2, en diagonal): se hunde según su forma para que no quede aire debajo
      placeModel(K, M, file, '*', { x, z, h, ry, sink: h * (file === 'ladera2' ? 0.28 : 0.12), solidK: 0.72, topK: 0.92, tag: 'rock' });
      LD.push({ x, z, r });
      return true;
    };
    if (pieceInfo('ladera1', '*') && pieceInfo('ladera2', '*')) {
      let n = 0;
      for (const side of [-1, 1]) for (let z0 = -58; z0 <= 66; z0 += K.mobile ? 15 : 12) {
        const file = n++ % 2 ? 'ladera2' : 'ladera1', h = r2(7.5, 12), ry = -side * Math.PI / 2 + r2(-0.25, 0.25);
        for (let k = 0; k < 10; k++) { const z = z0 + r2(-5, 5); if (put(cx(z) + side * r2(22, 31), z, h, ry, file)) break; }
      }
      for (const [u, z, file] of [[-24, 94, 'ladera1'], [-9, 99, 'ladera2'], [8, 100, 'ladera1'], [23, 93, 'ladera2']]) put(cx(z) + u, z, r2(10, 14), Math.PI + r2(-0.2, 0.2), file);
    }
    if (pieceInfo('helecho', '*')) {
      const fern = (x, z) => {
        const h = r2(0.9, 1.9);
        if (G(x, z) > 18 || laneD(x, z) < CORREDOR + 1 || pathDist(x, z, road).d < 4.5 || portalFront(x, z) || !clearSpot(K, x, z, 0.5, 1.8)) return 0;
        placeModel(K, M, 'helecho', '*', { x, z, h, ry: r2(0, Math.PI * 2), y: G(x, z) - 0.12, solid: false }); // a la altura de su tronco: en pendiente no se entierra
        return 1;
      };
      let n = 0; const max = K.mobile ? 45 : 80;
      // matas al pie de las laderas (del lado del valle) y alrededor de los peñascos
      for (const L of LD) { const dir = L.x > cx(L.z) ? -1 : 1; for (let k = 0; k < 3 && n < max; k++) n += fern(L.x + dir * (L.r * 0.7 + r2(0.4, 2.2)), L.z + r2(-L.r, L.r)); }
      for (let i = 0; i < 600 && n < max; i++) { const z = r2(-64, 78), x = cx(z) + (R.next() < 0.5 ? -1 : 1) * r2(8, 24); n += fern(x, z); }
    }
  }

  M.flush(scene);
  return makeDescriptor(K, scene, {
    id: 'rockslide', look, paint, refugeStyle: 'mine', mapView: { cx: 0, cz: 5, half: 105 }, windAmp: 0.8,
    extra: { rockLanes: LANES, worldColor: ROCK, towerSpot: magic ? { x: magic[0], z: magic[1], h: 12 } : null, noSpawn: (x, z) => laneD(x, z) < 3 && Math.abs(x - cx(z)) > 12, noDecor: (x, z) => laneD(x, z) < CORREDOR + 0.4 },
  });
}
