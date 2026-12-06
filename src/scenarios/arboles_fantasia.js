import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* ======================================================================
   ÁRBOLES DE FANTASÍA DE LAS IMÁGENES DE REFERENCIA (modelados en código: no hay archivo 3D de ellos)
   · 'seco'   → ARENA: tronco retorcido con raíces grandes y ramas que acaban en espirales, con manchas de musgo, cristales
                de colores, setas luminosas y un montículo de tierra con hierba en la base (imagen 1).
   · 'llamas' → LAVA: el mismo árbol, con grietas de lava en el tronco, llamas en las ramas y la base de piedra con
                lava entre las rocas (imagen 2).
   Cada especie es UN solo lote instanciado (2 mallas: madera/piedra con luz y emisivo sin luz) → muy barato para muchas copias.
   Altura de referencia: 1 unidad de la malla = 1 metro con h = 6 (se escala a la altura pedida).
   ====================================================================== */

const H0 = 6;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// tubo con radio que se afina a lo largo de una curva (r0 → r1); devuelve geometría con color por vértice
function tube(points, r0, r1, color, seg = 18, rad = 7, curveType = 'catmullrom') {
  const curve = new THREE.CatmullRomCurve3(points, false, curveType, 0.5);
  const frames = curve.computeFrenetFrames(seg, false);
  const pos = [], col = [], idx = [], c = new THREE.Color(color);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i];
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2, s = Math.sin(a), co = Math.cos(a);
      pos.push(p.x + (N.x * co + B.x * s) * r, p.y + (N.y * co + B.y * s) * r, p.z + (N.z * co + B.z * s) * r);
      const k = 0.85 + 0.15 * Math.sin(a * 2 + i * 0.7); // vetas de corteza
      col.push(c.r * k, c.g * k, c.b * k);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, b = a + rad + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const paint = (g, color) => {
  const n = g.attributes.position.count, c = new THREE.Color(color), a = [];
  for (let i = 0; i < n; i++) a.push(c.r, c.g, c.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3));
  return g;
};
const placed = (g, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(sx, sy, sz));
  g.applyMatrix4(m); return g;
};
// curva de rama que sube y acaba en espiral (como en la imagen)
function branchPoints(base, dir, len, curls, turn) {
  const pts = [base.clone()];
  const up = dir.clone().normalize(), side = new THREE.Vector3(-up.z, 0, up.x).normalize();
  let p = base.clone();
  for (let i = 1; i <= 4; i++) { p = p.clone().addScaledVector(up, len / 4).addScaledVector(side, Math.sin(i * 0.9) * 0.18 * turn); pts.push(p.clone()); }
  // espiral final: gira en el plano de (side, up) con radio decreciente
  const cx = p.clone();
  for (let k = 1; k <= 7; k++) {
    const a = (k / 7) * Math.PI * 2 * curls, rr = 0.55 * (1 - k / 9);
    pts.push(cx.clone().addScaledVector(side, Math.sin(a) * rr * turn).addScaledVector(up, (1 - Math.cos(a)) * rr + k * 0.04));
  }
  return pts;
}

