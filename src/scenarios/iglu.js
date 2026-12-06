import * as THREE from 'three';
import { terrainH } from './common.js';

/* ======================================================================
   IGLÚ DE RUNAS DE HIELO (Nieve)
   Diseño de la imagen de referencia: cúpula de bloques de hielo pastel (azul, violeta y turquesa) con runas, entrada en
   arco con nieve encima y carámbanos, chimenea de piedra, base de nieve, cristales, setas y dos farolillos en la puerta.
   · Se puede ENTRAR: la cúpula es hueca y la puerta (de 2,6 m de ancho y 2,4 m de alto) no tiene colisión.
   · Las paredes tienen colisión con piezas pequeñas alrededor del círculo, menos en el hueco de la puerta; el túnel de
     entrada tiene sus dos muros. El interior es transitable de lado a lado.
   · La medalla del mundo está dentro, al fondo, y se recoge al tocarla (coleccionable «medal» del sistema de Camp Fire).
   Todo son lotes instanciados (3 mallas para los bloques) y materiales compartidos.
   ====================================================================== */

const R = 3.9;            // radio medio de la cúpula (los bloques tienen 0,55 de grosor)
const COURSES = 6;
const DOOR = 1.5;         // medio ancho de la puerta (3 m de hueco; con colisión libre ≈ 1,9 m)
const PALETTE = [0x8fc7ff, 0xa9a4ff, 0x7fe3d6, 0x9bb7ff, 0xb9a0f2, 0x86d9ee];

