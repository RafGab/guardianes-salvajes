import { mkSplashFront, churn } from '../eventos.js';
import * as THREE from 'three';
import { propPiece } from '../props.js';
import { terrainH, CFG } from '../terrain.js';

/* ======================================================================
   PIEZAS DE LAS MAQUETAS DE MUNDO (carpeta MUNDOS) INTEGRADAS EN LOS CUATRO MUNDOS QUE YA EXISTEN
   Las maquetas «MUNDO AGUA», «MUNDO ARENA», «MUNDO LAVA», «MUNDO CAMP FIRE» y «CORAL_AGUA» se separaron en piezas
   (public/models/props/mundos). Aquí se reparten por el tablero de cada mundo sin cambiarlo:
   · lo puramente decorativo va SIN colisión y fuera de las rutas (fuera del tablero, en el cauce del río o en los
     márgenes que inunda el agua);
   · lo sólido que queda dentro del tablero (cabañas, templo, barca…) lleva una caja de colisión ajustada a su cuerpo
     y solo se coloca en huecos libres: lejos de caminos, casas, árboles, personas a rescatar, inicio y refugio.
   Si un modelo no se ha cargado, el mundo queda exactamente como antes.
   ====================================================================== */

const TAU = Math.PI * 2;
const tagOf = 'mundo'; // etiqueta de los sólidos nuevos (las pruebas de accesibilidad los comparan con y sin ellos)

// ¿hueco libre de radio r en (x, z)? sin sólidos (casas, árboles, rocas…), personas a rescatar ni sitios de obstáculos
export function freeSpot(K, x, z, r, { cand = 5, start = 16, safe = 18, extra = null } = {}) {
  if (Math.hypot(x - CFG.START.x, z - CFG.START.z) < start + r) return false;
  if (Math.hypot(x - CFG.SAFE.x, z - CFG.SAFE.z) < safe + r) return false;
  for (const s of (K.allSolids || K.solids)) if (s.x1 > x - r && s.x0 < x + r && s.z1 > z - r && s.z0 < z + r) return false;
  for (const c of K.cands) if (Math.hypot(c.x - x, c.z - z) < r + cand) return false;
  for (const s of K.sites) if (Math.hypot(s.x - x, s.z - z) < r + 3) return false;
  if (extra && !extra(x, z)) return false;
  return true;
}
// pendiente del suelo bajo la pieza (diferencia entre esquinas)
export const slope = (x, z, r) => { const h = [terrainH(x - r, z - r), terrainH(x + r, z - r), terrainH(x - r, z + r), terrainH(x + r, z + r), terrainH(x, z)]; return Math.max(...h) - Math.min(...h); };

// coloca una pieza de `h` metros de alto (pies en y), girada ry; devuelve el modelo o null
export function piece(group, file, name, { x, y, z, h, ry = 0, rx = 0, rz = 0, shadow = true }) {
  const m = propPiece(file, name);
  if (!m) return null;
  m.scale.setScalar(h);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz, 'YXZ');
  m.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = true; } });
  group.add(m);
  return m;
}
// caja de colisión ajustada a la pieza ya colocada (k: fracción de la huella que es cuerpo sólido)
function fitSolid(K, m, k = 0.86, topK = 1) {
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const hx = (s.x / 2) * k, hz = (s.z / 2) * k;
  return K.solid(c.x - hx, c.x + hx, b.min.y - 1, b.min.y + s.y * topK, c.z - hz, c.z + hz, tagOf);
}
// muchas copias de una pieza en una sola llamada de dibujo; list: [{ x, y, z, h, ry, rx?, rz? }]
export function instPiece(group, file, name, list, { shadow = false } = {}) {
  const root = propPiece(file, name);
  if (!root || !list.length) return null;
  root.updateMatrixWorld(true);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    list.forEach((it, i) => {
      E.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
      M.compose(P.set(it.x, it.y, it.z), Q.setFromEuler(E), S.set(it.h, it.h, it.h)).multiply(o.matrixWorld);
      im.setMatrixAt(i, M);
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im); out.push(im);
  });
  return out;
}
// el agua del mundo (su nivel real en cada fotograma)
const waterLevel = (W) => (W && Number.isFinite(W.waterY) ? W.waterY : 0);
// el material brilla con su propia textura (runas, cristales): solo lo claro de la textura se enciende
export function selfGlow(m, color, k) {
  m.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.material.emissive = new THREE.Color(color);
    o.material.emissiveMap = o.material.map || null;
    o.material.emissiveIntensity = k;
  });
}

