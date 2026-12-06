import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { terrainH } from './common.js';

/* ======================================================================
   CASAS DE FANTASÍA DE LAS IMÁGENES DE REFERENCIA (modeladas en código: no hay archivo 3D de ellas)
   AGUA  · 'agua_casa'   cabaña de madera con tejado de escamas azules y violetas, concha en la cumbre, ojos de buey y corales
         · 'agua_concha' casa-caracola nacarada con puerta redonda, corales y cristales
         · 'agua_barco'  barco varado con cabaña de escamas, ancla y cuerdas
         · 'agua_faro'   faro de piedra con linterna de cristal y cabaña de escamas a los pies
   ROCA  · 'roca_domo'   casa de rocas redondeadas con runas naranjas brillantes, arco de piedra y cristales
         · 'roca_torre'  torre de rocas apiladas con balcones, tejado cónico y cristal violeta
         · 'roca_piedra' cabaña de bloques de piedra con pilares de runas, tejado de pizarra y vigas
         · 'roca_grieta' dos grandes rocas con runas y ventanas, raíces y setas gigantes
   LAVA  · 'fuego_casa'  cabaña de madera en llamas sobre base de piedra con grietas de lava, cristales y setas de fuego
   Cada diseño es UN lote instanciado (malla con luz + malla emisiva sin luz). Puerta hacia +z; 1 unidad = 1 metro.
   ====================================================================== */

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

class Builder {
  constructor() { this.w = []; this.e = []; }
  _put(list, g, color, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    g = g.index ? g.toNonIndexed() : g.clone(); g.deleteAttribute('uv');
    const n = g.attributes.position.count, c = new THREE.Color(color), a = [];
    for (let i = 0; i < n; i++) a.push(c.r, c.g, c.b);
    g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3));
    g.applyMatrix4(new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(sx, sy, sz)));
    list.push(g);
  }
  box(w, h, d, c, x, y, z, rx = 0, ry = 0, rz = 0) { this._put(this.w, new THREE.BoxGeometry(w, h, d), c, x, y, z, 1, 1, 1, rx, ry, rz); }
  cyl(r0, r1, h, c, x, y, z, seg = 8, rx = 0, ry = 0, rz = 0) { this._put(this.w, new THREE.CylinderGeometry(r1, r0, h, seg), c, x, y, z, 1, 1, 1, rx, ry, rz); }
  cone(r, h, c, x, y, z, seg = 6, rx = 0, ry = 0, rz = 0) { this._put(this.w, new THREE.ConeGeometry(r, h, seg), c, x, y, z, 1, 1, 1, rx, ry, rz); }
  sph(r, c, x, y, z, sx = 1, sy = 1, sz = 1, detail = 0, rx = 0, ry = 0, rz = 0) { this._put(this.w, detail < 0 ? new THREE.SphereGeometry(r, 8, 5) : new THREE.IcosahedronGeometry(r, detail), c, x, y, z, sx, sy, sz, rx, ry, rz); }
  half(r, c, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) { this._put(this.w, new THREE.SphereGeometry(r, 12, 6, 0, TAU, 0, Math.PI / 2), c, x, y, z, sx, sy, sz, rx, ry, rz); }
  // emisivos (sin luz): runas, llamas, ventanas encendidas, cristales
  ebox(w, h, d, c, x, y, z, rx = 0, ry = 0, rz = 0) { this._put(this.e, new THREE.BoxGeometry(w, h, d), c, x, y, z, 1, 1, 1, rx, ry, rz); }
  econe(r, h, c, x, y, z, seg = 5, rx = 0, ry = 0, rz = 0) { this._put(this.e, new THREE.ConeGeometry(r, h, seg), c, x, y, z, 1, 1, 1, rx, ry, rz); }
  esph(r, c, x, y, z, sx = 1, sy = 1, sz = 1) { this._put(this.e, new THREE.IcosahedronGeometry(r, 0), c, x, y, z, sx, sy, sz); }
  ecyl(r0, r1, h, c, x, y, z, seg = 8) { this._put(this.e, new THREE.CylinderGeometry(r1, r0, h, seg), c, x, y, z); }
  done() {
    const m = (l) => (l.length ? mergeGeometries(l) : null);
    const out = { mw: m(this.w), me: m(this.e) };
    for (const g of [out.mw, out.me]) if (g) g.computeVertexNormals();
    return out;
  }
}