export function buildIglu(K, scene, { x, z, face }) {
  const g = terrainH(x, z);
  const grp = new THREE.Group();
  grp.position.set(x, g, z);
  grp.rotation.y = face;

  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05, ...o });
  const snow = mat(0xf2f8ff, { roughness: 0.9 });
  const mortar = mat(0x7d93b4, { roughness: 0.9, side: THREE.DoubleSide });
  const stone = mat(0x6f86a6, { roughness: 0.85 });
  const blockMat = mat(0xffffff, { roughness: 0.4, metalness: 0.1, emissive: 0x223a66, emissiveIntensity: 0.35 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd27a });

  // ---- bloques de la cúpula (instanciados con color propio) ----
  const blocks = [];
  const M = new THREE.Matrix4(), S = new THREE.Matrix4(), B = new THREE.Matrix4();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  const hAng = Math.asin(DOOR / R); // medio hueco angular de la puerta (a ras de suelo)
  for (let i = 0; i < COURSES; i++) {
    const phi = ((i + 0.5) / COURSES) * (Math.PI / 2);
    const rr = R * Math.cos(phi), n = Math.max(5, Math.round((Math.PI * 2 * rr) / 1.25));
    const w = (Math.PI * 2 * rr) / n, h = R * (Math.PI / 2) / COURSES;
    for (let k = 0; k < n; k++) {
      const a = ((k + (i % 2) * 0.5) / n) * Math.PI * 2; // 0 = +z (hacia la puerta)
      const da = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      if ((i === 0 || i === 1) && da < hAng + 0.07) continue;
      if (i === 2 && da < 0.2) continue;
      Z.set(Math.cos(phi) * Math.sin(a), Math.sin(phi), Math.cos(phi) * Math.cos(a)); // radial
      X.set(Math.cos(a), 0, -Math.sin(a));                                              // tangente horizontal
      Y.crossVectors(Z, X);
      M.makeBasis(X, Y, Z).setPosition(Z.x * R, Z.y * R, Z.z * R);
      S.makeScale(w * 0.94, h * 0.93, 0.55);
      B.multiplyMatrices(M, S);
      blocks.push({ m: B.clone(), c: PALETTE[(i * 3 + k * 5 + ((k * 7) % 3)) % PALETTE.length] });
    }
  }
  // remate de la cúpula
  Y.set(0, 1, 0);
  blocks.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(0, R + 0.1, 0), new THREE.Quaternion(), new THREE.Vector3(1.6, 0.5, 1.6)), c: PALETTE[0] });

  // ---- arco de entrada (3 anillos de bloques) y muros bajos laterales ----
  const AR = DOOR, AC = 1.1; // radio del arco y altura a la que arranca
  for (let kz = 0; kz < 3; kz++) {
    const zc = R + 0.15 + kz * 0.85;
    for (let j = 0; j < 7; j++) {
      const ang = ((j + 0.5) / 7) * Math.PI;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang - Math.PI / 2);
      blocks.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(AR * Math.cos(ang), AC + AR * Math.sin(ang), zc), q, new THREE.Vector3(1.35, 0.55, 0.82)), c: PALETTE[(j + kz * 2) % PALETTE.length] });
    }
    for (const sx of [-1, 1]) for (let l = 0; l < 2; l++) {
      blocks.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(sx * AR, 0.28 + l * 0.56, zc), new THREE.Quaternion(), new THREE.Vector3(0.55, 0.56, 0.82)), c: PALETTE[(l + kz + (sx > 0 ? 3 : 0)) % PALETTE.length] });
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const im = new THREE.InstancedMesh(box, blockMat, blocks.length);
  const col = new THREE.Color();
  blocks.forEach((b, i) => { im.setMatrixAt(i, b.m); col.setHex(b.c); im.setColorAt(i, col); });
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
  im.castShadow = true; im.receiveShadow = true;
  grp.add(im);

  // mortero: casquete oscuro bajo los bloques (las juntas) con el hueco de la puerta recortado por los propios bloques
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R - 0.05, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), mortar);
  dome.castShadow = true;
  grp.add(dome);
  // la puerta: el casquete se recorta con un arco oscuro (boca) para poder ver y pasar
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(AR, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x120e0a }));
  // (el casquete es un tapón sin colisión: para dejar paso real se oculta con un hueco ->) se sustituye por una esfera recortada
  mouth.visible = false;
  grp.add(mouth);
  dome.geometry.dispose();
  // cúpula con el hueco de la puerta: se construye por tiras de latitud y se omiten las tiras de la puerta
  dome.geometry = domeWithDoor();
  dome.material = mortar;

  // ---- nieve: base, capa sobre el arco, tejadillo ----
  const base = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.8, 1.4, 28), snow);
  base.position.y = -0.62; base.scale.set(1, 1, 1.0); base.receiveShadow = true; grp.add(base);
  for (const [bx, bz, s] of [[-5.2, 1.5, 1.7], [4.8, -2.2, 1.4], [3.4, 5.4, 1.2], [-3.2, -5.2, 1.5]]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), snow); m.scale.set(s * 1.5, s * 0.45, s * 1.2); m.position.set(bx, -0.05, bz); m.receiveShadow = true; grp.add(m);
  }
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), snow);
  cap.scale.set(1.75, 0.42, 2.05); cap.position.set(0, AC + AR + 0.28, R + 1.35); cap.castShadow = true; grp.add(cap);
  // carámbanos bajo el arco
  const ice = mat(0xcfefff, { roughness: 0.15, transparent: true, opacity: 0.85 });
  for (let j = 0; j < 7; j++) {
    const ang = Math.PI * (0.18 + j * 0.105), l = 0.32 + ((j * 37) % 5) * 0.09;
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, l, 5), ice);
    c.rotation.x = Math.PI; c.position.set((AR - 0.1) * Math.cos(ang), AC + (AR - 0.1) * Math.sin(ang) - l / 2, R + 2.5); grp.add(c);
  }
  // chimenea de piedra en la parte trasera de la cúpula
  const ch = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.3, 1.0), stone); ch.position.set(0.2, R * Math.sin(1.0) + 0.45, -R * Math.cos(1.0)); ch.rotation.y = 0.3; ch.castShadow = true; grp.add(ch);
  const chTop = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.28, 1.25), snow); chTop.position.set(0.2, ch.position.y + 0.78, ch.position.z); grp.add(chTop);
  // cristales, setas y farolillos
  const crystal = mat(0x7fdcff, { emissive: 0x2a8fd0, emissiveIntensity: 0.7, roughness: 0.2, transparent: true, opacity: 0.92 });
  for (const [cx, cz, hh] of [[-5.0, 3.0, 1.5], [-4.6, 3.6, 0.9], [-5.5, 2.5, 1.1], [5.2, 2.4, 1.3], [5.7, 1.9, 0.8], [-1.8, R + 2.2, 0.7]]) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.22 + hh * 0.08, hh, 5), crystal);
    c.position.set(cx, hh / 2 - 0.1, cz); c.rotation.z = (cx % 1) * 0.3; c.castShadow = true; grp.add(c);
  }
  for (const [mx, mz, mc] of [[-4.3, 5.0, 0x6f8cff], [-3.7, 5.5, 0x8fe3d6], [4.4, 4.6, 0xd28cff]]) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.34, 6), mat(0xeeeeff)); st.position.set(mx, 0.12, mz); grp.add(st);
    const cp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(mc, { emissive: mc, emissiveIntensity: 0.25 })); cp.position.set(mx, 0.28, mz); grp.add(cp);
  }
  for (const sx of [-1, 1]) {
    const fz = R + 3.0;
    const fb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), mat(0x9fc4d8)); fb.position.set(sx * 1.9, 0.25, fz); grp.add(fb);
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.24), glow); fl.position.set(sx * 1.9, 0.67, fz); grp.add(fl);
    const fc = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.2, 4), mat(0x9fc4d8)); fc.position.set(sx * 1.9, 0.94, fz); fc.rotation.y = Math.PI / 4; grp.add(fc);
  }
  // suelo del interior: losa de hielo claro
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R - 0.3, 24), mat(0xc9e6f7, { roughness: 0.25 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.07; floor.receiveShadow = true; grp.add(floor);

  scene.add(grp);

  // ---- colisiones: anillo de piezas pequeñas (menos el hueco de la puerta) y los dos muros del túnel ----
  const c = Math.cos(face), s = Math.sin(face);
  const W = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const solids = [];
  const piece = (lx, lz, hw, hd) => { // pieza de colisión alineada con los ejes del mundo que cubre el cuadrado girado
    const [wx, wz] = W(lx, lz);
    const e = Math.abs(c) * hw + Math.abs(s) * hd, f = Math.abs(s) * hw + Math.abs(c) * hd;
    solids.push(K.solid(wx - e, wx + e, g - 1, g + 3.0, wz - f, wz + f, 'building'));
  };
  const nSeg = 30, rw = R + 0.05;
  for (let k = 0; k < nSeg; k++) {
    const a = (k / nSeg) * Math.PI * 2;
    const da = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (da < hAng + 0.1) continue; // la puerta
    piece(Math.sin(a) * rw, Math.cos(a) * rw, 0.52, 0.52);
  }
  for (const sx of [-1, 1]) for (let kz = 0; kz < 3; kz++) piece(sx * (AR + 0.1), R + 0.2 + kz * 0.85, 0.25, 0.5);
  // medalla: dentro, al fondo, a la altura del pecho
  const [mx, mz] = W(0, -1.7);
  return { medal: { x: mx, y: g + 1.5, z: mz, kind: 'medal', secret: 'iglu' }, door: W(0, R + 3.4), solids, group: grp };
}

// cúpula de mortero con el hueco de la puerta (se omiten las caras cuyo centro cae en la boca)
function domeWithDoor() {
  const geo = new THREE.SphereGeometry(R - 0.05, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed();
  const pos = geo.attributes.position, keep = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, i + k); cx += v.x / 3; cy += v.y / 3; cz += v.z / 3; }
    const inMouth = cz > 0 && Math.abs(cx) < DOOR && (cy - 1.1) ** 2 + cx * cx < DOOR * DOOR + 0.01 || (cz > 0 && Math.abs(cx) < DOOR && cy < 1.1);
    if (!inMouth) keep.push(i, i + 1, i + 2);
  }
  const out = new THREE.BufferGeometry();
  const arr = [], uv = [], nr = [];
  const uvA = geo.attributes.uv, nA = geo.attributes.normal;
  for (const i of keep) { arr.push(pos.getX(i), pos.getY(i), pos.getZ(i)); uv.push(uvA.getX(i), uvA.getY(i)); nr.push(nA.getX(i), nA.getY(i), nA.getZ(i)); }
  out.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  return out;
}
