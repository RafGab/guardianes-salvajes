import * as THREE from 'three';
import { terrainH, CFG } from './terrain.js';
import { portalFront } from './kit.js';
import { makeRng } from './utils.js';
import { fantasyHouseBatches, designInfo } from './scenarios/casas_fantasia.js';
import { fantasyTreeBatch } from './scenarios/arboles_fantasia.js';
import { modelBatch, pieceInfo, placeModel, halfSize, centerOf } from './scenarios/modelos3d.js';

/* ======================================================================
   MODELOS 3D NUEVOS (carpeta MUNDOS) COLOCADOS EN CADA MUNDO
   · Todos son modelos completos (se usa la pieza «*»), con escala UNIFORME y copias instanciadas.
   · Cada objeto busca un sitio libre: fuera del inicio, del refugio y de su portal, de la arena del jefe, de los puntos
     de rescate, del agua y de cualquier sólido; en terreno casi llano (nada flota ni queda enterrado).
   · Los árboles de CAMP FIRE sustituyen a los pinos y frondosas del escenario (K.treeOverride) para que el bosque sea solo
     de ARBOL_MAGICO con sus caminos, claros y rutas tal como estaban.
   ====================================================================== */

const TAU = Math.PI * 2;

// ¿está cargado un modelo?
const has = (file) => !!pieceInfo(file, '*');

// el bosque de Camp Fire se sustituye al construir: si el mundo se construyó antes de cargar los modelos, hay que reconstruirlo
export const needsRebuild = (scenario) => (scenario === 'campfire' && !has('arbol_magico')) || (scenario === 'quake' && !has('cerezo')) || (scenario === 'flood' && (!has('casa_agua') || !has('fantasy_staff')));

/* ---- sustitución de árboles (antes de construir el escenario) ---- */
export function installOverrides(K, scenario, scene) {
  const batches = [];
  K.treeOverride = null;
  if (scenario === 'campfire' && has('arbol_magico')) {
    const M = modelBatch(); batches.push(M);
    const R = makeRng(4141);
    K.treeOverride = (kind, x, z, s) => {
      if (kind === 'shrub') return false;
      if (kind !== 'pine' && kind !== 'broad' && kind !== 'dead' && kind !== 'snowpine') return false;
      // en el móvil, un árbol de cada tres menos (el bosque sigue denso pero la memoria gráfica aguanta)
      if (K.mobile && R.next() < 0.3) return true;
      const h = Math.max(5, Math.min(17, (kind === 'broad' ? 8.2 : 9.6) * s * (0.9 + R.next() * 0.25)));
      const g = terrainH(x, z);
      placeModel(K, M, 'arbol_magico', '*', { x, z, h, ry: R.next() * TAU, sink: 0.25, solid: false });
      const r = 0.55 + h * 0.03;
      K.solid(x - r, x + r, g - 1, g + h * 0.7, z - r, z + r, 'tree');
      return true;
    };
  }
  // TERREMOTO: los árboles de tronco marrón y hojas verdes pasan a ser CEREZO.glb (misma posición, tamaño variado)
  if (scenario === 'quake' && has('cerezo')) {
    const CM = modelBatch(); batches.push(CM);
    const R = makeRng(7373);
    K.treeOverride = (kind, x, z, s) => {
      if (kind !== 'broad') return false;
      const h = Math.max(3, Math.min(9.5, 6.4 * s * (0.7 + R.next() * 0.7))), g = terrainH(x, z), ry = R.next() * TAU;
      placeModel(K, CM, 'cerezo', '*', { x, z, h, ry, sink: 0.12, solid: false });
      const r = 0.3 + h * 0.04;
      K.solid(x - r, x + r, g - 1, g + h * 0.55, z - r, z + r, 'tree');
      return true;
    };
  }
  // AGUA: los árboles de tronco marrón y hojas verdes se retiran (solo quedan las palmeras); mismos números aleatorios
  if (scenario === 'flood') K.treeOverride = (kind) => kind === 'broad';
  // ARENA: los árboles secos pasan a ser ARBOL_SECO_ROBLE (carpeta MUNDOS); si aún no está cargado, el árbol retorcido anterior
  if (scenario === 'sandstorm') {
    const useOak = has('arbol_seco_roble');
    const TB = useOak ? null : fantasyTreeBatch('seco'), OM = useOak ? modelBatch() : null;
    batches.push(useOak ? OM : TB);
    const R = makeRng(5252);
    // los cactus de bloques pasan a ser MECHON_HIERBA (sin colisión); los CACTUS.glb de desert_fx.js se conservan
    const tuft = has('mechon_hierba') ? modelBatch() : null;
    if (tuft) batches.push(tuft);
    const R2 = makeRng(6363);
    K.treeOverride = (kind, x, z, s) => {
      if (kind === 'cactus' && tuft) {
        for (let i = 0; i < (K.mobile ? 1 : 3); i++) {
          const a = R2.next() * TAU, d = i ? 0.9 + R2.next() * 0.8 : 0, h = (i ? 0.7 : 1.35) * s * (0.85 + R2.next() * 0.3);
          placeModel(K, tuft, 'mechon_hierba', '*', { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, h, ry: R2.next() * TAU, sink: 0.08, solid: false });
        }
        return true;
      }
      if (kind !== 'dead') return false;
      if (Math.hypot(x + 50.6, z + 17.6) < 2.5) return true; // el árbol que tapaba el paso junto al palacio y al portal egipcio: retirado (mismos números aleatorios, sin modelo ni colisión)
      const h = Math.max(4.2, Math.min(8.5, 6 * s * (0.85 + R.next() * 0.3))), g = terrainH(x, z), ry = R.next() * TAU;
      if (useOak) placeModel(K, OM, 'arbol_seco_roble', '*', { x, z, h: h * 1.2, ry, sink: 0.1, solid: false });
      else TB.add(x, g - 0.05, z, h, ry);
      const r = 0.45 + h * 0.05;
      K.solid(x - r, x + r, g - 1, g + h * 0.6, z - r, z + r, 'tree');
      return true;
    };
  }
  return () => { for (const M of batches) M.flush(scene); };
}

