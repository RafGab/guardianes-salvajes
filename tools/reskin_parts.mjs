// Pesos de piel guiados por la SEGMENTACIÓN de Tripo: cada vértice de la malla de juego solo puede moverse con los
// huesos de su pieza (y de las piezas vecinas con las que se articula). Malla, textura, esqueleto y animaciones intactos.
// Uso: node reskin_parts.mjs JUEGO.glb SEGMENTADO.glb SALIDA.glb CONFIG.json [--report]
//   CONFIG (tools/reskin/NOMBRE.json): qué huesos puede usar cada pieza de la segmentación ("parts"), su nombre
//   ("names"), la primitiva del juego que se reasigna ("prim", 0 por defecto; Kyra: solo el cuerpo, sus colas no) y,
//   si el modelo del juego cambió de pose respecto al original segmentado, qué piezas girar y cómo ("posePieces", Nilo:
//   los brazos, bajados 1,2 rad desde la pose T con tools/bakepose.mjs). --report: solo el informe, con los huesos dominantes de
//   cada pieza según los pesos actuales (sirve para escribir la configuración).
// Dependencias (fuera del juego): npm i @gltf-transform/core @gltf-transform/extensions meshoptimizer
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [, , gamePath, segPath, outPath, cfgPath, flag] = process.argv;
const CFG = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// --- piezas del modelo segmentado (rejilla para el vecino más cercano) ---
const seg = await io.read(segPath);
const C = 0.01, grid = new Map(), parts = []; const key = (a, b, c) => `${a},${b},${c}`;
for (const nd of seg.getRoot().listNodes()) {
  const m = nd.getMesh(); if (!m) continue;
  const pid = +nd.getName().replace('tripo_part_', ''); const P = m.listPrimitives()[0].getAttribute('POSITION').getArray().slice(); parts[pid] = P;
  // piezas que el modelo de juego tiene en otra pose (Nilo: brazos bajados 1,2 rad desde la pose T con tools/bakepose.mjs):
  // se giran enteras sobre el hombro, sobre el eje Z, para que coincidan con la malla del juego
  for (const pp of CFG.posePieces || []) if (pp.pieces.includes(pid)) {
    const [px, py] = pp.pivot, c = Math.cos(pp.angle), sn = Math.sin(pp.angle);
    for (let v = 0; v < P.length; v += 3) { const dx = P[v] - px, dy = P[v + 1] - py; P[v] = px + dx * c - dy * sn; P[v + 1] = py + dx * sn + dy * c; }
  }
  for (let v = 0; v < P.length; v += 3) { const k = key(Math.floor(P[v] / C), Math.floor(P[v + 1] / C), Math.floor(P[v + 2] / C)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(pid, v); }
}
const nearestPart = (x, y, z) => {
  const cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C); let best = 1e9, bp = -1;
  for (let r = 1; r <= 10 && bp < 0; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
    const L = grid.get(key(cx + a, cy + b, cz + c)); if (!L) continue;
    for (let k = 0; k < L.length; k += 2) { const P = parts[L[k]], v = L[k + 1]; const d = (P[v] - x) ** 2 + (P[v + 1] - y) ** 2 + (P[v + 2] - z) ** 2; if (d < best) { best = d; bp = L[k]; } }
  }
  return [bp, Math.sqrt(best)];
};

