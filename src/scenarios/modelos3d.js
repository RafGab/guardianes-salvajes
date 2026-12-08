import * as THREE from 'three';
import { propPiece } from '../props.js';
import { onEvict } from '../glb.js';
import { terrainH } from '../terrain.js';

/* ======================================================================
   MODELOS 3D DE LA CARPETA «MUNDOS» COLOCADOS EN LOS TABLEROS
   · Cada pieza se normaliza (altura 1, pies en y=0) y se coloca con escala UNIFORME: no se deforma el modelo,
     solo se ajustan tamaño, posición y orientación.
   · Las copias de una misma pieza se dibujan con una sola malla instanciada por material (rendimiento).
   · Las casas sustituyen de verdad a las casas de cajas de K.house: la misma parcela, el mismo edificio en el mapa,
     una caja de colisión ajustada a su cuerpo y las personas a rescatar junto a la puerta (o en la terraza).
   ====================================================================== */

const infoCache = new Map();
onEvict(() => infoCache.clear()); // las piezas guardadas apuntan a modelos que se acaban de descartar
// medidas de la pieza normalizada: ancho (x) y fondo (z) a altura 1
export function pieceInfo(file, piece) {
  const k = file + '/' + piece;
  if (infoCache.has(k)) return infoCache.get(k);
  // «pieza@a»: la pieza girada para que su eje largo quede a lo largo de x (piezas que vienen en diagonal en el modelo)
  const aligned = piece.endsWith('@a');
  let m = propPiece(file, aligned ? piece.slice(0, -2) : piece);
  if (m && aligned) {
    const yaw = longYawOf(m), wrap = new THREE.Group();
    m.rotation.y = yaw; wrap.add(m); wrap.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(wrap), cc = bb.getCenter(new THREE.Vector3());
    m.position.x -= cc.x; m.position.z -= cc.z; m.position.y -= bb.min.y;
    m = wrap;
  }
  let info = null;
  if (m) {
    m.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    info = { proto: m, w: s.x, d: s.z, h: s.y, cx: c.x, cz: c.z };
  }
  if (info) infoCache.set(k, info); // sin modelo aún (mundo del menú): se vuelve a intentar cuando esté cargado
  return info;
}

// Lote de copias instanciadas. M.add(file, piece, { x, y, z, h, ry }) y, al final, M.flush(scene)
export function modelBatch() {
  const lists = new Map();
  const M = {
    add(file, piece, t) {
      if (!pieceInfo(file, piece)) return false;
      const k = file + '/' + piece;
      if (!lists.has(k)) lists.set(k, { file, piece, items: [] });
      lists.get(k).items.push(t);
      return true;
    },
    flush(scene, { shadow = true } = {}) {
      const group = new THREE.Group(); group.name = 'modelos3d';
      const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
      for (const { file, piece, items } of lists.values()) {
        const root = pieceInfo(file, piece).proto;
        root.updateMatrixWorld(true);
        // bloques por zonas de 64 m para que la cámara descarte los que no ve
        const zones = new Map();
        for (const it of items) { const zk = Math.floor((it.x + 128) / 64) + ',' + Math.floor((it.z + 128) / 64); if (!zones.has(zk)) zones.set(zk, []); zones.get(zk).push(it); }
        for (const zl of zones.values()) root.traverse((o) => {
          if (!o.isMesh) return;
          const im = new THREE.InstancedMesh(o.geometry, o.material, zl.length);
          zl.forEach((it, i) => {
            E.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
            Mx.compose(P.set(it.x, it.y, it.z), Q.setFromEuler(E), S.set(it.h, it.h * (it.sy || 1), it.h)).multiply(o.matrixWorld);
            im.setMatrixAt(i, Mx);
          });
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = shadow; im.receiveShadow = true;
          im.computeBoundingSphere();
          group.add(im);
        });
      }
      scene.add(group);
      return group;
    },
  };
  return M;
}