/* ---- colocación de extras (tras construir el escenario) ---- */
export function placeNuevos3D(K, sc, scenario, scene) {
  const plan = PLANS[scenario];
  if (!plan) return true;
  if (!plan.need.every(has)) return false;
  const R = makeRng(6161 + scenario.length * 97), rr = (a, b) => a + R.next() * (b - a);
  const S = CFG.SAFE, T = CFG.START, arena = sc.bossArena;
  const wbase = sc.water && sc.water.mode !== 'none' ? (sc.water.base ?? 0) : -1e9;
  const solids = sc.solids || K.solids;
  const cands = [...(sc.cands || K.cands || []), ...(K.sites || [])];
  const placed = [];
  const M = modelBatch();
  const fits = (x, z, r, minC = 3, slope = 0.3) => {
    if (Math.abs(x) > 106 || Math.abs(z) > 106) return false;
    if (S && Math.hypot(x - S.x, z - S.z) < (S.r || 8) + 16 + r) return false;
    if (T && Math.hypot(x - T.x, z - T.z) < 18 + r) return false;
    if (portalFront(x, z)) return false;
    for (const f of [sc.noDecor, sc.noSpawn]) if (f && (f(x, z) || f(x + r, z) || f(x - r, z) || f(x, z + r) || f(x, z - r))) return false;
    if (arena && Math.hypot(x - arena.x, z - arena.z) < (arena.r || 14) + 8 + r) return false;
    if (cands.some((c) => Math.hypot(c.x - x, c.z - z) < minC + r)) return false;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 1.5)) return false;
    const g = terrainH(x, z);
    if (g < wbase + 0.9) return false;
    let lo = g, hi = g;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, h = terrainH(x + Math.cos(a) * r, z + Math.sin(a) * r); lo = Math.min(lo, h); hi = Math.max(hi, h); if (h < wbase + 0.4) return false; }
    if (hi - lo > Math.max(1.2, r * slope)) return false;
    const m = r + 1.2;
    return !solids.some((s) => s.x0 < x + m && s.x1 > x - m && s.z0 < z + m && s.z1 > z - m && s.y1 > lo + 0.2);
  };
  const spot = (rMin, rMax, r, minC, tries = 500, slope, near = null) => {
    for (let i = 0; i < tries; i++) {
      const x = near ? near.x + rr(-near.r, near.r) : rr(-rMax, rMax), z = near ? near.z + rr(-near.r, near.r) : rr(-rMax, rMax);
      if (!near && Math.max(Math.abs(x), Math.abs(z)) < rMin) continue;
      if (fits(x, z, r, minC, slope)) return [x, z];
    }
    return null;
  };
  // pone un modelo (h = altura en metros) en un sitio libre; devuelve el resultado de placeModel o null
  const put = (file, h, { rMin = 0, rMax = 100, near = null, ry = null, solidK = 0.8, topK = 0.95, sink = 0.15, solid = true, minC = 3, slope, tag = 'mundo', facing = null, skip = false } = {}) => {
    const r = (halfSize(file, '*', h, 0) || h * 0.4) * (solid ? 1 : 0.6) + 0.4;
    const p = spot(rMin, rMax, r, minC, 500, slope, near);
    if (!p) return null;
    const yaw = facing ? Math.atan2(facing.x - p[0], facing.z - p[1]) + (facing.add || 0) : (ry ?? rr(0, TAU));
    if (skip) return null; // pieza retirada a petición: se hace la misma tirada de azar para que el resto no cambie de sitio
    const res = placeModel(K, M, file, '*', { x: p[0], z: p[1], h, ry: yaw, solidK, topK, sink, solid, tag });
    if (res) placed.push({ x: p[0], z: p[1], r });
    return res;
  };
  const ctx = { K, sc, scene, M, put, spot, fits, rr, R, S, T, placed, solids };
  plan.run(ctx);
  M.flush(scene);
  return true;
}

