// Kyra con 4 colas: cuerpo (KYRA_WHITEFOX reducido, sin la cola pequeña ni el trozo suelto) + 4 copias de KYRA_FOXTAIL
// reducidas, con textura de pelo proyectada (delante/detrás) y degradado de color por cola (colores de las imágenes de
// referencia). Escribe el GLB montado y la especificación del esqueleto con las cadenas tail_<color>_1..5 + _end.
// Uso: node tools/kyra_colas.mjs CUERPO_BAJO.glb COLA_BAJA.glb ATLAS.png SALIDA.glb SALIDA_SPEC.json
//   CUERPO_BAJO / COLA_BAJA: KYRA_WHITEFOX y KYRA_FOXTAIL reducidos con gltf-transform optimize (ver models/README.txt).
//   ATLAS: 2048x1024 con la cola vista de frente (mitad izquierda) y de espaldas (mitad derecha), sin luz, en el
//   encuadre x -0.5..0.5, y 0..1. Configuración (corte de la cola vieja, línea central, colores, abanico): tools/kyra_colas.json
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [, , BODY, TAIL, ATLAS, OUT, OUT_SPEC] = process.argv;
const CFG = JSON.parse(fs.readFileSync(new URL('./kyra_colas.json', import.meta.url), 'utf8'));

/* ---------------- cuerpo ---------------- */
const doc = await io.read(BODY);
const root = doc.getRoot();
const mesh = root.listMeshes()[0];
const bprim = mesh.listPrimitives()[0];
{
  const P = bprim.getAttribute('POSITION').getArray(), NV = P.length / 3, I = bprim.getIndices().getArray();
  // islas (soldando por posición): se quitan los trozos sueltos pequeños
  const key = new Map(), wid = new Int32Array(NV);
  for (let v = 0; v < NV; v++) { const k = `${Math.round(P[v * 3] * 2e4)},${Math.round(P[v * 3 + 1] * 2e4)},${Math.round(P[v * 3 + 2] * 2e4)}`; if (!key.has(k)) key.set(k, key.size); wid[v] = key.get(k); }
  const par = new Int32Array(key.size).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < I.length; t += 3) { const a = find(wid[I[t]]), b = find(wid[I[t + 1]]), c = find(wid[I[t + 2]]); par[b] = a; par[find(c)] = a; }
  const cnt = new Map();
  for (let t = 0; t < I.length; t += 3) { const r = find(wid[I[t]]); cnt.set(r, (cnt.get(r) || 0) + 1); }
  const C = CFG.cut; // caja de la cola vieja
  const out = []; let small = 0, tailCut = 0;
  for (let t = 0; t < I.length; t += 3) {
    if (cnt.get(find(wid[I[t]])) < 300) { small++; continue; }
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { const v = I[t + k]; cx += P[v * 3] / 3; cy += P[v * 3 + 1] / 3; cz += P[v * 3 + 2] / 3; }
    if (Math.abs(cx) < C.maxAbsX && cy > C.y0 && cy < C.y1 && cz < C.zMax) { tailCut++; continue; }
    out.push(I[t], I[t + 1], I[t + 2]);
  }
  // segunda pasada: los restos pequeños que deja el corte de la cola vieja también se van
  const par2 = new Int32Array(key.size).map((_, i) => i);
  const find2 = (a) => { while (par2[a] !== a) { par2[a] = par2[par2[a]]; a = par2[a]; } return a; };
  for (let t = 0; t < out.length; t += 3) { const a = find2(wid[out[t]]), b = find2(wid[out[t + 1]]), c = find2(wid[out[t + 2]]); par2[b] = a; par2[find2(c)] = a; }
  const cnt2 = new Map();
  for (let t = 0; t < out.length; t += 3) { const r = find2(wid[out[t]]); cnt2.set(r, (cnt2.get(r) || 0) + 1); }
  const out2 = []; for (let t = 0; t < out.length; t += 3) if (cnt2.get(find2(wid[out[t]])) >= 400) out2.push(out[t], out[t + 1], out[t + 2]);
  console.log(`restos tras el corte: ${(out.length - out2.length) / 3} triángulos`);
  out.length = 0; out.push(...out2);
  bprim.getIndices().setArray(new Uint32Array(out));
  console.log(`cuerpo: quitados ${small} triángulos sueltos y ${tailCut} de la cola vieja; quedan ${out.length / 3}`);
}

