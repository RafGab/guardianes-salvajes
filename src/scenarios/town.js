import { CFG, terrainH, setTerrain, smoothstep, lerp, n2, refugeHeight, startFlat, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';
import { M4, unitBox } from '../kit.js';
import { TIERRA_N, TIERRA_SIZE, TIERRA_B64 } from './tierra_relieve.js';
import { modelBatch, withModelHouses, modelHouse, modelBridge } from './modelos3d.js';

export const seed = 3303;

const look = {
  horizon: 0xa39680, zenith: 0x4a5866, cloudLo: [0.16, 0.16, 0.17], cloudHi: [0.62, 0.6, 0.56], cover: 0.4, fog: 0x9a917f, fogD: 0.0072,
  hemi: [0xc8c4b8, 0x4a463c, 1.35], sun: [0xfff0d8, 2.4], exposure: 1.0, lightning: false, precip: null,
};

/* ======================================================================
   TERREMOTO SOBRE «MUNDO TIERRA»
   · El suelo es el relieve del modelo MUNDO TIERRA.glb (plazas octogonales elevadas, calzada en diagonal hacia la
     fortaleza del noroeste, muralla perimetral y solares donde el modelo tenía cúpulas).
   · Las casas son CASA TIERRA.glb sobre esos solares y alrededor de las plazas; un tercio está ladeado y rodeado
     de escombros por el terremoto.
   · Una grieta sísmica cruza el pueblo de oeste a este (sustituye al canal seco) con puentes, uno de ellos roto.
   ====================================================================== */

const HM = (() => { const s = atob(TIERRA_B64), a = new Float32Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) / 12 - 4; return a; })();
function relieve(x, z) {
  const N = TIERRA_N;
  const u = Math.min(N - 1.001, Math.max(0, (x / TIERRA_SIZE + 0.5) * N - 0.5));
  const v = Math.min(N - 1.001, Math.max(0, (z / TIERRA_SIZE + 0.5) * N - 0.5));
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const a = HM[j * N + i], b = HM[j * N + i + 1], c = HM[(j + 1) * N + i], d = HM[(j + 1) * N + i + 1];
  return lerp(lerp(a, b, fu), lerp(c, d, fu), fv);
}

// grieta sísmica (antes, canal seco): se abre entre la plaza central y el barrio sur y se estrecha en sus extremos
const FIS_Z = 28;
const canalC = (x) => FIS_Z + 3 * Math.sin(x * 0.05) + 2 * Math.sin(x * 0.13);
const fisK = (x) => smoothstep(-44, -30, x) * smoothstep(104, 92, x);
const PLAZA = { x: 8.6, z: -8.6 };          // plaza octogonal central del modelo (arena del jefe)
const SW = { x: -60, z: 46 };               // plaza octogonal suroeste (iglesia)
const START_H = Math.max(0.2, relieve(0, 62));

function quakeTerrain(x, z) {
  let h = relieve(x, z) + 0.25 * n2(x, z, 0.05);
  const e = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(112, 150, e) * (16 + 10 * n2(x, z, 0.03));       // sierra detrás de la muralla
  const cd = Math.abs(z - canalC(x));
  h = lerp(h, -3.2, smoothstep(5.5, 2.2, cd) * fisK(x));
  h = refugeHeight(h, x, z);
  h = startFlat(h, x, z, START_H);
  return h;
}

// solares del modelo (donde MUNDO TIERRA tenía cúpulas y torres) para las casas
const PADS = [
  [42.5, -98.6], [63, -93.2], [78.9, -77.8], [94.3, -98.9], [96.6, -67.5], [78.8, -57.5], [100.2, -47], [97.4, -34.9], // barrio noreste
  [49.2, 47.8], [80.7, 47.8], [64.4, 67], [80.8, 86.7], [37.4, 92.6],                                                 // barrio sureste
  [8.3, -38.3], [-32.7, 14.5], [92.9, 31.9], [-80.6, 40], [-80.6, 63.7],                                              // calzada, plazas y bordes
  [-43, 31], [-43, 67], [-18, 50], [-26, -52], [24, -66],                                                              // alrededor de la plaza suroeste y calles
];