function treeGeometries(kind) {
  const wood = [], glow = [], fire = kind === 'llamas';
  const bark = fire ? 0x7a4a26 : 0xa5622d, barkDark = fire ? 0x5a3418 : 0x8a4f22;
  // tronco: base ancha, ligera S, parte alta que se abre en dos
  wood.push(tube([v3(0, 0, 0), v3(0.12, 1.0, 0.05), v3(-0.1, 2.0, -0.08), v3(0.05, 3.0, 0.05), v3(0, 3.7, 0)], 0.95, 0.5, bark, 20, 9));
  wood.push(tube([v3(0, 3.2, 0), v3(-0.5, 3.9, 0.1), v3(-1.0, 4.6, 0.1)], 0.42, 0.22, barkDark, 8, 7));
  wood.push(tube([v3(0, 3.2, 0), v3(0.5, 3.9, -0.1), v3(1.0, 4.7, -0.2)], 0.42, 0.22, bark, 8, 7));
  // ramas con espirales
  const br = [
    [v3(-0.9, 4.5, 0.1), v3(-0.5, 1, 0.1), 1.5, 1.4, 1], [v3(-0.9, 4.5, 0.1), v3(-1, 0.45, 0.3), 1.9, 1.0, -1],
    [v3(1.0, 4.6, -0.2), v3(0.45, 1, -0.1), 1.6, 1.3, -1], [v3(1.0, 4.6, -0.2), v3(1.0, 0.5, 0.2), 1.9, 1.0, 1],
    [v3(0.1, 3.6, 0.3), v3(-0.1, 1, 0.9), 1.6, 1.2, 1], [v3(0.0, 3.6, -0.3), v3(0.1, 1, -0.9), 1.7, 1.0, -1],
    [v3(-0.5, 3.9, 0.1), v3(-1, 0.5, 0), 1.5, 1.1, 1], [v3(0.5, 3.9, -0.1), v3(1, 0.4, 0), 1.5, 1.1, -1],
  ];
  const tips = [];
  for (const [b, d, len, curls, turn] of br) {
    const pts = branchPoints(b, d, len, curls, turn);
    wood.push(tube(pts, 0.2, 0.05, bark, 22, 5));
    tips.push(pts[Math.floor(pts.length * 0.6)], pts[pts.length - 1]);
  }
  // raíces grandes que abrazan el suelo
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a);
    wood.push(tube([v3(ca * 0.45, 0.9, sa * 0.45), v3(ca * 1.0, 0.45, sa * 1.0), v3(ca * 1.6, 0.12, sa * 1.6), v3(ca * 2.0, 0.0, sa * 2.0)], 0.28, 0.07, barkDark, 8, 5));
  }
  // base: montículo (tierra o roca)
  const mound = new THREE.SphereGeometry(2.4, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2); mound.scale(1, 0.28, 1);
  wood.push(paint(mound, fire ? 0x57534f : 0x6b4a2c));
  if (fire) {
    for (let i = 0; i < 7; i++) { // rocas de la base con lava entre ellas
      const a = (i / 7) * Math.PI * 2, r = new THREE.DodecahedronGeometry(0.55 + (i % 3) * 0.15, 0);
      wood.push(placed(paint(r, i % 2 ? 0x6e6a66 : 0x58544f), Math.cos(a) * 2.1, 0.18, Math.sin(a) * 2.1, 1.1, 0.6, 1, 0.3, a, 0.2));
    }
    const lava = new THREE.TorusGeometry(2.3, 0.1, 5, 24); lava.rotateX(Math.PI / 2);
    glow.push(placed(paint(lava, 0xff7a1a), 0, 0.12, 0));
    // grietas de lava que suben por el tronco
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      glow.push(tube([v3(Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9), v3(Math.cos(a + 0.2) * 0.75, 1.2, Math.sin(a + 0.2) * 0.75), v3(Math.cos(a - 0.1) * 0.55, 2.2, Math.sin(a - 0.1) * 0.55), v3(Math.cos(a) * 0.4, 3.1, Math.sin(a) * 0.4)], 0.045, 0.02, 0xffa030, 12, 4));
    }
    // llamas: conos con la punta curvada, naranja y amarillo
    const flame = (x, y, z, s, c1) => {
      const f = new THREE.ConeGeometry(0.28 * s, 1.1 * s, 6, 1); f.translate(0, 0.55 * s, 0);
      const p = f.attributes.position; for (let i = 0; i < p.count; i++) { const h = p.getY(i) / (1.1 * s); p.setX(i, p.getX(i) + h * h * 0.18 * s); }
      glow.push(placed(paint(f, c1), x, y, z, 1, 1, 1, 0, x * 3, 0));
      const f2 = f.clone(); f2.scale(0.55, 0.7, 0.55); glow.push(placed(paint(f2, 0xffe27a), x, y, z));
    };
    for (const t of tips) flame(t.x, t.y - 0.1, t.z, 1.0, 0xff6a14);
    flame(0.3, 3.4, 0.2, 1.4, 0xff5a10); flame(-0.4, 1.0, 0.7, 1.1, 0xff7a1a); flame(0.5, 0.6, -0.8, 1.2, 0xff6a14); flame(0.0, 2.6, 0.7, 1.0, 0xff7a1a);
    // cristales de magma
    for (const [x, z, h, rz] of [[1.2, 0.8, 0.9, 0.25], [-1.1, 1.0, 0.7, -0.3], [0.5, -1.4, 0.8, 0.2]]) {
      const c = new THREE.ConeGeometry(0.2, h, 5); c.translate(0, h / 2, 0); glow.push(placed(paint(c, 0xff8a28), x, 0.1, z, 1, 1, 1, 0, 0, rz));
    }
  } else {
    // musgo en las ramas y el tronco
    for (const [x, y, z, s] of [[0.35, 2.7, 0.3, 0.55], [-0.5, 4.3, 0.1, 0.4], [0.9, 4.6, -0.2, 0.4], [-0.2, 1.0, 0.7, 0.4], [0.2, 0.1, 0.0, 0.5]]) {
      const m = new THREE.SphereGeometry(1, 8, 5); m.scale(s * 1.3, s * 0.35, s); wood.push(placed(paint(m, 0x5f9a3a), x, y, z));
    }
    for (let i = 0; i < 12; i++) { // hierba de la base
      const a = (i / 12) * Math.PI * 2, bl = new THREE.ConeGeometry(0.07, 0.5, 3); bl.translate(0, 0.25, 0);
      wood.push(placed(paint(bl, 0x58a637), Math.cos(a) * 1.7, 0.25, Math.sin(a) * 1.7, 1, 1, 1, 0.2, a, 0.2));
    }
    // cristales de colores y setas luminosas
    const cols = [0x4fa8ff, 0xb05cff, 0x3fe0c8, 0xff7ad0];
    [[0.85, 2.3, 0.35], [-0.7, 1.6, 0.5], [0.55, 3.1, 0.3], [1.4, 0.2, 0.9], [-1.5, 0.2, 0.5]].forEach(([x, y, z], i) => {
      const c = new THREE.ConeGeometry(0.1, 0.45, 5); c.translate(0, 0.22, 0); glow.push(placed(paint(c, cols[i % 4]), x, y, z, 1, 1, 1, 0.2, 0, -0.4 + i * 0.2));
    });
    [[-0.8, 0.5, 0.6, 0xff8a3a], [0.7, 0.9, 0.7, 0x4fb8ff], [-1.3, 0.2, 0.6, 0xb05cff], [1.2, 0.2, 0.7, 0xff8a3a], [0.4, 1.4, 0.6, 0x4fb8ff]].forEach(([x, y, z, c], i) => {
      const cap = new THREE.SphereGeometry(0.2, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, 0.7, 1);
      glow.push(placed(paint(cap, c), x, y + 0.14, z));
      wood.push(placed(paint(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 5), 0xece0c8), x, y + 0.07, z));
    });
  }
  const strip = (g) => { g.deleteAttribute('uv'); return g; };
  const mw = mergeGeometries(wood.map((g) => strip(g.index ? g.toNonIndexed() : g)));
  const mg = glow.length ? mergeGeometries(glow.map((g) => strip(g.index ? g.toNonIndexed() : g))) : null;
  for (const g of [mw, mg]) if (g) g.computeVertexNormals();
  return { mw, mg };
}