/* ---------------- cola: soldar, reducir, normales ---------------- */
const tdoc = await io.read(TAIL);
const tprim = tdoc.getRoot().listMeshes()[0].listPrimitives()[0];
const TP = tprim.getAttribute('POSITION').getArray(), TI = tprim.getIndices().getArray();
const tkey = new Map(), remap = new Int32Array(TP.length / 3), wpos = [];
for (let v = 0; v < TP.length / 3; v++) {
  const k = `${Math.round(TP[v * 3] * 1e4)},${Math.round(TP[v * 3 + 1] * 1e4)},${Math.round(TP[v * 3 + 2] * 1e4)}`;
  if (!tkey.has(k)) { tkey.set(k, wpos.length / 3); wpos.push(TP[v * 3], TP[v * 3 + 1], TP[v * 3 + 2]); }
  remap[v] = tkey.get(k);
}
const wP = new Float32Array(wpos);
const wI = new Uint32Array(TI.length); for (let i = 0; i < TI.length; i++) wI[i] = remap[TI[i]];
const [sI, sErr] = MeshoptSimplifier.simplify(wI, wP, 3, CFG.tailTris * 3, 0.05, []);
// compactar
const used = new Map(), cP = [];
const cI = new Uint32Array(sI.length);
for (let i = 0; i < sI.length; i++) { const v = sI[i]; if (!used.has(v)) { used.set(v, cP.length / 3); cP.push(wP[v * 3], wP[v * 3 + 1], wP[v * 3 + 2]); } cI[i] = used.get(v); }
const LP = new Float32Array(cP), LN = new Float32Array(LP.length), NL = LP.length / 3;
for (let t = 0; t < cI.length; t += 3) {
  const a = cI[t] * 3, b = cI[t + 1] * 3, c = cI[t + 2] * 3;
  const ux = LP[b] - LP[a], uy = LP[b + 1] - LP[a + 1], uz = LP[b + 2] - LP[a + 2], vx = LP[c] - LP[a], vy = LP[c + 1] - LP[a + 1], vz = LP[c + 2] - LP[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  for (const o of [a, b, c]) { LN[o] += nx; LN[o + 1] += ny; LN[o + 2] += nz; }
}
for (let v = 0; v < NL; v++) { const l = Math.hypot(LN[v * 3], LN[v * 3 + 1], LN[v * 3 + 2]) || 1; LN[v * 3] /= l; LN[v * 3 + 1] /= l; LN[v * 3 + 2] /= l; }
console.log(`cola: ${TI.length / 3} → ${cI.length / 3} triángulos (error ${sErr.toFixed(4)}), ${NL} vértices`);

/* ---------------- línea central de la cola (espacio de la cola) → parámetro t (0 base … 1 punta) ---------------- */
const LINE = CFG.line;
const segL = []; let total = 0;
for (let i = 1; i < LINE.length; i++) { const l = Math.hypot(LINE[i][0] - LINE[i - 1][0], LINE[i][1] - LINE[i - 1][1]); segL.push(l); total += l; }
const paramOf = (x, y) => {
  let best = Infinity, bt = 0, acc = 0;
  for (let i = 1; i < LINE.length; i++) {
    const [ax, ay] = LINE[i - 1], [bx, by] = LINE[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    const d = Math.hypot(x - ax - dx * u, y - ay - dy * u);
    if (d < best) { best = d; bt = (acc + segL[i - 1] * u) / total; }
    acc += segL[i - 1];
  }
  return bt;
};
const pointAt = (t) => {
  let acc = 0; const target = t * total;
  for (let i = 1; i < LINE.length; i++) { if (acc + segL[i - 1] >= target || i === LINE.length - 1) { const u = Math.min(1, (target - acc) / segL[i - 1]); return [LINE[i - 1][0] + (LINE[i][0] - LINE[i - 1][0]) * u, LINE[i - 1][1] + (LINE[i][1] - LINE[i - 1][1]) * u, 0]; } acc += segL[i - 1]; }
};
const tOf = new Float32Array(NL); for (let v = 0; v < NL; v++) tOf[v] = paramOf(LP[v * 3], LP[v * 3 + 1]);

/* ---------------- color ---------------- */
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
const grad = (stops, t) => {
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], u = (t - t0) / (t1 - t0 || 1); const A = hex(c0), B = hex(c1); return A.map((a, k) => a + (B[k] - a) * u); }
  return hex(stops[stops.length - 1][1]);
};