// huella (medio ancho en x y z del mundo) de una pieza de altura h girada ry
export function footprint(info, h, ry) {
  const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
  return { hx: (info.w * c + info.d * s) * h / 2, hz: (info.w * s + info.d * c) * h / 2 };
}
// centro real de la pieza (la pieza normalizada puede no estar centrada en su caja si sobresale algo)
export function centerOf(info, h, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return { ox: (info.cx * c + info.cz * s) * h, oz: (-info.cx * s + info.cz * c) * h };
}
// suelo más bajo y más alto bajo una huella
export function groundSpan(x, z, hx, hz) {
  let lo = 1e9, hi = -1e9;
  for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) { const y = terrainH(x + a * hx, z + b * hz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return { lo, hi };
}

/* Casa de modelo en una parcela de K.house.
   opts: file, piece ('casa'), H (altura real en metros), doorYaw (giro que lleva la puerta del modelo a +z),
         solidK (fracción de la huella que es cuerpo), deck (altura relativa de la terraza, si la tiene: se puede subir
         y allí espera una persona), sink (m que se hunde para asentar el zócalo), fit (escala mínima admitida) */
export function modelHouse(K, M, opts, slot) {
  const info = pieceInfo(opts.file, opts.piece || 'casa');
  if (!info) return null;
  const { x, z, w = 8, d = 7, facing = 0, zone = 'casa' } = slot;
  const ry = facing + (opts.doorYaw || 0);
  let h = opts.H;
  // escala uniforme: si la parcela es más pequeña que la casa, se reduce un poco (nunca por debajo de `fit`)
  const f0 = footprint(info, h, ry);
  const k = Math.max(opts.fit ?? 0.8, Math.min(1, (w / 2) / f0.hx, (d / 2) / f0.hz));
  h *= k;
  const f = footprint(info, h, ry), co = centerOf(info, h, ry);
  const span = groundSpan(x, z, f.hx, f.hz);
  const g = slot.base != null ? Math.min(slot.base, span.hi) : span.hi;
  const y = Math.min(g, span.lo + 0.6) - (opts.sink ?? 0.15);   // asienta el zócalo: sin flotar en las pendientes
  // rx/rz: casa ladeada (p. ej., dañada por el terremoto)
  M.add(opts.file, opts.piece || 'casa', { x: x - co.ox, y, z: z - co.oz, h, ry, rx: slot.rx || 0, rz: slot.rz || 0 });
  const sk = opts.solidK ?? 0.9, top = y + h * (opts.solidTop ?? 0.92);
  const sx = f.hx * sk, sz = f.hz * sk;
  let roofY = top;
  if (opts.deck) {
    // terraza sobre pilotes: losa transitable a la altura de la terraza y la cabaña encima, más estrecha
    const dy = y + h * opts.deck;
    K.solid(x - sx, x + sx, y - 1, dy, z - sz, z + sz, 'building');
    const cw = opts.cabin ?? 0.62;
    K.solid(x - sx * cw, x + sx * cw, dy, top, z - sz * cw, z + sz * cw, 'building');
    const ex = Math.sin(facing), ez = Math.cos(facing); // borde delantero de la terraza
    K.cand('balcony', x + ex * sx * 0.82, dy + 0.02, z + ez * sz * 0.82, { zone });
  } else {
    K.solid(x - sx, x + sx, y - 1, top, z - sz, z + sz, 'building');
  }
  // persona a rescatar junto a la puerta (sustituye a la de la azotea de la casa de cajas)
  if (slot.roofCand !== false) {
    const ex = Math.sin(facing), ez = Math.cos(facing), dist = (Math.abs(ex) * sx + Math.abs(ez) * sz) + 2.2;
    const px = x + ex * dist, pz = z + ez * dist;
    K.cand('street', px, terrainH(px, pz), pz, { zone, type: 'ground' });
  }
  const b = { x, z, w: sx * 2, d: sz * 2, h: top - g, roofY, kind: zone, solid: null, model: opts.file };
  K.buildings.push(b);
  return b;
}

// Sustituye K.house por casas de modelo mientras dura `fn` (el resto de la construcción del mundo no cambia)
export function withModelHouses(K, M, opts, fn) {
  const prev = K.house;
  if (!pieceInfo(opts.file, opts.piece || 'casa')) return fn(); // modelo no cargado: el mundo queda como antes
  K.house = (slot) => modelHouse(K, M, opts, slot) || prev(slot);
  try { return fn(); } finally { K.house = prev; }
}

// Giro que alinea el eje largo de una pieza (en planta) con el eje x
function longYawOf(obj) {
  const pts = [], v = new THREE.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; const st = Math.max(1, Math.floor(P.count / 2000)); for (let i = 0; i < P.count; i += st) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pts.push([v.x, v.z]); } });
  let mx = 0, mz = 0; pts.forEach((p) => { mx += p[0]; mz += p[1]; }); mx /= pts.length; mz /= pts.length;
  let sxx = 0, szz = 0, sxz = 0; pts.forEach(([a, b]) => { sxx += (a - mx) ** 2; szz += (b - mz) ** 2; sxz += (a - mx) * (b - mz); });
  return 0.5 * Math.atan2(2 * sxz, sxx - szz); // ángulo del eje principal respecto a x (en el plano x-z)
}