/* ---- el plan de cada mundo ---- */
const PLANS = {
  // APOCALIA: la nave espacial aterrizada en una plataforma llana, bien a la vista desde el camino al refugio
  extreme: {
    need: ['nave_space'],
    run({ sc, spot, placed, S, T, K, scene }) {
      // la nave (NAVE_SPACE.glb) ya no es decorado: es un vehículo pilotable (vehicles.js, tipo 'ship') aparcado en una
      // explanada llana junto al camino al refugio; el sistema de vehículos la carga, la dibuja y la hace volar
      const mid = { x: (S.x + T.x) / 2, z: (S.z + T.z) / 2, r: 36 };
      let p = null, rad = 8;
      for (rad of [8, 6.5, 5, 4]) { p = spot(0, 100, rad, 3, 800, 0.5, mid) || spot(0, 100, rad, 3, 1500, 0.6); if (p) break; }
      if (!p) return;
      placed.push({ x: p[0], z: p[1], r: rad });
      sc.vehicles = [...(sc.vehicles || []), { type: 'ship', x: p[0], z: p[1], ry: Math.atan2(S.x - p[0], S.z - p[1]) + Math.PI / 2 }];
      apocaliaPad(K, sc, scene, spot, placed, p);
      apocaliaBases(K, sc, scene, spot, placed, p);
    },
  },
  // HURRICANE: pista de despegue de la avioneta (franja asfaltada con marcas, sin árboles ni sólidos en su corredor)
  hurricane: {
    need: ['avioneta'],
    run({ scene, K, solids }) { buildRunway(scene, K, solids, -20, 52, -20, -34); },
  },
  // EARTHQUAKE: la ciudad de fantasía (NORIA, CATEDRAL, CASA GÓTICA, EDIFICIO 2, BUS, HIDRANTES, árboles de parque)
  quake: {
    need: ['noria', 'catedral', 'casa_gotica', 'edificio2', 'bus', 'hidrante', 'arbol_blanco', 'arbol_blue', 'cerezo'],
    run({ put, K, rr, R, scene, fits, sc }) {
      put('noria', 24, { rMin: 40, solidK: 0.35, topK: 0.5, sink: 0.1, slope: 0.4 });          // parque de atracciones
      put('catedral', 26, { skip: true, rMin: 28, solidK: 0.75, topK: 0.85, sink: 0.2, slope: 0.45 });     // gran plaza de la ciudad
      for (let i = 0; i < 6; i++) put('casa_gotica', rr(10, 13), { rMin: 20, solidK: 0.85, topK: 0.92, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 5; i++) put('edificio2', rr(14, 18), { rMin: 20, solidK: 0.85, topK: 0.95, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 4; i++) put('bus', 3.4, { rMin: 15, solidK: 0.75, topK: 0.9, sink: 0.05, minC: 2 });
      for (let i = 0; i < 16; i++) put('hidrante', 1.1, { rMin: 10, solidK: 0.8, topK: 0.95, sink: 0.02, minC: 1.5, slope: 0.5 });
      for (let i = 0; i < 16; i++) put(i % 2 ? 'arbol_blue' : 'arbol_blanco', rr(8, 12), { rMin: 14, solidK: 0.12, topK: 0.6, sink: 0.2, minC: 2, slope: 0.4, tag: 'tree' });
      // CEREZO: pocos y de alturas muy distintas (pequeños, medianos y grandes), en claros libres; nunca junto a lo demás
      for (const [h, rMin] of [[3.2, 18], [4.4, 30], [7.8, 24], [3.8, 44], [6.2, 36], [2.8, 52], [5.2, 60], [8.4, 40]]) put('cerezo', h * rr(0.9, 1.1), { rMin, solidK: 0.12, topK: 0.55, sink: 0.12, minC: 3, slope: 0.4, tag: 'tree' });
      // HUEVO SECRETO DE TERREMOTO: en el rincón noroeste de la meseta, escondido detrás de la Noria y de los edificios caídos
      // (el punto más alejado del camino que tenga sitio libre). Se llega subiendo por los riscos de la meseta.
      let best = null;
      for (let x = -102; x <= -60; x += 2) for (let z = -102; z <= -50; z += 2) {
        if (best && x + z >= best.x + best.z) continue;
        if (terrainH(x, z) < 10) continue;
        if (!fits(x, z, 3.4, 4, 1.2)) continue;
        best = { x, z };
      }
      if (best) sc.medals = [{ x: best.x, y: terrainH(best.x, best.z) + 1.5, z: best.z, kind: 'medal', secret: 'mirador', solid: true }];
    },
  },
  // VOLCANO FURY (Lava): siete casas más (CASA_MUNDO_LAVA / CASAS_MUNDO_LAVA) en solares libres; las del pueblo las coloca
  // cenizara_fx.js. Los árboles secos son ARBOL_SECO_ROBLE (ver cenizara.js)
  fire: {
    need: ['casa_mundo_lava', 'casas_mundo_lava'],
    run({ put }) {
      // siete casas más, mezclando los dos modelos y en coronas distintas del mapa (no juntas): solo en solares libres
      [24, 52, 34, 62, 28, 44, 70].forEach((rMin, i) => put(i % 2 ? 'casas_mundo_lava' : 'casa_mundo_lava', i % 2 ? 9 : 7.5, { rMin, solidK: 0.8, topK: 0.9, sink: 0.15, slope: 0.35 }));
    },
  },
  // ROCKSLIDE: torres de roca, el TRONO de roca (punto de interés destacado en el centro del valle) y montículos de roca
  // repartidos por el mapa. Las casas del pueblo (CASA_ROCA_AZUL, CASA_ROCA, CASA_CALAVERA, CASA_MEDIEVAL) las coloca rockslide.js
  rockslide: {
    need: ['trono_roca', 'rock_pile'],
    run({ K, sc, placed, fits }) {
      // (las dos torres de roca ya no van en lo alto: las coloca rockslide.js en el fondo del valle)
      // EL TRONO, a un lado del camino y mirando hacia él, en un sitio FIJO (igual en PC y en móvil), con la medalla
      // secreta del mundo encima: se sube trepando por delante. El dibujo (teñido) lo pone campfire_rt.js
      const x = -16, z = -20, h = 5.5, yaw = Math.PI / 2;   // fuera de los corredores por los que caen las rocas
      let lo = terrainH(x, z);
      for (const [dx, dz] of [[3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5]]) lo = Math.min(lo, terrainH(x + dx, z + dz));
      const y = lo - 0.15, seatY = y + 0.44 * h, seatX = x + 0.48 * h, seatZ = z + 0.05 * h;
      K.solid(seatX - 1.8, seatX + 1.8, y - 1, seatY, seatZ - 1.8, seatZ + 1.8, 'mundo');       // asiento
      K.solid(x - 3.6, seatX - 1.8, y - 1, y + 0.9 * h, z - 3.4, z + 3.4, 'mundo');              // respaldo
      placed.push({ x, z, r: 6 });
      // ningún punto de rescate pegado al trono
      for (const list of new Set([sc.cands, K.cands])) if (list) for (let i = list.length - 1; i >= 0; i--) if (Math.hypot(list[i].x - seatX, list[i].z - seatZ) < 4) list.splice(i, 1);
      // el trono del valle se queda como pieza de decorado (decor); el huevo secreto va en la cima de la montaña este
      sc.medals = [{ x: seatX, y: seatY + 1.0, z: seatZ, kind: 'medal', decor: true, secret: 'trono', throne: { x, y, z, h, yaw } }];
      let best = null;
      for (let px = 54; px <= 84; px += 1.5) for (let pz = -72; pz <= 72; pz += 1.5) {
        const g = terrainH(px, pz);
        if (best && g <= best.g) continue;
        let lo = g;
        for (let k = 0; k < 8; k++) lo = Math.min(lo, terrainH(px + Math.cos(k * 0.785) * 3.4, pz + Math.sin(k * 0.785) * 3.4));
        if (g - lo > 1.1) continue;
        if (!fits(px, pz, 3.4, 3, 1)) continue;
        best = { x: px, z: pz, g };
      }
      if (best) { sc.medals.push({ x: best.x, y: best.g + 1.5, z: best.z, kind: 'medal', secret: 'cima', solid: true }); sc.eggPeak = best; }
      sc.rockClear = [{ x: x + 1.5, z, r: 8 }];  // las rocas que ruedan se rompen antes de quedarse junto al trono
      // (los montículos ROCK_PILE se colocan ahora al pie de los canales: rockslide.js)
    },
  },
  // FLOOD (Agua): varios BÁCULOS DE FANTASÍA (FANTASY_STAFF.glb) clavados por el mundo, de distinto tamaño y giro, sin
  // tapar caminos, portales ni zonas de rescate (spot() ya los respeta); pocos y dispersos para no saturar
  flood: {
    need: ['fantasy_staff', 'planta_tropical'],
    run({ put, rr }) {
      for (const [h, rMin] of [[6.5, 20], [4.6, 30], [5.4, 40], [3.8, 25], [6, 50], [4.2, 60], [5, 35]]) put('fantasy_staff', h * rr(0.9, 1.1), { rMin, solidK: 0.35, topK: 0.95, sink: 0.25, slope: 0.6 });
      // PLANTA_TROPICAL: sueltas, de tamaños variados y siempre en tierra firme; el escenario de agua no se llena
      for (const [h, rMin] of [[2.6, 16], [4.2, 26], [6.4, 34], [3.4, 44], [5.2, 22], [7.2, 52], [3.0, 60]]) put('planta_tropical', h * rr(0.9, 1.1), { rMin, solidK: 0.2, topK: 0.6, sink: 0.1, minC: 3, slope: 0.4, tag: 'tree' });
    },
  },
  // DUST STORM: la ESFINGE emblemática del desierto
  sandstorm: {
    need: ['esfinge'],
    run({ put, T, sc }) {
      const res = put('esfinge', 8, { rMin: 38, solidK: 0.82, topK: 0.9, sink: 0.2, slope: 0.4, facing: { x: T.x, z: T.z, add: 0 } });
      if (!res) return;
      // EL HUEVO SECRETO: en el suelo, delante de la esfinge (hacia donde mira, el camino del inicio), a la vista y al alcance
      const ry = Math.atan2(T.x - res.x, T.z - res.z), fx = Math.sin(ry), fz = Math.cos(ry);
      const ext = res.hx * Math.abs(fx) + res.hz * Math.abs(fz);
      const ex = res.x + fx * (ext + 5.5), ez = res.z + fz * (ext + 5.5);
      sc.medals = [{ x: ex, y: terrainH(ex, ez) + 1.5, z: ez, kind: 'medal', secret: 'esfinge', solid: true }];
    },
  },
};

/* ---- BASE ELEVADA DE APOCALIA ----
   Plataforma futurista de 16 × 16 m sobre cuatro pilares, a 13 m del suelo, con borde de neón violeta. Es un sólido: la nave
   espacial aterriza encima (su suelo cuenta los sólidos bajo ella) y el héroe baja a recoger el huevo secreto, que reposa en el
   centro. Se ve desde el aire por su luz de neón. */
function apocaliaPad(K, sc, scene, spot, placed, shipAt) {
  let q = null;
  for (let i = 0; i < 40 && !q; i++) { const c = spot(0, 100, 2.6, 3, 400, 1.2); if (c && Math.hypot(c[0] - shipAt[0], c[1] - shipAt[1]) > 24) q = c; }
  if (!q) return;
  const [x, z] = q, HW = 8, T = 0.9;
  // altura: 13 m sobre el suelo, y siempre por encima de lo que haya debajo de la losa (edificios, cúpulas)
  let top = terrainH(x, z) + 13;
  for (const sl of K.solids) if (sl.x0 < x + HW && sl.x1 > x - HW && sl.z0 < z + HW && sl.z1 > z - HW && sl.y1 + 3 > top - T) top = sl.y1 + 3 + T;
  placed.push({ x, z, r: 3 });
  const grp = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x24203a, metalness: 0.75, roughness: 0.35 });
  const neonM = new THREE.MeshBasicMaterial({ color: 0xb06aff, toneMapped: false });
  const box = (cx, cy, cz, sx, sy, sz, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(cx, cy, cz); m.castShadow = m.receiveShadow = mat === metal; grp.add(m); return m; };
  box(x, top - T / 2, z, HW * 2, T, HW * 2, metal);                                   // losa flotante
  for (const [sx, sz, w, d] of [[0, -HW, HW * 2, 0.3], [0, HW, HW * 2, 0.3], [-HW, 0, 0.3, HW * 2], [HW, 0, 0.3, HW * 2]]) box(x + sx, top + 0.1, z + sz, w, 0.2, d, neonM);   // borde de neón
  box(x, top - T - 0.2, z, HW * 2 - 1.5, 0.4, HW * 2 - 1.5, neonM);                   // luz bajo la losa (se ve desde abajo)
  K.solid(x - HW, x + HW, top - T, top, z - HW, z + HW, 'mundo');
  const L = new THREE.PointLight(0xb06aff, 5, 30, 1.5); L.position.set(x, top + 3, z); grp.add(L);
  scene.add(grp);
  sc.medals = [{ x, y: top + 1.5, z, kind: 'medal', secret: 'base', solid: true }];
  sc.eggPad = { x, z, top, hw: HW };
}