// tejado a dos aguas: losas + filas de escamas (disco aplastado) o tejas (cajas)
function gableRoof(B, w, d, rise, topY, { pal, scales = true, slab = 0x3a6aa8, over = 0.35 }) {
  const a = w / 2 + over, L = Math.hypot(a, rise), th = Math.atan2(rise, a), depth = d + over * 2;
  for (const sg of [-1, 1]) {
    B.box(L, 0.16, depth, slab, sg * a / 2, topY + rise / 2, 0, 0, 0, -sg * th);
    const rows = Math.ceil(L / 0.42);
    for (let i = 0; i < rows; i++) {
      const s = (i + 0.5) / rows, px = sg * a * (1 - s), py = topY + rise * s + 0.1;
      const cols = Math.ceil(depth / 0.5);
      for (let k = 0; k < cols; k++) {
        const pz = -depth / 2 + (k + 0.5 + (i % 2) * 0.5) * (depth / cols);
        if (Math.abs(pz) > depth / 2) continue;
        const col = pal[(i * 3 + k * 5 + (k % 3)) % pal.length];
        if (scales) B.sph(0.3, col, px, py, pz, 1, 0.35, 1, -1, 0, 0, -sg * th);
        else B.box(0.5, 0.07, 0.44, col, px, py, pz, 0, 0, -sg * th);
      }
    }
  }
  B.box(0.28, 0.2, depth + 0.1, 0x7a4a26, 0, topY + rise + 0.05, 0); // cumbrera
}
const timberFrame = (B, w, h, d, c = 0x6a4224) => {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(0.22, h, 0.22, c, sx * w / 2, h / 2, sz * d / 2);
  B.box(w + 0.1, 0.18, d + 0.1, c, 0, h * 0.5, 0); B.box(w + 0.12, 0.2, d + 0.12, c, 0, h, 0);
};
const door = (B, x, y, z, c = 0x7a4a26, w = 0.95, h = 1.7) => {
  B.box(w, h, 0.16, c, x, y + h / 2, z); B.cyl(w / 2, w / 2, 0.16, c, x, y + h, z, 8, Math.PI / 2);
  B.box(w + 0.3, 0.12, 0.2, 0x4a3018, x, y + h + w / 2 + 0.03, z);
};
const porthole = (B, x, y, z, ry = 0, c = 0xc08a48) => { B.cyl(0.42, 0.42, 0.12, c, x, y, z, 10, Math.PI / 2, ry); B.ecyl(0.3, 0.3, 0.14, 0x5a7ad8, x, y, z + 0.01, 10); };
const coral = (B, x, z, h, c) => { for (let k = 0; k < 3; k++) B.cyl(0.1, 0.07, h * (0.6 + k * 0.2), c, x + (k - 1) * 0.16, h * 0.3, z + (k % 2) * 0.12, 6, 0.2 * (k - 1), 0, 0.25 * (k - 1)); };
const crystals = (B, x, z, n, col, s = 1) => { for (let k = 0; k < n; k++) B.econe(0.13 * s, (0.5 + k * 0.18) * s, col, x + (k - n / 2) * 0.22 * s, (0.25 + k * 0.09) * s, z + (k % 2) * 0.15, 5, 0, 0, (k - n / 2) * 0.18); };
const shroom = (B, x, y, z, c, s = 1) => { B.cyl(0.05 * s, 0.07 * s, 0.3 * s, 0xece0c8, x, y + 0.15 * s, z, 5); B.sph(0.2 * s, c, x, y + 0.32 * s, z, 1, 0.55, 1, -1); };
const SCALE_PAL = [0x4a7fe0, 0x3fb8d8, 0x8a6cf0, 0x5aa0f0, 0x6fd0d8, 0xa07ef0];
const STONE = 0x7d7a80, SAND = 0xe8d8a8;