/* Pieza de modelo asentada en el suelo (sin flotar ni enterrarse más de `sink`), en el lote M, con caja de colisión
   ajustada a su cuerpo (solidK: fracción de la huella; topK: fracción de la altura) salvo que solid === false.
   Devuelve { x, z, hx, hz, y, h } o null si el modelo no está cargado. */
export function placeModel(K, M, file, piece, { x, z, h, ry = 0, rx = 0, rz = 0, sink = 0.15, solidK = 0.8, topK = 0.95, solid = true, tag = 'mundo', y = null }) {
  const info = pieceInfo(file, piece);
  if (!info) return null;
  const f = footprint(info, h, ry), co = centerOf(info, h, ry);
  const span = groundSpan(x, z, f.hx * 0.8, f.hz * 0.8);
  const gy = y ?? (span.lo - sink);
  M.add(file, piece, { x: x - co.ox, y: gy, z: z - co.oz, h, ry, rx, rz });
  if (solid) K.solid(x - f.hx * solidK, x + f.hx * solidK, gy - 1, gy + h * topK, z - f.hz * solidK, z + f.hz * solidK, tag);
  return { x, z, hx: f.hx, hz: f.hz, y: gy, h };
}
// medio ancho de la huella de una pieza de altura h (para buscar sitio antes de colocarla)
export function halfSize(file, piece, h, ry = 0) { const i = pieceInfo(file, piece); if (!i) return null; const f = footprint(i, h, ry); return Math.max(f.hx, f.hz); }

/* Puente de modelo (p. ej., PUENTE_CAMP_FIRE) entre dos orillas: el eje largo de la pieza (x del modelo) va de
   (x0, z0) a (x1, z1). El tablero transitable sigue el ARCO REAL del modelo: se mide la altura del tablero en la franja
   central de la pieza (por vértices) y se colocan losas de colisión a esa altura, más las barandillas a los lados.
   Devuelve { h, y, deck(t) } o null si el modelo no está cargado. */
