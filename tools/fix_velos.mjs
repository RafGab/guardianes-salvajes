// VELOS AL ANIMAR: triángulos que unen dos partes del cuerpo que se mueven por separado (la mano apoyada en la cadera,
// la axila, el muslo con la falda…) y que, al correr, saltar o patinar, se estiran en láminas finas que parecen velos
// transparentes. Corrige la malla de juego (pesos y geometría), sin tocar textura, UV, normales, esqueleto ni animaciones.
//  1) Cada vértice solo puede mezclar huesos de UNA cadena (brazo, pierna, cabeza o tronco) y del tronco solo junto a la
//     articulación (hombro, cadera, cuello). Si mezclaba cadenas ajenas (mano + cadera), se queda con la cadena cuyo
//     hueso tiene más cerca en reposo.
//  2) Los triángulos que, aun así, unen cadenas distintas lejos de una articulación y se estiran más de 3 veces en alguna
//     pose (correr, andar, saltar, nadar, surf) son un puente de geometría entre dos piezas: se eliminan.
// Uso: node fix_velos.mjs JUEGO.glb SALIDA.glb [prim=0] [--report]
// Dependencias (fuera del juego): npm i @gltf-transform/core @gltf-transform/extensions meshoptimizer
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [, , inPath, outPath, primArg, flag] = process.argv;
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inPath); const root = doc.getRoot();

