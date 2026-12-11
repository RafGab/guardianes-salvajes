import { withFantasyHouses, FANTASY_WATER } from './casas_fantasia.js';
import * as THREE from 'three';
import { CFG, terrainH, setTerrain, smoothstep, lerp, n2, refugeHeight, startFlat, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';
import { M4, unitBox, unitCyl, unitCone, unitIco } from '../kit.js';
import { modelBatch, modelHouse, pieceInfo, centerOf, footprint, groundSpan } from './modelos3d.js';
import { piece, selfGlow, alignLong, makeWave } from './mundos_decor.js';
import { clamp } from '../utils.js';
import { boatGeometry, raftGeometry, crateGeometry, barrelGeometry, logGeometry } from '../bodies.js';

export const seed = 555;

const look = {
  horizon: 0x6f8a98, zenith: 0x1f3442, cloudLo: [0.07, 0.09, 0.11], cloudHi: [0.46, 0.52, 0.58], cover: 0.32, fog: 0x6a8492, fogD: 0.0058,
  hemi: [0xa8c4cc, 0x3c4a3a, 1.3], sun: [0xf2ead8, 2.3], exposure: 0.97, lightning: true,
  precip: { color: [0.72, 0.8, 0.9], alpha: 0.3, speed: 30, len: 0.9, wind: [3.5, 0, 1.2] },
};

/* ======================================================================
   TSUNAMI STRIKE · NÁUFORA, LA ISLA DE LAS CÚPULAS (referencia: MUNDO AGUA)
   · Una isla tropical rodeada de mar abierto. El terreno sube por niveles: playa, terrazas de la aldea y la meseta
     central, donde se alza la ciudadela de cúpulas (pieza «ciudad» de MUNDO AGUA). La laguna turquesa del este se abre
     al mar por un canal: la lancha (LANCHA_ACUATICA) sale del muelle del sur y puede rodear toda la isla, entrar en
     la laguna y llegar al islote del faro.
   · FARO.glb en su islote rocoso del noreste, con el haz girando sobre el mar.
   · TIKIE_STATUE: el santuario tiki (un círculo de estatuas con su hoguera), el mirador de la laguna, la entrada del
     muelle, el camino desde el inicio y los bancos de arena: puntos de interés.
   · CORAL_AGUA y CORAL_BLUE: arrecifes bajo el agua en los bajíos que rodean la isla y en el fondo de la laguna
     (siempre por debajo del casco de la lancha), y corales azules que asoman en la orilla de la laguna (sólidos).
   · ROCAS_AGUA: farallones en el mar, en la boca del canal y alrededor del islote del faro (sólidos: la lancha choca).
   · Casas de muros blancos y cúpulas azules (los colores de la ciudad de MUNDO AGUA) en tres barrios; medusas que laten
     en la laguna, una ballena saltando mar adentro, el castillo de las islas (CASTILLO_FANTASIA_2) flotando en el
     cielo del horizonte y la gran ola del tsunami al llegar la crecida.
   · La crecida sube de forma gradual (no cambia el sistema de agua) y la corriente rodea la isla y entra por el canal.
   Tsunami es también el mundo del menú: se construye antes de descargar sus modelos. Las cajas de colisión se calculan
   al construir con las medidas de cada pieza (FB) y las piezas se colocan en cuanto están cargadas (ensureDecor).
   ====================================================================== */
const TAU = Math.PI * 2;
const LAG = { x: 40, z: 6, r: 15 };                         // laguna
const chanZ = (x) => LAG.z + 3 * Math.sin(x * 0.08);        // canal de la laguna al mar (eje z según x)
const FARO = { x: 100, z: -60, r: 10 };                     // islote del faro
const BARS = [{ x: -100, z: 64, r: 8 }, { x: 62, z: 103, r: 7 }];   // bancos de arena con palmeras y tikis
const ARENA = { x: -44, z: 24, r: 14 };
const CIT = { x: 14, z: -26 };                              // ciudadela de cúpulas
const TIKI = { x: -40, z: -24 };                            // santuario tiki
const DOCK = { x: 12, z0: -78, z1: -100 };                  // muelle del sur (la lancha espera al final)
// costa de la isla: radio según el ángulo
const islandR = (a) => 84 + 8 * Math.sin(3 * a + 1) + 5 * Math.sin(5 * a - 0.4);
// medidas de las piezas a altura 1 (para colocar las colisiones antes de que lleguen los modelos)
const FB = { faro: [0.563, 0.57], tiki: [1.172, 0.325], rocas: [1.195, 1.182], coral: [1.279, 1.093], arrecife_lo: [0.923, 0.614], ciudad: [1.4, 1.394], castillo: [0.922, 0.831], '*': [0.92, 1.21] };

function tsunamiTerrain(x, z) {
  const d = Math.hypot(x, z), R = islandR(Math.atan2(z, x));
  // tierra: playa (≈1 m), terrazas de la aldea y meseta central (≈8 m)
  let h = 1.0 + 7.2 * smoothstep(R - 6, R * 0.32, d) * (0.8 + 0.2 * n2(x, z, 0.02)) + 0.7 * n2(x, z, 0.05) + 0.25 * n2(x, z, 0.13);
  // mar: el fondo baja de la orilla a −5,5 m
  h = lerp(h, -5.5 + 0.6 * n2(x, z, 0.04), smoothstep(R - 2, R + 13, d));
  h = lerp(h, -9, smoothstep(R + 24, R + 46, d));                                        // mar abierto: más hondo hacia el borde
  // laguna (−3 m) y canal hasta el mar (−2,8 m)
  const dl = Math.hypot(x - LAG.x, z - LAG.z);
  h = lerp(h, Math.min(h, 1.3 + 0.2 * n2(x, z, 0.1)), smoothstep(LAG.r + 16, LAG.r + 3, dl));   // playa de arena alrededor de la laguna
  h = lerp(h, -7.2 + 0.4 * n2(x, z, 0.1), smoothstep(LAG.r + 2, LAG.r - 7, dl));   // laguna honda (antes −3 m): se puede bucear hasta el huevo del fondo
  if (x > LAG.x) h = lerp(h, Math.min(h, -2.8), smoothstep(6, 3.2, Math.abs(z - chanZ(x))) * smoothstep(LAG.x, LAG.x + 8, x));
  // islote del faro (roca) y bancos de arena
  h = lerp(h, 2.2 + 0.4 * n2(x, z, 0.2), smoothstep(FARO.r + 5, FARO.r - 5, Math.hypot(x - FARO.x, z - FARO.z)));
  for (const b of BARS) h = lerp(h, 1.6 + 0.2 * n2(x, z, 0.2), smoothstep(b.r, b.r - 4, Math.hypot(x - b.x, z - b.z)));
  // explanada de la arena del jefe
  h = lerp(h, 6.2, smoothstep(ARENA.r + 6, ARENA.r - 1, Math.hypot(x - ARENA.x, z - ARENA.z)));
  // el refugio solo levanta su colina: lejos de él (mar) la campana no debe subir el fondo marino a 0
  h = lerp(refugeHeight(h, x, z), h, smoothstep(30, 44, Math.hypot(x - CFG.SAFE.x, z - CFG.SAFE.z)));
  h = startFlat(h, x, z, 2.8);
  return h;
}

export function build(K, { scene }) {
  setStartSafe({ x: 0, z: 62 }, { x: -8, z: -52, y: 10.4, r: 8 });
  setTerrain(tsunamiTerrain);
  const rng = K.rng;
  const rr = (a, b) => a + rng.next() * (b - a);
  const T = CFG.START, S = CFG.SAFE;
  const mob = K.mobile;
  const blocked = [];
  const isBlocked = (x, z, m = 0) => blocked.some((b) => Math.abs(b.x - x) < b.hw + m && Math.abs(b.z - z) < b.hd + m);
  const block = (x, z, hw, hd = hw) => blocked.push({ x, z, hw, hd });
  const nearRoute = (x, z, m) => Math.hypot(x - T.x, z - T.z) < 14 + m || Math.hypot(x - S.x, z - S.z) < 16 + m || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + m;
  const inWater = (x, z) => terrainH(x, z) < 1.0;
  const slopeAt = (x, z, r) => { let lo = 1e9, hi = -1e9; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const y = terrainH(x + a * r, z + b * r); lo = Math.min(lo, y); hi = Math.max(hi, y); } return hi - lo; };
  // sendero principal: del inicio (norte) al refugio (sur), por el oeste de la ciudadela
  const pathX = (z) => -12 + 9 * Math.sin(z * 0.035 + 0.4);
  const onPath = (x, z, m = 0) => z < 66 && z > -60 && Math.abs(x - pathX(z)) < 3.5 + m;
  block(ARENA.x, ARENA.z, ARENA.r + 2);
  block(LAG.x, LAG.z, LAG.r + 2);
  block(DOCK.x, (DOCK.z0 + DOCK.z1) / 2, 4, 14);

  /* ---- piezas de modelo: colisión ahora, imagen en cuanto esté el modelo ---- */
  const plan = [];
  const dims = (pc, h, ry) => { const i = pieceInfo(...pc.split('|')); const [w, d] = i ? [i.w, i.d] : FB[pc.split('|')[1]]; return footprint({ w, d }, h, ry); };
  const put = (file, pc, { x, z, h, ry = 0, rx = 0, rz = 0, sink = 0.15, y = null, solid = true, solidK = 0.75, topK = 0.92, tag = 'mundo' }) => {
    const f = dims(file + '|' + pc, h, ry);
    const gy = y ?? (groundSpan(x, z, f.hx * 0.8, f.hz * 0.8).lo - sink);
    plan.push({ file, pc, x, y: gy, z, h, ry, rx, rz });
    if (solid) K.solid(x - f.hx * solidK, x + f.hx * solidK, gy - 1, gy + h * topK, z - f.hz * solidK, z + f.hz * solidK, tag);
    return { hx: f.hx, hz: f.hz, y: gy };
  };

  /* ---- CIUDADELA DE CÚPULAS (MUNDO AGUA «ciudad») en la meseta ---- */
  const CH = 15;
  const cit = put('mundo_agua', 'ciudad', { x: CIT.x, z: CIT.z, h: CH, ry: 0.4, sink: 0.6, solidK: 0.6, topK: 0.8, tag: 'building' });
  block(CIT.x, CIT.z, cit.hx + 2, cit.hz + 2);
  K.buildings.push({ x: CIT.x, z: CIT.z, w: cit.hx * 1.2, d: cit.hz * 1.2, h: CH * 0.8, roofY: cit.y + CH * 0.8, kind: 'ciudadela de las cúpulas', solid: null, model: 'mundo_agua' });
  for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + 0.5, x = CIT.x + Math.cos(a) * (cit.hx + 3.5), z = CIT.z + Math.sin(a) * (cit.hz + 3.5); K.cand('street', x, terrainH(x, z), z, { zone: 'ciudadela de las cúpulas', type: 'ground' }); }

  /* ---- PORTALES MONUMENTALES (PORTAL_MUNDO_AGUA.glb): los grandes castillos de la civilización acuática ----
     Son ~1 de cada 5 construcciones (las casas siguen siendo las viviendas de la población). Se colocan en puntos altos y
     bien repartidos (separados 27 m como mínimo), fuera de caminos, laguna y arena del jefe; las casas se reparten
     alrededor (bloquean su huella). Usan un generador propio: el resto del mundo no cambia de sitio. */
  const PORTALS = [];
  if (pieceInfo('portal_agua', '*') || !K.noPortal) {
    let seed = 90211;
    const prr = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (seed / 4294967296) * (b - a); };
    const nP = mob ? 4 : 8, PH = 13;
    for (let k = 0; k < nP; k++) {
      let best = null;
      for (let i = 0; i < 700; i++) {
        const x = prr(-92, 92), z = prr(-84, 78), r = 8.5, hy = terrainH(x, z);
        if (hy < 2.0 || inWater(x, z) || isBlocked(x, z, r) || nearRoute(x, z, r) || onPath(x, z, r + 2) || slopeAt(x, z, r * 0.7) > 2.4) continue;
        if (PORTALS.some((q) => Math.hypot(q.x - x, q.z - z) < 27) || Math.hypot(x - CIT.x, z - CIT.z) < 26) continue;
        const sc = hy + prr(0, 2.5);                       // mejor cuanto más alto (puntos elevados)
        if (!best || sc > best.sc) best = { x, z, sc };
      }
      if (!best) continue;
      // la fachada mira hacia el centro de la isla (el sendero y la ciudad), girada a múltiplos de 90°
      const ry = Math.round(Math.atan2(-best.x, -best.z) / (Math.PI / 2)) * (Math.PI / 2);
      put('portal_agua', '*', { x: best.x, z: best.z, h: PH, ry, sink: 0.35, solidK: 0.5, topK: 0.9, tag: 'building' });
      block(best.x, best.z, 8, 8);
      K.buildings.push({ x: best.x, z: best.z, w: 8, d: 8, h: PH * 0.8, roofY: terrainH(best.x, best.z) + PH * 0.8, kind: 'portal monumental', solid: null, model: 'portal_agua' });
      PORTALS.push({ x: best.x, z: best.z });
    }
  }
  K.extra && (K.extra.portales = PORTALS);

  /* ---- CASAS DE CÚPULAS: muros blancos, cúpulas y azoteas azules (colores de la ciudad de MUNDO AGUA) ---- */
  const wall = [0xeef2f4, 0xe4ecef, 0xf2efe8];
  const dome = [0x2f7fc0, 0x3a9ab8, 0x2a6aa8];
  const houses = [];
  const house = (x, z, zone) => {
    const w = rr(6.5, 8.5), d = rr(6, 7.5), r = Math.max(w, d) / 2 + 1.8;
    if (inWater(x, z) || terrainH(x, z) < 1.6 || isBlocked(x, z, r) || nearRoute(x, z, r) || onPath(x, z, r) || slopeAt(x, z, r) > 2.2) return false;
    if (houses.some((q) => Math.hypot(q.x - x, q.z - z) < r + q.r + 2)) return false;
    const facing = rng.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]);
    const flat = rng.chance(0.55);                      // azotea transitable (persona esperando en lo alto) o cúpula
    const b = K.house({ x, z, w, d, h: rr(3.6, 5.2), color: rng.pick(wall), roofColor: rng.pick(dome), roof: flat ? 'flat' : 'dome', facing, cand: zone });
    if (flat && !b.model && rng.chance(0.5)) K.ico(x + w * 0.22, b.roofY + 0.3, z - d * 0.2, 1.3, 1.1, 1.3, rng.pick(dome));   // cupulín
    const ex = Math.sin(facing), ez = Math.cos(facing), dd = (Math.abs(ex) * w + Math.abs(ez) * d) / 2 + 2.2;
    const px = x + ex * dd, pz = z + ez * dd;
    if (!flat && !inWater(px, pz)) K.cand('street', px, terrainH(px, pz), pz, { zone, type: 'ground' });
    houses.push({ x, z, r }); block(x, z, w / 2 + 0.5, d / 2 + 0.5);
    return true;
  };
  const village = (n, x0, x1, z0, z1, zone) => { for (let i = 0, k = 0; i < n * 30 && k < n; i++) if (house(rr(x0, x1), rr(z0, z1), zone)) k++; };
  // las casas son los 4 diseños acuáticos de la referencia (cabaña de escamas, casa-concha, barco-casa y faro), repartidos en rotación
  const MA = modelBatch();
  withFantasyHouses(K, scene, FANTASY_WATER, () => {
  // las casas de menos detalle son ahora «CASA_AGUA.glb» (si no está cargada, quedan las de fantasía)
  const fantasy = K.house;
  if (pieceInfo('casa_agua', '*')) K.house = (slot) => modelHouse(K, MA, { file: 'casa_agua', piece: '*', H: 7, doorYaw: 0, solidK: 0.8, solidTop: 0.9, sink: 0.15, fit: 0.75 }, slot) || fantasy(slot);
  village(mob ? 6 : 11, -50, 44, 22, 62, 'barrio del norte');
  village(mob ? 5 : 9, 34, 78, -62, -18, 'barrio de la laguna');
  village(mob ? 4 : 7, -78, -44, -48, 6, 'barrio del oeste');
  village(mob ? 2 : 4, -30, 10, -76, -62, 'casas del muelle');
  K.house = fantasy;
  });
  MA.flush(scene);

  /* ---- SANTUARIO TIKI: círculo de estatuas mirando a la hoguera ---- */
  const TH = 3.4;
  const tikiAt = (x, z, ry, h = TH) => { put('tiki', 'tiki', { x, z, h, ry, sink: 0.2, solidK: 0.8, topK: 0.95 }); block(x, z, 1.6); };
  const nT = 5;
  for (let k = 0; k < nT; k++) {
    const a = k * TAU / nT + 0.3, x = TIKI.x + Math.cos(a) * 9, z = TIKI.z + Math.sin(a) * 9;
    tikiAt(x, z, Math.atan2(-Math.cos(a), -Math.sin(a)));     // la cara (+z del modelo) hacia el centro
  }
  const tg = terrainH(TIKI.x, TIKI.z);
  K.batch.add(unitCyl, 'flat', M4(TIKI.x, tg - 0.2, TIKI.z, 1.6, 0.55, 1.6), 0x6a6258);       // hoguera de piedra
  for (let k = 0; k < 5; k++) K.batch.add(unitCyl, 'flat', M4(TIKI.x + Math.cos(k) * 0.4, tg + 0.3, TIKI.z + Math.sin(k) * 0.4, 0.12, 1.2, 0.12, 0, Math.cos(k * 2) * 0.6, Math.sin(k * 2) * 0.6), 0x5a3a22);
  K.solid(TIKI.x - 1.6, TIKI.x + 1.6, tg - 1, tg + 0.5, TIKI.z - 1.6, TIKI.z + 1.6, 'rock');
  block(TIKI.x, TIKI.z, 10);
  K.cand('street', TIKI.x + 4.5, terrainH(TIKI.x + 4.5, TIKI.z + 1), TIKI.z + 1, { zone: 'santuario tiki', type: 'ground' });
  K.cand('street', TIKI.x - 3, terrainH(TIKI.x - 3, TIKI.z - 4), TIKI.z - 4, { zone: 'santuario tiki', type: 'ground' });
  const fire = new THREE.PointLight(0xff9a40, 0, 22, 1.6); fire.position.set(TIKI.x, tg + 1.6, TIKI.z); scene.add(fire);
  // tikis guardianes: mirador de la laguna, entrada del muelle, camino del inicio y bancos de arena
  const lookA = Math.PI * 0.85;
  for (const da of [-0.22, 0.22]) { const a = lookA + da, x = LAG.x + Math.cos(a) * (LAG.r + 5), z = LAG.z + Math.sin(a) * (LAG.r + 5); tikiAt(x, z, Math.atan2(LAG.x - x, LAG.z - z)); }
  K.cand('street', LAG.x + Math.cos(lookA) * (LAG.r + 4), terrainH(LAG.x + Math.cos(lookA) * (LAG.r + 4), LAG.z + Math.sin(lookA) * (LAG.r + 4)), LAG.z + Math.sin(lookA) * (LAG.r + 4), { zone: 'mirador de la laguna', type: 'ground' });
  for (const sx of [-3.6, 3.6]) tikiAt(DOCK.x + sx, DOCK.z0 + 4, Math.PI, 2.8);
  for (const sx of [-6, 6]) { const x = pathX(46) + sx; tikiAt(x, 46, 0, 3); }
  for (const b of BARS) tikiAt(b.x + 1.5, b.z, rr(0, TAU), 2.6);

  /* ---- MUELLE DEL SUR: pasarela hasta el agua profunda, donde espera la lancha ---- */
  const deckY = 1.15;
  {
    const len = DOCK.z0 - DOCK.z1, cz = (DOCK.z0 + DOCK.z1) / 2;
    K.box(DOCK.x, deckY - 0.3, cz, 3.6, 0.3, len, 0x8a6a48, { tag: 'dock' });
    for (let z = DOCK.z1 + 1; z <= DOCK.z0; z += 4) for (const sx of [-1.6, 1.6]) { const g = terrainH(DOCK.x + sx, z); K.batch.add(unitCyl, 'flat', M4(DOCK.x + sx, g - 0.5, z, 0.2, deckY - g + 0.9, 0.2), 0x4a3422); }
    // rampa desde la playa
    const g0 = terrainH(DOCK.x, DOCK.z0 + 2);
    if (g0 < deckY) K.box(DOCK.x, g0 - 0.2, DOCK.z0 + 2, 3.6, deckY - g0 + 0.2, 4, 0x8a6a48, { tag: 'stairs' });
    K.cand('street', DOCK.x, deckY + 0.02, DOCK.z0 - 6, { zone: 'muelle', type: 'ground' });
  }

  /* ---- ISLOTE DEL FARO (FARO.glb) con el haz girando ---- */
  const FH = 20;
  const faro = put('faro', 'faro', { x: FARO.x, z: FARO.z, h: FH, sink: 0.4, solidK: 0.7, topK: 0.98, tag: 'building' });
  block(FARO.x, FARO.z, FARO.r);
  const beacon = new THREE.Group(); beacon.name = 'faro';
  beacon.position.set(FARO.x, faro.y + FH * 0.86, FARO.z);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const beamGeo = new THREE.ConeGeometry(4.5, 70, 16, 1, true); beamGeo.translate(0, -35, 0); beamGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Group();
  for (const s of [0, Math.PI]) { const b = new THREE.Mesh(beamGeo, beamMat); b.rotation.y = s; rotor.add(b); }
  beacon.add(rotor);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff2c0, fog: false }));
  beacon.add(glow);
  scene.add(beacon);

  /* ---- ROCAS_AGUA: farallones en el mar, en la boca del canal y alrededor del faro (sólidos) ---- */
  const stacks = [];
  const stackOk = (x, z, r) => Math.abs(x) < 116 && Math.abs(z) < 116 && terrainH(x, z) < -1.5 && !stacks.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r + 7) && !isBlocked(x, z, r + 2) && Math.hypot(x - DOCK.x, z - DOCK.z1) > 16;
  const stack = (x, z, h) => { const f = dims('rocas_agua|rocas', h, 0), r = Math.max(f.hx, f.hz); if (!stackOk(x, z, r)) return false; put('rocas_agua', 'rocas', { x, z, h, ry: rr(0, TAU), sink: h * 0.1, solidK: 0.7, topK: 0.9, tag: 'rock' }); stacks.push({ x, z, r }); return true; };
  for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + 0.3, x = FARO.x + Math.cos(a) * (FARO.r + 5), z = FARO.z + Math.sin(a) * (FARO.r + 5); stack(x, z, rr(5, 7.5)); }
  for (const sz of [-1, 1]) stack(98, chanZ(98) + sz * 13, rr(6, 8));           // a los lados de la boca del canal
  for (let i = 0, k = 0; i < 300 && k < (mob ? 8 : 15); i++) {
    const a = rr(0, TAU), d = islandR(a) + rr(15, 30), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (stack(x, z, rr(5.5, 10))) k++;
  }

  /* ---- ARRECIFES DE CORAL bajo el agua: bajíos alrededor de la isla y fondo de la laguna (nunca asoman) ---- */
  const reefs = [];
  const reef = (x, z, hMax) => {
    const g = groundSpan(x, z, 1.2, 1.2).lo;
    const h = Math.min(hMax, (-0.7 - g) / 0.9);          // la cima queda al menos 0,7 m bajo el agua inicial
    if (h < 1.1 || isBlocked(x, z, 1) || reefs.some((r) => Math.hypot(r.x - x, r.z - z) < 3)) return false;
    put('coral_agua', 'arrecife_lo', { x, z, h, ry: rr(0, TAU), rx: rr(-0.08, 0.08), rz: rr(-0.08, 0.08), sink: h * 0.2, solid: false });
    reefs.push({ x, z }); return true;
  };
  for (let i = 0, k = 0; i < 900 && k < (mob ? 22 : 46); i++) { const a = rr(0, TAU), d = islandR(a) + rr(3, 14), x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.abs(x) < 118 && Math.abs(z) < 118 && reef(x, z, rr(2.2, 3.6))) k++; }
  for (let i = 0, k = 0; i < 200 && k < (mob ? 6 : 12); i++) { const a = rr(0, TAU), d = rr(2, LAG.r - 5); if (reef(LAG.x + Math.cos(a) * d, LAG.z + Math.sin(a) * d, rr(1.4, 2.2))) k++; }
  // CORAL_BLUE: corales azules que asoman en la orilla de la laguna y en los bancos de arena (sólidos)
  const blues = [];
  for (let i = 0, k = 0; i < 200 && k < (mob ? 4 : 7); i++) {
    const a = rr(0, TAU), x = LAG.x + Math.cos(a) * (LAG.r - 2.5), z = LAG.z + Math.sin(a) * (LAG.r - 2.5);
    if (x > LAG.x + 8 && Math.abs(z - chanZ(x)) < 9) continue;                   // la boca del canal queda libre
    if (blues.some((b) => Math.hypot(b.x - x, b.z - z) < 7)) continue;
    const h = rr(2.2, 3.2); put('coral_blue', 'coral', { x, z, h, ry: rr(0, TAU), sink: 0.5, solidK: 0.6, topK: 0.85, tag: 'rock' }); blues.push({ x, z }); k++;
  }
  for (const b of BARS) put('coral_blue', 'coral', { x: b.x - 3, z: b.z + 2.5, h: 2.4, ry: rr(0, TAU), sink: 0.4, solidK: 0.6, topK: 0.85, tag: 'rock' });

  /* ---- palmeras de la playa, de los bancos de arena y de la aldea ---- */
  for (const p of K.scatter(mob ? 30 : 56, { x0: -100, x1: 100, z0: -100, z1: 100 }, { minDist: 6, accept: (x, z, h) => h > 1.1 && h < 7 && !isBlocked(x, z, 2) && !nearRoute(x, z, 2) && !onPath(x, z, 1.5) && Math.hypot(x - DOCK.x, z - DOCK.z0) > 7 })) K.tree('palm', p.x, p.z, rr(0.9, 1.35));
  for (const b of BARS) for (let k = 0; k < 3; k++) K.tree('palm', b.x + rr(-3, 3), b.z + rr(-3, 3), rr(0.9, 1.2));
  for (const p of K.scatter(mob ? 10 : 20, { x0: -60, x1: 60, z0: -60, z1: 50 }, { minDist: 9, accept: (x, z, h) => h > 5 && !isBlocked(x, z, 2) && !nearRoute(x, z, 2) && !onPath(x, z, 1.5) })) K.tree('broad', p.x, p.z, rr(0.9, 1.2));

  /* ---- senderos: candidatos y sitios de obstáculos; puntos para los objetos que arrastra el agua ---- */
  const pathPts = [];
  for (let z = -92; z <= 92; z += 7) for (let x = -92; x <= 92; x += 7) {
    const jx = x + rr(-2, 2), jz = z + rr(-2, 2), h = terrainH(jx, jz);
    if (h < 1.1 || h > 6.5 || isBlocked(jx, jz, 1.5) || nearRoute(jx, jz, 0)) continue;
    pathPts.push([jx, jz]);
    if (rng.chance(0.12)) K.cand('street', jx, h, jz, { zone: 'senderos de la isla', type: 'ground' });
    if (rng.chance(0.08)) K.site('road', jx, jz, rng.chance(0.5) ? 0 : Math.PI / 2);
  }
  for (let z = 52; z >= -42; z -= 9) if (!nearRoute(pathX(z), z, -6)) K.site('road', pathX(z) + rr(-1, 1), z, Math.PI / 2);
  // playa: personas atrapadas por la crecida en la arena (las primeras que hay que salvar)
  for (let i = 0, k = 0; i < 200 && k < (mob ? 4 : 7); i++) { const a = rr(0, TAU), d = islandR(a) - rr(4, 8), x = Math.cos(a) * d, z = Math.sin(a) * d; const h = terrainH(x, z); if (h > 1.1 && h < 2.4 && !isBlocked(x, z, 2) && !nearRoute(x, z, 0)) { K.cand('street', x, h, z, { zone: 'playa', type: 'ground' }); k++; } }
  placeSigns(K, [[pathX(50) + 4, 50], [pathX(30) + 4, 30], [pathX(8) + 4, 8], [pathX(-20) + 4, -20], [pathX(-38) + 4, -38]]);

  /* ---- imagen de las piezas de modelo (en cuanto estén cargadas) ---- */
  const done = new Set();
  const placePieces = () => {
    const M = modelBatch();
    let added = 0;
    for (const p of plan) {
      const key = p.file + '|' + p.pc;
      if (done.has(key)) continue;
      const info = pieceInfo(p.file, p.pc);
      if (!info) continue;
      const co = centerOf(info, p.h, p.ry);
      M.add(p.file, p.pc, { x: p.x - co.ox, y: p.y, z: p.z - co.oz, h: p.h, ry: p.ry, rx: p.rx, rz: p.rz });
      added++;
    }
    for (const p of plan) if (pieceInfo(p.file, p.pc)) done.add(p.file + '|' + p.pc);
    if (added) M.flush(scene);
  };
  placePieces();

  /* ---- vida y horizonte: medusas en la laguna, la ballena, el castillo flotante y la ola del tsunami ---- */
  const deco = new THREE.Group(); deco.name = 'naufora'; scene.add(deco);
  const ticks = [];
  let decoDone = false;
  const placeDeco = () => {
    if (decoDone || !pieceInfo('mundo_agua', 'medusa_a')) return;
    decoDone = true;
    const jellies = [];
    for (let k = 0; k < (mob ? 4 : 8); k++) {
      const a = k * TAU / (mob ? 4 : 8) + rr(-0.3, 0.3), d = rr(3, LAG.r - 6);
      const m = piece(deco, 'mundo_agua', k % 3 === 2 ? 'medusa_b' : 'medusa_a', { x: LAG.x + Math.cos(a) * d, y: 0, z: LAG.z + Math.sin(a) * d, h: rr(1.1, 1.6), ry: rr(0, TAU), shadow: false });
      if (!m) break;
      selfGlow(m, 0x6fe8ff, 0.7);
      jellies.push({ m, ph: rr(0, TAU), sp: rr(0.5, 0.9), y0: rr(-0.55, -0.3), a, d });
    }
    ticks.push((dt, t, W) => {
      const wl = W && Number.isFinite(W.waterY) ? W.waterY : 0;
      for (const j of jellies) {
        const a = j.a + t * 0.02;
        j.m.position.set(LAG.x + Math.cos(a) * j.d, wl + j.y0 + Math.sin(t * j.sp + j.ph) * 0.18, LAG.z + Math.sin(a) * j.d);
        j.m.scale.y = j.m.scale.x * (1 + 0.1 * Math.sin(t * j.sp * 2.4 + j.ph));
        j.m.rotation.y += dt * 0.08;
      }
    });
    // la ballena nada mar adentro, fuera del tablero, y salta de vez en cuando
    const whale = piece(deco, 'mundo_agua', 'ballena', { x: 0, y: -30, z: -170, h: 12, shadow: false });
    if (whale) {
      const body = alignLong(whale);
      let jumpT = 6; const dur = 7, R = 165;
      ticks.push((dt, t, W) => {
        const wl = W && Number.isFinite(W.waterY) ? W.waterY : 0;
        const a = t * 0.03, x = Math.cos(a) * R, z = Math.sin(a) * R;
        jumpT -= dt; if (jumpT < -dur) jumpT = 12 + Math.random() * 8;
        const k = jumpT < 0 ? -jumpT / dur : 0, arc = k > 0 ? Math.sin(k * Math.PI) : 0;
        body.visible = k > 0;
        body.position.set(x, wl - 8 + arc * 26, z);
        body.rotation.set(0, -a + Math.PI, 0); body.rotateX(Math.cos(k * Math.PI) * 0.9); body.rotateZ(arc * 0.35);
      });
    }
  };
  // FAUNA MARINA (PEZ_BAILARINA, PEZ_ANGEL y TORTUGA): nadan bajo la superficie de la laguna y la costa, con ondulación de cola
  // y aleteo; siguen el nivel del agua y nunca atraviesan el fondo
  let faunaDone = false;
  const placeFauna = () => {
    if (faunaDone || !pieceInfo('pez_bailarina', '*') || !pieceInfo('pez_angel', '*') || !pieceInfo('tortuga', '*')) return;
    faunaDone = true;
    const crit = [];
    const spec = [['pez_bailarina', 4, 1.15, -1, 1.1], ['pez_angel', 4, 0.95, -1, 1.4], ['tortuga', 3, 1.5, 1, 0.55]];   // [modelo, n, tamaño, signo de la cabeza en x, velocidad]
    for (const [file, n, h, head, sp] of spec) for (let k = 0; k < (mob ? Math.ceil(n / 2) : n); k++) {
      const m = piece(deco, file, '*', { x: 0, y: 0, z: 0, h: h * rr(0.85, 1.15), shadow: false });
      if (!m) continue;
      const wrap = new THREE.Group(); wrap.add(m); m.rotation.y = head < 0 ? Math.PI / 2 : -Math.PI / 2;   // la cabeza queda hacia +z del grupo
      deco.add(wrap);
      const big = file === 'tortuga';
      crit.push({ wrap, m, file, ph: rr(0, TAU), a: rr(0, TAU), d: rr(4, LAG.r - 4.5), sp: sp * rr(0.8, 1.2) * (rr(0, 1) < 0.5 ? 1 : -1), dy: rr(0.7, big ? 1.5 : 2.2), big, h });
    }
    ticks.push((dt, t, W) => {
      const wl = W && Number.isFinite(W.waterY) ? W.waterY : 0;
      for (const c of crit) {
        const w = c.sp / c.d, a = c.a + t * w, x = LAG.x + Math.cos(a) * c.d, z = LAG.z + Math.sin(a) * c.d;
        const floor = terrainH(x, z) + 0.35 + (c.big ? 0 : 0.5);
        const y = Math.max(floor, wl - c.dy + Math.sin(t * 0.7 + c.ph) * 0.15);
        c.wrap.position.set(x, Math.min(y, wl - 0.35), z);
        // tangente de la trayectoria: la cabeza (+z del grupo) mira hacia donde nada
        c.wrap.rotation.y = Math.atan2(-Math.sin(a) * Math.sign(c.sp), Math.cos(a) * Math.sign(c.sp)) ;
        const wag = Math.sin(t * (c.big ? 2.2 : 7) + c.ph);
        c.m.rotation.z = wag * (c.big ? 0.12 : 0.05); c.m.rotation.x = c.big ? Math.sin(t * 1.1 + c.ph) * 0.06 : 0;
        c.m.scale.z = c.m.scale.x * (1 + wag * (c.big ? 0.0 : 0.06));
        if (!c.big) c.wrap.rotation.y += wag * 0.14;
      }
    });
  };
  placeDeco(); placeFauna();
  const wave = makeWave(); deco.add(wave.mesh);
  ticks.push((dt, t, W) => wave.update(W));
  ticks.push((dt, t) => { rotor.rotation.y = t * 0.9; fire.intensity = 1.6 + 0.5 * Math.sin(t * 9) * Math.sin(t * 5.3); });

  const paint = () => K.paintGround({
    colorAt: (x, z, h, sl) => {
      const v = n2(x, z, 0.07);
      if (Math.hypot(x - FARO.x, z - FARO.z) < FARO.r + 4 && h > -1) return [96 + 12 * v, 92 + 10 * v, 86 + 8 * v];   // roca oscura del islote
      const dl = Math.hypot(x - LAG.x, z - LAG.z);
      if (h < -5.8) { const k = clamp((-h - 5.8) / 3, 0, 1); return [lerp(120, 40, k) + 6 * v, lerp(124, 78, k) + 6 * v, lerp(104, 92, k)]; }  // mar abierto: el fondo se oscurece
      if (dl < LAG.r + 7 && h > -1.2) return [228 + 8 * v, 214 + 8 * v, 168 + 6 * v];                                 // orilla de arena de la laguna
      if (h < -1.2) return dl < LAG.r + 2 ? [196 + 10 * v, 200 + 8 * v, 170] : [lerp(150, 110, clamp((-h - 1.2) / 4.6, 0, 1)) + 8 * v, lerp(150, 130, clamp((-h - 1.2) / 4.6, 0, 1)) + 8 * v, lerp(118, 112, clamp((-h - 1.2) / 4.6, 0, 1))]; // fondo de arena clara
      if (h < 0.9) return [206 + 10 * v, 190 + 8 * v, 140 + 6 * v];                                               // arena mojada
      if (h < 2.0) return [232 + 8 * v, 216 + 8 * v, 168 + 6 * v];                                                // playa
      if (sl > 1.1) return [118 + 10 * v, 112 + 8 * v, 88];
      const zone = n2(x, z, 0.03);
      return [lerp(86, 116, zone) + 10 * v, lerp(146, 156, zone) + 10 * v, lerp(70, 84, zone) + 6 * v];           // hierba tropical
    },
    draw: (g, px, sz) => {
      g.strokeStyle = 'rgba(222,204,156,.9)'; g.lineWidth = sz(3.4);
      g.beginPath(); g.moveTo(px(pathX(66)), px(66)); for (let z = 66; z >= -60; z -= 4) g.lineTo(px(pathX(z)), px(z)); g.stroke();
      // ramales: a la ciudadela, al santuario tiki, al muelle y a los barrios
      g.lineWidth = sz(2.4);
      for (const [x0, z0, x1, z1] of [[pathX(-10), -10, CIT.x - 9, CIT.z + 6], [pathX(-22), -22, TIKI.x + 9, TIKI.z], [pathX(-50), -50, DOCK.x, DOCK.z0], [pathX(20), 20, 30, 36], [pathX(-30), -30, 46, -40], [pathX(0), 0, -60, -16]]) {
        g.beginPath(); g.moveTo(px(x0), px(z0)); g.quadraticCurveTo(px((x0 + x1) / 2 + 6), px((z0 + z1) / 2 - 6), px(x1), px(z1)); g.stroke();
      }
      g.fillStyle = 'rgba(214,196,150,.85)'; g.beginPath(); g.arc(px(TIKI.x), px(TIKI.z), sz(11), 0, TAU); g.fill();
      paintRefugeAndStart(g, px, sz, '#e0d0a0');
    },
  });

  const desc = makeDescriptor(K, scene, {
    id: 'flood', look, paint, refugeStyle: 'camp', mapView: { cx: 0, cz: 0, half: 118 },
    water: { mode: 'rise', base: 0.1, max: 5.0, surgeAt: 120, surge: 1.25, colors: { shallow: 0x3fb0a6, deep: 0x0f3f5e, mud: 0x6f6a4a }, amp: 1 },
    extra: {
      seed, hazard: 'flood', windCover: false, bossArena: { x: ARENA.x, z: ARENA.z, r: ARENA.r },
      // BUCEO: en la laguna, nadando y con ⇧ / V / » pulsado, el héroe se sumerge hasta el fondo (player.js); el huevo
      // secreto del mundo reposa en el fondo, entre los peces y las tortugas
      diveZone: { x: LAG.x, z: LAG.z, r: LAG.r + 1 },
      medals: [{ x: LAG.x + 2.5, y: terrainH(LAG.x + 2.5, LAG.z - 1.5) + 1.5, z: LAG.z - 1.5, kind: 'medal', secret: 'laguna', solid: true }],
      // la lancha amarrada junto al extremo del muelle, mirando al mar abierto
      vehicles: [{ type: 'boat', x: FARO.x - 11.5, z: FARO.z, ry: 0 }],   // amarrada de costado al islote del faro: detrás queda mar abierto para la cámara
      tick(dt, t, cam, pl, W) { for (const f of ticks) f(dt, t, W); },
      ensureDecor() { placePieces(); placeDeco(); placeFauna(); },
      flowAt(x, z, W, out) {
        // el mar gira alrededor de la isla; con la crecida empuja hacia tierra y entra por el canal en la laguna
        const d = Math.hypot(x, z) || 1, R = islandR(Math.atan2(z, x));
        const sea = smoothstep(R - 6, R + 8, d);
        let fx = (-z / d) * 0.9 * sea, fz = (x / d) * 0.9 * sea;
        const surge = smoothstep(118, 126, W.missionT) * smoothstep(R + 25, R - 25, d);
        fx -= (x / d) * 0.8 * surge; fz -= (z / d) * 0.8 * surge;
        if (x > LAG.x + 4) { const c = smoothstep(6, 2.5, Math.abs(z - chanZ(x))); fx -= 1.2 * c; }
        const dl = Math.hypot(x - LAG.x, z - LAG.z);
        if (dl < LAG.r) { const k = 0.35 * smoothstep(LAG.r, 4, dl); fx += (-(z - LAG.z) / (dl || 1)) * k; fz += ((x - LAG.x) / (dl || 1)) * k; }
        const gain = 0.5 + 0.5 * clamp(W.waterY / 3, 0, 1) + 0.4 * smoothstep(120, 127, W.missionT);
        out.x = fx * gain; out.z = fz * gain;
        return out;
      },
      populate(W, H) {
        const { addBody, mats, rng: r2 } = H;
        const raftMesh = new THREE.Mesh(raftGeometry(), mats.flat);
        raftMesh.castShadow = true;
        addBody({ kind: 'raft', mesh: raftMesh, x: LAG.x - 4, z: LAG.z + 3, hx: 1.6, hz: 1.5, h: 0.3, draft: 0.05, drift: 0.55, wobble: 0.05, rescue: 0.28 });
        const bg = boatGeometry(0xf0f0e8);
        for (const [x, z, ry] of [[LAG.x + 5, LAG.z - 4, 0.6], [LAG.x - 2, LAG.z - 7, 2.2]]) {
          const m = new THREE.Mesh(bg, mats.flat);
          m.rotation.y = ry; m.castShadow = true;
          addBody({ kind: 'boat', mesh: m, x, z, restY: -2.8, hx: 1.1, hz: 2.8, h: 2.2, draft: 0.5, drift: 0.8, wobble: 0.04, rescue: 2.2 });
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