/* ======================================================================
   MUNDO AGUA · TSUNAMI (Náufora): arrecifes de coral, medusas, la ballena, la ciudad de cúpulas hundida y la ola
   ====================================================================== */
export function decorAgua(K, scene, { riverX = 80, bridgesZ = [-30, 30] } = {}) {
  const group = new THREE.Group(); group.name = 'mundoAgua';
  scene.add(group);
  const rng = K.rng, rr = (a, b) => a + rng.next() * (b - a), mob = K.mobile;
  const ticks = [];
  const solids = K.allSolids || K.solids;
  // Tsunami es también el mundo del menú: se construye antes de descargar sus modelos. Entonces las piezas se
  // colocan después, en cuanto el modelo está cargado (ensure, llamado al empezar la misión).
  let done = false;
  const ensure = () => {
    if (done || !propPiece('coral_agua', 'arrecife_lo')) return;
    done = true;
    K.allSolids = solids; fill(); delete K.allSolids;
  };
  const fill = () => {
  /* ---- ARRECIFES DE CORAL (CORAL_AGUA): fondo del río y márgenes que inunda el tsunami, nunca en calles ni puentes ----
     Sin colisión (decorado): bajo el agua del cauce o en el anillo exterior de la ciudad, que el agua cubre al subir. */
  const reefs = [];
  // el arrecife acaba en una raíz estrecha: se apoya en el punto más bajo de su huella y se hunde una parte de su
  // altura para que asiente en el fondo (en las laderas no parece flotar)
  const seat = (x, z, h) => { const r = h * 0.3; let m = terrainH(x, z); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; m = Math.min(m, terrainH(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return m - h * 0.22; };
  // 1) lecho del río desbordado (x = 80, fondo a −2,6 m): a los lados del cauce, lejos de los puentes y del muelle
  for (let z = -104; z <= 104; z += mob ? 19 : 12) {
    if (bridgesZ.some((b) => Math.abs(z - b) < 9)) continue;
    for (const side of [-1, 1]) {
      if (rng.chance(0.45)) continue;
      const x = riverX + side * rr(3.3, 4.1), zz = z + rr(-2.5, 2.5);
      const h = rr(2.6, 3.6);
      reefs.push({ x, y: seat(x, zz, h) + 0.25, z: zz, h, ry: rr(0, TAU), rx: rr(-0.08, 0.08), rz: rr(-0.08, 0.08) });
    }
  }
  // 2) anillo exterior (fuera de la cuadrícula de calles): grupos de 2-4 corales de tamaños distintos, en huecos libres
  const ring = [];
  for (let k = 0; k < 400 && ring.length < (mob ? 3 : 6); k++) {
    const a = rr(0, TAU), r = rr(100, 110), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) > 109 || Math.abs(x - riverX) < 14 || terrainH(x, z) > 3.2) continue;
    if (ring.some((p) => Math.hypot(p[0] - x, p[1] - z) < 18) || !freeSpot(K, x, z, 4, { cand: 6 })) continue;
    ring.push([x, z]);
    const n = 2 + (rng.chance(0.3) ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const px = x + rr(-3, 3), pz = z + rr(-3, 3);
      const h = i === 0 ? rr(3.4, 4.6) : rr(1.8, 2.8);
      reefs.push({ x: px, y: seat(px, pz, h), z: pz, h, ry: rr(0, TAU), rx: rr(-0.1, 0.1), rz: rr(-0.1, 0.1) });
    }
  }
  // 3) fuera del tablero, en las laderas que bajan al mar: arrecifes grandes que asoman cuando sube el agua
  for (let k = 0; k < (mob ? 4 : 7); k++) {
    const a = (k / (mob ? 4 : 7)) * TAU + rr(-0.15, 0.15), r = rr(116, 124), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x - riverX) < 16) continue;
    const h = rr(3.5, 6);
    reefs.push({ x, y: seat(x, z, h), z, h, ry: rr(0, TAU) });
  }
  // un bloque de instancias por zona (cauce norte/sur y cada cuadrante) para que la cámara descarte los que no ve
  const zones = {};
  for (const r of reefs) { const k = Math.abs(r.x - riverX) < 8 ? 'rio' + (r.z < 0 ? 'N' : 'S') : (r.x < 0 ? 'O' : 'E') + (r.z < 0 ? 'N' : 'S'); (zones[k] = zones[k] || []).push(r); }
  for (const list of Object.values(zones)) instPiece(group, 'coral_agua', 'arrecife_lo', list, { shadow: false });

  /* ---- MEDUSAS bioluminiscentes: flotan a flor de agua en el canal del río desbordado (entre los puentes y lejos de
     las barcas), suben con la crecida y laten con luz propia. Solo decorado: sin colisión ni daño. ---- */
  const jellies = [];
  const boatsZ = [-46, -12, 16, 46];
  for (let k = 0, tries = 0; k < (mob ? 4 : 9) && tries < 200; tries++) {
    const z = rr(-100, 100);
    if (bridgesZ.some((b) => Math.abs(z - b) < 7) || boatsZ.some((b) => Math.abs(z - b) < 7) || jellies.some((j) => Math.abs(j.m.position.z - z) < 9)) continue;
    const m = piece(group, 'mundo_agua', k % 3 === 2 ? 'medusa_b' : 'medusa_a', { x: riverX + rr(-2.6, 2.6), y: 0, z, h: rr(1.1, 1.7), ry: rr(0, TAU), shadow: false });
    if (!m) break;
    selfGlow(m, 0x6fe8ff, 0.7);
    jellies.push({ m, ph: rr(0, TAU), sp: rr(0.5, 0.9), y0: rr(-0.55, -0.3), x0: m.position.x, z0: z });
    k++;
  }
  ticks.push((dt, t, W) => {
    const wl = waterLevel(W);
    for (const j of jellies) {
      const p = Math.sin(t * j.sp + j.ph);
      j.m.position.y = wl + j.y0 + p * 0.18;
      j.m.position.z = j.z0 + Math.sin(t * 0.13 + j.ph) * 2.5; // deriva lenta con la corriente
      j.m.scale.y = j.m.scale.x * (1 + 0.1 * Math.sin(t * j.sp * 2.4 + j.ph)); // latido de la campana
      j.m.rotation.y += dt * 0.08;
    }
  });

  /* ---- LA BALLENA: nada alrededor de la ciudad de cúpulas hundida, al norte, y salta tan alto que se la ve por
     encima de las colinas que rodean la ciudad inundada ---- */
  const CITY = { x: -70, z: -205 };
  const whale = piece(group, 'mundo_agua', 'ballena', { x: CITY.x, y: -30, z: CITY.z, h: 11, shadow: false });
  if (whale) {
    const body = alignLong(whale); // el modelo viene inclinado: su eje largo se orienta hacia delante
    let jumpT = 4, dur = 7;
    const R = 62;
    ticks.push((dt, t, W) => {
      const wl = waterLevel(W);
      const a = t * 0.045, x = CITY.x + Math.cos(a) * R, z = CITY.z + Math.sin(a) * R;
      jumpT -= dt;
      if (jumpT < -dur) jumpT = 12 + Math.random() * 8;
      const k = jumpT < 0 ? -jumpT / dur : 0; // 0 → 1 durante el salto
      const arc = k > 0 ? Math.sin(k * Math.PI) : 0;
      body.visible = k > 0;
      body.position.set(x, wl - 8 + arc * 40, z);
      body.rotation.set(0, -a + Math.PI, 0); // tangente a la circunferencia (sentido de avance)
      body.rotateX(Math.cos(k * Math.PI) * 0.9); // sube de morro y cae de cola
      body.rotateZ(arc * 0.35);
    });
  }

  /* ---- CIUDAD DE CÚPULAS HUNDIDA (MUNDO AGUA): asoma del mar al norte, detrás del refugio, y se hunde con la crecida ---- */
  const city = piece(group, 'mundo_agua', 'ciudad', { x: -70, y: -11, z: -205, h: 38, ry: 0.5, shadow: false });
  if (city) selfGlow(city, 0x2a9ad8, 0.12);

  /* ---- LA OLA DEL TSUNAMI: al llegar la marejada (surgeAt) una gran ola avanza por el mar del este y rompe contra
     las colinas, fuera del tablero. Solo es imagen: no empuja ni cambia el agua del juego (la crecida sigue igual). ---- */
  const wave = makeWave();
  group.add(wave.mesh);
  ticks.push((dt, t, W) => wave.update(W));
  };
  ensure();
  return { group, ensure, tick: (dt, t, cam, pl, W) => { for (const f of ticks) f(dt, t, W); } };
}