// --- modelo del juego ---
const doc = await io.read(gamePath);
const root = doc.getRoot();
const skin = root.listSkins()[0], joints = skin.listJoints(), names = joints.map((j) => j.getName());
const ibm = skin.getInverseBindMatrices().getArray();
const prim = root.listMeshes()[0].listPrimitives()[CFG.prim || 0];
const POS = prim.getAttribute('POSITION'), JA = prim.getAttribute('JOINTS_0'), WA = prim.getAttribute('WEIGHTS_0');
const NV = POS.getCount();
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const bindM = joints.map((j, i) => mul(j.getWorldMatrix(), Array.from(ibm.slice(i * 16, i * 16 + 16))));
const jointPos = joints.map((j) => { const m = j.getWorldMatrix(); return [m[12], m[13], m[14]]; });
const p = [0, 0, 0], jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
const rest = new Float32Array(NV * 3), lab = new Int16Array(NV), labD = new Float32Array(NV); let maxD = 0;
for (let v = 0; v < NV; v++) {
  POS.getElement(v, p); JA.getElement(v, jj); WA.getElement(v, ww);
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < 4; k++) { if (!ww[k]) continue; const M = bindM[jj[k]]; x += ww[k] * (M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]); y += ww[k] * (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]); z += ww[k] * (M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]); }
  rest.set([x, y, z], v * 3);
  const [pid, d] = nearestPart(x, y, z); lab[v] = pid; labD[v] = pid < 0 ? 1e9 : d; if (d <= 0.02) maxD = Math.max(maxD, d);
}
// vértices sin pieza clara (> 2 cm: solo pasa si se cambió la pose de alguna pieza, como los hombros de Nilo): toman la pieza
// mayoritaria de sus vecinos de superficie que sí la tienen, avanzando desde las zonas seguras
{
  const IA0 = prim.getIndices().getArray(), adj = Array.from({ length: NV }, () => []);
  for (let t = 0; t < IA0.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) adj[IA0[t + a]].push(IA0[t + b]);
  const wk = new Map(); for (let v = 0; v < NV; v++) { const k = `${Math.round(rest[v * 3] * 1e4)},${Math.round(rest[v * 3 + 1] * 1e4)},${Math.round(rest[v * 3 + 2] * 1e4)}`; const o = wk.get(k); if (o !== undefined) { adj[v].push(o); adj[o].push(v); } else wk.set(k, v); }
  let unk = []; for (let v = 0; v < NV; v++) if (labD[v] > 0.02) { unk.push(v); lab[v] = -1; }
  const nUnk = unk.length; let pass = 0;
  while (unk.length && pass < 200) {
    pass++; const next = [], set = [];
    for (const v of unk) { const c = {}; for (const u of adj[v]) if (lab[u] >= 0) c[lab[u]] = (c[lab[u]] || 0) + 1; const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; if (best) set.push([v, +best[0]]); else next.push(v); }
    for (const [v, l] of set) lab[v] = l;
    if (!set.length) break; unk = next;
  }
  for (const v of unk) lab[v] = nearestPart(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2])[0]; // islas sueltas: el más cercano
  if (nUnk) console.log(`vértices sin pieza clara: ${nUnk} (asignados por sus vecinos en ${pass} pasadas; sueltos: ${unk.length})`);
}
console.log('vértices', NV, 'distancia máx. a la pieza (vértices con pieza clara)', maxD.toFixed(4));

