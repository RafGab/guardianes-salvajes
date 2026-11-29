// HORNEADO DE NORMALES (alto → bajo): recupera en el mapa de normales del modelo del juego (~45 mil triángulos) el
// relieve del modelo original de Tripo (~5 millones), más el detalle del mapa de normales de Tripo. No cambia la
// geometría, los UV, los huesos, los pesos ni las animaciones: solo sustituye la imagen del mapa de normales.
//
// Uso: node tools/bake_normals.mjs ALTO.glb ALTO_NORMAL.rgb BAJO.glb SALIDA_NORMAL.rgb [TAMAÑO=2048]
//   ALTO_NORMAL.rgb: mapa de normales del original en bruto (RGB 8 bits, cuadrado; su lado se deduce del tamaño).
//   SALIDA_NORMAL.rgb: RGB 8 bits TAMAÑO×TAMAÑO (los píxeles sin cubrir se rellenan por dilatación).
// Ambos modelos comparten la distribución UV (el bajo sale de simplificar el alto conservando los UV).
// Convención de espacio tangente: la de three.js con glTF sin atributo TANGENT (derivadas de posición/UV,
// x a lo largo de dP/du e y a lo largo de -dP/dv).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [, , HI, HI_NRM, LO, OUT, SZ] = process.argv;
const S = Number(SZ || 2048);

const load = async (f) => {
  const d = await io.read(f), p = d.getRoot().listMeshes()[0].listPrimitives()[0];
  const get = (sem) => { const a = p.getAttribute(sem), n = a.getCount(), es = a.getElementSize(), o = new Float32Array(n * es), e = []; for (let i = 0; i < n; i++) { a.getElement(i, e); for (let k = 0; k < es; k++) o[i * es + k] = e[k]; } return o; };
  return { P: get('POSITION'), N: get('NORMAL'), U: get('TEXCOORD_0'), I: Uint32Array.from(p.getIndices().getArray()) };
};
console.time('carga');
const lo = await load(LO);
const hi = await load(HI);
console.timeEnd('carga');
console.log(`bajo: ${lo.I.length / 3} triángulos · alto: ${hi.I.length / 3} triángulos`);

// marco tangente por triángulo (dP/du, dP/dv) como las derivadas de three.js
function frame(M, t, out) {
  const a = M.I[t] , b = M.I[t + 1], c = M.I[t + 2];
  const e1x = M.P[b * 3] - M.P[a * 3], e1y = M.P[b * 3 + 1] - M.P[a * 3 + 1], e1z = M.P[b * 3 + 2] - M.P[a * 3 + 2];
  const e2x = M.P[c * 3] - M.P[a * 3], e2y = M.P[c * 3 + 1] - M.P[a * 3 + 1], e2z = M.P[c * 3 + 2] - M.P[a * 3 + 2];
  const du1 = M.U[b * 2] - M.U[a * 2], dv1 = M.U[b * 2 + 1] - M.U[a * 2 + 1], du2 = M.U[c * 2] - M.U[a * 2], dv2 = M.U[c * 2 + 1] - M.U[a * 2 + 1];
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-14) return false;
  const r = 1 / det;
  out[0] = (e1x * dv2 - e2x * dv1) * r; out[1] = (e1y * dv2 - e2y * dv1) * r; out[2] = (e1z * dv2 - e2z * dv1) * r; // dP/du
  out[3] = (e2x * du1 - e1x * du2) * r; out[4] = (e2y * du1 - e1y * du2) * r; out[5] = (e2z * du1 - e1z * du2) * r; // dP/dv
  const s = 1 / Math.sqrt(Math.max(out[0] ** 2 + out[1] ** 2 + out[2] ** 2, out[3] ** 2 + out[4] ** 2 + out[5] ** 2) || 1);
  for (let k = 0; k < 6; k++) out[k] *= s;
  for (let k = 3; k < 6; k++) out[k] = -out[k]; // y del mapa = -dP/dv
  return true;
}
// rasteriza en UV: llama cb(px, w0, w1, w2) por cada píxel cuyo centro cae dentro del triángulo
function raster(M, t, size, cb) {
  const a = M.I[t], b = M.I[t + 1], c = M.I[t + 2];
  const x0 = M.U[a * 2] * size, y0 = M.U[a * 2 + 1] * size, x1 = M.U[b * 2] * size, y1 = M.U[b * 2 + 1] * size, x2 = M.U[c * 2] * size, y2 = M.U[c * 2 + 1] * size;
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-12) return;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(size - 1, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(size - 1, Math.ceil(Math.max(y0, y1, y2)));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const px = x + 0.5, py = y + 0.5;
    const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
    const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
    const w2 = 1 - w0 - w1;
    if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
    cb(y * size + x, w0, w1, w2);
  }
}

