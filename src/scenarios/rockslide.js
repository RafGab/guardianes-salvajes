import { modelBatch, withModelHouses, pieceInfo, footprint } from './modelos3d.js';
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
  const free = (x, z, r = 6) => Math.hypot(x - T.x, z - T.z) > 13 + r && Math.hypot(x - S.x, z - S.z) > 15 + r && !K.solids.some((s) => s.x0 < x + r && s.x1 > x - r && s.z0 < z + r && s.z1 > z - r && s.y1 > G(x, z) + 0.3);
  const stone = [0x8a8a90, 0x7a7a82, 0x9a9890, 0x6e6e76, 0x8c8478];
  const roofs = [0x3a3c44, 0x4a4c54, 0x2e3036, 0x5a4a40];
  const grays = [0x6b6c76, 0x5c5d66, 0x7a7b84, 0x4e4f58];
  // Una pieza de «ELEMENTOS_MUNDO_ROCA.glb» de H metros de alto (escala uniforme), girada ry, con colisión ajustada.
  // arch: solo los dos pilares son sólidos (se pasa por debajo del arco).
  // arena del jefe (la de makeDescriptor: 16 m antes del refugio, sobre la ruta): ninguna pieza dentro
  const ARd = Math.hypot(T.x - S.x, T.z - S.z) || 1, AR = { x: S.x + ((T.x - S.x) / ARd) * 16, z: S.z + ((T.z - S.z) / ARd) * 16, r: 13 };
  const elem = (name, H, x, z, ry, { k = 0.9, tag = 'wall', arch = false, solid = true } = {}) => {
    const info = pieceInfo('elementos_roca', name + '@a');
    if (!info) return null;
    if (Math.hypot(x - AR.x, z - AR.z) < AR.r + 3 + H * 0.6) return null;
    const f = footprint(info, H, ry);
    let lo = 1e9; for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) lo = Math.min(lo, G(x + a * f.hx, z + b * f.hz));
    const y = lo - 0.12;
    M.add('elementos_roca', name + '@a', { x, y, z, h: H, ry });
    if (!solid) return { x, z, f };
    if (arch) {
      const along = Math.abs(Math.cos(ry)) > 0.5, L = along ? f.hx : f.hz, pw = L * 0.24; // pilares en los extremos
      for (const sgn of [-1, 1]) {
        const px = along ? x + sgn * (L - pw) : x, pz = along ? z : z + sgn * (L - pw);
        const ax = along ? pw : f.hx * k, az = along ? f.hz * k : pw;
        K.solid(px - ax, px + ax, y - 1, y + H, pz - az, pz + az, tag);
      }
    } else K.solid(x - f.hx * k, x + f.hx * k, y - 1, y + H * 0.96, z - f.hz * k, z + f.hz * k, tag);
    return { x, z, f };
  };
  const nearCand = (x, z, r) => K.cands.some((c) => Math.hypot(c.x - x, c.z - z) < r);

  // ---- el pueblo minero en el fondo del valle ----
  // Las casas son el modelo «CASA_MUNDO_ROCA.glb» (sustituyen a las de cajas): piedra con musgo, puerta hacia el camino
  const M = modelBatch();
  const useModel = !!pieceInfo('casa_roca', 'casa');
  const houses = [];
  withModelHouses(K, M, { file: 'casa_roca', H: 3.8, doorYaw: -Math.PI / 2, solidK: 0.94, solidTop: 1, sink: 0.2, fit: 0.85 }, () => {
  for (let i = 0; i < 40 && houses.length < 16; i++) {
    const z = rr(-44, 62), side = rng.chance(0.5) ? 1 : -1, x = cx(z) + side * rr(10, 17);
    if (!free(x, z, 6) || laneD(x, z) < 7 || houses.some((h) => Math.hypot(h[0] - x, h[1] - z) < 13)) continue;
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
  });
  // plaza con fuente y la báscula de la mina
  { const pz = 22, px = cx(pz) + 6; K.cyl(px, G(px, pz), pz, 2.6, 0.8, 0x8a8a86, { solid: true, tag: 'fountain' }); for (let k = 0; k < 5; k++) K.cand('street', px + rr(-7, 7), G(px, pz), pz + rr(-6, 6), { zone: 'plaza del pueblo', type: 'ground' }); }

  // ---- la entrada de la mina (ladera oeste) con raíles y vagonetas ----
  {
    const mz = -24, mx = cx(mz) - 21, g = G(mx, mz), wood = 0x6a4a2e;
    K.box(mx - 1.6, g, mz, 5, 5.5, 8, 0x4a4b52, { tag: 'rock' });
    // boca de la mina: el pórtico con reja de «ELEMENTOS_MUNDO_ROCA.glb» (sustituye a los postes de madera)
    if (!elem('portico_reja', 5.6, mx + 1.4, mz + 1.8, Math.PI / 2, { k: 0.85 })) {
      K.box(mx + 1.2, g, mz, 0.7, 4.2, 0.7, wood, { tag: 'post' }); K.box(mx + 1.2, g, mz + 3.6, 0.7, 4.2, 0.7, wood, { tag: 'post' });
      K.box(mx + 1.2, g + 4.2, mz + 1.8, 0.8, 0.7, 4.6, wood, { solid: false });
      K.box(mx + 0.95, g, mz + 1.8, 0.2, 3.9, 3.0, 0x0c0c0e, { solid: false });                  // boca oscura
    }
    elem('muro_cristales', 2.3, mx + 2.6, mz + 7.6, Math.PI / 2);                                // vetas de cristal junto a la boca
    elem('pilar_antorcha', 3.1, mx + 2.4, mz - 2.6, 0, { k: 0.8 });
    for (const ox of [5.5, 11]) elem('valla_madera', 1.7, mx + ox, mz - 1.7, 0, { tag: 'fence' }); // valla a lo largo de los raíles
    for (let i = 0; i < 9; i++) { const x = mx + 2 + i * 1.6; K.box(x, G(x, mz + 1.8) + 0.05, mz + 1.8, 0.25, 0.12, 2.0, wood, { solid: false }); }
    for (const dz of [0.6, 3.0]) K.box(mx + 9, G(mx + 9, mz + dz) + 0.18, mz + dz, 15, 0.1, 0.12, 0x4a4a4e, { solid: false });
    for (const [ox, full] of [[4.5, true], [9.5, false]]) {
      const x = mx + ox, gg = G(x, mz + 1.8);
      K.box(x, gg + 0.3, mz + 1.8, 2.0, 1.1, 1.5, 0x5a3a26, { tag: 'crate' });
      if (full) K.ico(x, gg + 1.45, mz + 1.8, 0.9, 0.45, 0.65, 0x3a3a40);
      K.cand('roof', x, gg + 1.42, mz + 1.8, { zone: 'mina de Pedregal' });
    }
    for (let k = 0; k < 4; k++) K.cand('street', mx + rr(4, 12), G(mx + 6, mz), mz + rr(-3, 6), { zone: 'mina de Pedregal', type: 'ground' });
  }

  // ---- piezas de «ELEMENTOS_MUNDO_ROCA.glb» repartidas por el valle ----
  if (pieceInfo('elementos_roca', 'arco@a')) {
    // arcos de piedra a la entrada y a la salida del pueblo: el camino pasa por debajo
    for (const az of [66, -26]) elem('arco', 6.4, cx(az), az, 0, { arch: true, k: 0.8 });
    // pilares con antorcha a lo largo del camino, alternando lados (iluminan la ruta)
    [58, 34, 8, -18, -42].forEach((z, i) => { const sd = i % 2 ? 1 : -1, x = cx(z) + sd * 5.6; if (free(x, z, 1.2) && !nearCand(x, z, 2.5)) elem('pilar_antorcha', 3.1, x, z, 0, { k: 0.8 }); });
    // pilares de piedra rodeando la plaza de la fuente
    { const pz = 22, px = cx(pz) + 6; for (let a = 0; a < 4; a++) { const x = px + Math.cos(a * Math.PI / 2 + 0.785) * 9, z = pz + Math.sin(a * Math.PI / 2 + 0.785) * 9; if (free(x, z, 1) && !nearCand(x, z, 2)) elem('pilar', 2.6, x, z, 0, { k: 0.85 }); } }
    // muros de los huertos detrás de las casas (sin tocar puertas ni caminos), cada casa con un muro distinto
    const walls = ['muro_bajo', 'muro_musgo', 'muro_corto', 'muro_bajo', 'muro_musgo'];
    houses.forEach(([hx, hz], i) => {
      if (i % 3 === 2) return;
      const sd = hx > cx(hz) ? 1 : -1, x = hx + sd * 5.2, z = hz + rr(-1.5, 1.5);
      if (free(x, z, 1.4) && laneD(x, z) > 5 && !nearCand(x, z, 2.5)) elem(walls[i % walls.length], 1.9, x, z, Math.PI / 2, { k: 0.8 });
    });
    // ruinas de muros rotos y largos en las laderas bajas (decorado del valle con colisión)
    let ruins = 0;
    for (let i = 0; i < 80 && ruins < 7; i++) {
      const z = rr(-56, 60), sd = rng.chance(0.5) ? 1 : -1, x = cx(z) + sd * rr(19, 27);
      if (!free(x, z, 3.5) || laneD(x, z) < 7 || nearCand(x, z, 4) || G(x, z) > 12) continue;
      elem(ruins % 2 ? 'muro_largo' : 'muro_roto', rr(2.2, 2.8), x, z, rr(0, Math.PI), { k: 0.75 });
      ruins++;
    }
    // la puerta de runas que señala el refugio (a un lado del camino, sin cerrarlo)
    { const z = S.z + 18, x = cx(z) + 7.5; if (free(x, z, 1.5)) elem('puerta_runas', 4.2, x, z, Math.PI / 2, { k: 0.8 }); }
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
  // ---- bloques caídos, pedregal, pinos y matorrales ----
  for (const p of K.scatter(90, { x0: -100, x1: 100, z0: -90, z1: 90 }, { minDist: 6, accept: (x, z) => free(x, z, 2) && pathDist(x, z, road).d > 4 })) K.rock(p.x, p.z, rr(0.9, 3.2), rng.pick(grays));
  for (const L of LANES) for (let t = 0.1; t < 1; t += 0.12) { const [x, z] = pathPoint(L, t); K.rock(x + rr(-2.5, 2.5), z + rr(-2.5, 2.5), rr(0.4, 1.0), rng.pick([0x9a9ca4, 0x8a8c94]), { solidBox: false }); }
  for (const p of K.scatter(55, { x0: -100, x1: 100, z0: -90, z1: 90 }, { minDist: 7, accept: (x, z, h) => free(x, z, 2) && laneD(x, z) > 6 && pathDist(x, z, road).d > 5 && h < 26 })) K.tree(rng.chance(0.65) ? 'pine' : 'shrub', p.x, p.z, rr(0.8, 1.2));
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

  M.flush(scene);
  return makeDescriptor(K, scene, {
    id: 'rockslide', look, paint, refugeStyle: 'mine', mapView: { cx: 0, cz: 5, half: 105 }, windAmp: 0.8,
    extra: { rockLanes: LANES, worldColor: ROCK, noSpawn: (x, z) => laneD(x, z) < 3 && Math.abs(x - cx(z)) > 12 },
  });
}