const DESIGNS = {
  /* ---------------- AGUA ---------------- */
  agua_casa: { hx: 2.9, hz: 2.6, h: 4.6, build(B) {
    B.cyl(3.4, 3.7, 0.6, 0x4f8a96, 0, 0.3, 0, 10); B.box(5.2, 0.3, 4.4, 0x5a7a86, 0, 0.7, 0.2);
    B.box(4.4, 2.5, 3.6, 0xc2b08c, 0, 2.0, 0); timberFrame(B, 4.4, 3.2, 3.6);
    B.box(4.5, 0.3, 0.12, 0x6a4224, 0, 2.2, 1.85);
    door(B, -0.9, 0.75, 1.82); B.half(0.8, 0x4a7fe0, -0.9, 2.9, 1.9, 1.2, 0.5, 0.6, Math.PI / 2 - 0.1);
    porthole(B, 1.1, 2.0, 1.86); porthole(B, 2.25, 2.0, 0.6, Math.PI / 2);
    gableRoof(B, 4.4, 3.6, 1.7, 3.35, { pal: SCALE_PAL });
    B.half(0.75, 0x8f9cf5, 0.4, 5.1, 0, 1, 0.9, 1.4);                         // concha en la cumbre
    B.half(0.5, 0xb8f0ee, -0.9, 4.9, 0.4, 1, 0.8, 1.2, 0, 0.6);
    for (let k = 0; k < 5; k++) B.box(0.45, 0.4, 0.45, 0x8a8a96, 1.1, 5.0 + k * 0.28, -1.0, 0, k * 0.28, 0); // chimenea retorcida
    B.cyl(0.18, 0.18, 0.1, 0xe8f0ff, 1.1, 6.5, -1.0, 6);
    coral(B, -3.3, 1.4, 1.1, 0xe0589e); coral(B, 3.2, 1.9, 1.0, 0xff8a48); coral(B, 1.9, 2.8, 0.9, 0x9a4ad8); coral(B, -2.6, 2.6, 0.8, 0xff8a48);
    crystals(B, 2.9, 0.4, 3, 0x7fe0ff); crystals(B, -3.0, -1.8, 2, 0x9fe8ff, 0.8);
    shroom(B, -3.0, 0.65, 0.4, 0xb05cff, 1.3); shroom(B, -2.4, 0.65, -0.4, 0x4fb8ff, 1.0);
    B.sph(0.3, 0xff9a48, 0.2, 0.62, 3.0, 1, 0.2, 1, -1);
  } },
  agua_concha: { hx: 3.4, hz: 3.2, h: 4.2, build(B) {
    B.cyl(3.5, 3.7, 0.4, SAND, 0, 0.2, 0, 12);
    B.sph(2.7, 0xe0c8a0, 0, 1.7, 0, 1.15, 0.85, 1.0, 1);                         // cuerpo
    B.half(3.1, 0x9ab4e8, 0, 1.2, -0.5, 1.15, 1.25, 1.0);                        // concha nacarada
    for (let k = -3; k <= 3; k++) B.cone(0.22, 2.6, 0xb8c8f5, k * 0.7, 2.4, -0.4, 5, 0.35 * Math.abs(k) * 0.2, 0, -k * 0.2);
    B.sph(0.7, 0xc8b4f0, 0.3, 2.6, 0.9, 1, 1, 0.5, 0);                           // espiral
    B.cyl(0.62, 0.62, 0.22, 0x6a7a96, -0.2, 1.2, 2.55, 12, Math.PI / 2); B.cyl(0.46, 0.46, 0.26, 0x6a4a30, -0.2, 1.2, 2.55, 12, Math.PI / 2);
    door(B, -0.2, 0.4, 2.5, 0x6a7a96, 1.1, 1.5);
    porthole(B, -2.3, 2.2, 1.5, -0.8, 0x6a7a96); porthole(B, 2.2, 2.0, 1.7, 0.8, 0x6a7a96);
    coral(B, 3.2, 1.0, 1.0, 0xe0589e); coral(B, -3.4, 0.6, 0.9, 0xc84ad8); coral(B, 2.6, 2.6, 0.7, 0xff8a48);
    crystals(B, -2.8, 2.6, 4, 0x7fd8ff); crystals(B, 3.0, -1.6, 3, 0xa8e8ff, 0.9);
    for (let k = 0; k < 6; k++) B.sph(0.22, 0x8a8a96, -2 + k * 0.7, 0.35, 3.1 + (k % 2) * 0.2, 1, 0.4, 1, 0);
    B.cone(0.3, 0.2, 0xff8a48, 3.4, 0.5, 2.3, 5);
  } },
  agua_barco: { hx: 4.4, hz: 2.3, h: 5.4, build(B) {
    B.cyl(4.7, 4.9, 0.4, 0x4a6e86, 0, 0.2, 0, 10);
    B.box(8.4, 1.4, 3.2, 0x7a4a26, 0, 1.2, 0); B.box(8.6, 0.16, 3.4, 0x5a3a1c, 0, 1.95, 0);        // casco
    B.cone(1.5, 3.0, 0x7a4a26, 4.7, 2.0, 0, 4, 0, Math.PI / 4, -Math.PI / 2.2);                   // proa
    B.cone(1.3, 2.4, 0x7a4a26, -4.6, 1.6, 0, 4, 0, Math.PI / 4, Math.PI / 2.2);
    B.box(8.0, 0.16, 3.0, 0x9a6a3a, 0, 2.05, 0);
    B.box(3.2, 1.8, 2.4, 0xc2b08c, -0.4, 3.0, 0); timberFrame(B, 3.2, 1.8, 2.4);
    B.box(3.2, 0.2, 2.4, 0x6a4224, -0.4, 3.9, 0);
    gableRoof(B, 2.4, 3.2, 1.3, 3.95, { pal: SCALE_PAL });
    porthole(B, -0.4, 3.0, 1.25); porthole(B, 1.2, 3.0, 1.25);
    B.half(0.5, 0x8f9cf5, -0.4, 5.3, 0, 1, 0.8, 1.2);
    for (let k = 0; k < 4; k++) B.box(0.4, 0.4, 0.4, 0x8a8a96, -1.4, 5.0 + k * 0.28, -0.7, 0, k * 0.3, 0);
    for (let k = 0; k < 3; k++) B.cyl(0.35, 0.35, 0.15, 0xc8a070, 3.0 + k * 0.2, 2.2 + k * 0.12, 0.8, 8);                // cuerdas
    B.cyl(0.07, 0.07, 1.6, 0x4a4a54, 4.2, 2.9, -1.4, 5); B.box(0.9, 0.12, 0.12, 0x4a4a54, 4.2, 3.6, -1.4); B.cone(0.3, 0.5, 0x4a4a54, 4.2, 2.1, -1.4, 4, Math.PI);
    coral(B, -4.6, 2.0, 1.1, 0xc84ad8); coral(B, 4.0, 2.4, 1.0, 0xe0589e); coral(B, -2.0, 2.4, 0.9, 0xff8a48);
    crystals(B, 4.6, -1.8, 3, 0x7fe0ff);
  } },
  agua_faro: { hx: 3.2, hz: 3.4, h: 9.6, build(B) {
    B.cyl(3.6, 3.9, 0.5, 0x4f8a96, 0, 0.25, 0, 10);
    B.cyl(1.7, 1.2, 6.0, 0xd8c8a4, -0.6, 3.5, -0.6, 10); for (let k = 0; k < 5; k++) B.box(2.6 - k * 0.2, 0.14, 2.6 - k * 0.2, 0x8a7a5a, -0.6, 1.2 + k * 1.1, -0.6, 0, k * 0.4, 0);
    B.cyl(1.9, 1.9, 0.3, 0x6a4224, -0.6, 6.6, -0.6, 10); B.cyl(1.7, 1.7, 0.2, 0x8a6a40, -0.6, 6.85, -0.6, 10);
    B.ecyl(0.95, 0.95, 1.4, 0xbff4ff, -0.6, 7.7, -0.6, 8); for (let k = 0; k < 6; k++) B.cyl(0.06, 0.06, 1.5, 0x6a4224, -0.6 + Math.cos(k * 1.05) * 1.0, 7.7, -0.6 + Math.sin(k * 1.05) * 1.0, 4);
    B.cone(1.5, 1.4, 0x4a7fe0, -0.6, 9.1, -0.6, 8); B.sph(0.22, 0xc8f0ff, -0.6, 9.9, -0.6, 1, 1, 1, 0);
    B.box(3.0, 1.9, 2.6, 0xc2b08c, 1.4, 1.5, 1.6); timberFrame(B, 3.0, 1.9, 2.6);
    gableRoof(B, 2.6, 3.4, 1.2, 2.55, { pal: SCALE_PAL }); door(B, 1.4, 0.55, 2.95); porthole(B, 2.4, 1.6, 2.95);
    for (let k = 0; k < 6; k++) B.box(1.0, 0.18, 0.6, 0x8a5a2e, -2.0 + k * 0.1, 0.7 + k * 0.45, 1.6 - k * 0.1, 0, 0.3);   // escalera de madera
    coral(B, -3.2, 1.4, 1.1, 0xe0589e); coral(B, 3.4, 2.2, 1.0, 0xff8a48); crystals(B, -2.8, 2.6, 3, 0x7fe0ff); shroom(B, 3.3, 0.5, -1.0, 0xb05cff, 1.4);
  } },
  /* ---------------- ROCA ---------------- */
  roca_domo: { hx: 3.4, hz: 3.4, h: 4.4, build(B) {
    const rock = [0xb8743c, 0xa8683a, 0xc4824a, 0x9c5e34];
    B.sph(2.0, rock[0], -1.5, 1.9, -0.6, 1, 1.1, 1, 1); B.sph(2.0, rock[1], 1.6, 1.9, -0.6, 1, 1.1, 1, 1);
    B.sph(1.9, rock[2], 0, 2.6, -1.4, 1.05, 1.1, 1, 1); B.sph(1.6, rock[3], -2.3, 1.2, 0.8, 1, 0.9, 1, 1); B.sph(1.6, rock[0], 2.4, 1.2, 0.8, 1, 0.9, 1, 1);
    B.box(2.4, 2.2, 1.6, 0x8a6a4a, 0, 1.1, 1.4); B.cyl(1.2, 1.2, 1.6, 0x8a6a4a, 0, 2.2, 1.4, 10, Math.PI / 2);
    for (let k = -3; k <= 3; k++) B.box(0.5, 0.5, 0.4, 0x9a7a56, k * 0.38, 2.3 + Math.cos(k * 0.5) * 0.85, 2.15, 0, 0, k * 0.16);
    door(B, 0, 0.3, 2.05, 0x6a4a2a, 1.1, 1.5); B.box(1.8, 0.18, 0.9, 0x8a8078, 0, 0.1, 2.7); B.box(1.4, 0.18, 0.7, 0x8a8078, 0, 0.3, 2.5);
    for (const [x, y, z] of [[-1.5, 3.2, 0.4], [1.6, 3.2, 0.4], [0, 4.1, -0.5], [-2.8, 1.6, 1.8], [2.9, 1.6, 1.8]]) { B.ebox(0.1, 0.9, 0.12, 0xff8a28, x, y, z + 0.6, 0.2, 0, 0.3); B.ebox(0.55, 0.1, 0.12, 0xff8a28, x, y + 0.2, z + 0.6); }
    B.ebox(1.4, 0.1, 0.1, 0xffa040, 0, 3.4, 0.2, 0, 0, 0.1);
    crystals(B, -3.6, 1.6, 4, 0xa84af0, 1.5); crystals(B, 3.8, 1.2, 4, 0x4a8ff0, 1.4); crystals(B, -1.0, 3.0, 2, 0xc880ff, 0.8);
    for (const [x, y, z, c] of [[-1.5, 3.9, -0.8, 0xd04a4a], [0.6, 4.4, -1.4, 0x4ab0f0], [1.8, 3.9, -0.6, 0xb04af0]]) shroom(B, x, y, z, c, 1.5);
    for (const [x, z] of [[-1.0, 2.8], [1.2, 2.6], [-3.0, 0.0]]) B.half(0.5, 0x6aa63a, x, 0, z, 1.2, 0.5, 1);
  } },
  roca_torre: { hx: 2.7, hz: 2.7, h: 9.4, build(B) {
    const rock = [0xb8743c, 0xa8683a, 0xc4824a];
    B.sph(2.4, rock[0], 0, 1.6, 0, 1, 0.9, 1, 1); B.sph(1.9, rock[1], 0, 3.8, 0, 1, 1, 1, 1); B.sph(1.5, rock[2], 0, 5.8, 0, 1, 1, 1, 1);
    B.cyl(1.5, 1.5, 1.0, 0x8a8078, 0, 7.2, 0, 8); B.cone(1.9, 2.4, 0x7a7a7e, 0, 8.7, 0, 8); B.econe(0.28, 1.0, 0xc070ff, 0, 10.4, 0, 5);
    for (const y of [3.4, 5.6]) { B.cyl(2.2, 2.2, 0.14, 0x7a4a26, 0, y, 0, 10); for (let k = 0; k < 10; k++) B.box(0.1, 0.7, 0.1, 0x7a4a26, Math.cos(k * 0.63) * 2.2, y + 0.4, Math.sin(k * 0.63) * 2.2); }
    door(B, 0, 0.2, 2.1, 0x6a4a2a, 1.0, 1.4); B.box(1.8, 0.16, 0.9, 0x8a8078, 0, 0.1, 2.6);
    for (const [y, z] of [[3.9, 1.7], [6.0, 1.4]]) { B.box(0.8, 1.1, 0.14, 0x4a3a2a, 0, y, z); B.ebox(0.55, 0.8, 0.12, 0xffb040, 0, y, z + 0.02); }
    B.ebox(0.1, 1.1, 0.12, 0xff8a28, 0.6, 2.2, 2.0); B.ebox(0.5, 0.1, 0.12, 0xff8a28, 0.6, 2.5, 2.0);
    for (let k = 0; k < 5; k++) { const a = k * 1.26; B.cyl(0.18, 0.05, 3.2, 0x6a4a2a, Math.cos(a) * 2.3, 0.9, Math.sin(a) * 2.3, 5, Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); }
    for (const [x, y, z] of [[1.5, 1.6, 1.2], [-1.6, 3.6, 0.8], [1.4, 5.3, -0.7]]) B.half(0.7, 0x6aa63a, x, y, z, 1.3, 0.5, 1);
    shroom(B, -2.6, 0.4, 1.6, 0xd04a4a, 1.4); shroom(B, 2.6, 0.3, -1.4, 0x4ab0f0, 1.2);
  } },
  roca_piedra: { hx: 2.9, hz: 2.5, h: 4.4, build(B) {
    B.box(5.0, 2.4, 4.0, 0x8a6a4e, 0, 1.2, 0);
    for (let y = 0; y < 4; y++) for (let k = 0; k < 6; k++) B.box(0.78, 0.5, 0.1, [0x9a7656, 0x866448, 0xa88260][(y + k) % 3], -2.0 + k * 0.8, 0.3 + y * 0.58, 2.03);
    for (const sx of [-1, 1]) { B.box(0.6, 2.6, 0.5, 0x7a6046, sx * 2.5, 1.3, 1.95); B.ebox(0.12, 0.9, 0.1, 0xff9a30, sx * 2.5, 1.5, 2.22); B.ebox(0.45, 0.1, 0.1, 0xff9a30, sx * 2.5, 1.9, 2.22); }
    B.box(1.4, 1.7, 0.4, 0x2a2018, 0, 0.85, 2.05); B.cyl(0.7, 0.7, 0.4, 0x2a2018, 0, 1.7, 2.05, 10, Math.PI / 2);
    B.box(1.9, 0.5, 0.9, 0x9a7a5a, 0, 0.25, 2.4);
    gableRoof(B, 5.0, 4.0, 1.5, 2.45, { pal: [0x4a4e5a, 0x3e424e, 0x555a68], scales: false, slab: 0x32343e, over: 0.6 });
    for (const sx of [-1, 1]) B.box(0.22, 2.0, 0.22, 0x7a4a26, sx * 2.6, 2.7, 2.1, 0, 0, sx * -0.8);
    B.box(0.3, 0.3, 4.8, 0x7a4a26, 0, 2.5, 0); B.half(0.6, 0x6aa63a, 0.8, 4.1, 0.4, 1.3, 0.5, 1);
    for (const [x, z, c] of [[-3.2, 1.0, 0x4a8ff0], [3.2, 1.2, 0xffb040]]) crystals(B, x, z, 3, c, 1.3);
    shroom(B, -2.4, 0, 2.6, 0xd04a4a, 1.2); shroom(B, 2.8, 0, 2.5, 0xe08a30, 1.1);
  } },
  roca_grieta: { hx: 3.0, hz: 2.8, h: 5.6, build(B) {
    B.sph(2.5, 0xb8743c, -1.3, 2.8, -0.3, 0.9, 1.3, 1, 1, 0, 0, 0.12); B.sph(2.4, 0xc4824a, 1.4, 2.7, -0.3, 0.9, 1.25, 1, 1, 0, 0, -0.12);
    B.sph(1.5, 0xa8683a, -2.1, 1.1, 1.0, 1, 0.9, 1, 1); B.sph(1.4, 0x9c5e34, 2.4, 1.0, 1.0, 1, 0.9, 1, 1);
    B.ebox(0.12, 4.6, 0.1, 0xff8a28, 0, 3.0, 0.0, 0, 0, 0.02);
    for (const [x, y, z, r] of [[-1.5, 3.4, 2.05, 0.1], [1.5, 3.4, 2.1, -0.1]]) { B.ebox(0.12, 1.1, 0.1, 0xff8a28, x, y, z, 0, 0, r); B.ebox(0.7, 0.12, 0.1, 0xff8a28, x, y + 0.2, z); B.ebox(0.5, 0.12, 0.1, 0xff8a28, x, y - 0.4, z, 0, 0, 0.6); }
    B.box(1.5, 2.2, 0.5, 0x8a6a4a, 0, 1.1, 1.6); B.cyl(0.75, 0.75, 0.5, 0x8a6a4a, 0, 2.2, 1.6, 10, Math.PI / 2);
    door(B, 0, 0.3, 1.8, 0x6a4a2a, 1.0, 1.4); B.box(1.7, 0.18, 0.8, 0x8a8078, 0, 0.1, 2.3);
    for (const [x, y] of [[-2.5, 2.5], [2.6, 2.0]]) { B.box(0.8, 1.0, 0.16, 0x4a3a2a, x, y, 1.6); B.ebox(0.55, 0.75, 0.12, 0xffb040, x, y, 1.62); }
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.4; B.cyl(0.2, 0.05, 3.4, 0x6a4a2a, Math.cos(a) * 3.2, 0.8, Math.sin(a) * 2.6 + 0.4, 5, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); }
    for (const [x, y, z, c] of [[-3.4, 0, 0.8, 0x9a4ad8], [3.6, 0, 0.6, 0x4a8ff0], [-3.0, 0, -1.6, 0xd04a4a], [3.2, 0, -1.5, 0xd04a4a]]) shroom(B, x, y, z, c, 2.4);
    B.half(0.7, 0x6aa63a, -0.2, 5.0, -0.3, 1.5, 0.5, 1);
  } },
  /* ---------------- LAVA ---------------- */
  fuego_casa: { hx: 3.0, hz: 2.6, h: 5.2, build(B) {
    B.cyl(3.5, 3.9, 0.6, 0x6a5a48, 0, 0.3, 0, 10); B.ecyl(3.3, 3.3, 0.06, 0xff7a1a, 0, 0.62, 0, 10);
    for (let k = 0; k < 9; k++) { const a = k * 0.7; B.sph(0.7 + (k % 3) * 0.15, k % 2 ? 0x6e6a66 : 0x58544f, Math.cos(a) * 3.0, 0.4, Math.sin(a) * 2.8, 1.2, 0.6, 1, 0, 0.3, a); }
    B.box(4.4, 2.6, 3.6, 0xb89868, 0, 1.9, 0); timberFrame(B, 4.4, 3.2, 3.6, 0x5a3a20);
    for (let k = 0; k < 8; k++) B.box(0.7, 0.4, 0.14, 0x6e6a66, -1.9 + k * 0.55, 0.85, 1.85);
    door(B, -0.9, 0.75, 1.82, 0x6a4020); B.ebox(0.9, 0.9, 0.14, 0xffa030, 1.1, 2.0, 1.84); B.box(1.2, 0.12, 0.2, 0x5a3a20, 1.1, 2.5, 1.86); B.box(1.2, 0.12, 0.2, 0x5a3a20, 1.1, 1.5, 1.86);
    gableRoof(B, 4.4, 3.6, 1.7, 3.35, { pal: [0x8a3a22, 0x7a3220, 0x9a4428, 0x6e2c1c], scales: false, slab: 0x4a2014 });
    for (const [x, y, z, s] of [[-1.4, 5.3, 0.4, 1.4], [0.4, 5.4, -0.6, 1.6], [1.6, 4.7, 0.6, 1.1], [-0.4, 3.7, 1.9, 0.9], [1.1, 2.3, 1.95, 0.9]]) {
      B.econe(0.3 * s, 1.2 * s, 0xff6a14, x, y, z, 6); B.econe(0.17 * s, 0.8 * s, 0xffe27a, x, y - 0.1, z, 5);
    }
    B.cyl(0.3, 0.3, 1.8, 0x5a5a60, -1.8, 4.9, -1.0, 6, 0, 0, 0.3); B.cone(0.4, 0.4, 0x4a4a52, -2.1, 5.9, -1.0, 6);
    B.cyl(0.3, 0.3, 1.6, 0x5a5a60, 1.9, 4.8, -1.2, 6, 0, 0, -0.3); B.cone(0.4, 0.4, 0x4a4a52, 2.2, 5.7, -1.2, 6);
    for (const [x, z] of [[3.3, 1.2], [-3.3, -0.4], [2.6, 2.6]]) { for (let k = 0; k < 3; k++) B.econe(0.14, 0.6 + k * 0.25, 0xff7a28, x + k * 0.2 - 0.2, 0.55 + k * 0.1, z, 5, 0, 0, (k - 1) * 0.3); }
    shroom(B, -3.0, 0.6, 1.8, 0xff7a28, 1.5); shroom(B, -2.6, 0.6, 2.4, 0xff9a40, 1.1);
  } },
};