// Coloca el eje largo del modelo a lo largo de −Z local (avance) y devuelve el grupo que hay que mover
export function alignLong(m) {
  const parent = m.parent, holder = new THREE.Group();
  parent.add(holder);
  m.updateMatrixWorld(true);
  // componente principal de los vértices (en el espacio del modelo colocado)
  const pts = [];
  const v = new THREE.Vector3();
  m.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; const st = Math.max(1, Math.floor(P.count / 1500)); for (let i = 0; i < P.count; i += st) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).clone()); });
  const c = new THREE.Vector3(); pts.forEach((p) => c.add(p)); c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j]; }
  let ax = new THREE.Vector3(1, 1, 1).normalize();
  for (let it = 0; it < 40; it++) { const n = new THREE.Vector3(C[0] * ax.x + C[1] * ax.y + C[2] * ax.z, C[3] * ax.x + C[4] * ax.y + C[5] * ax.z, C[6] * ax.x + C[7] * ax.y + C[8] * ax.z); ax = n.normalize(); }
  // la cabeza es el extremo más grueso
  let thick = [0, 0], cnt = [0, 0];
  const proj = pts.map((p) => p.clone().sub(c).dot(ax));
  const lo = Math.min(...proj), hi = Math.max(...proj);
  pts.forEach((p, i) => { const f = (proj[i] - lo) / (hi - lo); const side = f < 0.3 ? 0 : f > 0.7 ? 1 : -1; if (side < 0) return; const r = p.clone().sub(c).sub(ax.clone().multiplyScalar(proj[i])).length(); thick[side] += r; cnt[side]++; });
  if (thick[0] / Math.max(1, cnt[0]) > thick[1] / Math.max(1, cnt[1])) ax.negate(); // ax apunta a la cabeza
  // la pieza se recoloca dentro del grupo: centro en el origen y cabeza hacia −Z
  const q = new THREE.Quaternion().setFromUnitVectors(ax, new THREE.Vector3(0, 0, -1));
  const keep = new THREE.Group(); keep.quaternion.copy(q); holder.add(keep);
  parent.remove(m); keep.add(m);
  m.position.sub(c); // (la escala del modelo ya está en m)
  // nivelar: el eje secundario más ancho (aletas y cola) queda horizontal
  return holder;
}