// 1) bajo: qué triángulo y baricéntricas cubren cada píxel de la salida
console.time('bajo');
const loTri = new Int32Array(S * S).fill(-1), loW = new Float32Array(S * S * 2);
for (let t = 0; t < lo.I.length; t += 3) raster(lo, t, S, (i, w0, w1) => { loTri[i] = t; loW[i * 2] = w0; loW[i * 2 + 1] = w1; });
console.timeEnd('bajo');

// 2) alto: normal fina (geometría del original + mapa de normales de Tripo) en cada píxel cubierto
const raw = fs.readFileSync(HI_NRM), HS = Math.round(Math.sqrt(raw.length / 3));
const sampleHi = (u, v, o) => { // bilineal
  const x = u * HS - 0.5, y = v * HS - 0.5, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  o[0] = o[1] = o[2] = 0;
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const X = Math.min(HS - 1, Math.max(0, ix + dx)), Y = Math.min(HS - 1, Math.max(0, iy + dy)), k = (Y * HS + X) * 3;
    o[0] += w * (raw[k] / 127.5 - 1); o[1] += w * (raw[k + 1] / 127.5 - 1); o[2] += w * (raw[k + 2] / 127.5 - 1);
  }
};
console.time('alto');
const fine = new Float32Array(S * S * 3), has = new Uint8Array(S * S);
const fr = new Float64Array(6), tn = [0, 0, 0];
for (let t = 0; t < hi.I.length; t += 3) {
  if (!frame(hi, t, fr)) continue;
  const a = hi.I[t], b = hi.I[t + 1], c = hi.I[t + 2];
  raster(hi, t, S, (i, w0, w1, w2) => {
    if (loTri[i] < 0) return;
    let nx = hi.N[a * 3] * w0 + hi.N[b * 3] * w1 + hi.N[c * 3] * w2, ny = hi.N[a * 3 + 1] * w0 + hi.N[b * 3 + 1] * w1 + hi.N[c * 3 + 1] * w2, nz = hi.N[a * 3 + 2] * w0 + hi.N[b * 3 + 2] * w1 + hi.N[c * 3 + 2] * w2;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const u = hi.U[a * 2] * w0 + hi.U[b * 2] * w1 + hi.U[c * 2] * w2, v = hi.U[a * 2 + 1] * w0 + hi.U[b * 2 + 1] * w1 + hi.U[c * 2 + 1] * w2;
    sampleHi(u, v, tn);
    let fx = fr[0] * tn[0] + fr[3] * tn[1] + nx * tn[2], fy = fr[1] * tn[0] + fr[4] * tn[1] + ny * tn[2], fz = fr[2] * tn[0] + fr[5] * tn[1] + nz * tn[2];
    const fl = Math.hypot(fx, fy, fz) || 1;
    fine[i * 3] = fx / fl; fine[i * 3 + 1] = fy / fl; fine[i * 3 + 2] = fz / fl; has[i] = 1;
  });
}
console.timeEnd('alto');

