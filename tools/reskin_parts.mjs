// Pesos de piel guiados por la SEGMENTACIÓN de Tripo: cada vértice de la malla de juego solo puede moverse con los
// huesos de su pieza (y de las piezas vecinas con las que se articula). Malla, textura, esqueleto y animaciones intactos.
// Uso: node reskin_parts.mjs JUEGO.glb SEGMENTADO.glb SALIDA.glb [--report]
// Dependencias (fuera del juego): npm i @gltf-transform/core @gltf-transform/extensions meshoptimizer
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [, , gamePath, segPath, outPath, flag] = process.argv;
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// --- piezas del modelo segmentado (rejilla para el vecino más cercano) ---
const seg = await io.read(segPath);
const C = 0.01, grid = new Map(), parts = []; const key = (a, b, c) => `${a},${b},${c}`;
for (const nd of seg.getRoot().listNodes()) {
  const m = nd.getMesh(); if (!m) continue;
  const pid = +nd.getName().replace('tripo_part_', ''); const P = m.listPrimitives()[0].getAttribute('POSITION').getArray(); parts[pid] = P;
  for (let v = 0; v < P.length; v += 3) { const k = key(Math.floor(P[v] / C), Math.floor(P[v + 1] / C), Math.floor(P[v + 2] / C)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(pid, v); }
}
const nearestPart = (x, y, z) => {
  const cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C); let best = 1e9, bp = -1;
  for (let r = 1; r <= 4 && bp < 0; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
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
const prim = root.listMeshes()[0].listPrimitives()[0];
const POS = prim.getAttribute('POSITION'), JA = prim.getAttribute('JOINTS_0'), WA = prim.getAttribute('WEIGHTS_0');
const NV = POS.getCount();
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const bindM = joints.map((j, i) => mul(j.getWorldMatrix(), Array.from(ibm.slice(i * 16, i * 16 + 16))));
const jointPos = joints.map((j) => { const m = j.getWorldMatrix(); return [m[12], m[13], m[14]]; });
const p = [0, 0, 0], jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
const rest = new Float32Array(NV * 3), lab = new Int16Array(NV); let maxD = 0;
for (let v = 0; v < NV; v++) {
  POS.getElement(v, p); JA.getElement(v, jj); WA.getElement(v, ww);
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < 4; k++) { if (!ww[k]) continue; const M = bindM[jj[k]]; x += ww[k] * (M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]); y += ww[k] * (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]); z += ww[k] * (M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]); }
  rest.set([x, y, z], v * 3);
  const [pid, d] = nearestPart(x, y, z); lab[v] = pid; maxD = Math.max(maxD, d);
}
console.log('vértices', NV, 'distancia máx. a la pieza', maxD.toFixed(4));

// --- huesos permitidos por pieza ---
const PARTS = {
  0: ['root', 'spine', 'chest', 'neck', 'head', 'ear_'],           // cabeza y melena
  1: ['root', 'tail_'],                                             // cola
  2: ['root', 'spine', 'thigh_L', 'thigh_R'],                       // cinturón y faldón
  14: ['root', 'spine'],                                            // hebilla
  5: ['root', 'spine', 'chest', 'neck', 'clavicle_', 'upper_arm_'], // torso
  3: ['root', 'thigh_L', 'shin_L', 'foot_L'], 7: ['shin_L', 'foot_L', 'toe_L'],
  4: ['root', 'thigh_R', 'shin_R', 'foot_R'], 8: ['shin_R', 'foot_R', 'toe_R'],
  6: ['chest', 'clavicle_L', 'upper_arm_L', 'forearm_L'], 9: ['upper_arm_L', 'forearm_L', 'hand_L'], 12: ['forearm_L', 'hand_L'],
  11: ['chest', 'clavicle_R', 'upper_arm_R', 'forearm_R'], 10: ['upper_arm_R', 'forearm_R', 'hand_R'], 13: ['forearm_R', 'hand_R'],
};
const PNAME = { 0: 'cabeza/melena', 1: 'cola', 2: 'cinturón', 14: 'hebilla', 5: 'torso', 3: 'pierna izq', 7: 'pie izq', 4: 'pierna der', 8: 'pie der', 6: 'hombro izq', 9: 'antebrazo izq', 12: 'mano izq', 11: 'hombro der', 10: 'antebrazo der', 13: 'mano der' };
const allow = {}; for (const [pid, pre] of Object.entries(PARTS)) allow[pid] = new Set(names.map((n, i) => pre.some((s) => n === s || (s.endsWith('_') && n.startsWith(s))) ? i : -1).filter((i) => i >= 0));

// --- informe del rig actual: peso puesto en huesos ajenos a la pieza ---
const rep = {}; let bad = 0;
for (let v = 0; v < NV; v++) {
  JA.getElement(v, jj); WA.getElement(v, ww); let w = 0; const A = allow[lab[v]];
  for (let k = 0; k < 4; k++) if (ww[k] > 0 && !A.has(jj[k])) { w += ww[k]; const r = rep[lab[v]] ||= { n: 0, v: 0, max: 0, bones: {} }; r.bones[names[jj[k]]] = (r.bones[names[jj[k]]] || 0) + ww[k]; }
  if (w > 0.02) { const r = rep[lab[v]]; r.v++; r.max = Math.max(r.max, w); bad++; }
}
console.log(`vértices con >2% de peso en huesos ajenos a su pieza: ${bad} de ${NV}`);
for (const [pid, r] of Object.entries(rep)) if (r.v) console.log(`  ${PNAME[pid]}: ${r.v} vért. (máx ${(r.max * 100).toFixed(0)}%) ←`, Object.entries(r.bones).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, s]) => `${n}:${s.toFixed(0)}`).join(' '));
if (flag === '--report') process.exit(0);

// --- nuevos pesos: se quitan los huesos ajenos; si no queda nada, inversa de la distancia a los huesos permitidos ---
const segOf = joints.map((j, i) => { const c = j.listChildren().find((ch) => joints.includes(ch)); return c ? [jointPos[i], jointPos[joints.indexOf(c)]] : [jointPos[i], jointPos[i]]; });
const dSeg = (x, y, z, s) => { const [a, b] = s, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]; const l2 = bx * bx + by * by + bz * bz || 1e-12; const t = Math.max(0, Math.min(1, ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / l2)); return Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t); };
const NB = joints.length; let W = new Float32Array(NV * NB); let refill = 0;
for (let v = 0; v < NV; v++) {
  JA.getElement(v, jj); WA.getElement(v, ww); const A = allow[lab[v]]; let s = 0;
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
for (let it = 0; it < 2; it++) {
  const nx = new Float32Array(NV * NB);
  for (let v = 0; v < NV; v++) {
    const row = nx.subarray(v * NB, v * NB + NB), A = allow[lab[v]], ns = [...nb[v]];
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