export function build(K, { scene }) {
  setStartSafe({ x: 0, z: 62 }, { x: 0, z: -96, y: 10.2, r: 8 });
  setTerrain(quakeTerrain);
  const rng = K.rng;
  const rr = (a, b) => a + rng.next() * (b - a);
  const T = CFG.START, S = CFG.SAFE;
  const M = modelBatch();
  const slope = (x, z) => Math.max(Math.abs(terrainH(x + 1, z) - terrainH(x - 1, z)), Math.abs(terrainH(x, z + 1) - terrainH(x, z - 1))) / 2;
  const fortress = (x, z) => relieve(x, z) > 4.5;     // meseta de la fortaleza y muralla: decorado, no se usa como calle
  const inFissure = (x, z, m = 0) => fisK(x) > 0.05 && Math.abs(z - canalC(x)) < 6.5 + m;
  const houses = [];
  const nearHouse = (x, z, m) => houses.some((h) => Math.abs(h.x - x) < h.w / 2 + m && Math.abs(h.z - z) < h.d / 2 + m);

  // ----- casas CASA TIERRA en los solares (puerta hacia la plaza central); un tercio, dañadas por el terremoto -----
  const pads = K.mobile ? PADS.filter((_, i) => i % 2 === 0) : PADS;
  // e: EDIFICIOS (alto), c: CASAS (mediana), t: CASA TIERRA (baja)
  const KIND = ['e', 't', 'c', 't', 'e', 'c', 't', 't', 'c'];
  const EDIF = { file: 'edificios', piece: 'edificio', H: 19, doorYaw: 0, solidK: 0.9, solidTop: 0.95, sink: 0.25, fit: 0.8 };
  const CASAS = { file: 'casas', piece: 'casa', H: 11.5, doorYaw: 0, solidK: 0.9, solidTop: 0.9, sink: 0.25, fit: 0.8 };
  withModelHouses(K, M, { file: 'casa_tierra', H: 8.2, doorYaw: 0, solidK: 0.9, solidTop: 0.86, sink: 0.25, fit: 0.85 }, () => {
    pads.forEach(([x, z], i) => {
      if (Math.hypot(x - T.x, z - T.z) < 16 || Math.hypot(x - S.x, z - S.z) < 18 || Math.hypot(x - PLAZA.x, z - PLAZA.z) < 22) return;
      const damaged = i % 3 === 1;
      const facing = Math.atan2(PLAZA.x - x, PLAZA.z - z);
      const slot = { x, z, w: 9, d: 9, h: 7, facing, zone: damaged ? 'casas dañadas' : 'casas del pueblo', roof: 'gable', color: 0xd9c39a, roofColor: 0x9a4a2a };
      if (damaged) { slot.rx = rr(-0.08, 0.08); slot.rz = rr(0.05, 0.09) * (rng.chance(0.5) ? 1 : -1); }
      // alturas mezcladas: edificios altos de ladrillo, casas de esquina medianas y casas de tierra bajas
      const kind = KIND[i % KIND.length];
      if (kind !== 't') { delete slot.rx; delete slot.rz; }
      const b = kind === 'e' ? (modelHouse(K, M, EDIF, { ...slot, zone: 'edificios del centro' }) || K.house(slot))
        : kind === 'c' ? (modelHouse(K, M, CASAS, { ...slot, zone: 'casas de ladrillo' }) || K.house(slot))
        : K.house(slot);
      if (!b) return;
      houses.push(b);
      if (damaged && kind === 't') {
        // escombros caídos a un lado y grietas en el suelo
        for (let k = 0; k < 5; k++) {
          const a = facing + rr(-2.4, 2.4), r = rr(4.5, 6.5), bx = x + Math.sin(a) * r, bz = z + Math.cos(a) * r;
          K.box(bx, terrainH(bx, bz) - 0.1, bz, rr(1.0, 2.2), rr(0.6, 1.5), rr(1.0, 2.0), rng.pick([0x9a8c7a, 0x8a7a6a, 0x7a5a3a]), { tag: 'rubble' });
        }
        for (let k = 0; k < 4; k++) {
          const gx = x + rr(-6, 6), gz = z + rr(-6, 6);
          K.batch.add(unitBox, 'flat', M4(gx, terrainH(gx, gz) + 0.03, gz, rr(1.6, 3.2), 0.04, 0.16, 0, rr(0, 3.14), 0), 0x2a2622);
        }
      }
    });
  });

  // ----- plaza octogonal central: fuente y puestos (arena del jefe) -----
  const pz = PLAZA.z, px0 = PLAZA.x, pg = terrainH(px0, pz);
  K.cyl(px0, pg, pz, 3.4, 0.9, 0x9a9a98, { solid: true, tag: 'fountain' });
  K.cyl(px0, pg + 0.9, pz, 0.5, 2.2, 0x8a8a88);
  for (const [ox, oz] of [[-10, -5], [10, -5], [-10, 6], [10, 6]]) {
    const x = px0 + ox, z = pz + oz, g = terrainH(x, z);
    K.box(x, g, z, 3, 1.0, 1.6, 0x8a6a4a, { tag: 'stall' });
    K.box(x, g + 2.5, z, 3.6, 0.15, 2.2, rng.pick([0xc0392b, 0x2e86c1, 0xd4a017]), { solid: false });
    K.cand('roof', x, g + 1.02, z, { zone: 'plaza mayor' });
  }
  for (let k = 0; k < 6; k++) { const x = px0 + rr(-13, 13), z = pz + rr(-11, 11); K.cand('street', x, terrainH(x, z), z, { zone: 'plaza mayor', type: 'ground' }); }

  // ----- iglesia con torre inclinada en la plaza suroeste -----
  const cx = SW.x, cz = SW.z, cg = terrainH(cx, cz);
  K.box(cx, cg - 2, cz, 12, 11, 22, 0xd8c8a8, { tag: 'building' });
  K.prism(cx, cg + 9, cz, 12.8, 5, 22.6, 0x8a4a2a, 0);
  K.box(cx, cg - 2, cz + 15, 7, 27, 7, 0xd0bf9e, { tag: 'building' });
  K.cone(cx, cg + 25, cz + 15, 4.2, 6, 0x7a3a24);
  K.box(cx, cg + 12, cz + 19, 4.4, 0.3, 1.6, 0x7a6a5a, { tag: 'ledge' });
  K.cand('ledge', cx, cg + 12.32, cz + 19, { zone: 'campanario', needsTool: 'rope' });
  for (let s = 0; s < 4; s++) K.box(cx, cg, cz + 8.5 + 11 + s * 0.9, 9 - s * 0.6, 0.35 * (s + 1), 1.0, 0xc8b898, { tag: 'stairs' });
  for (let k = 0; k < 4; k++) { const z = cz + rr(23, 28); K.cand('street', cx + rr(-5, 5), terrainH(cx, z), z, { zone: 'plaza de la iglesia', type: 'ground' }); }
  for (let i = 0; i < 6; i++) K.batch.add(unitBox, 'flat', M4(cx - 6.05, cg + rr(0.5, 8), cz + rr(-9, 9), 0.05, rr(1, 3), 0.16, 0, 0, rr(-0.5, 0.5)), 0x2a2622);
  houses.push({ x: cx, z: cz + 4, w: 14, d: 32 });

  // ----- grieta sísmica y puentes (uno roto) -----
  const bridgeAt = (x, broken) => {
    const zc = canalC(x), dy = Math.max(terrainH(x, zc + 11), terrainH(x, zc - 11)) + 0.15;
    if (!broken) K.bridge({ x0: x, z0: zc + 11, x1: x, z1: zc - 11, width: 6.5, deckY: dy, name: 'puentes', color: 0xb8a888, rail: 0x9a8a78 });
    else {
      K.bridge({ x0: x, z0: zc + 11, x1: x, z1: zc + 1.5, width: 6.5, deckY: dy, name: 'puente roto', color: 0xb8a888, rail: 0x9a8a78, piers: false });
      K.bridge({ x0: x, z0: zc - 4.5, x1: x, z1: zc - 11, width: 6.5, deckY: dy, name: 'puente roto', color: 0xb8a888, rail: 0x9a8a78, piers: false });
      K.box(x - 3.6, -3.2, zc - 1, 2.6, 1.6, 3, 0x9a8a78, { tag: 'rubble' });
    }
  };
  // PUENTE ROCA (carpeta MUNDOS): los dos puentes contiguos (oeste y centro) son el mismo modelo, con una sola geometría
  {
    const MP = modelBatch();
    for (const x of [-20, 0]) {
      const zc = canalC(x);
      if (modelBridge(K, MP, { file: 'puente_roca', piece: '*@a', x0: x, z0: zc + 8.5, x1: x, z1: zc - 8.5, name: 'puentes', sy: 0.46, baseY: -0.25, stairs: 0xa89a86 })) {
        K.cand('bridge', x, Math.max(terrainH(x, zc + 11), terrainH(x, zc - 11)) + 0.3, zc, { zone: 'puente de roca', over: true });
      } else bridgeAt(x, false);
    }
    MP.flush(scene);
  }
  bridgeAt(36, true);
  bridgeAt(70, false);
  for (let i = 0; i < 10; i++) {
    const x = rr(-24, 88);
    K.cand('street', x, terrainH(x, canalC(x)), canalC(x) + rr(-1.2, 1.2), { zone: 'grieta del terremoto', type: 'ground' });
  }

  // ----- calles: candidatos y sitios de bloqueo sobre el suelo transitable del modelo -----
  const walkable = (x, z, m = 2.5) => !fortress(x, z) && !inFissure(x, z) && slope(x, z) < 0.45 && !nearHouse(x, z, m)
    && Math.hypot(x - T.x, z - T.z) > 14 && Math.hypot(x - S.x, z - S.z) > 20;
  // manzanas extra a pie de calle: edificios y casas de ladrillo en el suelo llano libre, con calle alrededor
  {
    let n = 0; const max = K.mobile ? 4 : 9;
    const flat = (x, z) => [[-5, -5], [5, -5], [-5, 5], [5, 5], [0, 0]].every(([ox, oz]) => walkable(x + ox, z + oz, 5) && !inFissure(x + ox, z + oz, 6));
    for (const p of K.scatter(60, { x0: -92, x1: 96, z0: -92, z1: 92 }, { minDist: 22, accept: (x, z) => flat(x, z)
      && Math.hypot(x - PLAZA.x, z - PLAZA.z) > 28 && Math.hypot(x - SW.x, z - SW.z) > 26 && Math.hypot(x - T.x, z - T.z) > 22 && Math.hypot(x - S.x, z - S.z) > 24 })) {
      if (n >= max) break;
      const tall = n % 2 === 0, facing = Math.round(Math.atan2(PLAZA.x - p.x, PLAZA.z - p.z) / (Math.PI / 2)) * (Math.PI / 2);
      const b = modelHouse(K, M, tall ? EDIF : CASAS, { x: p.x, z: p.z, w: 9, d: 9, facing, zone: tall ? 'edificios del centro' : 'casas de ladrillo' });
      if (!b) break;
      houses.push(b); n++;
    }
  }
  for (let z = -96; z <= 96; z += 8) for (let x = -96; x <= 100; x += 8) {
    const jx = x + rr(-2.5, 2.5), jz = z + rr(-2.5, 2.5);
    if (!walkable(jx, jz)) continue;
    if (rng.chance(0.16)) K.cand('street', jx, terrainH(jx, jz), jz, { zone: 'calles del pueblo', type: 'ground' });
    if (rng.chance(0.12) && Math.hypot(jx - PLAZA.x, jz - PLAZA.z) > 17) K.site('road', jx, jz, rng.chance(0.5) ? 0 : Math.PI / 2);
  }
  // árboles del entorno
  for (const p of K.scatter(46, { x0: -104, x1: 104, z0: -104, z1: 104 }, { minDist: 9, accept: (x, z) => walkable(x, z, 3.5) && Math.hypot(x - PLAZA.x, z - PLAZA.z) > 24 && Math.hypot(x - SW.x, z - SW.z) > 20 })) K.tree('broad', p.x, p.z, rr(0.9, 1.3));
  placeSigns(K, [[5, 50], [6, 42], [-8, 6], [-6, -26], [-4, -58], [-6, -80]]);

  // sitios de réplicas: cruces del suelo llano lejos de la grieta
  const rubbleSites = [];
  for (let z = -84; z <= 84; z += 18) for (let x = -84; x <= 90; x += 18) {
    if (!walkable(x, z, 3) || inFissure(x, z, 4)) continue;
    rubbleSites.push([x, z]);
  }

  const paint = () => K.paintGround({
    colorAt: (x, z, h, sl) => {
      const v = n2(x, z, 0.08), r = relieve(x, z);
      if (fisK(x) > 0.05 && Math.abs(z - canalC(x)) < 4.5) return [74 + 10 * v, 58 + 8 * v, 44];          // fondo de la grieta
      if (r > 4.5 || sl > 1.2) return [118 + 14 * v, 106 + 12 * v, 94 + 10 * v];                          // piedra de fortaleza y muralla
      if (r > 0.9) return [164 + 12 * v, 148 + 10 * v, 120 + 8 * v];                                       // losas de las plazas elevadas
      if (r < -0.6) return [96 + 10 * v, 78 + 8 * v, 58];                                                  // hoyos
      const zone = n2(x, z, 0.03);
      return [lerp(150, 122, zone) + 12 * v, lerp(118, 96, zone) + 10 * v, lerp(80, 64, zone) + 8 * v];   // tierra
    },
    draw: (g, px, sz) => {
      // grietas que salen de la falla
      g.strokeStyle = 'rgba(30,22,16,.75)';
      for (let i = 0; i < 40; i++) {
        g.lineWidth = sz(rr(0.12, 0.3));
        let x = rr(-30, 92), z = canalC(x) + (rng.chance(0.5) ? 5 : -5);
        const dz = z > canalC(x) ? 1 : -1;
        g.beginPath(); g.moveTo(px(x), px(z));
        for (let k = 0; k < 6; k++) { x += rr(-4, 4); z += dz * rr(2, 6); g.lineTo(px(x), px(z)); }
        g.stroke();
      }
      // juntas de las losas en las plazas
      g.strokeStyle = 'rgba(90,76,60,.3)';
      g.lineWidth = sz(0.08);
      for (let i = 0; i < 900; i++) {
        const x = rr(-100, 100), z = rr(-100, 100);
        if (relieve(x, z) < 0.9 || relieve(x, z) > 4.5) continue;
        g.strokeRect(px(x), px(z), sz(1.6), sz(1.6));
      }
      paintRefugeAndStart(g, px, sz);
    },
  });

  M.flush(scene);
  return makeDescriptor(K, scene, { id: 'quake', look, paint, refugeStyle: 'quake', mapView: { cx: 0, cz: 0, half: 112 }, extra: { rubbleSites, canalC, bossArena: { x: PLAZA.x, z: PLAZA.z, r: 15 },
    // el coche futurista y la moto (con ruedas independientes) esperan junto al inicio, mirando a la ciudad (vehicles.js)
    vehicles: [{ type: 'cyber', x: 9, z: 50, ry: Math.PI }, { type: 'moto', x: -8, z: 50, ry: Math.PI }] } });
}
