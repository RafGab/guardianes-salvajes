// Auto-rigging: construye el esqueleto, calcula los pesos de piel y escribe un GLB con rig.
// Uso: node rig.mjs MODELO.glb ESPECIFICACION.json SALIDA.glb
// La especificación solo da la posición (x,y,z) de cada articulación; la jerarquía sale de tools/rigspec.js.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { buildParents, primaryChild, sideOf, groupOf } from './rigspec.js';
import { applyRigidFace } from './faceFix.mjs';

const [, , input, specPath, output] = process.argv;
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const J = spec.joints;
const extra = spec.extra || [];
const P = buildParents(J, extra);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const mesh = root.listMeshes()[0];

// --- huesos en orden (padres antes que hijos) ---
const names = Object.keys(J).filter((n) => n === 'root' || P[n]);
const order = [];
const seen = new Set();
const visit = (n) => { if (seen.has(n)) return; if (P[n]) visit(P[n]); seen.add(n); order.push(n); };
names.forEach(visit);
const idxOf = Object.fromEntries(order.map((n, i) => [n, i]));
const NB = order.length;

// --- segmentos para los pesos: articulación → articulación hija principal ---
const seg = order.map((n) => {
  const a = J[n];
  const c = primaryChild(n, P);
  let b = c ? J[c] : null;
  if (!b) return null; // huesos finales: no aportan pesos
  let a2 = a;
  if (n === 'root') a2 = [a[0], a[1] - (spec.pelvisDrop ?? 0.07), a[2]]; // la pelvis queda por debajo del hueso raíz
  return { a: a2, b };
});
const scaleOf = (n) => (spec.radius && spec.radius[n]) || (groupOf(n) === 'core' ? 0.11 : groupOf(n) === 'leg' ? 0.075 : groupOf(n) === 'arm' ? 0.06 : groupOf(n) === 'tail' ? 0.07 : groupOf(n) === 'wing' ? 0.09 : 0.05);
const radius = order.map(scaleOf);
const group = order.map(groupOf);
const side = order.map(sideOf);
const tailKey = order.map((n) => n.match(/^tail_([a-z]+)_/)?.[1] || null);
const midX = J.root[0];
const hipY = Math.max(...['thigh_L', 'thigh_R'].filter((n) => J[n]).map((n) => J[n][1]), -1);