// --- huesos permitidos por pieza (configuración del personaje) ---
const PARTS = CFG.parts || {}, PNAME = CFG.names || {};
// regiones anatómicas reutilizables (S = lado de la pieza): en la configuración, "ARM_L" o ["HEAD", "pack"]
const REGION = {
  HEAD: ['root', 'spine', 'chest', 'neck', 'head', 'ear_'], COLLAR: ['spine', 'chest', 'neck', 'head', 'clavicle_'],
  TORSO: ['root', 'spine', 'chest', 'neck', 'clavicle_', 'upper_arm_', 'pack'], HIPS: ['root', 'spine', 'thigh_L', 'thigh_R', 'tail_1'],
  TAIL: ['root', 'tail_'], PACK: ['spine', 'chest', 'neck', 'pack'],
  EAR: ['head', 'ear_S_'], WING: ['root', 'spine', 'chest', 'clavicle_S', 'wing_S_'],
  CLAV: ['chest', 'neck', 'clavicle_S', 'upper_arm_S'], SHOULDER: ['chest', 'clavicle_S', 'upper_arm_S', 'forearm_S'],
  ARM: ['chest', 'clavicle_S', 'upper_arm_S', 'forearm_S', 'hand_S'], FOREARM: ['upper_arm_S', 'forearm_S', 'hand_S'], HAND: ['forearm_S', 'hand_S'],
  HIPLEG: ['root', 'spine', 'thigh_S', 'shin_S'], LEG: ['root', 'thigh_S', 'shin_S', 'foot_S'], LEGFULL: ['root', 'thigh_S', 'shin_S', 'foot_S', 'toe_S'],
  LOWERLEG: ['thigh_S', 'shin_S', 'foot_S', 'toe_S'], FOOT: ['shin_S', 'foot_S', 'toe_S'],
  // pieza dudosa entre cadera y brazo colgando: se le dejan los dos (no se fuerza nada)
  MIXED: ['root', 'spine', 'chest', 'thigh_S', 'clavicle_S', 'upper_arm_S', 'forearm_S', 'hand_S'],
};
const expand = (it) => { const m = /^([A-Z]+)(?:_([LR]))?$/.exec(it); if (!m || !REGION[m[1]]) return [it]; return REGION[m[1]].map((b) => b.replace('_S', '_' + (m[2] || ''))); };
for (const pid of Object.keys(PARTS)) { const v = PARTS[pid]; PARTS[pid] = (Array.isArray(v) ? v : [v]).flatMap(expand); if (!PNAME[pid]) PNAME[pid] = (Array.isArray(v) ? v.join('+') : v).toLowerCase(); }
// "auto": los huesos de cada pieza salen de DÓNDE está la pieza respecto al esqueleto (hueso más cercano a cada uno de
// sus vértices), no de los pesos actuales (que son justo lo que se corrige). Cada hueso que esté más cerca de al menos
// el 5 % de la pieza entra con su padre y sus hijos (la articulación con la pieza vecina); "extra" añade huesos.
if (CFG.auto) {
  const parentIdx = joints.map((j) => joints.findIndex((p) => p.listChildren().includes(j)));
  const segs = joints.map((j, i) => { const c = j.listChildren().find((ch) => joints.includes(ch)); return c ? [jointPos[i], jointPos[joints.indexOf(c)]] : null; });
  const dS = (x, y, z, s) => { const [a, b] = s, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]; const l2 = bx * bx + by * by + bz * bz || 1e-12; const t = Math.max(0, Math.min(1, ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / l2)); return Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t); };
  const hist = {};
  for (let v = 0; v < NV; v++) { let best = 1e9, bi = -1; for (let b = 0; b < joints.length; b++) { if (!segs[b]) continue; const d = dS(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2], segs[b]); if (d < best) { best = d; bi = b; } } const h = hist[lab[v]] ||= { n: 0, b: {} }; h.n++; h.b[bi] = (h.b[bi] || 0) + 1; }
  for (const [pid, h] of Object.entries(hist)) {
    if (PARTS[pid]) continue; // pieza configurada a mano
    const set = new Set();
    for (const [b, c] of Object.entries(h.b)) { if (c / h.n < 0.05) continue; const bi = +b; set.add(bi); if (parentIdx[bi] >= 0) set.add(parentIdx[bi]); joints[bi].listChildren().forEach((ch) => { const k = joints.indexOf(ch); if (k >= 0) set.add(k); }); }
    for (const e of (CFG.extra || {})[pid] || []) set.add(names.indexOf(e));
    PARTS[pid] = [...set].map((i) => names[i]);
    if (!PNAME[pid]) PNAME[pid] = 'pieza ' + pid;
    console.log(`  auto pieza ${pid} (${h.n} vért): cerca de`, Object.entries(h.b).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([b, c]) => `${names[b]} ${(c / h.n * 100).toFixed(0)}%`).join(', '), '→ huesos', PARTS[pid].join(' '));
  }
}
const allow = {}; for (let pid = 0; pid < parts.length; pid++) allow[pid] = new Set(); // pieza sin configurar: sin huesos permitidos
for (const [pid, pre] of Object.entries(PARTS)) allow[pid] = new Set(names.map((n, i) => pre.some((s) => n === s || (s.endsWith('_') && n.startsWith(s))) ? i : -1).filter((i) => i >= 0));