// ---------- esqueleto y poses ----------
const nodes = root.listNodes(); const idx = new Map(nodes.map((n, i) => [n, i]));
const base = nodes.map((n) => ({ t: n.getTranslation().slice(), r: n.getRotation().slice(), s: n.getScale().slice() }));
const parent = nodes.map((n) => { const p = n.getParentNode(); return p ? idx.get(p) : -1; });
const skin = root.listSkins()[0], jn = skin.listJoints(), joints = jn.map((j) => idx.get(j)), names = jn.map((j) => j.getName()), NB = names.length;
const ibm = skin.getInverseBindMatrices().getArray();
const qmul = (a, b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const compose = (t, q, s) => { const [x, y, z, w] = q; const x2 = x + x, y2 = y + y, z2 = z + z; const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1]; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const anims = Object.fromEntries(root.listAnimations().map((a) => [a.getName(), a]));
function sampleInto(L, anim, time) {
  for (const ch of anim.listChannels()) {
    const s = ch.getSampler(), inp = s.getInput().getArray(), out = s.getOutput().getArray(), path = ch.getTargetPath(), ni = idx.get(ch.getTargetNode());
    const n = path === 'rotation' ? 4 : 3; let k = 0; while (k < inp.length - 2 && inp[k + 1] < time) k++;
    const k1 = Math.min(k + 1, inp.length - 1), f = inp[k1] > inp[k] ? Math.min(1, Math.max(0, (time - inp[k]) / (inp[k1] - inp[k]))) : 0;
    let v = Array.from(out.slice(k * n, k * n + n)).map((x, i) => x + (out[k1 * n + i] - x) * f); if (n === 4) { const l = Math.hypot(...v); v = v.map((x) => x / l); }
    L[ni][path === 'translation' ? 't' : path === 'rotation' ? 'r' : 's'] = v;
  }
}
const axq = (ax, ang) => { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; };
function pose(animName, time, extra) {
  const L = base.map((b) => ({ t: b.t.slice(), r: b.r.slice(), s: b.s.slice() }));
  if (animName) sampleInto(L, anims[animName], time);
  for (const [bn, ax, ang] of extra || []) { const j = names.indexOf(bn); if (j >= 0) L[joints[j]].r = qmul(L[joints[j]].r, axq(ax, ang)); }
  const W = new Array(nodes.length); const get = (i) => W[i] || (W[i] = parent[i] < 0 ? compose(L[i].t, L[i].r, L[i].s) : mul(get(parent[i]), compose(L[i].t, L[i].r, L[i].s)));
  return joints.map((ni, j) => mul(get(ni), Array.from(ibm.slice(j * 16, j * 16 + 16))));
}
// postura de surf del Tobogán Arcoíris (src/skills/rainbowslide.js, boardPose) sobre una animación
const surf = (flex) => ['L', 'R'].flatMap((s) => { const fr = s === 'L' ? 1 : 0.8, sg = s === 'L' ? 1 : -1; return [[`thigh_${s}`, [1, 0, 0], -flex * fr], [`shin_${s}`, [1, 0, 0], flex * 1.6 * fr], [`foot_${s}`, [1, 0, 0], -flex * 0.7 * fr], [`upper_arm_${s}`, [0, 0, 1], sg * 1.25], [`upper_arm_${s}`, [1, 0, 0], 0.5]]; }).concat([['spine', [1, 0, 0], 0.16], ['head', [0, 1, 0], -0.5]]);
const POSES = [];
for (const an of ['run', 'walk', 'jump', 'idle', 'swim', 'power', 'cele']) {
  if (!anims[an]) continue;
  const inp = anims[an].listChannels()[0].getSampler().getInput().getArray(), T = inp[inp.length - 1];
  for (let i = 0; i < 16; i++) POSES.push([an, pose(an, (i / 16) * T)]);
}
for (const fl of [0.6, 0.8, 1.0]) { POSES.push(['surf', pose('idle', 0, surf(fl))]); POSES.push(['surf', pose('run', 0.15 * fl, surf(fl))]); POSES.push(['surf', pose('jump', 0.3, surf(fl))]); }

// ---------- malla ----------
const prim = root.listMeshes()[0].listPrimitives()[+(primArg ?? 0) || 0];
const PA = prim.getAttribute('POSITION'), JA = prim.getAttribute('JOINTS_0'), WA = prim.getAttribute('WEIGHTS_0'), NV = PA.getCount();
const P = new Float32Array(NV * 3); { const e = [0, 0, 0]; for (let v = 0; v < NV; v++) { PA.getElement(v, e); P.set(e, v * 3); } }
let IA = Array.from(prim.getIndices().getArray());
const Wt = new Float32Array(NV * NB); { const j = [0, 0, 0, 0], w = [0, 0, 0, 0]; for (let v = 0; v < NV; v++) { JA.getElement(v, j); WA.getElement(v, w); for (let k = 0; k < 4; k++) if (w[k] > 0) Wt[v * NB + j[k]] += w[k]; } }

// posiciones de las articulaciones en reposo (inversa de la matriz de enlace) y segmentos hueso → hijo
const inv = (m) => { const a = m, o = new Array(16); const b00 = a[0]*a[5]-a[1]*a[4], b01 = a[0]*a[6]-a[2]*a[4], b02 = a[0]*a[7]-a[3]*a[4], b03 = a[1]*a[6]-a[2]*a[5], b04 = a[1]*a[7]-a[3]*a[5], b05 = a[2]*a[7]-a[3]*a[6], b06 = a[8]*a[13]-a[9]*a[12], b07 = a[8]*a[14]-a[10]*a[12], b08 = a[8]*a[15]-a[11]*a[12], b09 = a[9]*a[14]-a[10]*a[13], b10 = a[9]*a[15]-a[11]*a[13], b11 = a[10]*a[15]-a[11]*a[14];
  const d = 1 / (b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06);
  o[0]=(a[5]*b11-a[6]*b10+a[7]*b09)*d; o[1]=(a[2]*b10-a[1]*b11-a[3]*b09)*d; o[2]=(a[13]*b05-a[14]*b04+a[15]*b03)*d; o[3]=(a[10]*b04-a[9]*b05-a[11]*b03)*d; o[4]=(a[6]*b08-a[4]*b11-a[7]*b07)*d; o[5]=(a[0]*b11-a[2]*b08+a[3]*b07)*d; o[6]=(a[14]*b02-a[12]*b05-a[15]*b01)*d; o[7]=(a[8]*b05-a[10]*b02+a[11]*b01)*d; o[8]=(a[4]*b10-a[5]*b08+a[7]*b06)*d; o[9]=(a[1]*b08-a[0]*b10-a[3]*b06)*d; o[10]=(a[12]*b04-a[13]*b02+a[15]*b00)*d; o[11]=(a[9]*b02-a[8]*b04-a[11]*b00)*d; o[12]=(a[5]*b07-a[4]*b09-a[6]*b06)*d; o[13]=(a[0]*b09-a[1]*b07+a[2]*b06)*d; o[14]=(a[13]*b01-a[12]*b03-a[14]*b00)*d; o[15]=(a[8]*b03-a[9]*b01+a[10]*b00)*d; return o; };
const JP = names.map((_, j) => { const m = inv(Array.from(ibm.slice(j * 16, j * 16 + 16))); return [m[12], m[13], m[14]]; });
const childOf = jn.map((j) => { const c = j.listChildren().find((ch) => jn.includes(ch)); return c ? jn.indexOf(c) : -1; });
const SEG = names.map((_, j) => [JP[j], childOf[j] >= 0 ? JP[childOf[j]] : JP[j]]);
const dSeg = (x, y, z, [a, b]) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz || 1e-12; const t = Math.max(0, Math.min(1, ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / l2)); return Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t); };