export function modelBridge(K, M, { file, piece = 'puente', x0, z0, x1, z1, extra = 1.06, name = 'puente', bins = 40, sink = 0, sy = 1, baseY = null, stairs = null }) {
  const info = pieceInfo(file, piece);
  if (!info) return null;
  const len = Math.hypot(x1 - x0, z1 - z0) * extra, h = len / info.w;
  const ux = (x1 - x0) / Math.hypot(x1 - x0, z1 - z0), uz = (z1 - z0) / Math.hypot(x1 - x0, z1 - z0);
  const ry = Math.atan2(-uz, ux);                       // x del modelo → dirección del puente
  // perfil del tablero (pieza normalizada): máximo de y en la franja central, por tramos a lo largo de x
  const prof = new Array(bins).fill(-1), v = new THREE.Vector3(), root = info.proto;
  root.updateMatrixWorld(true);
  const xa = info.cx - info.w / 2, band = info.d * 0.16;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      if (Math.abs(v.z - info.cz) > band) continue;
      const b = Math.min(bins - 1, Math.max(0, Math.floor(((v.x - xa) / info.w) * bins)));
      if (v.y > prof[b]) prof[b] = v.y;
    }
  });
  for (let b = 0; b < bins; b++) if (prof[b] < 0) { let l = b, r = b; while (l > 0 && prof[l] < 0) l--; while (r < bins - 1 && prof[r] < 0) r++; prof[b] = Math.max(prof[l], prof[r], 0); }
  // altura: los extremos del tablero quedan a ras de las orillas
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const endY = (terrainH(x0, z0) + terrainH(x1, z1)) / 2;
  const y = baseY ?? (endY - ((prof[0] + prof[bins - 1]) / 2) * h * sy - sink);
  const hy = h * sy;                                     // sy < 1: puente más bajo (arcos a la vista sin enterrarlo)
  const co = centerOf(info, h, ry);
  M.add(file, piece, { x: cx - co.ox, y, z: cz - co.oz, h, ry, sy });
  // losas del tablero y barandillas
  const W = info.d * h, half = W * 0.36, seg = len / bins;
  for (let b = 0; b < bins; b++) {
    const t = -len / 2 + (b + 0.5) * seg, px = cx + ux * t, pz = cz + uz * t, top = y + prof[b] * hy;
    const ex = Math.abs(ux) * seg / 2 + Math.abs(uz) * half, ez = Math.abs(uz) * seg / 2 + Math.abs(ux) * half;
    K.solid(px - ex, px + ex, top - 0.6, top, pz - ez, pz + ez, 'bridge');
    for (const s of [-1, 1]) {
      const rx = px - uz * s * (half + 0.15), rz = pz + ux * s * (half + 0.15);
      const rex = Math.abs(ux) * seg / 2 + Math.abs(uz) * 0.15, rez = Math.abs(uz) * seg / 2 + Math.abs(ux) * 0.15;
      if (b > 1 && b < bins - 2) K.solid(rx - rex, rx + rex, top, top + 1.0, rz - rez, rz + rez, 'rail');
    }
  }
  for (const k of [0.3, 0.5, 0.7]) { const b = Math.floor(k * bins), t = -len / 2 + (b + 0.5) * seg; K.cand('bridge', cx + ux * t, y + prof[b] * hy + 0.02, cz + uz * t, { zone: name }); }
  // escalones de piedra en cada extremo, del tablero hasta el suelo (cuando el puente queda más alto que la orilla)
  if (stairs) for (const [b, dir] of [[0, -1], [bins - 1, 1]]) {
    const top = y + prof[b] * hy;
    for (let k = 1; k <= 12; k++) {
      const t = dir * (len / 2 + (k - 0.5) * 0.65), px = cx + ux * t, pz = cz + uz * t;
      const g = terrainH(px, pz), sy1 = top - (k - 0.5) * 0.38;
      if (sy1 <= g + 0.05) break;
      const w = half * 2.1, ex = Math.abs(ux) * 0.65 + Math.abs(uz) * w, ez = Math.abs(uz) * 0.65 + Math.abs(ux) * w;
      K.box(px, g - 0.4, pz, ex, sy1 - g + 0.4, ez, stairs, { tag: 'step' });
    }
  }
  return { h, y, len, top: y + Math.max(...prof) * hy };
}

// ¿Cabe una planta de radio r en (x, z)? Sin sólidos, puntos de rescate, sitios de obstáculos ni carteles encima.
export function clearSpot(K, x, z, r, minC = 3) {
  const g = terrainH(x, z);
  if ([...K.cands, ...(K.sites || []), ...(K.signs || [])].some((c) => Math.hypot(c.x - x, c.z - z) < minC + r * 0.5)) return false;
  return !K.solids.some((s) => s.x0 < x + r && s.x1 > x - r && s.z0 < z + r && s.z1 > z - r && s.y1 > g + 0.3);
}