// Gran ola de tsunami (cresta curva con espuma) que avanza desde el mar del este
export function makeWave() {
  const L = 420, NS = 90, NP = 14;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((NS + 1) * (NP + 1) * 3), col = new Float32Array((NS + 1) * (NP + 1) * 3), idx = [];
  const prof = []; // perfil de la ola: frente cóncavo que se curva hacia delante en la cresta (x hacia la costa = −x)
  for (let j = 0; j <= NP; j++) { const f = j / NP; prof.push([-Math.sin(f * Math.PI * 0.82) * 0.55 + f * 0.25 - 0.1 * f * f, Math.pow(f, 0.8)]); }
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= NP; j++) {
    const k = (i * (NP + 1) + j);
    const f = j / NP, foam = f > 0.78 ? (f - 0.78) / 0.22 : 0;
    const c = new THREE.Color(0x0f5a6a).lerp(new THREE.Color(0x3fb0b8), f).lerp(new THREE.Color(0xeaf8ff), foam);
    col.set([c.r, c.g, c.b], k * 3);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NP; j++) { const a = i * (NP + 1) + j, b = a + NP + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 2;
  const surgeAt = CFG.SURGE_T ?? 120;
  // masa de agua del tsunami con el modelo AGUA_SALPICADURA: una fila de salpicaduras enormes que avanza con el frente
  let big = null;
  const holder = new THREE.Group(); holder.add(mesh);
  const update = (W) => {
    const mt = W ? W.missionT : 0, k = (mt - (surgeAt - 14)) / 22; // 0 → 1: aparece, avanza, crece y rompe
    if (!(k > 0 && k < 1)) { mesh.visible = false; if (big) big.visible = false; return; }
    mesh.visible = true;
    const wl = waterLevel(W);
    const front = 330 - 185 * Math.min(1, k / 0.72);            // del horizonte a la costa este (x ≈ 145)
    const H = (k < 0.72 ? 10 + 32 * (k / 0.72) : 42 * (1 - (k - 0.72) / 0.28 * 0.85)); // crece y luego se desploma
    const lean = k < 0.72 ? 1 : 1 + (k - 0.72) * 3;               // al romper, la cresta se vuelca hacia delante
    mat.opacity = 0.9 * Math.min(1, k / 0.08, (1 - k) / 0.12);
    const p = geo.attributes.position.array;
    for (let i = 0; i <= NS; i++) {
      const z = -L / 2 + (i / NS) * L, bend = (z / (L / 2)) ** 2 * 40;   // frente curvo (los extremos van más atrás)
      const hz = H * (1 - 0.55 * (z / (L / 2)) ** 2) * (0.9 + 0.1 * Math.sin(z * 0.05 + mt));
      for (let j = 0; j <= NP; j++) {
        const [px, py] = prof[j];
        const kk = (i * (NP + 1) + j) * 3;
        p[kk] = front + bend + px * hz * lean; p[kk + 1] = wl - 1 + py * hz; p[kk + 2] = z;
      }
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    if (!big) {                                              // dos filas intercaladas: masa de agua continua
      const a = mkSplashFront(L * 0.72, 1, 18), b = mkSplashFront(L * 0.68, 0.72, 19);
      if (a && b) { big = new THREE.Group(); b.position.x = -9; big.add(a, b); big.userData.parts = [...a.userData.parts, ...b.userData.parts]; holder.add(big); }
    }
    if (big) {
      big.visible = true; big.position.set(front - 4, wl - 1, 0); big.scale.set(1 + H * 0.02, H * 0.85, 1);
      churn(big, mt * 0.5);
      mesh.visible = k > 0.05; mat.opacity *= 0.55;           // la cortina de fondo queda tenue detrás de la espuma
    }
  };
  return { mesh: holder, update };
}

/* ======================================================================
   MUNDO ARENA · HABOOB: templo en ruinas, palmeras del oasis, la barca varada y el muro de arena
   ====================================================================== */
export function decorArena(K, scene, { OASIS, clear }) {
  const group = new THREE.Group(); group.name = 'mundoArena';
  scene.add(group);
  const rng = K.rng, rr = (a, b) => a + rng.next() * (b - a);
  const ticks = [];
  const quarter = () => Math.floor(rng.next() * 4) * (Math.PI / 2);
  const spot = (x0, x1, z0, z1, r, maxSlope, test) => {
    for (let k = 0; k < 500; k++) {
      const x = rr(x0, x1), z = rr(z0, z1);
      if (slope(x, z, r) > maxSlope) continue;
      if (freeSpot(K, x, z, r, { cand: 6, extra: test })) return [x, z];
    }
    return null;
  };

  // TEMPLO del desierto en ruinas (la pieza en cruz de la maqueta): en el anillo de dunas gigantes, medio enterrado.
  // Sólido: una caja con la forma de su cuerpo (no se entra; los bordes bajos se pueden trepar).
  const tp = spot(4, 24, -124, -104, 13, 4.5, clear) || spot(-104, -80, 60, 100, 13, 5, clear) || spot(70, 100, 70, 100, 13, 5, clear);
  if (tp) {
    const g = Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => terrainH(tp[0] + a * 11, tp[1] + b * 11)));
    const m = piece(group, 'mundo_arena', 'templo', { x: tp[0], y: g - 1.1, z: tp[1], h: 6.5, ry: quarter() });
    if (m) fitSolid(K, m, 0.78, 0.55);
  }
  // El patio de mosaicos de la maqueta se retiró (se veía como un bloque de arena liso). Se conserva su tirada de azar
  // para que el resto del decorado no cambie de sitio.
  if (spot(-100, -60, -100, -60, 8, 3.5, clear) || spot(60, 100, 20, 60, 8, 3.5, clear)) quarter();
  // PALMERAS EN JARDINERA (maqueta): tres grupos en el borde del oasis (decorado, sin colisión, fuera de la pista)
  const palms = [];
  for (let k = 0; k < 400 && palms.length < 3; k++) {
    const a = rr(0, TAU), r = rr(15, 21), x = OASIS.x + Math.cos(a) * r, z = OASIS.z + Math.sin(a) * r;
    if (palms.some(([px, pz]) => Math.hypot(px - x, pz - z) < 14)) continue;
    if (slope(x, z, 3) > 1.5 || !freeSpot(K, x, z, 3.5, { cand: 4, extra: clear })) continue;
    const m = piece(group, 'mundo_arena', 'palmeras', { x, y: terrainH(x, z) - 0.35, z, h: rr(5.5, 7), ry: rr(0, TAU) });
    if (m) palms.push([x, z]);
  }
  // BARCA VARADA en la arena, junto a un cauce seco (sólida, ajustada a su casco)
  const bp = spot(-90, 90, -90, 90, 5, 1.6, (x, z) => clear(x, z) && Math.hypot(x, z) > 55);
  if (bp) {
    const m = piece(group, 'mundo_arena', 'barca', { x: bp[0], y: terrainH(bp[0], bp[1]) - 0.45, z: bp[1], h: 2.3, ry: rr(0, TAU), rz: 0.08 });
    if (m) fitSolid(K, m, 0.8, 0.85);
  }

  /* ---- MURO DEL HABOOB: la gran pared de arena avanza por el horizonte, fuera del tablero (no tapa el recorrido) ---- */
  const wall = makeHaboob();
  group.add(wall.mesh);
  ticks.push((dt, t) => wall.update(t));
  return { group, tick: (dt, t) => { for (const f of ticks) f(dt, t); } };
}