// cadenas: brazo, pierna, cabeza (con orejas), cola y tronco (raíz, columna, pecho, cuello, clavículas)
const chainOf = (n) => { let m; if ((m = /^(upper_arm|forearm|hand|finger|thumb)_?([LR])/.exec(n))) return 'arm' + m[2]; if ((m = /^(thigh|shin|foot|toe)_?([LR])/.exec(n))) return 'leg' + m[2]; if (/^(head|ear|jaw|eye|hair)/.test(n)) return 'head'; if (/^tail/.test(n)) return 'tail'; return 'core'; };
const CH = names.map(chainOf);
const anchor = { armL: 'upper_arm_L', armR: 'upper_arm_R', legL: 'thigh_L', legR: 'thigh_R', head: 'head', tail: 'tail_1' };
const H = (() => { let lo = 1e9, hi = -1e9; for (let v = 0; v < NV; v++) { lo = Math.min(lo, P[v * 3 + 1]); hi = Math.max(hi, P[v * 3 + 1]); } return hi - lo; })();
const RJ = { arm: 0.13 * H, leg: 0.22 * H, head: 0.16 * H, tail: 0.1 * H };   // radio de la articulación con el tronco
const nearAnchor = (v, c) => { const a = names.indexOf(anchor[c]); if (a < 0) return false; const p = JP[a]; return Math.hypot(P[v * 3] - p[0], P[v * 3 + 1] - p[1], P[v * 3 + 2] - p[2]) < RJ[c.replace(/[LR]$/, '')]; };
const pairOK = (a, b, v) => a === b || (a === 'core' && nearAnchor(v, b)) || (b === 'core' && nearAnchor(v, a));

// ---------- estiramiento por triángulo en todas las poses ----------
function stretch(Wv, I) {
  const J4 = [], W4 = [];
  for (let v = 0; v < NV; v++) { const row = Wv.subarray(v * NB, v * NB + NB); const ix = [...row.keys()].filter((b) => row[b] > 1e-4).sort((a, b) => row[b] - row[a]).slice(0, 4); let s = 0; ix.forEach((b) => s += row[b]); J4.push(ix); W4.push(ix.map((b) => row[b] / s)); }
  const worst = new Float32Array(I.length / 3), wp = new Array(I.length / 3), X = new Float32Array(NV * 3);
  for (const [pn, M] of POSES) {
    for (let v = 0; v < NV; v++) { let x = 0, y = 0, z = 0; const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2]; J4[v].forEach((b, k) => { const m = M[b], w = W4[v][k]; x += w * (m[0] * px + m[4] * py + m[8] * pz + m[12]); y += w * (m[1] * px + m[5] * py + m[9] * pz + m[13]); z += w * (m[2] * px + m[6] * py + m[10] * pz + m[14]); }); X[v * 3] = x; X[v * 3 + 1] = y; X[v * 3 + 2] = z; }
    for (let t = 0; t < I.length; t += 3) { let r = 0; for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; const l0 = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]) + 1e-4 * H; const l1 = Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]); r = Math.max(r, l1 / l0); } if (r > worst[t / 3]) { worst[t / 3] = r; wp[t / 3] = pn; } }
  }
  return { worst, wp };
}
const summary = (label, Wv, I) => { const { worst, wp } = stretch(Wv, I); let n2 = 0, n3 = 0, n5 = 0; const by = {}; worst.forEach((r, t) => { if (r > 2) n2++; if (r > 3) { n3++; by[wp[t]] = (by[wp[t]] || 0) + 1; } if (r > 5) n5++; }); console.log(`${label}: ${I.length / 3} triángulos · estirados >2x ${n2} · >3x ${n3} · >5x ${n5}`, JSON.stringify(by)); return { worst, wp }; };
const primaryChain = (Wv, v) => { const acc = {}; for (let b = 0; b < NB; b++) { const w = Wv[v * NB + b]; if (w > 0) acc[CH[b]] = (acc[CH[b]] || 0) + w; } return Object.entries(acc).sort((a, b) => b[1] - a[1])[0][0]; };

