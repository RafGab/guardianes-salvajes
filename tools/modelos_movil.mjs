// VERSIONES PARA MÓVIL de los modelos con texturas grandes (public/models/m/...), y la lista src/mobile_models.js.
// El móvil ya reducía esas texturas al cargarlas (escenario 512 px; héroes y jefes 1024 px), pero para ello primero
// descomprimía las originales (hasta 4096 px) y ese pico de memoria cerraba la página en el iPhone. Estas copias traen
// las texturas ya reducidas: se ven igual en el móvil. La geometría se copia byte a byte y el ordenador usa los originales.
// Uso (necesita `sharp`):  node tools/modelos_movil.mjs  [carpeta de node_modules donde está sharp]
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = join(ROOT, 'public', 'models');
const require = createRequire(process.argv[2] ? join(process.argv[2], '_') : import.meta.url);
const sharp = require('sharp');

// la misma regla que src/glb.js
const isScenery = (url) => /\/props\//.test(url) && !/(jefe_|jeti|alien|monstruo|escorpion|soldado|ojo\.glb)/.test(url);

function listGLB(dir, rel = '') {
  const out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f), r = rel ? rel + '/' + f : f;
    if (statSync(p).isDirectory()) { if (r !== 'm') out.push(...listGLB(p, r)); }
    else if (f.endsWith('.glb')) out.push(r);
  }
  return out;
}

async function shrink(rel) {
  const buf = readFileSync(join(MODELS, rel));
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
  const max = isScenery('/models/' + rel) ? 512 : 1024;
  const replaced = new Map(); // bufferView -> datos nuevos
  let heavy = 0; // memoria que ocupan al descomprimirse las imágenes que habría que reducir
  for (const img of json.images || []) {
    if (img.bufferView === undefined) continue;
    const v = json.bufferViews[img.bufferView];
    const data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    const meta = await sharp(data).metadata();
    if (Math.max(meta.width, meta.height) <= max) continue;
    heavy += meta.width * meta.height * 4;
    let s = sharp(data).resize({ width: max, height: max, fit: 'inside' });
    if (meta.format === 'webp') s = s.webp({ quality: 92, alphaQuality: 100 });
    else if (meta.format === 'jpeg') s = s.jpeg({ quality: 92 });
    else s = s.png();
    replaced.set(img.bufferView, await s.toBuffer());
  }
  // solo merece la pena en los que provocan picos (el resto se cubre cargando pocos a la vez)
  if (!replaced.size || heavy < 24 * 1048576) return false;
  // se vuelve a montar el bloque binario: cada trozo (comprimido o no) en su nuevo desplazamiento
  const chunks = [];
  let offset = 0;
  const put = (data) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const at = offset;
    chunks.push(data); offset += data.length;
    return at;
  };
  json.bufferViews.forEach((v, i) => {
    const mo = v.extensions && v.extensions.EXT_meshopt_compression;
    if (mo && (mo.buffer || 0) === 0) mo.byteOffset = put(bin.subarray(mo.byteOffset || 0, (mo.byteOffset || 0) + mo.byteLength));
    if ((v.buffer || 0) !== 0) return; // vista sobre el búfer «de reserva» de meshopt: no tiene datos propios
    const data = replaced.get(i) || bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    v.byteOffset = put(data);
    v.byteLength = data.length;
  });
  const tail = (4 - (offset % 4)) % 4;
  if (tail) { chunks.push(Buffer.alloc(tail)); offset += tail; }
  json.buffers[0].byteLength = offset;
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + offset, 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(offset, 0); bh.writeUInt32LE(0x004e4942, 4);
  const out = join(MODELS, 'm', rel);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.concat([head, js, bh, ...chunks]));
  return true;
}

rmSync(join(MODELS, 'm'), { recursive: true, force: true });
const done = [];
for (const rel of listGLB(MODELS).sort()) if (await shrink(rel)) done.push(rel);
writeFileSync(join(ROOT, 'src', 'mobile_models.js'),
  '// Generado por tools/modelos_movil.mjs: modelos que tienen versión para móvil en public/models/m/\n' +
  'export const MOBILE_MODELS = new Set(' + JSON.stringify(done, null, 1) + ');\n');
console.log(done.length, 'modelos con versión para móvil');