/* ---------------- colocar las 4 colas ---------------- */
const B0 = CFG.base; // punto de la base en el espacio de la cola
const D2R = Math.PI / 180;
function xform(tc) {
  // espacio de la cola → mundo: (mirror o giro 180° en Y) · giro en el plano (Z) · inclinación hacia atrás (X) · escala · base
  const sgn = tc.side; // +1 = lado izquierdo del personaje (+X): espejo; -1 = lado derecho (-X): giro de 180°
  const az = tc.fan * D2R * (sgn > 0 ? -1 : 1), ax = tc.tilt * D2R, s = tc.scale;
  return (x, y, z, isDir = false) => {
    if (!isDir) { x -= B0[0]; y -= B0[1]; z -= B0[2]; }
    // la cara delantera de la cola mira hacia atrás (-Z)
    let X = sgn > 0 ? x : -x, Y = y, Z = -z;
    // giro en el plano de la espalda
    const X1 = X * Math.cos(az) - Y * Math.sin(az), Y1 = X * Math.sin(az) + Y * Math.cos(az);
    // inclinación hacia atrás
    const Y2 = Y1 * Math.cos(ax) - Z * Math.sin(ax), Z2 = Y1 * Math.sin(ax) + Z * Math.cos(ax);
    if (isDir) return [X1, Y2, Z2];
    return [X1 * s + tc.at[0], Y2 * s + tc.at[1], Z2 * s + tc.at[2]];
  };
}
const pos = [], nor = [], uv = [], col = [], tid = [], idx = [];
const joints = {};
CFG.tails.forEach((tc, ti) => {
  const f = xform(tc);
  const mir = tc.side > 0; // espejo: hay que invertir el orden de los triángulos
  const vid = [new Map(), new Map()];
  const get = (v, side) => {
    const m = vid[side];
    if (m.has(v)) return m.get(v);
    const x = LP[v * 3], y = LP[v * 3 + 1], z = LP[v * 3 + 2];
    pos.push(...f(x, y, z));
    const n = f(LN[v * 3], LN[v * 3 + 1], LN[v * 3 + 2], true); const nl = Math.hypot(...n) || 1; nor.push(n[0] / nl, n[1] / nl, n[2] / nl);
    const u = side === 0 ? (x + 0.5) * 0.5 : 0.5 + (0.5 - x) * 0.5;
    uv.push(Math.min(0.999, Math.max(0.001, u)), Math.min(0.999, Math.max(0.001, 1 - y)));
    col.push(...grad(tc.colors, tOf[v]));
    tid.push(ti + 1);
    const id = pos.length / 3 - 1; m.set(v, id); return id;
  };
  for (let t = 0; t < cI.length; t += 3) {
    const a = cI[t], b = cI[t + 1], c = cI[t + 2];
    // cara delantera o trasera según la normal del triángulo (espacio de la cola)
    const ux = LP[b * 3] - LP[a * 3], uy = LP[b * 3 + 1] - LP[a * 3 + 1], vx = LP[c * 3] - LP[a * 3], vy = LP[c * 3 + 1] - LP[a * 3 + 1];
    const side = ux * vy - uy * vx >= 0 ? 0 : 1;
    const A = get(a, side), Bv = get(b, side), Cv = get(c, side);
    if (mir) idx.push(A, Cv, Bv); else idx.push(A, Bv, Cv);
  }
  // articulaciones de esta cola a lo largo de su línea central
  const TJ = CFG.jointT;
  TJ.forEach((t, k) => { const p = pointAt(t); joints[k === TJ.length - 1 ? `tail_${tc.color}_end` : `tail_${tc.color}_${k + 1}`] = f(p[0], p[1], 0).map((x) => +x.toFixed(4)); });
});