// --- informe del rig actual: peso puesto en huesos ajenos a la pieza ---
const rep = {}; let bad = 0;
for (let v = 0; v < NV; v++) {
  JA.getElement(v, jj); WA.getElement(v, ww); let w = 0; const A = allow[lab[v]];
  for (let k = 0; k < 4; k++) if (ww[k] > 0 && !A.has(jj[k])) { w += ww[k]; const r = rep[lab[v]] ||= { n: 0, v: 0, max: 0, bones: {} }; r.bones[names[jj[k]]] = (r.bones[names[jj[k]]] || 0) + ww[k]; }
  if (w > 0.02) { const r = rep[lab[v]]; r.v++; r.max = Math.max(r.max, w); bad++; }
}
console.log(`vértices con >2% de peso en huesos ajenos a su pieza: ${bad} de ${NV}`);
if (flag === '--report') { // huesos dominantes de cada pieza con los pesos actuales
  const dom = {};
  for (let v = 0; v < NV; v++) { JA.getElement(v, jj); WA.getElement(v, ww); const r = dom[lab[v]] ||= { n: 0, b: {} }; r.n++; for (let k = 0; k < 4; k++) if (ww[k] > 0) r.b[names[jj[k]]] = (r.b[names[jj[k]]] || 0) + ww[k]; }
  for (let pid = 0; pid < parts.length; pid++) { const r = dom[pid]; if (!r) { console.log(`  pieza ${pid}: sin vértices del juego`); continue; }
    console.log(`  pieza ${pid} (${PNAME[pid] || '?'}): ${r.n} vért ·`, Object.entries(r.b).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, s]) => `${n} ${(s / r.n * 100).toFixed(0)}%`).join(', ')); }
}
for (const [pid, r] of Object.entries(rep)) if (r.v) console.log(`  ${PNAME[pid]}: ${r.v} vért. (máx ${(r.max * 100).toFixed(0)}%) ←`, Object.entries(r.bones).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, s]) => `${n}:${s.toFixed(0)}`).join(' '));
if (flag === '--report') process.exit(0);