export const FANTASY_WATER = ['agua_casa', 'agua_concha', 'agua_barco', 'agua_faro'];
export const FANTASY_ROCK = ['roca_domo', 'roca_torre', 'roca_piedra', 'roca_grieta'];
export const FANTASY_FIRE = ['fuego_casa'];

const GEO = {};
const geoOf = (k) => GEO[k] || (GEO[k] = DESIGNS[k].build ? (() => { const B = new Builder(); DESIGNS[k].build(B); return B.done(); })() : null);

/* lotes instanciados: uno por diseño */
export function fantasyHouseBatches() {
  const items = {};
  const wm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  const em = new THREE.MeshBasicMaterial({ vertexColors: true });
  return {
    add(kind, x, y, z, ry, s = 1) { (items[kind] || (items[kind] = [])).push([x, y, z, ry, s]); },
    flush(scene) {
      const grp = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (const [kind, list] of Object.entries(items)) {
        const G = geoOf(kind);
        const iw = new THREE.InstancedMesh(G.mw, wm, list.length); iw.castShadow = true; iw.receiveShadow = true; iw.frustumCulled = false;
        const ie = G.me ? new THREE.InstancedMesh(G.me, em, list.length) : null; if (ie) ie.frustumCulled = false;
        list.forEach(([x, y, z, ry, s], i) => { m.compose(v3(x, y, z), q.setFromEuler(e.set(0, ry, 0)), v3(s, s, s)); iw.setMatrixAt(i, m); if (ie) ie.setMatrixAt(i, m); });
        grp.add(iw); if (ie) grp.add(ie);
      }
      scene.add(grp); return grp;
    },
  };
}
export const designInfo = (k) => DESIGNS[k];