/* ---------------- NACIMIENTO DE LAS COLAS: roseta de mechones de pelo ---------------- */
// Mechones hechos con la punta de la propia cola (pelo real del modelo, con su punta natural; no es un parche ni una
// esfera): se colocan en roseta en el nacimiento, cada uno apuntando hacia su cola y solapándose con los demás, con el
// color de la base de su cola (o la mezcla de dos colas vecinas). El corte del mechón queda en el centro, tapado por
// los otros. Cada mechón va con la cadena de huesos de su cola (se mueve con ella).
if (CFG.root) {
  const R = CFG.root, [t0, t1] = R.piece;
  const pa = pointAt(t0), pb = pointAt(t1);
  const ang0 = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
  const inP = new Uint8Array(NL); for (let v = 0; v < NL; v++) inP[v] = tOf[v] >= t0 && tOf[v] <= t1 ? 1 : 0;
  const tiOf = (c) => CFG.tails.findIndex((t) => t.color === c);
  for (const tf of R.tufts) {
    const A = CFG.tails[tiOf(tf.tail)], Bt = tf.mix ? CFG.tails[tiOf(tf.mix)] : null;
    // giro en el plano y luego media vuelta en Y (la cara delantera mira hacia atrás): la dirección final es tf.dir
    const rot = (180 - tf.dir) * D2R - ang0, ca = Math.cos(rot), sa = Math.sin(rot), tl = (tf.tilt || 0) * D2R, s = tf.scale;
    const f = (x, y, z, isDir = false) => {
      if (!isDir) { x -= pa[0]; y -= pa[1]; }
      const X = -(x * ca - y * sa), Y = x * sa + y * ca, Z = -z;
      const Y2 = Y * Math.cos(tl) - Z * Math.sin(tl), Z2 = Y * Math.sin(tl) + Z * Math.cos(tl);
      if (isDir) return [X, Y2, Z2];
      return [X * s + R.at[0], Y2 * s + R.at[1], Z2 * s + R.at[2] + (tf.dz || 0)];
    };
    const vid = [new Map(), new Map()];
    const get = (v, side) => {
      const m = vid[side];
      if (m.has(v)) return m.get(v);
      const x = LP[v * 3], y = LP[v * 3 + 1], z = LP[v * 3 + 2];
      pos.push(...f(x, y, z));
      const n = f(LN[v * 3], LN[v * 3 + 1], LN[v * 3 + 2], true); const nl = Math.hypot(...n) || 1; nor.push(n[0] / nl, n[1] / nl, n[2] / nl);
      const u = side === 0 ? (x + 0.5) * 0.5 : 0.5 + (0.5 - x) * 0.5;
      uv.push(Math.min(0.999, Math.max(0.001, u)), Math.min(0.999, Math.max(0.001, 1 - y)));
      const k = ((tOf[v] - t0) / (t1 - t0)) * R.colorMax; // colores de la base de la cola
      const c1 = grad(A.colors, k);
      col.push(...(Bt ? c1.map((c, i) => (c + grad(Bt.colors, k)[i]) / 2) : c1));
      tid.push(tiOf(tf.tail) + 1);
      const id = pos.length / 3 - 1; m.set(v, id); return id;
    };
    for (let t = 0; t < cI.length; t += 3) {
      const a = cI[t], b = cI[t + 1], c = cI[t + 2];
      if (!inP[a] || !inP[b] || !inP[c]) continue;
      const ux = LP[b * 3] - LP[a * 3], uy = LP[b * 3 + 1] - LP[a * 3 + 1], vx = LP[c * 3] - LP[a * 3], vy = LP[c * 3 + 1] - LP[a * 3 + 1];
      const side = ux * vy - uy * vx >= 0 ? 0 : 1;
      idx.push(get(a, side), get(b, side), get(c, side));
    }
  }
}

/* ---------------- primitiva de las colas en el mismo nodo del cuerpo ---------------- */
const buffer = root.listBuffers()[0];
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
const tex = doc.createTexture('kyra_colas').setImage(fs.readFileSync(ATLAS)).setMimeType('image/png');
const mat = doc.createMaterial('kyra_colas').setBaseColorTexture(tex).setRoughnessFactor(0.9).setMetallicFactor(0);
const tp = doc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
  .setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
  .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)))
  .setAttribute('COLOR_0', acc('VEC3', new Float32Array(col)))
  .setAttribute('_TAIL', acc('SCALAR', new Float32Array(tid)))
  .setIndices(acc('SCALAR', new Uint32Array(idx)))
  .setMaterial(mat);
mesh.addPrimitive(tp);
await io.write(OUT, doc);
console.log(`colas: ${idx.length / 3} triángulos, ${pos.length / 3} vértices`);

/* ---------------- especificación del esqueleto ---------------- */
const spec = JSON.parse(fs.readFileSync(new URL('./rigspecs/kyra.json', import.meta.url), 'utf8'));
for (const n of Object.keys(spec.joints)) if (/^tail_(\d+|end)$/.test(n)) delete spec.joints[n];
Object.assign(spec.joints, joints);
spec.extra = (spec.extra || []).filter((e) => !/^tail_/.test(e.name));
for (const tc of CFG.tails) {
  const n = CFG.jointT.length - 1;
  for (let k = 1; k <= n; k++) spec.extra.push({ name: `tail_${tc.color}_${k}`, parent: k === 1 ? 'root' : `tail_${tc.color}_${k - 1}` });
  spec.extra.push({ name: `tail_${tc.color}_end`, parent: `tail_${tc.color}_${n}` });
}
spec.tailIds = CFG.tails.map((t) => t.color); // _TAIL = 1..4 → cola de ese color
fs.writeFileSync(OUT_SPEC, JSON.stringify(spec, null, 1));
console.log('especificación:', OUT_SPEC);