function makeHaboob() {
  const R = 330, H = 120, arc = Math.PI * 0.95;
  const geo = new THREE.CylinderGeometry(R, R, H, 96, 8, true, -arc / 2, arc);
  geo.translate(0, H / 2 - 6, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(0xb7824a) }, uTop: { value: new THREE.Color(0xd9ac72) } },
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT; uniform vec3 uCol, uTop; varying vec2 vUv; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec2 p = vec2(vUv.x*26., vUv.y*3.2);
        float billow = fbm(p + vec2(-uT*0.05, -uT*0.08)) * 0.75 + fbm(p*2.3 + vec2(uT*0.03, -uT*0.12)) * 0.35;
        float top = 0.55 + 0.35 * fbm(vec2(vUv.x*14. - uT*0.02, 1.0));          // borde superior en coliflor
        float a = smoothstep(top, top - 0.22, vUv.y) * smoothstep(0.0, 0.06, vUv.y);
        a *= smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);         // extremos difuminados
        a *= 0.55 + 0.45 * billow;
        vec3 c = mix(uCol * 0.75, uTop, clamp(vUv.y * 1.3 + billow * 0.3, 0., 1.));
        gl_FragColor = vec4(c, a * 0.82);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -1;
  const update = (t) => {
    mat.uniforms.uT.value = t;
    // avanza y retrocede muy despacio por el horizonte (entre 300 y 360 m) mientras gira
    const s = 0.92 + 0.1 * Math.sin(t * 0.03);
    mesh.scale.set(s, 1, s);
    mesh.rotation.y = 0.6 + t * 0.006;
  };
  return { mesh, update };
}