summary('antes', Wt, IA);
if (flag === '--report') process.exit(0);

// ---------- 1) pesos: una cadena por vértice (más el tronco solo junto a su articulación) ----------
const W2 = Wt.slice(); let fixedV = 0, refilled = 0; const fixedBy = {}; const changed = new Uint8Array(NV);
const web = new Uint8Array(NV); // vértices de lámina: ≥8 % de brazo y ≥8 % de otra cadena, lejos del hombro
for (let v = 0; v < NV; v++) { const acc = {}; for (let b = 0; b < NB; b++) { const w = Wt[v * NB + b]; if (w > 0) acc[CH[b]] = (acc[CH[b]] || 0) + w; } for (const s of ['L', 'R']) { const a = acc['arm' + s] || 0, o = 1 - a - (acc.head || 0); if (a >= 0.08 && o >= 0.08 && !nearAnchor(v, 'arm' + s)) web[v] = 1; } }
console.log('vértices de lámina brazo-cuerpo:', web.reduce((n, x) => n + x, 0));
for (let v = 0; v < NV; v++) {
  const acc = {}; for (let b = 0; b < NB; b++) { const w = Wt[v * NB + b]; if (w > 0.02) acc[CH[b]] = (acc[CH[b]] || 0) + w; }
  const S = Object.keys(acc); if (S.length < 2) continue;
  let bad = false; for (let i = 0; i < S.length && !bad; i++) for (let k = i + 1; k < S.length; k++) if (!pairOK(S[i], S[k], v)) { bad = true; break; }
  if (!bad) continue;
  // cadena cuyo hueso está más cerca del vértice en reposo
  const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
  let best = null, bd = 1e9; for (const c of S) for (let b = 0; b < NB; b++) if (CH[b] === c && (childOf[b] >= 0 || c === 'core')) { const d = dSeg(x, y, z, SEG[b]); if (d < bd) { bd = d; best = c; } }
  const keep = new Set([best]); if (best !== 'core' && nearAnchor(v, best)) keep.add('core'); if (best === 'core') for (const c of S) if (c !== 'core' && nearAnchor(v, c)) keep.add(c);
  let s = 0; for (let b = 0; b < NB; b++) { if (!keep.has(CH[b])) W2[v * NB + b] = 0; s += W2[v * NB + b]; }
  if (s < 0.3) { // casi todo su peso era de la otra cadena: se rehace con los huesos de la suya (inversa de la distancia)
    refilled++;
    for (let b = 0; b < NB; b++) if (CH[b] === best && (childOf[b] >= 0 || best === 'core')) W2[v * NB + b] += (1 - s) / (Math.pow(dSeg(x, y, z, SEG[b]) / (0.03 * H), 3) + 1e-3) * 1e-3;
  }
  let t = 0; for (let b = 0; b < NB; b++) t += W2[v * NB + b]; for (let b = 0; b < NB; b++) W2[v * NB + b] /= t;
  changed[v] = 1; fixedV++; const k = S.sort().join('+') + '→' + best; fixedBy[k] = (fixedBy[k] || 0) + 1;
}
console.log('vértices que mezclaban cadenas ajenas:', fixedV, '(rehechos:', refilled + ')', JSON.stringify(fixedBy));
// copias de un mismo vértice (costuras de UV): mismos pesos, para que no se abran grietas
{ const g = new Map(); for (let v = 0; v < NV; v++) { const k = `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`; (g.get(k) || g.set(k, []).get(k)).push(v); }
  for (const L of g.values()) { if (L.length < 2) continue; const row = new Float32Array(NB); for (const v of L) for (let b = 0; b < NB; b++) row[b] += W2[v * NB + b] / L.length; for (const v of L) W2.set(row, v * NB); } }