// Se procesan TODAS las primitivas de la malla (p. ej. cuerpo + colas con su propio material). Una primitiva con el
// atributo _TAIL (1..n) es de colas: cada vértice va solo con la cola spec.tailIds[_TAIL - 1]; en las demás
// primitivas (el cuerpo) ningún vértice lleva pesos de esas colas. La cara rígida y el corte brazo/cola, solo en la primera.
const buffer = root.listBuffers()[0];
const prims = mesh.listPrimitives();
for (let pi = 0; pi < prims.length; pi++) {
const prim = prims[pi];
const POS = prim.getAttribute('POSITION');
const NV = POS.getCount();
const IDX = prim.getIndices();
const TAILA = spec.tailIds ? prim.getAttribute('_TAIL') : null;
const tailOnly = spec.tailIds ? new Int32Array(NV).fill(-1) : null; // índice de la cola (en spec.tailIds) de cada vértice
if (TAILA) for (let v = 0; v < NV; v++) tailOnly[v] = Math.round(TAILA.getScalar(v)) - 1;
// --- pesos por proximidad con reglas ---
const pv = [0, 0, 0];
const W = new Float32Array(NV * NB);
const pos = new Float32Array(NV * 3);
for (let v = 0; v < NV; v++) { POS.getElement(v, pv); pos[v * 3] = pv[0]; pos[v * 3 + 1] = pv[1]; pos[v * 3 + 2] = pv[2]; }
const dist2Seg = (px, py, pz, s) => {
  const ax = s.a[0], ay = s.a[1], az = s.a[2], bx = s.b[0] - ax, by = s.b[1] - ay, bz = s.b[2] - az;
  const l2 = bx * bx + by * by + bz * bz || 1e-9;
  let t = ((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / l2;
  t = Math.max(0, Math.min(1, t));
  const dx = px - (ax + bx * t), dy = py - (ay + by * t), dz = pz - (az + bz * t);
  return dx * dx + dy * dy + dz * dz;
};
const power = spec.power ?? 3;
for (let v = 0; v < NV; v++) {
  const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
  const raw = new Float32Array(NB);
  for (let b = 0; b < NB; b++) {
    if (!seg[b]) continue;
    let d = Math.sqrt(dist2Seg(px, py, pz, seg[b])) / radius[b];
    const sd = side[b];
    if (sd !== 0 && group[b] !== 'wing') { const dx = (px - midX) * sd; if (dx < -0.03) d *= 1 + Math.min(4, (-dx - 0.03) * 40); } // el lado contrario cuesta más
    if (group[b] === 'leg' && py > hipY + 0.02) d *= 1 + (py - hipY) * 14;  // las piernas no capturan la barriga
    if (group[b] === 'arm' && sd !== 0 && py < (spec.armMinY ?? 0.2)) d *= 3; // los brazos no capturan los pies
    if (group[b] === 'arm' && spec.armMinZ !== undefined && pz < spec.armMinZ) d *= 20; // ni lo que queda detrás de la espalda (colas)
    // alas: el plumaje interior (junto a piernas y cuerpo) no se va con el ala al abrirla (spec.wingMinX)
    if (group[b] === 'wing' && spec.wingMinX !== undefined) { const ax = Math.abs(px - midX); if (ax < spec.wingMinX && py < (spec.wingMaxY ?? 0.6)) d *= 1 + (spec.wingMinX - ax) * 40; }
    raw[b] = 1 / (Math.pow(d, power) + 1e-3);
  }
  // ZONAS FORZADAS (spec.force = [{ box: [x0, x1, y0, y1, z0, z1], bone }]): accesorios rígidos (arma a la espalda,
  // mochila) que por proximidad caerían en la cabeza o el tronco. Todo lo que está dentro de la caja va con ese hueso.
  if (spec.force) for (const f of spec.force) {
    const [x0, x1, y0, y1, z0, z1] = f.box, fb = order.indexOf(f.bone);
    if (fb >= 0 && px >= x0 && px <= x1 && py >= y0 && py <= y1 && pz >= z0 && pz <= z1) { raw.fill(0); raw[fb] = 1; }
  }
  // LÍNEAS RÍGIDAS (spec.rigidLines = [{ bone, r, pts: [[x,y,z], ...] }]): objetos largos y finos que el personaje agarra (báculo,
  // lanza) y que por proximidad se repartirían entre la mano, las piernas y el suelo. Todo lo que queda a menos de r de la
  // polilínea va entero con ese hueso.
  if (spec.rigidLines) for (const f of spec.rigidLines) {
    const fb = order.indexOf(f.bone);
    if (fb < 0) continue;
    let hit = false;
    for (let k = 0; k + 1 < f.pts.length && !hit; k++) hit = dist2Seg(px, py, pz, { a: f.pts[k], b: f.pts[k + 1] }) < f.r * f.r;
    if (hit) { raw.fill(0); raw[fb] = 1; }
  }
  // colas en su propia primitiva (_TAIL): pesos solo de su cola; el cuerpo no lleva pesos de las colas
  if (tailOnly) {
    const want = tailOnly[v] >= 0 ? spec.tailIds[tailOnly[v]] : null;
    for (let b = 0; b < NB; b++) if (want ? tailKey[b] !== want : tailKey[b]) raw[b] = 0;
  } else
  // varias colas (tail_<color>_N): cada vértice se queda solo con la cola más cercana, para que no se mezclen al moverse
  if (tailKey.some(Boolean)) {
    let best = -1;
    for (let b = 0; b < NB; b++) if (best < 0 || raw[b] > raw[best]) best = b;
    const k = tailKey[best];
    if (k) for (let b = 0; b < NB; b++) if ((tailKey[b] && tailKey[b] !== k) || group[b] === 'arm' || group[b] === 'leg') raw[b] = 0; // ni otras colas, ni brazos, ni piernas (las colas bajas cuelgan junto a los muslos)
    if (group[best] === 'arm') for (let b = 0; b < NB; b++) if (tailKey[b]) raw[b] = 0;               // el brazo no arrastra colas
  }
  // los 4 más fuertes
  const top = [];
  for (let b = 0; b < NB; b++) if (raw[b] > 0) top.push(b);
  top.sort((a, b) => raw[b] - raw[a]);
  let s = 0;
  const keep = top.slice(0, 4);
  for (const b of keep) s += raw[b];
  for (const b of keep) W[v * NB + b] = raw[b] / s;
}

// --- suavizado de pesos entre vértices vecinos (evita saltos bruscos) ---
const nTri = IDX.getCount() / 3;
const adj = Array.from({ length: NV }, () => []);
const tri = [0, 0, 0];
for (let t = 0; t < nTri; t++) {
  const a = IDX.getScalar(t * 3), b = IDX.getScalar(t * 3 + 1), c = IDX.getScalar(t * 3 + 2);
  adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b);
}
const iters = spec.smooth ?? 3;
let cur = W;
for (let it = 0; it < iters; it++) {
  const nxt = new Float32Array(NV * NB);
  for (let v = 0; v < NV; v++) {
    const ns = adj[v];
    const tmp = nxt.subarray(v * NB, v * NB + NB);
    for (let b = 0; b < NB; b++) tmp[b] = cur[v * NB + b] * 2;
    for (let k = 0; k < ns.length; k++) { const u = ns[k] * NB; for (let b = 0; b < NB; b++) tmp[b] += cur[u + b] / ns.length * 2 * 0.5; }
    // limitar a 4 y normalizar
    const idx = Array.from({ length: NB }, (_, i) => i).filter((i) => tmp[i] > 1e-4).sort((a, b) => tmp[b] - tmp[a]).slice(0, 4);
    let s = 0; for (const i of idx) s += tmp[i];
    const o = new Float32Array(NB);
    for (const i of idx) o[i] = tmp[i] / s;
    for (let b = 0; b < NB; b++) nxt[v * NB + b] = o[b];
  }
  cur = nxt;
}

// --- atributos JOINTS_0 / WEIGHTS_0 ---
const J0 = new Uint16Array(NV * 4), W0 = new Float32Array(NV * 4);
for (let v = 0; v < NV; v++) {
  const idx = [];
  for (let b = 0; b < NB; b++) if (cur[v * NB + b] > 1e-4) idx.push(b);
  idx.sort((a, b) => cur[v * NB + b] - cur[v * NB + a]);
  let s = 0;
  for (let k = 0; k < 4 && k < idx.length; k++) { J0[v * 4 + k] = idx[k]; W0[v * 4 + k] = cur[v * NB + idx[k]]; s += W0[v * 4 + k]; }
  if (s <= 0) { J0[v * 4] = 0; W0[v * 4] = 1; s = 1; }
  for (let k = 0; k < 4; k++) W0[v * 4 + k] /= s;
}
// CORTE BRAZO / COLA (spec.cutArmTail): en modelos donde el puño toca una cola, la malla los une con triángulos.
// Al mover el brazo esos triángulos se estiraban como láminas. Cada triángulo de la frontera pasa ENTERO al lado
// de la mayoría (brazo o cola): sus vértices del otro lado se duplican con los pesos de ese lado → se separan limpiamente.
let cutExtra = null;
if (spec.cutArmTail && pi === 0) {
  // grupos: A = antebrazo y mano · U = hombro y brazo · T<color> = cada cola · L = piernas · C = tronco y cabeza
  const grpB = order.map((n) => (/^tail_/.test(n) ? 'T' + (n.match(/^tail_([a-z]+)_/) || [, ''])[1] : /^(forearm|hand)/.test(n) ? 'A' + sideOf(n) : /^(clavicle|upper_arm)/.test(n) ? 'U' + sideOf(n) : /^(thigh|shin|foot|toe)/.test(n) ? 'L' : 'C'));
  // pares que se separan con un corte: el antebrazo/mano de todo lo que no sea su brazo; las colas, de los brazos
  const apart = (a, b) => {
    if (!a || !b || a === b) return false;
    const A = a[0], B = b[0];
    if (A === 'A' && B !== 'U' && B !== 'A') return true;
    if (B === 'A' && A !== 'U' && A !== 'A') return true;
    if ((A === 'T' && B === 'U') || (A === 'U' && B === 'T')) return true;
    return false;
  };
  const domOf = (v) => { let b = 0; for (let k = 1; k < 4; k++) if (W0[v * 4 + k] > W0[v * 4 + b]) b = k; return grpB[J0[v * 4 + b]]; };
  // sin mezclas: un vértice no lleva pesos de un grupo del que se separa
  for (let v = 0; v < NV; v++) {
    const d = domOf(v);
    let s = 0;
    for (let k = 0; k < 4; k++) { if (W0[v * 4 + k] > 0 && apart(d, grpB[J0[v * 4 + k]])) W0[v * 4 + k] = 0; s += W0[v * 4 + k]; }
    if (s > 0) for (let k = 0; k < 4; k++) W0[v * 4 + k] /= s;
  }
  const dom = Array.from({ length: NV }, (_, v) => domOf(v));
  const idxArr = Array.from({ length: IDX.getCount() }, (_, i) => IDX.getScalar(i));
  const dup = new Map(), extraV = [];
  let cut = 0;
  for (let t = 0; t < idxArr.length; t += 3) {
    const vs = [idxArr[t], idxArr[t + 1], idxArr[t + 2]], gs = vs.map((v) => dom[v]);
    if (!(apart(gs[0], gs[1]) || apart(gs[1], gs[2]) || apart(gs[0], gs[2]))) continue;
    // el triángulo se queda con el grupo de la mayoría (o, si los tres son distintos, con el primero que no sea el antebrazo)
    const count = {}; gs.forEach((g) => { count[g] = (count[g] || 0) + 1; });
    let own = Object.keys(count).sort((x, y) => count[y] - count[x])[0];
    if (count[own] === 1) own = gs.find((g) => g[0] !== 'A') || gs[0];
    const src = vs[gs.indexOf(own)];
    for (let k = 0; k < 3; k++) {
      if (gs[k] === own || !apart(gs[k], own)) continue;
      const key = vs[k] + ':' + src;
      if (!dup.has(key)) { dup.set(key, NV + extraV.length); extraV.push({ from: vs[k], w: src }); }
      idxArr[t + k] = dup.get(key);
    }
    cut++;
  }
  cutExtra = { idxArr, extraV };
  console.log(`corte brazos/colas/cuerpo: ${cut} triángulos, ${extraV.length} vértices duplicados`);
}
// cara rígida: los rasgos de la cara no se deforman (tools/faceFix.mjs)
if (pi === 0) {
  const face = applyRigidFace({ names: order, joints: J, J0, W0, pos, opts: spec.face || {} });
  console.log(`cara rígida: ${face.changed} vértices (radio ${face.radius?.toFixed(3)})`);
}
let J0o = J0, W0o = W0;
if (cutExtra && cutExtra.extraV.length) {
  // añade los vértices duplicados (misma posición, normal y UV; pesos del lado que se queda el triángulo)
  const E = cutExtra.extraV, NE = NV + E.length;
  for (const sem of prim.listSemantics()) {
    const acc = prim.getAttribute(sem), arr = acc.getArray(), es = acc.getElementSize();
    const out = new arr.constructor(NE * es); out.set(arr);
    E.forEach((e, i) => { for (let c = 0; c < es; c++) out[(NV + i) * es + c] = arr[e.from * es + c]; });
    acc.setArray(out);
  }
  J0o = new Uint16Array(NE * 4); J0o.set(J0); W0o = new Float32Array(NE * 4); W0o.set(W0);
  E.forEach((e, i) => { for (let c = 0; c < 4; c++) { J0o[(NV + i) * 4 + c] = J0[e.w * 4 + c]; W0o[(NV + i) * 4 + c] = W0[e.w * 4 + c]; } });
  const ia = new Uint32Array(cutExtra.idxArr);
  IDX.setArray(NE > 65535 ? ia : new Uint16Array(ia));
}
prim.setAttribute('JOINTS_0', doc.createAccessor('JOINTS_0').setType('VEC4').setArray(J0o).setBuffer(buffer));
prim.setAttribute('WEIGHTS_0', doc.createAccessor('WEIGHTS_0').setType('VEC4').setArray(W0o).setBuffer(buffer));
if (TAILA) { prim.setAttribute('_TAIL', null); TAILA.dispose(); }
console.log(`primitiva ${pi}: ${NV} vértices con pesos`);
}

// --- nodos de hueso, jerarquía y skin ---
const nodes = {};
for (const n of order) {
  const node = doc.createNode(n);
  const p = P[n];
  const wp = J[n], pp = p ? J[p] : [0, 0, 0];
  node.setTranslation([wp[0] - pp[0], wp[1] - pp[1], wp[2] - pp[2]]);
  nodes[n] = node;
}
for (const n of order) if (P[n]) nodes[P[n]].addChild(nodes[n]);
const scene = root.listScenes()[0];
scene.addChild(nodes.root);
const skin = doc.createSkin('rig');
const ibm = new Float32Array(NB * 16);
order.forEach((n, i) => {
  skin.addJoint(nodes[n]);
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -J[n][0], -J[n][1], -J[n][2], 1];
  ibm.set(m, i * 16);
});
skin.setInverseBindMatrices(doc.createAccessor('ibm').setType('MAT4').setArray(ibm).setBuffer(buffer));
skin.setSkeleton(nodes.root);
// el nodo con la malla usa el skin
const meshNode = root.listNodes().find((nd) => nd.getMesh() === mesh);
meshNode.setSkin(skin);
const mt = meshNode.getMatrix();
const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
if (mt.some((x, i) => Math.abs(x - ident[i]) > 1e-4)) console.warn('AVISO: el nodo de la malla tiene transformación; revisa que las articulaciones estén en su espacio local');

await io.write(output, doc);
console.log(`rig: ${NB} huesos, ${prims.length} primitiva(s) ->`, output);