// 3) expresar la normal fina en el espacio tangente del bajo
const out = Buffer.alloc(S * S * 3);
const fl = new Float64Array(6);
let cov = 0, lastT = -1, okT = false, agree = 0;
for (let i = 0; i < S * S; i++) {
  const t = loTri[i];
  if (t < 0 || !has[i]) continue;
  if (t !== lastT) { okT = frame(lo, t, fl); lastT = t; }
  if (!okT) continue;
  const a = lo.I[t], b = lo.I[t + 1], c = lo.I[t + 2], w0 = loW[i * 2], w1 = loW[i * 2 + 1], w2 = 1 - w0 - w1;
  let nx = lo.N[a * 3] * w0 + lo.N[b * 3] * w1 + lo.N[c * 3] * w2, ny = lo.N[a * 3 + 1] * w0 + lo.N[b * 3 + 1] * w1 + lo.N[c * 3 + 1] * w2, nz = lo.N[a * 3 + 2] * w0 + lo.N[b * 3 + 2] * w1 + lo.N[c * 3 + 2] * w2;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  // resolver f = x·T + y·B + z·N (matriz 3×3 por columnas T, B, N)
  const T0 = fl[0], T1 = fl[1], T2 = fl[2], B0 = fl[3], B1 = fl[4], B2 = fl[5];
  const f0 = fine[i * 3], f1 = fine[i * 3 + 1], f2 = fine[i * 3 + 2];
  agree += f0 * nx + f1 * ny + f2 * nz;
  const det = T0 * (B1 * nz - B2 * ny) - B0 * (T1 * nz - T2 * ny) + nx * (T1 * B2 - T2 * B1);
  if (Math.abs(det) < 1e-9) continue;
  let x = (f0 * (B1 * nz - B2 * ny) - B0 * (f1 * nz - f2 * ny) + nx * (f1 * B2 - f2 * B1)) / det;
  let y = (T0 * (f1 * nz - f2 * ny) - f0 * (T1 * nz - T2 * ny) + nx * (T1 * f2 - T2 * f1)) / det;
  let z = (T0 * (B1 * f2 - B2 * f1) - B0 * (T1 * f2 - T2 * f1) + f0 * (T1 * B2 - T2 * B1)) / det;
  if (z < 0.35) z = 0.35; // inclinación máxima ~70°: evita manchas oscuras donde el bajo dobla la superficie
  const L = Math.hypot(x, y, z); x /= L; y /= L; z /= L;
  out[i * 3] = Math.round((x * 0.5 + 0.5) * 255); out[i * 3 + 1] = Math.round((y * 0.5 + 0.5) * 255); out[i * 3 + 2] = Math.round((z * 0.5 + 0.5) * 255);
  has[i] = 2; cov++;
}
// 4) dilatación: los píxeles vacíos toman el valor de un vecino cubierto (evita costuras al filtrar)
for (let pass = 0; pass < 8; pass++) {
  const add = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x; if (has[i] === 2) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const j = Y * S + X; if (has[j] === 2) { add.push(i, j); break; } }
  }
  for (let k = 0; k < add.length; k += 2) { const i = add[k], j = add[k + 1]; out[i * 3] = out[j * 3]; out[i * 3 + 1] = out[j * 3 + 1]; out[i * 3 + 2] = out[j * 3 + 2]; }
  for (let k = 0; k < add.length; k += 2) has[add[k]] = 2;
}
for (let i = 0; i < S * S; i++) if (has[i] !== 2) { out[i * 3] = 128; out[i * 3 + 1] = 128; out[i * 3 + 2] = 255; }
fs.writeFileSync(OUT, out);
const ag = agree / Math.max(1, cov);
console.log(`coincidencia alto/bajo: ${ag.toFixed(3)}${ag < 0.75 ? '  ← AVISO: el bajo no coincide con el alto (¿pose cambiada?); no usar este mapa' : ''}`);
console.log(`horneado: ${cov} píxeles (${(cov / (S * S) * 100).toFixed(1)} %) → ${OUT}`);