/* ======================================================================
   MUNDO LAVA · VOLCÁN (Cenizara): plataformas rituales de runas flotando sobre la lava y fortalezas de agujas de roca
   ====================================================================== */
export function decorLava(K, scene, { volc }) {
  const group = new THREE.Group(); group.name = 'mundoLava';
  scene.add(group);
  const ticks = [];
  // FORTALEZAS DE AGUJAS NEGRAS (maqueta): a los flancos del volcán, fuera del tablero, con el brillo de la lava
  for (const [x, z, h, ry] of [[-168, -150, 26, 0.4], [172, -132, 22, 2.2], [-176, 40, 18, 1.3]]) {
    const m = piece(group, 'mundo_lava', 'fortaleza', { x, y: terrainH(x, z) - 4, z, h, ry, shadow: false });
    if (m) selfGlow(m, 0xff5a1a, 0.35);
  }
  // CÍRCULOS DE RUNAS: plataformas rituales que levitan sobre la lava a ambos lados del volcán, girando despacio;
  // sus runas laten con luz de magma (lejos del recorrido: solo se ven)
  const rings = [];
  for (const [x, z, h] of [[-124, 14, 13], [126, 13, 12]]) {
    let g = -1e9; // levita unos metros por encima del punto más alto de su sombra (sobre el río de lava, al final del tablero)
    for (let k = 0; k < 9; k++) { const a = (k / 8) * TAU; g = Math.max(g, terrainH(x + Math.cos(a) * h * 0.45 * (k < 8 ? 1 : 0), z + Math.sin(a) * h * 0.45 * (k < 8 ? 1 : 0))); }
    const y = g + 6;
    const m = piece(group, 'mundo_lava', 'circulo', { x, y, z, h, shadow: false });
    if (!m) continue;
    selfGlow(m, 0xff6a20, 0.9);
    const light = new THREE.PointLight(0xff5a1a, 30, 40, 2); light.position.set(x, y + h * 0.75, z); group.add(light);
    rings.push({ m, y, ph: x * 0.01, light });
  }
  ticks.push((dt, t) => {
    for (const r of rings) {
      r.m.position.y = r.y + Math.sin(t * 0.45 + r.ph) * 1.2;
      r.m.rotation.y += dt * 0.06;
      const pulse = 0.85 + 0.35 * Math.sin(t * 1.7 + r.ph * 3);
      r.m.traverse((o) => { if (o.isMesh) o.material.emissiveIntensity = pulse; });
      r.light.intensity = 22 + 14 * Math.sin(t * 1.7 + r.ph * 3);
    }
  });
  void volc;
  return { group, tick: (dt, t) => { for (const f of ticks) f(dt, t); } };
}