const mid = summary('con pesos corregidos', W2, IA);

// ---------- 2) geometría: puentes entre cadenas que se siguen estirando ----------
const IA_orig = IA.slice();
const del = new Set(); const delBy = {};
for (let t = 0; t < IA.length / 3; t++) {
  const vs = [IA[t * 3], IA[t * 3 + 1], IA[t * 3 + 2]], cs = vs.map((v) => primaryChain(W2, v));
  // interior de la lámina: al menos dos vértices mezclaban con fuerza el brazo con otra cadena lejos del hombro
  if (mid.worst[t] > 1.4 && vs.filter((v) => web[v]).length >= 2) { del.add(t); delBy.lamina = (delBy.lamina || 0) + 1; continue; }
  if (mid.worst[t] <= 2.2) continue;
  let bridge = false; for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) if (!pairOK(cs[i], cs[k], vs[i]) && !pairOK(cs[i], cs[k], vs[k])) bridge = true;
  if (!bridge) continue;
  del.add(t); const key = [...new Set(cs)].sort().join('+'); delBy[key] = (delBy[key] || 0) + 1;
}
IA = IA.filter((_, i) => !del.has(Math.floor(i / 3)));
console.log('triángulos puente eliminados:', del.size, JSON.stringify(delBy));
// restos del puente: islas pequeñas que quedan sueltas tras el corte y tienen vértices cuyos pesos se corrigieron
{
  const wid = new Int32Array(NV), km = new Map(); for (let v = 0; v < NV; v++) { const k = `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`; if (!km.has(k)) km.set(k, km.size); wid[v] = km.get(k); }
  const par = new Int32Array(km.size).map((_, i) => i); const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < IA.length; t += 3) { const a = f(wid[IA[t]]); par[f(wid[IA[t + 1]])] = a; par[f(wid[IA[t + 2]])] = a; }
  const size = new Map(), touched = new Set(); for (let t = 0; t < IA.length; t += 3) { const r = f(wid[IA[t]]); size.set(r, (size.get(r) || 0) + 1); for (let e = 0; e < 3; e++) if (changed[IA[t + e]]) touched.add(r); }
  const kill = new Set([...size].filter(([r, n]) => n < 80 && touched.has(r)).map(([r]) => r));
  let nk = 0; IA = IA.filter((_, i) => { if (i % 3) return !kill.has(f(wid[IA[i - (i % 3)]])); const k = kill.has(f(wid[IA[i]])); if (k) nk++; return !k; });
  console.log('islas sueltas de restos del puente eliminadas:', kill.size, '(' + nk + ' triángulos)');
}
let fin = summary('sin puentes', W2, IA);