/* ---- BASES AÉREAS DE APOCALIA ----
   Tres bases suspendidas sobre la ciudad (el suelo de Apocalia está demasiado ocupado por ruinas para posar una nave): losa de
   25 × 30 m sostenida por un pilón, a 8 m por encima de lo más alto que haya debajo, con plataforma circular de aterrizaje con
   balizas de neón, pista de despegue iluminada hacia +x, hangar abierto hacia la plataforma y torre de control con cabina de
   cristal. La losa es sólida (la nave se posa encima; el borde está despejado, sin muros ni barandillas) y no ocupa el suelo:
   el recorrido a pie por las calles no cambia. Se ven desde el aire por sus luces de neón. */
function apocaliaBases(K, sc, scene, spot, placed, shipAt) {
  const bases = [];
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2640, metalness: 0.7, roughness: 0.4 });
  const padM = new THREE.MeshStandardMaterial({ color: 0x1c1a2c, metalness: 0.4, roughness: 0.6 });
  const neonC = new THREE.MeshBasicMaterial({ color: 0x59d8ff, toneMapped: false });
  const neonV = new THREE.MeshBasicMaterial({ color: 0xb06aff, toneMapped: false });
  const glass = new THREE.MeshStandardMaterial({ color: 0x6adfff, emissive: 0x2a9ad0, emissiveIntensity: 0.9, transparent: true, opacity: 0.8 });
  const grp = new THREE.Group(); grp.name = 'basesAereas'; scene.add(grp);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = mat === metal || mat === padM; grp.add(m); return m; };
  const box = (cx, cy, cz, sx, sy, sz, mat) => add(new THREE.BoxGeometry(sx, sy, sz), mat, cx, cy, cz);
  const HX = 12.5, Z0 = -20, Z1 = 10;                                   // la losa cubre x ± 12,5 y z desde -20 hasta +10 respecto al centro de la pista
  for (let n = 0; n < 3; n++) {
    let q = null;
    const isVoid = (px, pz) => sc.void ? sc.void(px, pz) : terrainH(px, pz) < -30;
    const cands = [];
    for (let cx = -100; cx <= 100; cx += 4) for (let cz = -96; cz <= 100; cz += 4) {
      let ok = true;
      for (let u = -HX; u <= HX && ok; u += 6.25) for (let v = Z0; v <= Z1 && ok; v += 7.5) if (!isVoid(cx + u, cz + v)) ok = false;
      if (!ok) continue;
      let dIsl = 99; for (let a = 0; a < 16 && dIsl > 98; a++) for (let d = 6; d <= 40; d += 4) { const px = cx + Math.cos(a * TAU / 16) * d, pz = cz + Math.sin(a * TAU / 16) * d; if (!isVoid(px, pz)) { dIsl = Math.min(dIsl, d); break; } }
      if (dIsl > 40) continue;
      cands.push([cx, cz, dIsl]);
    }
    cands.sort((a, b) => a[2] - b[2]);
    for (const c of cands) if (Math.hypot(c[0] - shipAt[0], c[1] - shipAt[1]) > 30 && bases.every((b) => Math.hypot(b.x - c[0], b.z - c[1]) > 70)) { q = c; break; }
    if (!q) continue;
    const [x, z] = q, R = 8;
    let top = 0;
    for (let a = 0; a < 24; a++) for (let d = 10; d <= 36; d += 4) { const px = x + Math.cos(a * TAU / 24) * d, pz = z + Math.sin(a * TAU / 24) * d; if (!isVoid(px, pz)) top = Math.max(top, terrainH(px, pz)); }
    const py = Math.max(24, top + 6);
    box(x, py - 0.45, z + (Z0 + Z1) / 2, HX * 2, 0.9, Z1 - Z0, metal);                       // losa flotante (sin pilones: levita)
    box(x, py - 0.95, z + (Z0 + Z1) / 2, HX * 2 - 1.5, 0.3, Z1 - Z0 - 1.5, neonV);            // luz bajo la losa
    for (const [ux, uz] of [[-8, -14], [8, -14], [-8, 5], [8, 5]]) add(new THREE.TorusGeometry(1.6, 0.12, 6, 20), neonC, x + ux, py - 1.2, z + uz).rotation.x = Math.PI / 2;   // propulsores antigravedad
    K.solid(x - HX, x + HX, py - 0.9, py, z + Z0, z + Z1, 'mundo');
    add(new THREE.CylinderGeometry(R, R, 0.12, 40), padM, x, py + 0.06, z);
    add(new THREE.TorusGeometry(R - 0.3, 0.12, 6, 48), neonC, x, py + 0.14, z).rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(R * 0.45, 0.1, 6, 36), neonV, x, py + 0.14, z).rotation.x = Math.PI / 2;
    for (let a = 0; a < 8; a++) box(x + Math.cos(a * TAU / 8) * (R - 1.2), py + 0.13, z + Math.sin(a * TAU / 8) * (R - 1.2), 0.5, 0.08, 0.5, neonC);
    for (let t = 0; t < 4; t++) box(x + R + 1.6 + t * 1.2, py + 0.1, z, 0.7, 0.06, 0.3, t % 2 ? neonC : neonV);   // pista hacia +x (el borde queda despejado)
    // hangar (al norte, -z): tres muros y techo, abierto hacia la plataforma
    const hz = z - R - 4.8, hw = 5.5, hd = 3.4, hh = 5.2;
    box(x, py + hh / 2, hz - hd, hw * 2, hh, 0.6, metal); box(x - hw, py + hh / 2, hz, 0.6, hh, hd * 2, metal); box(x + hw, py + hh / 2, hz, 0.6, hh, hd * 2, metal);
    box(x, py + hh + 0.25, hz, hw * 2 + 1, 0.5, hd * 2 + 1, metal); box(x, py + hh - 0.15, hz + hd, hw * 2, 0.12, 0.2, neonC);
    K.solid(x - hw, x + hw, py, py + hh - 1.2, hz - hd - 0.3, hz - hd + 0.3, 'building');
    K.solid(x - hw - 0.3, x - hw + 0.3, py, py + hh - 1.2, hz - hd, hz + hd, 'building');
    K.solid(x + hw - 0.3, x + hw + 0.3, py, py + hh - 1.2, hz - hd, hz + hd, 'building');
    // torre de control (oeste): fuste, cabina de cristal y aro de neón
    const tx = x - HX + 2.2, tz = z + 6;
    add(new THREE.CylinderGeometry(0.9, 1.2, 9, 12), metal, tx, py + 4.5, tz);
    add(new THREE.CylinderGeometry(2.0, 1.6, 1.9, 12), glass, tx, py + 9.9, tz);
    add(new THREE.CylinderGeometry(2.3, 2.3, 0.3, 12), metal, tx, py + 11, tz);
    add(new THREE.TorusGeometry(1.8, 0.08, 6, 24), neonV, tx, py + 8.9, tz).rotation.x = Math.PI / 2;
    K.solid(tx - 1.2, tx + 1.2, py, py + 9, tz - 1.2, tz + 1.2, 'building');
    const L = new THREE.PointLight(n % 2 ? 0xb06aff : 0x59d8ff, 5, 36, 1.6); L.position.set(x, py + 5, z); grp.add(L);
    placed.push({ x, z, r: 5 });
    bases.push({ x, z, y: py, r: R, hx: HX, z0: z + Z0, z1: z + Z1 });
  }
  sc.baseAerea = bases;
}

