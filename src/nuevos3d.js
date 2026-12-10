import * as THREE from 'three';
import { terrainH, CFG } from './terrain.js';
import { portalFront } from './kit.js';
import { makeRng } from './utils.js';
import { fantasyHouseBatches, designInfo } from './scenarios/casas_fantasia.js';
import { fantasyTreeBatch } from './scenarios/arboles_fantasia.js';
import { modelBatch, pieceInfo, placeModel, halfSize } from './scenarios/modelos3d.js';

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
export const needsRebuild = (scenario) => (scenario === 'campfire' && !has('arbol_magico')) || (scenario === 'flood' && (!has('casa_agua') || !has('fantasy_staff')));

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
    run({ sc, spot, placed, S, T }) {
      // la nave (NAVE_SPACE.glb) ya no es decorado: es un vehículo pilotable (vehicles.js, tipo 'ship') aparcado en una
      // explanada llana junto al camino al refugio; el sistema de vehículos la carga, la dibuja y la hace volar
      const mid = { x: (S.x + T.x) / 2, z: (S.z + T.z) / 2, r: 36 };
      let p = null, rad = 8;
      for (rad of [8, 6.5, 5, 4]) { p = spot(0, 100, rad, 3, 800, 0.5, mid) || spot(0, 100, rad, 3, 1500, 0.6); if (p) break; }
      if (!p) return;
      placed.push({ x: p[0], z: p[1], r: rad });
      sc.vehicles = [...(sc.vehicles || []), { type: 'ship', x: p[0], z: p[1], ry: Math.atan2(S.x - p[0], S.z - p[1]) + Math.PI / 2 }];
    },
  },
  // HURRICANE: pista de despegue de la avioneta (franja asfaltada con marcas, sin árboles ni sólidos en su corredor)
  hurricane: {
    need: ['avioneta'],
    run({ scene, K, solids }) { buildRunway(scene, K, solids, -20, 52, -20, -34); },
  },
  // EARTHQUAKE: la ciudad de fantasía (NORIA, CATEDRAL, CASA GÓTICA, EDIFICIO 2, BUS, HIDRANTES, árboles de parque)
  quake: {
    need: ['noria', 'catedral', 'casa_gotica', 'edificio2', 'bus', 'hidrante', 'arbol_blanco', 'arbol_blue'],
    run({ put, K, rr, R, scene }) {
      put('noria', 24, { rMin: 40, solidK: 0.35, topK: 0.5, sink: 0.1, slope: 0.4 });          // parque de atracciones
      put('catedral', 26, { skip: true, rMin: 28, solidK: 0.75, topK: 0.85, sink: 0.2, slope: 0.45 });     // gran plaza de la ciudad
      for (let i = 0; i < 6; i++) put('casa_gotica', rr(10, 13), { rMin: 20, solidK: 0.85, topK: 0.92, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 5; i++) put('edificio2', rr(14, 18), { rMin: 20, solidK: 0.85, topK: 0.95, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 4; i++) put('bus', 3.4, { rMin: 15, solidK: 0.75, topK: 0.9, sink: 0.05, minC: 2 });
      for (let i = 0; i < 16; i++) put('hidrante', 1.1, { rMin: 10, solidK: 0.8, topK: 0.95, sink: 0.02, minC: 1.5, slope: 0.5 });
      for (let i = 0; i < 16; i++) put(i % 2 ? 'arbol_blue' : 'arbol_blanco', rr(8, 12), { rMin: 14, solidK: 0.12, topK: 0.6, sink: 0.2, minC: 2, slope: 0.4, tag: 'tree' });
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
    run({ K, sc, placed }) {
      // (las dos torres de roca ya no van en lo alto: las coloca rockslide.js en el fondo del valle)
      // EL TRONO, a un lado del camino y mirando hacia él, en un sitio FIJO (igual en PC y en móvil), con la medalla
      // secreta del mundo encima: se sube trepando por delante. El dibujo (teñido) lo pone campfire_rt.js
      const x = -7.2, z = -7.1, h = 5.5, yaw = Math.PI / 2;
      let lo = terrainH(x, z);
      for (const [dx, dz] of [[3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5]]) lo = Math.min(lo, terrainH(x + dx, z + dz));
      const y = lo - 0.15, seatY = y + 0.44 * h, seatX = x + 0.48 * h, seatZ = z + 0.05 * h;
      K.solid(seatX - 1.8, seatX + 1.8, y - 1, seatY, seatZ - 1.8, seatZ + 1.8, 'mundo');       // asiento
      K.solid(x - 3.6, seatX - 1.8, y - 1, y + 0.9 * h, z - 3.4, z + 3.4, 'mundo');              // respaldo
      placed.push({ x, z, r: 6 });
      // ningún punto de rescate pegado al trono
      for (const list of new Set([sc.cands, K.cands])) if (list) for (let i = list.length - 1; i >= 0; i--) if (Math.hypot(list[i].x - seatX, list[i].z - seatZ) < 4) list.splice(i, 1);
      sc.medals = [{ x: seatX, y: seatY + 1.0, z: seatZ, kind: 'medal', secret: 'trono', throne: { x, y, z, h, yaw } }];
      sc.rockClear = [{ x: x + 1.5, z, r: 8 }];  // las rocas que ruedan se rompen antes de quedarse junto al trono
      // (los montículos ROCK_PILE se colocan ahora al pie de los canales: rockslide.js)
    },
  },
  // FLOOD (Agua): varios BÁCULOS DE FANTASÍA (FANTASY_STAFF.glb) clavados por el mundo, de distinto tamaño y giro, sin
  // tapar caminos, portales ni zonas de rescate (spot() ya los respeta); pocos y dispersos para no saturar
  flood: {
    need: ['fantasy_staff'],
    run({ put, rr }) {
      for (const [h, rMin] of [[6.5, 20], [4.6, 30], [5.4, 40], [3.8, 25], [6, 50], [4.2, 60], [5, 35]]) put('fantasy_staff', h * rr(0.9, 1.1), { rMin, solidK: 0.35, topK: 0.95, sink: 0.25, slope: 0.6 });
    },
  },
  // DUST STORM: la ESFINGE emblemática del desierto
  sandstorm: {
    need: ['esfinge'],
    run({ put, T }) {
      put('esfinge', 8, { rMin: 38, solidK: 0.82, topK: 0.9, sink: 0.2, slope: 0.4, facing: { x: T.x, z: T.z, add: 0 } });
    },
  },
};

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
  const SEG = 40, geo = new THREE.PlaneGeometry(w, L, 2, SEG), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), v = pos.getY(i) + L / 2;
    const x = x0 + dx * v + nx * u, z = z0 + dz * v + nz * u;
    pos.setXYZ(i, x, terrainH(x, z) + 0.06, z);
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
