import * as THREE from 'three';
import { terrainH, CFG } from './terrain.js';
import { portalFront } from './kit.js';
import { makeRng } from './utils.js';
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
export const needsRebuild = (scenario) => scenario === 'campfire' && !has('arbol_magico');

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
  const put = (file, h, { rMin = 0, rMax = 100, near = null, ry = null, solidK = 0.8, topK = 0.95, sink = 0.15, solid = true, minC = 3, slope, tag = 'mundo', facing = null } = {}) => {
    const r = (halfSize(file, '*', h, 0) || h * 0.4) * (solid ? 1 : 0.6) + 0.4;
    const p = spot(rMin, rMax, r, minC, 500, slope, near);
    if (!p) return null;
    const yaw = facing ? Math.atan2(facing.x - p[0], facing.z - p[1]) + (facing.add || 0) : (ry ?? rr(0, TAU));
    const res = placeModel(K, M, file, '*', { x: p[0], z: p[1], h, ry: yaw, solidK, topK, sink, solid, tag });
    if (res) placed.push({ x: p[0], z: p[1], r });
    return res;
  };
  const ctx = { K, sc, scene, M, put, spot, fits, rr, R, S, T, placed };
  plan.run(ctx);
  M.flush(scene);
  return true;
}

/* ---- el plan de cada mundo ---- */
const PLANS = {
  // APOCALIA: la nave espacial aterrizada en una plataforma llana, bien a la vista desde el camino al refugio
  extreme: {
    need: ['nave_space'],
    run({ put, S, T }) {
      const mid = { x: (S.x + T.x) / 2, z: (S.z + T.z) / 2, r: 36 };
      put('nave_space', 9, { near: mid, solidK: 0.7, topK: 0.7, sink: 0.1, slope: 0.4 }) || put('nave_space', 9, { rMin: 30, solidK: 0.7, topK: 0.7, slope: 0.5 });
    },
  },
  // EARTHQUAKE: la ciudad de fantasía (NORIA, CATEDRAL, CASA GÓTICA, EDIFICIO 2, BUS, HIDRANTES, árboles de parque)
  quake: {
    need: ['noria', 'catedral', 'casa_gotica', 'edificio2', 'bus', 'hidrante', 'arbol_blanco', 'arbol_blue'],
    run({ put, K, rr, R, scene }) {
      put('noria', 24, { rMin: 40, solidK: 0.35, topK: 0.5, sink: 0.1, slope: 0.4 });          // parque de atracciones
      put('catedral', 26, { rMin: 28, solidK: 0.75, topK: 0.85, sink: 0.2, slope: 0.45 });     // gran plaza de la ciudad
      for (let i = 0; i < 6; i++) put('casa_gotica', rr(10, 13), { rMin: 20, solidK: 0.85, topK: 0.92, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 5; i++) put('edificio2', rr(14, 18), { rMin: 20, solidK: 0.85, topK: 0.95, sink: 0.2, slope: 0.35 });
      for (let i = 0; i < 4; i++) put('bus', 3.4, { rMin: 15, solidK: 0.75, topK: 0.9, sink: 0.05, minC: 2 });
      for (let i = 0; i < 16; i++) put('hidrante', 1.1, { rMin: 10, solidK: 0.8, topK: 0.95, sink: 0.02, minC: 1.5, slope: 0.5 });
      for (let i = 0; i < 16; i++) put(i % 2 ? 'arbol_blue' : 'arbol_blanco', rr(8, 12), { rMin: 14, solidK: 0.12, topK: 0.6, sink: 0.2, minC: 2, slope: 0.4, tag: 'tree' });
    },
  },
  // VOLCANO FURY: casas del pantano chamuscadas y árboles de otoño entre las calles
  fire: {
    need: ['casa_pantano'],
    run({ put, rr }) {
      for (let i = 0; i < 3; i++) put('casa_pantano', rr(8, 10), { rMin: 24, solidK: 0.8, topK: 0.9, sink: 0.2, slope: 0.35 });
    },
  },
  // ROCKSLIDE: torre de roca y casas en ruinas de roca
  rockslide: {
    need: ['rock_tower', 'casa_ruinas'],
    run({ put, rr }) {
      put('rock_tower', 34, { rMin: 40, solidK: 0.5, topK: 0.9, sink: 0.4, slope: 0.6 });
      put('rock_tower', 26, { rMin: 40, solidK: 0.5, topK: 0.9, sink: 0.4, slope: 0.6 });
      for (let i = 0; i < 4; i++) put('casa_ruinas', rr(6, 8), { rMin: 22, solidK: 0.8, topK: 0.85, sink: 0.2, slope: 0.4 });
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