const CACHE = {};
/* lote de árboles de una especie: add(x, y, z, altura, giro) y flush(scene) al terminar */
export function fantasyTreeBatch(kind) {
  const items = [];
  return {
    add(x, y, z, h, ry = 0) { items.push([x, y, z, h, ry]); },
    get count() { return items.length; },
    flush(scene) {
      if (!items.length) return null;
      const G = CACHE[kind] || (CACHE[kind] = treeGeometries(kind));
      const grp = new THREE.Group();
      const wm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
      const gm = new THREE.MeshBasicMaterial({ vertexColors: true });
      const iw = new THREE.InstancedMesh(G.mw, wm, items.length); iw.castShadow = true; iw.receiveShadow = true;
      const ig = G.mg ? new THREE.InstancedMesh(G.mg, gm, items.length) : null;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      items.forEach(([x, y, z, h, ry], i) => {
        const s = h / H0;
        m.compose(v3(x, y, z), q.setFromEuler(e.set(0, ry, 0)), v3(s, s, s));
        iw.setMatrixAt(i, m); if (ig) ig.setMatrixAt(i, m);
      });
      iw.frustumCulled = false; grp.add(iw);
      if (ig) { ig.frustumCulled = false; grp.add(ig); }
      scene.add(grp);
      return grp;
    },
  };
}