/* ======================================================================
   MUNDO CAMP FIRE: cabañas de madera con tejado de piedra, la pagoda, el santuario de la maqueta
   ====================================================================== */
export function decorCampfire(K, scene, { clear }) {
  const group = new THREE.Group(); group.name = 'mundoCampfire';
  scene.add(group);
  const rng = K.rng, rr = (a, b) => a + rng.next() * (b - a);
  const quarter = () => Math.floor(rng.next() * 4) * (Math.PI / 2);
  const placed = [];
  const spot = (r, maxSlope, x0 = -100, x1 = 100, z0 = -100, z1 = 100) => {
    for (let k = 0; k < 900; k++) {
      const x = rr(x0, x1), z = rr(z0, z1);
      if (slope(x, z, r) > maxSlope || placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 22)) continue;
      if (freeSpot(K, x, z, r, { cand: 6, extra: clear })) { placed.push([x, z]); return [x, z]; }
    }
    return null;
  };
  // CABAÑAS (sólidas, caja ajustada al cuerpo; se puede subir a su tejado plano con la cuerda o el piolet como a una casa)
  for (const [name, h] of [['casa_central', 5.6], ['casa_norte', 5.8], ['casa_sur', 5.2], ['pagoda', 6.2]]) {
    const p = spot(4.2, 1.2);
    if (!p) continue;
    const g = Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => terrainH(p[0] + a * 3.5, p[1] + b * 3.5)));
    const ry = quarter();
    if (name === 'casa_sur') continue;   // cabaña borrosa del oeste del río, retirada (el hueco se conserva para que el resto no cambie de sitio)
    const m = piece(group, 'mundo_campfire', name, { x: p[0], y: g - 0.35, z: p[1], h, ry });
    if (m) fitSolid(K, m, 0.74, 0.92);
  }
  // SANTUARIO de piedra (bajo, decorado: se pasa por encima). El árbol de la maqueta se retiró: se veía borroso y con la copa rota
  const sp = spot(2, 0.8);
  if (sp) piece(group, 'mundo_campfire', 'santuario', { x: sp[0], y: terrainH(sp[0], sp[1]) - 0.15, z: sp[1], h: 1.1, ry: rr(0, TAU) });
  for (let i = 0; i < 6; i++) { if (!spot(2.2, 1.4)) break; rr(7, 9.5); rr(0, TAU); }   // hueco de aquellos árboles: el resto no cambia de sitio
  return { group };
}