// --- nuevos pesos: se quitan los huesos ajenos; si no queda nada, inversa de la distancia a los huesos permitidos ---
const segOf = joints.map((j, i) => { const c = j.listChildren().find((ch) => joints.includes(ch)); return c ? [jointPos[i], jointPos[joints.indexOf(c)]] : [jointPos[i], jointPos[i]]; });
const dSeg = (x, y, z, s) => { const [a, b] = s, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]; const l2 = bx * bx + by * by + bz * bz || 1e-12; const t = Math.max(0, Math.min(1, ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / l2)); return Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t); };
// borde entre piezas: los vértices a menos de «blend» aristas de otra pieza pueden recibir, al suavizar, los huesos de las
// dos: la unión se dobla en transición gradual y no se abre (p. ej. la cola de Kairo que roza la pierna)
const AV = (() => {
  const IAb = prim.getIndices().getArray(), adj = Array.from({ length: NV }, () => new Set());
  for (let t = 0; t < IAb.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) adj[IAb[t + a]].add(IAb[t + b]);
  const wk = new Map(); for (let v = 0; v < NV; v++) { const k = `${Math.round(rest[v * 3] * 1e4)},${Math.round(rest[v * 3 + 1] * 1e4)},${Math.round(rest[v * 3 + 2] * 1e4)}`; (wk.get(k) || wk.set(k, []).get(k)).push(v); }
  for (const g of wk.values()) for (const v of g) for (const u of g) if (u !== v) adj[v].add(u);
  let ring = Array.from({ length: NV }, (_, v) => new Set([lab[v]]));
  for (let r = 0; r < (CFG.blend ?? 2); r++) { const nx = ring.map((S) => new Set(S)); for (let v = 0; v < NV; v++) for (const u of adj[v]) for (const l of ring[u]) nx[v].add(l); ring = nx; }
  let border = 0; const out = ring.map((S) => { if (S.size > 1) border++; const A = new Set(); for (const l of S) for (const b of allow[l] || []) A.add(b); return A; });
  console.log('vértices de borde entre piezas (al suavizar, huesos de ambas):', border);
  return out;
})();
const NB = joints.length; let W = new Float32Array(NV * NB); let refill = 0;
for (let v = 0; v < NV; v++) {
  JA.getElement(v, jj); WA.getElement(v, ww);
  const A = allow[lab[v]]; let s = 0; // primero solo los huesos de su pieza; el borde se mezcla después, al suavizar
  for (let k = 0; k < 4; k++) if (ww[k] > 0 && A.has(jj[k])) { W[v * NB + jj[k]] += ww[k]; s += ww[k]; }
  if (s < 0.5) { // casi todo su peso era ajeno: se rehace con los huesos de su pieza
    refill++; const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
    for (const b of A) { if (segOf[b][0] === segOf[b][1] && names[b] !== 'root') continue; W[v * NB + b] += (1 - s) / (Math.pow(dSeg(x, y, z, segOf[b]) / 0.05, 3) + 1e-3) * 1e-3; }
  }
}
// suavizado sobre la superficie (vértices soldados por posición), respetando los huesos permitidos de cada vértice
const IA = prim.getIndices().getArray(); const wid = new Int32Array(NV), kmap = new Map(); let NU = 0;
for (let v = 0; v < NV; v++) { const k = `${Math.round(rest[v * 3] * 1e4)},${Math.round(rest[v * 3 + 1] * 1e4)},${Math.round(rest[v * 3 + 2] * 1e4)}`; if (!kmap.has(k)) kmap.set(k, NU++); wid[v] = kmap.get(k); }
const nb = Array.from({ length: NV }, () => new Set());
for (let t = 0; t < IA.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) nb[IA[t + a]].add(IA[t + b]);
const norm = (row) => { let s = 0; for (let b = 0; b < NB; b++) s += row[b]; if (s > 0) for (let b = 0; b < NB; b++) row[b] /= s; };
for (let v = 0; v < NV; v++) norm(W.subarray(v * NB, v * NB + NB));
for (let it = 0; it < (CFG.smooth ?? 3); it++) {
  const nx = new Float32Array(NV * NB);
  for (let v = 0; v < NV; v++) {
    const row = nx.subarray(v * NB, v * NB + NB), A = AV[v], ns = [...nb[v]];
    for (let b = 0; b < NB; b++) row[b] = W[v * NB + b] * 2;
    for (const u of ns) for (let b = 0; b < NB; b++) if (A.has(b)) row[b] += W[u * NB + b] / ns.length;
    for (let b = 0; b < NB; b++) if (!A.has(b)) row[b] = 0;
    norm(row);
  }
  W = nx;
}
// copias de un mismo vértice (costuras de UV) con pesos idénticos: sin grietas
const acc = new Float32Array(NU * NB), cnt = new Int32Array(NU);
for (let v = 0; v < NV; v++) { cnt[wid[v]]++; for (let b = 0; b < NB; b++) acc[wid[v] * NB + b] += W[v * NB + b]; }
const J0 = new Uint8Array(NV * 4), W0 = new Uint8Array(NV * 4);
for (let v = 0; v < NV; v++) {
  const row = acc.subarray(wid[v] * NB, wid[v] * NB + NB); const idx = [...row.keys()].filter((b) => row[b] > 1e-4).sort((a, b) => row[b] - row[a]).slice(0, 4);
  let s = 0; idx.forEach((b) => s += row[b]); let q = 0; idx.forEach((b, k) => { J0[v * 4 + k] = b; W0[v * 4 + k] = Math.round(row[b] / s * 255); q += W0[v * 4 + k]; });
  W0[v * 4] += 255 - q; // pesos de 8 bits normalizados que suman exactamente 1
}
console.log('vértices rehechos con huesos de su pieza:', refill);
const buf = root.listBuffers()[0];
prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J0).setBuffer(buf));
prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W0).setNormalized(true).setBuffer(buf));
await io.write(outPath, doc);
console.log('->', outPath);