// ---------- 3) transición suave donde aún se estira (base de las orejas, cadera, hombro) ----------
{
  const nbr = Array.from({ length: NV }, () => new Set());
  for (let t = 0; t < IA.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) nbr[IA[t + a]].add(IA[t + b]);
  let zone = new Set(); fin.worst.forEach((r, t) => { if (r > 2.5) for (let e = 0; e < 3; e++) zone.add(IA[t * 3 + e]); });
  for (let r = 0; r < 3; r++) { const nx = new Set(zone); for (const v of zone) for (const u of nbr[v]) nx.add(u); zone = nx; }
  const prim0 = new Array(NV); for (const v of zone) prim0[v] = primaryChain(W2, v);
  const trial = W2.slice();
  for (let it = 0; it < 6; it++) {
    const src = trial.slice();
    for (const v of zone) {
      const row = trial.subarray(v * NB, v * NB + NB), ns = [...nbr[v]];
      for (let b = 0; b < NB; b++) { let m = 0; for (const u of ns) m += src[u * NB + b]; row[b] = src[v * NB + b] * 2 + (ns.length ? m / ns.length : 0); if (row[b] > 0 && !pairOK(prim0[v], CH[b], v)) row[b] = 0; }
      let t = 0; for (let b = 0; b < NB; b++) t += row[b]; if (t > 0) for (let b = 0; b < NB; b++) row[b] /= t; else row.set(src.subarray(v * NB, v * NB + NB));
    }
  }
  const tr = summary('con transición suave', trial, IA);
  const c3 = (w) => w.reduce((n, r) => n + (r > 3 ? 1 : 0), 0);
  if (c3(tr.worst) < c3(fin.worst)) { W2.set(trial); fin = tr; console.log('transición suave aplicada en', zone.size, 'vértices'); } else console.log('transición suave descartada (no mejora)');
}
// lo que queda estirado (>3x), por cadenas, para el informe
{ const by = {}; fin.worst.forEach((r, t) => { if (r <= 3) return; const key = [...new Set([IA[t * 3], IA[t * 3 + 1], IA[t * 3 + 2]].map((v) => primaryChain(W2, v)))].sort().join('+') + ' (' + fin.wp[t] + ')'; by[key] = (by[key] || 0) + 1; }); console.log('quedan >3x:', JSON.stringify(by)); }

// ---------- 3b) hebras: vértices que siguen al brazo pero están sobre la cadera (más cerca del tronco que del brazo) ----------
{
  const segD = (v, pred) => { let d = 1e9; for (let b = 0; b < NB; b++) if (pred(CH[b]) && (childOf[b] >= 0 || CH[b] === 'core')) d = Math.min(d, dSeg(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], SEG[b])); return d; };
  const stray = new Uint8Array(NV); let ns = 0;
  for (let v = 0; v < NV; v++) { const c = primaryChain(W2, v); if (!c.startsWith('arm')) continue; const da = segD(v, (x) => x === c), dc = segD(v, (x) => !x.startsWith('arm') && x !== 'head'); if (da > 0.06 * H && dc < da * 0.8) { stray[v] = 1; ns++; } }
  const before = IA.length / 3; IA = IA.filter((_, i, A) => { const t = i - (i % 3); return !(stray[A[t]] || stray[A[t + 1]] || stray[A[t + 2]]); });
  console.log('hebras: vértices del brazo sobre la cadera', ns, '→ triángulos eliminados', before - IA.length / 3);
}

