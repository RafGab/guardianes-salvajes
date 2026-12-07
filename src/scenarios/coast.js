import * as THREE from 'three';
import { CFG, terrainH, setTerrain, smoothstep, lerp, n2, refugeHeight, startFlat, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';
import { M4, unitBox, unitCyl, unitCone, unitIco, portalFront } from '../kit.js';
import { decorTormenta } from './tormenta_decor.js';
import { modelBatch, pieceInfo, centerOf, modelBridge, placeModel, clearSpot } from './modelos3d.js';
import { clamp, makeRng } from '../utils.js';
import { boatGeometry, raftGeometry, crateGeometry, barrelGeometry, logGeometry } from '../bodies.js';

export const seed = 5505;

// cielo de huracán: nubes bajas y oscuras, luz fría, lluvia cruzada y rayos (la misma luz que tenía Huravela)
const look = {
  horizon: 0x6a8296, zenith: 0x1a2430, cloudLo: [0.08, 0.1, 0.13], cloudHi: [0.5, 0.56, 0.62], cover: 0.7, fog: 0x6a8296, fogD: 0.0078,
  hemi: [0xa8bcd0, 0x3a4048, 1.2], sun: [0xe8eef6, 1.9], exposure: 0.95, lightning: true,
  precip: { color: [0.75, 0.82, 0.9], alpha: 0.42, speed: 38, len: 1.1, wind: [10, 0, 4] },
};

/* ======================================================================
   HURRICANE FORCE · HURAVELA, ALDEA COSTERA EN EL OJO DEL HURACÁN
   El diseño de la aldea tropical que tenía Tsunami (colinas, playa, estuario, caño de manglar, cabañas sobre pilotes,
   faro a franjas en el cabo) trasladado a Hurricane y fundido con la tormenta (tormenta_decor.js): formaciones de roca
   batidas por el mar (ROCK.glb), árboles arrancados por el viento (ARBOL_CAIDO.glb), la casa del pantano en el manglar
   (CASA DEL PANTANO.glb), restos del temporal, la pared de nubes del huracán girando en el horizonte y escombros que
   vuelan lejos, fuera del tablero. La marejada sube como antes en Huravela. (Viento de juego apagado: wind.js.)
   ---- diseño original de la aldea (antes en Tsunami): ----
   · La tierra baja suave de las colinas del oeste a la playa del este; el estuario (x = 80) y un caño de manglar que
     cruza la aldea llevan el agua del mar tierra adentro. La crecida sube de forma gradual y se ve avanzar de la
     playa hacia las colinas.
   · Cabañas de madera CASA TIERRA.glb sobre plataformas de pilotes; las de la orilla ya tienen los pilotes en el agua.
   · Manglares con las raíces al aire en las orillas, palmeras, corales de CORAL_AGUA en el agua, las piezas de
     MUNDO AGUA (medusas, ballena, ciudad hundida, la ola) y un faro en el cabo del noreste que se ve desde todo el mapa.
   ====================================================================== */

const RIVER_X = 80;
const creekC = (x) => -12 + 13 * Math.sin(x * 0.034 + 0.6);           // caño del manglar (eje z según x)
const creekK = (x) => smoothstep(-52, -38, x) * smoothstep(84, 70, x);  // nace al oeste y desemboca en el estuario
const CAPE = { x: 98, z: -96 };                                        // cabo del faro
const ARENA = { x: -14, z: -48, r: 14 };

function coastTerrain(x, z) {
  let h = 0.3 + 4.4 * smoothstep(58, -96, x) + 0.9 * n2(x, z, 0.028) + 0.35 * n2(x, z, 0.09);
  h += smoothstep(100, 132, Math.max(-x, Math.abs(z))) * (10 + 6 * n2(x, z, 0.03));   // colinas del borde (oeste, norte y sur)
  if (x > 92) h = lerp(h, 0.45 + 0.25 * n2(x, z, 0.08), smoothstep(92, 97, x));       // barra de arena del puerto
  const cd = Math.abs(z - creekC(x));
  h = lerp(h, -1.3, smoothstep(4.6, 1.8, cd) * creekK(x));                             // caño
  h = lerp(h, -2.6, smoothstep(9.5, 5, Math.abs(x - RIVER_X)));                         // estuario
  const cp = Math.hypot(x - CAPE.x, z - CAPE.z);
  h = lerp(h, 7.4 + 0.6 * n2(x, z, 0.2), smoothstep(15, 8, cp));                        // cabo rocoso del faro
  h = refugeHeight(h, x, z);
  h = startFlat(h, x, z, 2.2);
  return h;
}

export function build(K, { scene }) {
  setStartSafe({ x: 0, z: 62 }, { x: 0, z: -96, y: 10.2, r: 8 });
  setTerrain(coastTerrain);
  const rng = K.rng;
  const rr = (a, b) => a + rng.next() * (b - a);
  const T = CFG.START, S = CFG.SAFE;
  const mob = K.mobile;
  const blocked = [];                                   // huellas ocupadas (cabañas, faro, arena) para no apilar nada
  const isBlocked = (x, z, m = 0) => blocked.some((b) => Math.abs(b.x - x) < b.hw + m && Math.abs(b.z - z) < b.hd + m);
  const nearRoute = (x, z, m) => Math.hypot(x - T.x, z - T.z) < 14 + m || Math.hypot(x - S.x, z - S.z) < 18 + m || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + m;
  const inWater = (x, z) => terrainH(x, z) < 0.25;
  blocked.push({ x: ARENA.x, z: ARENA.z, hw: ARENA.r, hd: ARENA.r });
  // PISTA DE LA AVIONETA: franja de 30 m de ancho a lo largo de x = -20 (de z = 80 a z = -80, con la rodadura, el despegue y
  // el primer tramo de ascenso). Aquí no se coloca NADA: ni cabañas, ni árboles, ni rocas, ni decoración, ni coleccionables
  const RUNWAY = { x0: -35, x1: -5, z0: -80, z1: 80 };
  const onRunway = (x, z, m = 0) => x > RUNWAY.x0 - m && x < RUNWAY.x1 + m && z > RUNWAY.z0 - m && z < RUNWAY.z1 + m;
  K.noTree = (x, z) => onRunway(x, z);
  blocked.push({ x: (RUNWAY.x0 + RUNWAY.x1) / 2, z: (RUNWAY.z0 + RUNWAY.z1) / 2, hw: (RUNWAY.x1 - RUNWAY.x0) / 2, hd: (RUNWAY.z1 - RUNWAY.z0) / 2 });

  /* ---- CABAÑAS DE MADERA SOBRE PILOTES (CASA TIERRA) ----
     Plataforma de tablones sobre pilotes con escalera; la cabaña encima, con su caja de colisión. La persona a
     rescatar espera en la plataforma. El modelo se coloca en cuanto está cargado (Tsunami es también el mundo del menú). */
  const CAB_H = 7.2;
  const info0 = pieceInfo('casas_palmeras', '*');
  const cw = (info0 ? info0.w : 0.677) * CAB_H, cdp = (info0 ? info0.d : 0.94) * CAB_H;
  const cabins = [];
  const wood = [0x7a5a3a, 0x6a4a30, 0x8a6a48];
  const cabin = (x, z, facing, zone) => {
    const rot = Math.abs(Math.sin(facing)) > 0.5;          // 90°: la huella se intercambia
    const hw = (rot ? cdp : cw) / 2, hd = (rot ? cw : cdp) / 2;
    const pw = hw + 1.6, pd = hd + 1.6;                    // plataforma con pasarela alrededor
    if (isBlocked(x, z, Math.max(pw, pd) + 1.5) || nearRoute(x, z, Math.max(pw, pd))) return false;
    let lo = 1e9, hi = -1e9;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const y = terrainH(x + a * pw, z + b * pd); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const deck = Math.max(hi, 0.1) + 2.2;
    const col = rng.pick(wood);
    // pilotes y tablones
    for (const a of [-1, 0, 1]) for (const b of [-1, 1]) {
      const px = x + a * (pw - 0.3), pz = z + b * (pd - 0.3), g = terrainH(px, pz);
      K.batch.add(unitCyl, 'flat', M4(px, g - 0.6, pz, 0.22, deck - g + 0.6, 0.22), 0x4a3422);
    }
    K.box(x, deck - 0.35, z, pw * 2, 0.35, pd * 2, col, { tag: 'dock' });
    // barandillas (visuales) en los lados sin escalera
    const ex = Math.round(Math.sin(facing)), ez = Math.round(Math.cos(facing));
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (sx === ex && sz === ez) continue;
      if (sx) K.batch.add(unitBox, 'flat', M4(x + sx * (pw - 0.06), deck, z, 0.1, 0.9, pd * 2), 0x5a4028);
      else K.batch.add(unitBox, 'flat', M4(x, deck, z + sz * (pd - 0.06), pw * 2, 0.9, 0.1), 0x5a4028);
    }
    // escalera hasta el suelo en el lado de la puerta
    const fx = x + ex * pw, fz = z + ez * pd, steps = Math.max(3, Math.ceil((deck - terrainH(fx, fz)) / 0.42));
    for (let s = 0; s < steps; s++) {
      const t = (s + 1) / steps, sx2 = fx + ex * (steps - s) * 0.55, sz2 = fz + ez * (steps - s) * 0.55;
      const g = terrainH(sx2, sz2), top = lerp(g, deck, t * 0.98);
      K.box(sx2, Math.min(g, top) - 0.3, sz2, ex ? 0.6 : 2.2, top - Math.min(g, top) + 0.3, ez ? 0.6 : 2.2, 0x6a4a30, { tag: 'stairs' });
    }
    // cuerpo de la cabaña (colisión) y rescatables
    K.solid(x - hw * 0.92, x + hw * 0.92, deck, deck + CAB_H * 0.86, z - hd * 0.92, z + hd * 0.92, 'building');
    K.cand('balcony', x + ex * (pd > pw ? pw : pw) * 0.0 + (ex ? ex * (hw + 0.8) : rr(-hw, hw)), deck + 0.02, z + (ez ? ez * (hd + 0.8) : rr(-hd, hd)), { zone });
    if (rng.chance(0.5)) K.cand('balcony', x - ex * (hw + 0.8) + (ex ? 0 : rr(-hw, hw) * 0.5), deck + 0.02, z - ez * (hd + 0.8), { zone, hard: true });
    const gx = fx + ex * (steps * 0.55 + 2), gz = fz + ez * (steps * 0.55 + 2);
    if (!inWater(gx, gz)) K.cand('street', gx, terrainH(gx, gz), gz, { zone: 'senderos de la aldea', type: 'ground' });
    cabins.push({ x, y: deck, z, ry: facing });
    blocked.push({ x, z, hw: pw + (ex ? steps * 0.55 : 0), hd: pd + (ez ? steps * 0.55 : 0) });
    K.buildings.push({ x, z, w: pw * 2, d: pd * 2, h: deck + CAB_H * 0.86 - terrainH(x, z), roofY: deck + CAB_H * 0.86, kind: zone, solid: null, model: 'casas_palmeras' });
    return true;
  };
  const F = { E: Math.PI / 2, W: -Math.PI / 2, N: Math.PI, S: 0 };
  // 1) primera línea de playa: pilotes en el agua o en la arena mojada (se inundan los primeros)
  const nBeach = mob ? 3 : 6;
  for (let i = 0, k = 0; i < 40 && k < nBeach; i++) { const z = rr(-80, 80), x = rr(56, 66); if (cabin(x, z, F.W, 'cabañas de la playa')) k++; }
  // 1b) solares de la CASA DEL PANTANO (CASA DEL PANTANO.glb, la coloca tormenta_decor.js) en la orilla del caño,
  //     reservados antes que las cabañas y los manglares para que tengan sitio
  const swamp = [];
  for (let i = 0; i < 600 && swamp.length < (mob ? 3 : 5); i++) {
    const x = rr(-36, 56); if (creekK(x) < 0.85) continue;
    const side = rng.chance(0.5) ? 1 : -1, z = creekC(x) + side * rr(11, 13);
    if (isBlocked(x, z, 9) || nearRoute(x, z, 6) || Math.abs(x - 2) < 12 || swamp.some((q) => Math.hypot(q.x - x, q.z - z) < 22)) continue;
    let lo = 1e9, hi = -1e9; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const y = terrainH(x + a * 5, z + b * 5); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (hi - lo > 2.2 || lo < 0.3) continue;
    swamp.push({ x, z, side }); blocked.push({ x, z, hw: 6, hd: 6 });
  }
  // 2) orillas del caño del manglar
  const nCreek = mob ? 3 : 7;
  for (let i = 0, k = 0; i < 60 && k < nCreek; i++) {
    const x = rr(-34, 50), side = rng.chance(0.5) ? 1 : -1, z = creekC(x) + side * rr(9.5, 12);
    if (cabin(x, z, side > 0 ? F.N : F.S, 'cabañas del manglar')) k++;
  }
  // 3) ladera alta, junto a los senderos hacia el refugio
  const nHill = mob ? 2 : 5;
  for (let i = 0, k = 0; i < 50 && k < nHill; i++) { const x = rr(-80, -18), z = rr(-70, 70); if (cabin(x, z, x < -50 ? F.E : (z > 0 ? F.N : F.S), 'cabañas de la ladera')) k++; }
  // 4) el puerto (orilla este del estuario)
  cabin(103, -20, F.W, 'cabañas del puerto');
  cabin(103, 22, F.W, 'cabañas del puerto');

  let cabinsPlaced = false;
  const placeCabins = () => {
    const info = pieceInfo('casas_palmeras', '*');
    if (cabinsPlaced || !info) return;
    cabinsPlaced = true;
    const M = modelBatch();
    for (const c of cabins) { const co = centerOf(info, CAB_H, c.ry); M.add('casas_palmeras', '*', { x: c.x - co.ox, y: c.y - 0.05, z: c.z - co.oz, h: CAB_H, ry: c.ry }); }
    M.flush(scene);
  };
  placeCabins();

  /* ---- FARO del cabo: torre a franjas, galería, linterna y haz giratorio (visible desde todo el mapa) ---- */
  const lg = terrainH(CAPE.x, CAPE.z);
  const TOWER = 26;
  for (let i = 0; i < 6; i++) {
    const y0 = lg + i * (TOWER / 6), r = lerp(3.0, 2.1, i / 6);
    K.batch.add(unitCyl, 'flat', M4(CAPE.x, y0, CAPE.z, r, TOWER / 6 + 0.02, r), i % 2 ? 0xc0392b : 0xf2efe6);
  }
  K.batch.add(unitCyl, 'flat', M4(CAPE.x, lg + TOWER, CAPE.z, 3.0, 0.4, 3.0), 0x2a2a2e);                 // galería
  K.batch.add(unitCyl, 'flat', M4(CAPE.x, lg + TOWER + 3.0, CAPE.z, 1.9, 0.3, 1.9), 0x2a2a2e);
  K.batch.add(unitCone, 'flat', M4(CAPE.x, lg + TOWER + 3.3, CAPE.z, 2.1, 2.0, 2.1), 0xa8322a);
  K.batch.add(unitCyl, 'flat', M4(CAPE.x, lg - 0.5, CAPE.z + 5.5, 4.4, 3.6, 3.2), 0xe8e2d4);              // casa del farero
  K.batch.add(unitCone, 'flat', M4(CAPE.x, lg + 3.1, CAPE.z + 5.5, 4.8, 1.6, 3.6), 0x8a3a2a);
  K.solid(CAPE.x - 2.8, CAPE.x + 2.8, lg - 1, lg + TOWER + 5, CAPE.z - 2.8, CAPE.z + 2.8, 'building');
  K.solid(CAPE.x - 4, CAPE.x + 4, lg - 1, lg + 3.1, CAPE.z + 2.4, CAPE.z + 8.6, 'building');
  K.cand('ledge', CAPE.x + 2.6, lg + TOWER + 0.42, CAPE.z, { zone: 'faro', needsTool: 'rope' });
  for (let k = 0; k < 3; k++) { const a = rr(-1.2, 1.2) - Math.PI / 2, x = CAPE.x + Math.cos(a) * 9, z = CAPE.z + Math.sin(a) * 9; K.cand('street', x, terrainH(x, z), z, { zone: 'cabo del faro', type: 'ground' }); }
  blocked.push({ x: CAPE.x, z: CAPE.z + 2, hw: 6, hd: 9 });
  const beacon = new THREE.Group(); beacon.name = 'faro';
  beacon.position.set(CAPE.x, lg + TOWER + 1.6, CAPE.z);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.8, 12), new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffd77a, emissiveIntensity: 1.4, roughness: 0.3, fog: false }));
  beacon.add(glass);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const beamGeo = new THREE.ConeGeometry(4.5, 70, 16, 1, true); beamGeo.translate(0, -35, 0); beamGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Group();
  for (const s of [0, Math.PI]) { const b = new THREE.Mesh(beamGeo, beamMat); b.rotation.y = s; rotor.add(b); }
  beacon.add(rotor);
  scene.add(beacon);

  /* ---- MANGLARES con las raíces al aire en las orillas del caño y la playa ---- */
  const Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(), P = new THREE.Vector3(), SC = new THREE.Vector3();
  const seg = (ax, ay, az, bx, by, bz, r, color) => {
    D.set(bx - ax, by - ay, bz - az); const L = D.length(); D.normalize();
    Q.setFromUnitVectors(UP, D);
    K.batch.add(unitCyl, 'flat', new THREE.Matrix4().compose(P.set(ax, ay, az), Q, SC.set(r, L, r)), color);
  };
  const mangrove = (x, z, s) => {
    const g = terrainH(x, z), j = Math.max(g, 0.1) + 1.5 * s;      // las raíces nacen por encima del agua
    const nR = 7;
    for (let i = 0; i < nR; i++) {
      const a = (i / nR) * Math.PI * 2 + rr(-0.3, 0.3), r1 = rr(0.9, 1.3) * s, r2 = rr(2.0, 2.8) * s;
      const mx = x + Math.cos(a) * r1, mz = z + Math.sin(a) * r1, my = j + 0.35 * s;
      const gx = x + Math.cos(a) * r2, gz = z + Math.sin(a) * r2;
      seg(x, j, z, mx, my, mz, 0.11 * s, 0x5a4636);
      seg(mx, my, mz, gx, terrainH(gx, gz) - 0.4, gz, 0.09 * s, 0x5a4636);
    }
    K.batch.add(unitCyl, 'flat', M4(x, j - 0.2, z, 0.26 * s, 2.6 * s, 0.26 * s, 0, rr(-0.08, 0.08), rr(-0.08, 0.08)), 0x4e3c2e);
    for (let k = 0; k < 4; k++) K.batch.add(unitIco, 'flat', M4(x + rr(-1.4, 1.4) * s, j + 2.6 * s + rr(0, 1.0) * s, z + rr(-1.4, 1.4) * s, rr(1.6, 2.3) * s, rr(1.0, 1.4) * s, rr(1.6, 2.3) * s, rr(0, 3)), rng.pick([0x2f5a2c, 0x3a6a32, 0x2a4e2a]));
    blocked.push({ x, z, hw: 2.6 * s, hd: 2.6 * s });
  };
  const nMang = mob ? 18 : 40;
  for (let i = 0, k = 0; i < 400 && k < nMang; i++) {
    let x, z;
    if (i % 3 !== 2) { x = rr(-44, 72); z = creekC(x) + (rng.chance(0.5) ? 1 : -1) * rr(3.8, 6.2); }     // orillas del caño
    else { x = rr(64, 71); z = rr(-100, 100); }                                                          // franja de playa ante el estuario
    if (creekK(x) < 0.5 && i % 3 !== 2) continue;
    if (isBlocked(x, z, 1.5) || nearRoute(x, z, 3) || Math.abs(x) < 4.5) continue;   // el sendero principal (x ≈ 0) queda libre
    mangrove(x, z, rr(0.85, 1.2)); k++;
  }

  // ---- puentes de tablones sobre el caño y el estuario; muelle del puerto ----
  const MP = modelBatch();
  for (const bx of [0, -30, 42]) {
    const zc = creekC(bx), dy = Math.max(terrainH(bx, zc - 7), terrainH(bx, zc + 7), 0.4) + 0.15;
    // PUENTE_MADERA (carpeta MUNDOS) en la pasarela del sendero principal
    if (bx === 0 && modelBridge(K, MP, { file: 'puente_madera', piece: '*@a', x0: bx, z0: zc - 7, x1: bx, z1: zc + 7, extra: 1.08, name: 'pasarelas' })) continue;
    K.bridge({ x0: bx, z0: zc - 7, x1: bx, z1: zc + 7, width: 4.5, deckY: dy, name: 'pasarelas', color: 0x8a6a48, rail: 0x5a4028 });
  }
  MP.flush(scene);
  for (const bz of [-30, 30]) K.bridge({ x0: 66, z0: bz, x1: 94, z1: bz, width: 6, deckY: 0.6, name: 'puentes', color: 0x8a6a48, rail: 0x5a4028 });
  K.box(90.5, 0.1, 0, 4, 0.4, 24, 0x8a6a48, { tag: 'dock' });
  for (let z = -10; z <= 10; z += 5) K.cand('street', 90.5, 0.52, z, { zone: 'muelle', type: 'ground' });
  // cajas de pesca apiladas en el puerto (sustituyen a los contenedores)
  for (const [x, z] of [[97, -2], [98, 4], [99, -40], [96, 40]]) {
    const gy = terrainH(x, z);
    K.box(x, gy, z, 2.2, 1.6, 2.6, 0x8a6a48, { tag: 'crate' });
    if (rng.chance(0.6)) K.box(x + 0.2, gy + 1.6, z, 2.2, 1.4, 2.4, 0x7a5a3a, { tag: 'crate' });
    K.cand('roof', x, gy + 1.62, z, { zone: 'cajas del puerto' });
  }

  // ---- palmeras de la playa y la aldea ----
  for (const p of K.scatter(mob ? 26 : 48, { x0: -100, x1: 108, z0: -104, z1: 104 }, { minDist: 6, accept: (x, z) => !inWater(x, z) && !isBlocked(x, z, 2) && !nearRoute(x, z, 2) && Math.abs(x) > 4 && terrainH(x, z) < 6 })) K.tree('palm', p.x, p.z, rr(0.9, 1.35));

  // ---- PALMERAS_FANTASIA (carpeta MUNDOS): palmeras altas y matas bajas por la playa y la aldea, fuera de los senderos
  if (pieceInfo('palmeras_fantasia', 'palma_a')) {
    const R = makeRng(2727), r2 = (a, b) => a + R.next() * (b - a), M = modelBatch();
    const plant = (piece, n, h0, h1, rad, solid) => {
      for (let i = 0, k = 0; i < 900 && k < n; i++) {
        const x = r2(-96, 102), z = r2(-98, 98), h = r2(h0, h1);
        if (inWater(x, z) || onRunway(x, z, rad + 1) || isBlocked(x, z, rad) || nearRoute(x, z, rad + 1.5) || Math.abs(x) < 7 || terrainH(x, z) > 6 || terrainH(x, z) < 0.7 || portalFront(x, z) || !clearSpot(K, x, z, rad)) continue;
        if (Math.hypot(x - CFG.START.x, z - CFG.START.z) < 14) continue;
        placeModel(K, M, 'palmeras_fantasia', piece, { x, z, h, ry: r2(0, Math.PI * 2), sink: 0.15, solid: false });
        const g = terrainH(x, z);
        if (solid) K.solid(x - 0.45, x + 0.45, g - 1, g + h * 0.6, z - 0.45, z + 0.45, 'tree');
        blocked.push({ x, z, hw: rad, hd: rad });
        k++;
      }
    };
    plant('palma_a', mob ? 12 : 20, 6, 8.5, 2.6, true);
    plant('palma_b', mob ? 10 : 18, 2.2, 3.2, 1.6, false);
    M.flush(scene);
  }

  // ---- senderos: candidatos y sitios de obstáculos; puntos para los objetos que arrastra el agua ----
  const pathPts = [];
  for (let z = -92; z <= 92; z += 7) for (let x = -92; x <= 100; x += 7) {
    const jx = x + rr(-2, 2), jz = z + rr(-2, 2);
    if (inWater(jx, jz) || isBlocked(jx, jz, 1.5) || nearRoute(jx, jz, 0) || terrainH(jx, jz) > 6.5) continue;
    pathPts.push([jx, jz]);
    if (rng.chance(0.13)) K.cand('street', jx, terrainH(jx, jz), jz, { zone: 'senderos de la aldea', type: 'ground' });
    if (rng.chance(0.09)) K.site('road', jx, jz, rng.chance(0.5) ? 0 : Math.PI / 2);
  }
  for (let z = 50; z >= -84; z -= 9) if (!inWater(2, z) && !nearRoute(2, z, -6)) K.site('road', 2 + rr(-1.5, 1.5), z, Math.PI / 2);   // sendero principal
  placeSigns(K, [[5, 50], [6, 30], [6, 8], [7, -24], [6, -66], [5, -82]]);

  // la tormenta: rocas batidas, árboles caídos, casa del pantano, restos, pared de nubes y escombros en el horizonte
  const deco = decorTormenta(K, scene, { swamp, creekC, creekK, riverX: RIVER_X, cape: CAPE, isBlocked, nearRoute, inWater });

  const paint = () => K.paintGround({
    colorAt: (x, z, h, sl) => {
      const v = n2(x, z, 0.07);
      if (Math.hypot(x - CAPE.x, z - CAPE.z) < 13 && h > 3) return [112 + 12 * v, 110 + 10 * v, 104 + 8 * v];     // roca del cabo
      if (h < -0.4) return [92 + 10 * v, 84 + 8 * v, 64];                                                         // fondo fangoso
      if (h < 0.6) return [150 + 10 * v, 132 + 8 * v, 96 + 6 * v];                                                // arena mojada y barro del manglar
      if (h < 1.6 || x > 50) return [222 + 10 * v, 204 + 8 * v, 152 + 6 * v];                                     // playa
      if (sl > 1.1) return [104 + 10 * v, 100 + 8 * v, 80];
      const zone = n2(x, z, 0.03);
      return [lerp(92, 120, zone) + 10 * v, lerp(142, 150, zone) + 10 * v, lerp(66, 80, zone) + 6 * v];           // hierba tropical
    },
    draw: (g, px, sz) => {
      // sendero de arena hacia el refugio y huellas de la marea
      g.strokeStyle = 'rgba(214,192,140,.85)'; g.lineWidth = sz(3.2);
      g.beginPath(); g.moveTo(px(0), px(70)); for (let z = 70; z >= -96; z -= 8) g.lineTo(px(2 + 2.5 * Math.sin(z * 0.06)), px(z)); g.stroke();
      g.strokeStyle = 'rgba(120,104,74,.25)'; g.lineWidth = sz(0.3);
      for (let i = 0; i < 70; i++) { const z = rr(-104, 104), x = rr(52, 70); g.beginPath(); g.moveTo(px(x), px(z)); g.quadraticCurveTo(px(x + 3), px(z + 4), px(x), px(z + 8)); g.stroke(); }
      paintRefugeAndStart(g, px, sz, '#e0d0a0');
    },
  });

  const desc = makeDescriptor(K, scene, {
    id: 'hurricane', look, paint, refugeStyle: 'lodge', mapView: { cx: 5, cz: -10, half: 108 }, windAmp: 3,
    // marejada del huracán (la de Huravela): sube despacio, con olas más altas, y da un golpe de mar a los 210 s
    water: { mode: 'rise', base: 0.05, max: 3.6, pow: 1.5, amp: 2.4, surgeAt: 210, surge: 1.4, colors: { shallow: 0x3a8a9a, deep: 0x123a4a, mud: 0x6a6a58 } },
    extra: {
      noDecor: (x, z) => onRunway(x, z), noSpawn: (x, z) => onRunway(x, z, 1),
      seed, windCover: false, bossArena: { x: ARENA.x, z: ARENA.z, r: ARENA.r },
      // la avioneta (AVIONETA.glb), aparcada en la explanada de la entrada con el morro hacia el interior (vehicles.js)
      vehicles: [{ type: 'plane', x: -20, z: 44, ry: Math.PI }],
      tick(dt, t, cam, pl, W) { rotor.rotation.y = t * 0.9; if (deco.tick) deco.tick(dt, t, cam, pl, W); },
      ensureDecor() { placeCabins(); deco.ensure && deco.ensure(); },
      flowAt(x, z, W, out) {
        // el mar entra por la playa hacia el interior y corre por el caño y el estuario
        let fx = -0.8 * smoothstep(-70, 60, x), fz = 0;
        const cd = Math.abs(z - creekC(x));
        fx -= 1.3 * smoothstep(6, 2, cd) * creekK(x);
        fz += 2.4 * smoothstep(11, 5, Math.abs(x - RIVER_X));
        const gain = 0.5 + 0.5 * clamp(W.waterY / 3, 0, 1) + 0.4 * smoothstep(210, 217, W.missionT);
        out.x = fx * gain; out.z = fz * gain;
        return out;
      },
      populate(W, H) {
        const { addBody, mats, rng: r2 } = H;
        const raftMesh = new THREE.Mesh(raftGeometry(), mats.flat);
        raftMesh.castShadow = true;
        addBody({ kind: 'raft', mesh: raftMesh, x: 12, z: creekC(12), hx: 1.6, hz: 1.5, h: 0.3, draft: 0.05, drift: 0.55, wobble: 0.05, rescue: 0.28 });
        const bg = boatGeometry(0xf0f0e8);
        for (const [x, z] of [[80, -12], [79, 16], [81, 46], [80, -46]]) {
          const m = new THREE.Mesh(bg, mats.flat);
          m.rotation.y = Math.PI / 2; m.castShadow = true;
          addBody({ kind: 'boat', mesh: m, x, z, restY: -2.4, hx: 1.1, hz: 2.8, h: 2.2, draft: 0.5, drift: 0.8, wobble: 0.04, rescue: 2.2 });
        }
        const pick = () => r2.pick(pathPts);
        const n = H.mobile ? 0.5 : 1;
        const barrelCols = [0x8a5a3a, 0x2e86c1, 0x6a7a3a, 0xd4a017];
        for (let i = 0; i < 18 * n; i++) { const [x, z] = pick(); const m = new THREE.Mesh(barrelGeometry(r2.pick(barrelCols)), mats.flat); m.castShadow = true; addBody({ kind: 'barrel', mesh: m, x, z, draft: 0.3, pushR: 0.5, drift: 0.9, wobble: 0.12 }); }
        for (let i = 0; i < 12 * n; i++) { const [x, z] = pick(); const m = new THREE.Mesh(logGeometry(), mats.flat); m.castShadow = true; m.rotation.y = r2.range(0, 6.28); addBody({ kind: 'log', mesh: m, x, z, draft: 0.22, pushR: 1.2, drift: 1.0, wobble: 0.06 }); }
        const cg = crateGeometry();
        for (let i = 0; i < 10 * n; i++) { const [x, z] = pick(); const m = new THREE.Mesh(cg, mats.flat); m.castShadow = true; addBody({ kind: 'crate', mesh: m, x, z, hx: 0.58, hz: 0.58, h: 1.1, draft: 0.5, drift: 0.8, wobble: 0.05 }); }
      },
    },
  });
  desc.city = { buildings: desc.buildings };   // minimapa
  return desc;
}