// altura del suelo bajo una huella (para asentar la casa sin flotar ni enterrarla)
function groundLo(x, z, r) {
  let lo = terrainH(x, z), hi = lo;
  for (let k = 0; k < 8; k++) { const a = k * TAU / 8, g = terrainH(x + Math.cos(a) * r, z + Math.sin(a) * r); lo = Math.min(lo, g); hi = Math.max(hi, g); }
  return { lo, hi };
}

/* Sustituye K.house mientras dura fn(): cada parcela recibe un diseño de `kinds` (en rotación). Con keepPrev, el primer
   puesto de cada ciclo lo conserva el K.house anterior (p. ej. la casa de calavera de Roca). Devuelve el lote ya volcado. */
export function withFantasyHouses(K, scene, kinds, fn, { keepPrev = false } = {}) {
  const prev = K.house, B = fantasyHouseBatches();
  let n = 0;
  K.house = (slot) => {
    const i = n++, cyc = keepPrev ? kinds.length + 1 : kinds.length, j = i % cyc;
    if (keepPrev && j === 0) return prev(slot);
    const kind = kinds[keepPrev ? j - 1 : j], D = DESIGNS[kind];
    const { x, z, w = 8, d = 7, facing = 0, zone = 'casa' } = slot;
    const sc = Math.max(0.78, Math.min(1.12, w / (D.hx * 2 * 1.05), d / (D.hz * 2 * 1.05)));
    const hx = D.hx * sc, hz = D.hz * sc, rotQ = Math.abs(Math.sin(facing)) > 0.7;
    const ex = rotQ ? hz : hx, ez = rotQ ? hx : hz;
    const gl = groundLo(x, z, Math.max(ex, ez) * 0.9), y = Math.min(gl.lo + 0.5, gl.hi) - 0.1;
    B.add(kind, x, y, z, facing, sc);
    const sk = 0.82, top = y + D.h * sc * 0.9;
    K.solid(x - ex * sk, x + ex * sk, y - 1, top, z - ez * sk, z + ez * sk, 'building');
    const fx = Math.sin(facing), fz = Math.cos(facing), dist = (Math.abs(fx) * ex + Math.abs(fz) * ez) + 2.4;
    K.cand('street', x + fx * dist, terrainH(x + fx * dist, z + fz * dist), z + fz * dist, { zone, type: 'ground' });
    const b = { x, z, w: ex * 2, d: ez * 2, h: top - y, roofY: top, kind: zone, solid: null, model: kind };
    K.buildings.push(b);
    return b;
  };
  try { fn(); } finally { K.house = prev; B.flush(scene); }
}