// ---------- 4) tapas: los bordes que abrió el corte se cierran por separado en el lado del brazo y en el del cuerpo ----------
// (si se cerraran juntos se volvería a crear el puente); cada tramo de borde se cubre con un abanico hacia su centro
const caps = []; // { pos, nrm, uvFrom, row } de los vértices nuevos
{
  const cut = new Set(); // aristas (no dirigidas) de los triángulos eliminados
  const keep = new Set(); for (let t = 0; t < IA.length; t += 3) keep.add(IA[t] + ',' + IA[t + 1] + ',' + IA[t + 2]);
  for (let t = 0; t < IA_orig.length; t += 3) { const a = IA_orig[t], b = IA_orig[t + 1], c = IA_orig[t + 2]; if (keep.has(a + ',' + b + ',' + c)) continue; for (const [u, v] of [[a, b], [b, c], [c, a]]) cut.add(Math.min(u, v) + '_' + Math.max(u, v)); }
  const dir = new Set(); for (let t = 0; t < IA.length; t += 3) for (let e = 0; e < 3; e++) dir.add(IA[t + e] + '>' + IA[t + (e + 1) % 3]);
  const bnd = []; // aristas de borde nuevas (u→v según el triángulo que queda)
  for (let t = 0; t < IA.length; t += 3) for (let e = 0; e < 3; e++) { const u = IA[t + e], v = IA[t + (e + 1) % 3]; if (dir.has(v + '>' + u)) continue; if (!cut.has(Math.min(u, v) + '_' + Math.max(u, v))) continue; bnd.push([u, v]); }
  const side = (v) => { const c = primaryChain(W2, v); return c.startsWith('arm') ? c : 'body'; };
  const groups = new Map(); // por lado y por tramo conexo
  const par = new Map(); const f = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; }; const add = (a) => { if (!par.has(a)) par.set(a, a); };
  const pk = (v) => `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`;
  for (const [u, v] of bnd) { const su = side(u), sv = side(v); if (su !== sv) continue; const A = su + '|' + pk(u), B = su + '|' + pk(v); add(A); add(B); par.set(f(A), f(B)); }
  for (const [u, v] of bnd) { const su = side(u); if (su !== side(v)) continue; const r = f(su + '|' + pk(u)); (groups.get(r) || groups.set(r, []).get(r)).push([u, v]); }
  let nTri = 0;
  for (const edges of groups.values()) {
    if (edges.length < 3) continue;
    const vs = [...new Set(edges.flat())]; const c = [0, 0, 0]; for (const v of vs) for (let k = 0; k < 3; k++) c[k] += P[v * 3 + k] / vs.length;
    const row = new Float32Array(NB); for (const v of vs) for (let b = 0; b < NB; b++) row[b] += W2[v * NB + b] / vs.length;
    let near = vs[0], nd = 1e9; for (const v of vs) { const d = Math.hypot(P[v * 3] - c[0], P[v * 3 + 1] - c[1], P[v * 3 + 2] - c[2]); if (d < nd) { nd = d; near = v; } }
    const id = NV + caps.length; caps.push({ pos: c, row, from: near, ring: vs });
    for (const [u, v] of edges) { IA.push(v, u, id); nTri++; }
  }
  console.log('bordes abiertos por el corte:', bnd.length, 'aristas → tapas:', caps.length, '(' + nTri + ' triángulos)');
}

// ---------- escribir ----------
const NT = NV + caps.length;
const J0 = new Uint8Array(NT * 4), W0 = new Uint8Array(NT * 4);
for (let v = 0; v < NT; v++) {
  const row = v < NV ? W2.subarray(v * NB, v * NB + NB) : caps[v - NV].row, ix = [...row.keys()].filter((b) => row[b] > 1e-4).sort((a, b) => row[b] - row[a]).slice(0, 4);
  let s = 0; ix.forEach((b) => s += row[b]); let q = 0; ix.forEach((b, k) => { J0[v * 4 + k] = b; W0[v * 4 + k] = Math.round(row[b] / s * 255); q += W0[v * 4 + k]; }); W0[v * 4] += 255 - q;
}
const buf = root.listBuffers()[0];
// los demás atributos (posición, normal, UV…) se amplían con los vértices de las tapas: la posición en su centro, la
// normal media del borde y el resto (UV, color) copiados del vértice del borde más cercano
for (const sem of prim.listSemantics()) {
  if (sem === 'JOINTS_0' || sem === 'WEIGHTS_0' || !caps.length) continue;
  const a = prim.getAttribute(sem), n = a.getCount(), es = a.getElementSize(), arr = a.getArray();
  const na = new arr.constructor((n + caps.length) * es); na.set(arr);
  const acc = doc.createAccessor().setType(a.getType()).setArray(na).setNormalized(a.getNormalized()).setBuffer(buf);
  const e = new Array(es).fill(0), tmp = new Array(es).fill(0);
  caps.forEach((cp, i) => {
    if (sem === 'POSITION') { acc.setElement(n + i, cp.pos); return; }
    if (sem === 'NORMAL') { const m = [0, 0, 0]; for (const v of cp.ring) { a.getElement(v, tmp); m[0] += tmp[0]; m[1] += tmp[1]; m[2] += tmp[2]; } const l = Math.hypot(...m) || 1; acc.setElement(n + i, m.map((x) => x / l)); return; }
    a.getElement(cp.from, e); acc.setElement(n + i, e);
  });
  prim.setAttribute(sem, acc);
}
prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J0).setBuffer(buf));
prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W0).setNormalized(true).setBuffer(buf));
prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(NT > 65535 ? new Uint32Array(IA) : new Uint16Array(IA)).setBuffer(buf));
await io.write(outPath, doc);
console.log('->', outPath);