/* ---- pista de la avioneta: franja de asfalto que sigue el relieve, con líneas de eje y de umbral (sin colisión) ---- */
function buildRunway(scene, K, solids, x0, z0, x1, z1, w = 11) {
  const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L, nx = -dz, nz = dx;
  // el corredor queda libre: fuera los sólidos de decoración (árboles, rocas, casetas) que lo cruzan
  for (let i = solids.length - 1; i >= 0; i--) {
    const q = solids[i];
    if (q.tag === 'dock' || q.tag === 'boat') continue;
    const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, t = (cx - x0) * dx + (cz - z0) * dz, u = (cx - x0) * nx + (cz - z0) * nz;
    // todo sólido (árboles, rocas, casetas, cajas, cabañas...) cuya huella toque la franja de 30 m, desde antes de la
    // cabecera hasta bien pasado el final de la pista: la avioneta no puede chocar con nada invisible
    if (t > -20 && t < L + 46 && Math.abs(u) < 15 + Math.max(q.x1 - q.x0, q.z1 - q.z0) / 2) {
      if (Math.hypot(cx + 20, cz - 44) < 6) continue; // el propio avión
      solids.splice(i, 1);
    }
  }
  for (const list of [K.cands, K.sites]) if (list) for (let i = list.length - 1; i >= 0; i--) { const c = list[i], t = (c.x - x0) * dx + (c.z - z0) * dz, u = (c.x - x0) * nx + (c.z - z0) * nz; if (t > -20 && t < L + 46 && Math.abs(u) < 15) list.splice(i, 1); }
  // BARRANCOS EN EL CORREDOR: donde el terreno cae más de 1,2 m por debajo de los bordes de la pista (el foso de Huracán), la
  // pista no se hunde en él: pasa por un VIADUCTO de hormigón a nivel, con vigas de borde, pilares y colisión, y se funde con la
  // rasante normal a ambos lados. Sin barranco, la pista queda exactamente como antes.
  const lowAt = (v) => Math.min(terrainH(x0 + dx * v - nx * w * 0.45, z0 + dz * v - nz * w * 0.45), terrainH(x0 + dx * v, z0 + dz * v), terrainH(x0 + dx * v + nx * w * 0.45, z0 + dz * v + nz * w * 0.45));
  const edgeAt = (v) => Math.max(terrainH(x0 + dx * v - nx * (w / 2 + 3), z0 + dz * v - nz * (w / 2 + 3)), terrainH(x0 + dx * v + nx * (w / 2 + 3), z0 + dz * v + nz * (w / 2 + 3)));
  let gs = null, ge = null;
  for (let v = 0; v <= L; v += 0.5) { if (edgeAt(v) - lowAt(v) > 1.2) { if (gs === null) gs = v; ge = v; } }
  let deckY = 0;
  if (gs !== null) {
    gs = Math.max(0, gs - 1.5); ge = Math.min(L, ge + 1.5);
    deckY = (edgeAt(Math.max(0, gs - 1)) + edgeAt(Math.min(L, ge + 1))) / 2 + 0.06;
  }
  const RAMP = 3;
  const runY = (x, z, v) => {
    const t = terrainH(x, z) + 0.06;
    if (gs === null || v < gs - RAMP || v > ge + RAMP) return t;
    if (v >= gs && v <= ge) return deckY;
    const k = v < gs ? (v - (gs - RAMP)) / RAMP : ((ge + RAMP) - v) / RAMP, s = k * k * (3 - 2 * k);
    return t + (deckY - t) * s;
  };
  if (gs !== null) {
    const mx = (x0 + dx * (gs + ge) / 2), mz = (z0 + dz * (gs + ge) / 2), len = ge - gs;
    const ax = Math.abs(dx) > Math.abs(dz); // eje de la pista (la de Huracán va a lo largo de z)
    const bx = ax ? len : w + 1.0, bz = ax ? w + 1.0 : len;
    const slab = (cx, cz, sx, sz, y0, y1, col, tag = 'static') => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, y1 - y0, sz), new THREE.MeshStandardMaterial({ color: col, roughness: 0.95 })); m.position.set(cx, (y0 + y1) / 2, cz); m.castShadow = m.receiveShadow = true; scene.add(m); if (tag) K.solid(cx - sx / 2, cx + sx / 2, y0, y1, cz - sz / 2, cz + sz / 2, tag); };
    slab(mx, mz, bx, bz, deckY - 0.75, deckY - 0.04, 0x8d8d86);                 // tablero (la pista va encima)
    for (const s of [-1, 1]) slab(mx + (ax ? 0 : nx * s * (w / 2 + 0.55)), mz + (ax ? nz * s * (w / 2 + 0.55) : 0), ax ? len + 0.4 : 0.5, ax ? 0.5 : len + 0.4, deckY - 0.75, deckY + 0.5, 0x777770, 'static'); // vigas de borde (se saltan)
    const n = Math.max(2, Math.round(len / 5));
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {                    // pilares que bajan al fondo del foso
      const v = gs + (len * i) / n, px = x0 + dx * v + nx * s * (w / 2 - 0.4), pz = z0 + dz * v + nz * s * (w / 2 - 0.4), fl = Math.min(lowAt(v), terrainH(px, pz)) - 0.5;
      slab(px, pz, 1.1, 1.1, fl, deckY - 0.75, 0x7c7c75, null);
    }
  }
  const SEG = 60, geo = new THREE.PlaneGeometry(w, L, 2, SEG), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), v = pos.getY(i) + L / 2;
    const x = x0 + dx * v + nx * u, z = z0 + dz * v + nz * u;
    pos.setXYZ(i, x, runY(x, z, v), z);
  }
  geo.rotateX(0); geo.computeVertexNormals();
  // textura: asfalto con borde, línea central discontinua y números de umbral
  const c = document.createElement('canvas'); c.width = 128; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#3b3f46'; g.fillRect(0, 0, 128, 1024);
  g.fillStyle = '#e8e6df'; g.fillRect(4, 0, 4, 1024); g.fillRect(120, 0, 4, 1024);
  for (let y = 40; y < 1000; y += 80) g.fillRect(61, y, 6, 44);
  for (let k = 0; k < 6; k++) { g.fillRect(16 + k * 16, 8, 8, 56); g.fillRect(16 + k * 16, 960, 8, 56); }
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
}
