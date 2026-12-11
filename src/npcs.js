import * as THREE from 'three';
import { makeCanvas, texFromCanvas, makeRng, TAU, lerp } from './utils.js';
import { loadGLB, cachedGLB, normalizeModel } from './glb.js';
import { modelUrl } from './scale.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const M = (geo, mat, parent, o = {}) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(o.x || 0, o.y || 0, o.z || 0);
  m.scale.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
  m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  m.castShadow = o.shadow !== false;
  if (parent) parent.add(m);
  return m;
};
const sph = (r, w = 14, h = 10, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl);
const cap = (r, l, s = 3, rad = 8) => new THREE.CapsuleGeometry(r, l, s, rad);
const cone = (r, h, s = 6) => new THREE.ConeGeometry(r, h, s);
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.02, ...o });

export const VICTIM_KINDS = {
  perro: { label: 'Perro', animal: true, scale: 1.25, icon: '🐕' },
  gato: { label: 'Gato', animal: true, scale: 1.25, icon: '🐈' },
  ciervo: { label: 'Cervatillo', animal: true, scale: 1.0, icon: '🦌' },
  // rescatables con modelo 3D propio (public/models/props): cachorro de border collie, zorro blanco y lince pequeño
  collie: { label: 'Perro', animal: true, scale: 1, icon: '🐶' },
  zorro: { label: 'Fox', animal: true, scale: 1, icon: '🦊' },
  lince: { label: 'Lince pequeño', animal: true, scale: 1, icon: '🐱' },
  hombre: { label: 'Hombre', animal: false, scale: 1.25, icon: '👨' },
  mujer: { label: 'Mujer', animal: false, scale: 1.2, icon: '👩' },
  nino: { label: 'Niño', animal: false, scale: 0.95, icon: '👧' },
  anciano: { label: 'Anciano', animal: false, scale: 1.15, icon: '👴' },
  // rescatables nuevos con modelo 3D propio
  abuela: { label: 'Abuela', animal: false, scale: 1, icon: '👵' },
  bombero: { label: 'Bombero', animal: false, scale: 1, icon: '🧑‍🚒' },
  // rescatables nuevos (carpeta CHARACTER): niña de jersey arcoíris, niño de chaqueta roja y niña con auriculares
  nina_rizos: { label: 'Niña', animal: false, scale: 1, icon: '👧' },
  nino_rojo: { label: 'Niño', animal: false, scale: 1, icon: '👦' },
  nina_cyber: { label: 'Niña', animal: false, scale: 1, icon: '🎧' },
  // animales con modelo 3D de la carpeta CHARACTER (gatos, caballo, oveja y vaca)
  gato_rojo: { label: 'Gato', animal: true, scale: 1, icon: '🐈' },
  gato_blanco: { label: 'Gato', animal: true, scale: 1, icon: '🐈' },
  caballo: { label: 'Caballo', animal: true, scale: 1, icon: '🐴' },
  oveja: { label: 'Oveja', animal: true, scale: 1, icon: '🐑' },
  vaca: { label: 'Vaca', animal: true, scale: 1, icon: '🐄' },
};

const SKINS = [0xf1c9a5, 0xd9a27a, 0xb87a55, 0x8a5a3c, 0xf6d5b8];
const SHIRTS = [0x2a9d8f, 0xe76f51, 0x457b9d, 0xf4a261, 0x9b5de5, 0x2ec4b6, 0xe9c46a];
const PANTS = [0x264653, 0x3d405b, 0x5c4033, 0x1d3557];

function human(kind, seed) {
  const r = makeRng(seed);
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  const skin = std(r.pick(SKINS), { roughness: 0.6 });
  const shirt = std(r.pick(SHIRTS));
  const pants = std(r.pick(PANTS));
  const child = kind === 'nino';
  const elder = kind === 'anciano';
  const female = kind === 'mujer' || (child && r.chance(0.5));
  const hairCol = elder ? 0xe8e8ee : r.pick([0x2a1a10, 0x5a3a1a, 0x1a1a1a, 0xc08a3a, 0x7a2a1a]);
  const hairM = std(hairCol, { roughness: 0.9 });

  // ESQUELETO: huesos de verdad (THREE.Bone) para cadera, rodillas, hombros, codos y cuello; cada pieza del
  // cuerpo va pegada a su hueso, así las piernas y los brazos se doblan al caminar
  const legs = [], knees = [];
  const legM = female && !child && r.chance(0.5) ? skin : pants;
  for (const s of [-1, 1]) {
    const lg = new THREE.Bone();
    lg.position.set(s * 0.07, 0.42, 0);
    inner.add(lg);
    M(cap(0.058, 0.12), legM, lg, { y: -0.1 });
    const kn = new THREE.Bone();
    kn.position.y = -0.21;
    lg.add(kn);
    M(cap(0.052, 0.12), legM, kn, { y: -0.1 });
    M(new THREE.BoxGeometry(0.1, 0.06, 0.16), std(0x222222), kn, { y: -0.21, z: 0.03 });
    legs.push(lg); knees.push(kn);
  }
  M(cap(0.115, 0.18), shirt, inner, { y: 0.6, sx: 1.1, sz: 0.8 });
  if (female && !child) M(cone(0.19, 0.24, 10), shirt, inner, { y: 0.42, rx: Math.PI });
  const head = new THREE.Bone();
  head.position.y = 0.84;
  inner.add(head);
  const hr = child ? 0.16 : 0.135;
  M(sph(hr, 16, 12), skin, head, { y: hr * 0.7 });
  const eyeM = std(0x111111, { roughness: 0.2 });
  for (const s of [-1, 1]) {
    M(sph(hr * 0.13, 8, 6), eyeM, head, { x: s * hr * 0.4, y: hr * 0.78, z: hr * 0.9, shadow: false });
  }
  M(new THREE.TorusGeometry(hr * 0.28, hr * 0.03, 4, 10, Math.PI), std(0x7a2a2a), head, { y: hr * 0.5, z: hr * 0.92, rz: Math.PI, shadow: false });
  M(sph(hr * 0.09, 6, 5), std(0xd88a80), head, { y: hr * 0.62, z: hr * 1.0, shadow: false });
  // pelo
  if (elder) {
    M(sph(hr * 1.06, 12, 8, 0, TAU, 0, 1.4), hairM, head, { y: hr * 0.8, z: -hr * 0.1, sx: 1.02 });
    M(sph(hr * 0.12), std(0xdddddd), head, { x: hr * 0.4, y: hr * 0.66, z: hr * 0.98, shadow: false });
  } else if (female || child) {
    M(sph(hr * 1.1, 14, 10, 0, TAU, 0, 1.6), hairM, head, { y: hr * 0.75, z: -hr * 0.12 });
    if (r.chance(0.5)) {
      for (const s of [-1, 1]) M(cap(hr * 0.16, hr * 0.7), hairM, head, { x: s * hr * 0.95, y: hr * 0.2, z: -hr * 0.1 });
    } else M(sph(hr * 0.36, 8, 6), hairM, head, { y: hr * 1.75, z: -hr * 0.3 });
  } else {
    M(sph(hr * 1.06, 14, 10, 0, TAU, 0, 1.45), hairM, head, { y: hr * 0.78, z: -hr * 0.06 });
  }
  if (kind === 'hombre' && r.chance(0.6)) {
    M(cone(hr * 1.1, hr * 0.5, 14), std(0xd24a2a), head, { y: hr * 1.5, z: hr * 0.15, rx: -0.12 });
    M(new THREE.CylinderGeometry(hr * 1.25, hr * 1.25, 0.02, 14), std(0xd24a2a), head, { y: hr * 1.3, z: hr * 0.2 });
  }
  const arms = [], elbows = [];
  for (const s of [-1, 1]) {
    const ag = new THREE.Bone();
    ag.position.set(s * 0.17, 0.7, 0);
    inner.add(ag);
    M(cap(0.042, 0.1), shirt, ag, { y: -0.08 });
    const el = new THREE.Bone();
    el.position.y = -0.16;
    ag.add(el);
    M(cap(0.038, 0.09), shirt, el, { y: -0.07 });
    M(sph(0.045), skin, el, { y: -0.15 });
    arms.push(ag); elbows.push(el);
  }
  if (elder) {
    // bastón
    const cane = new THREE.Group();
    cane.position.set(0.02, -0.12, 0.04);
    elbows[1].add(cane);
    M(new THREE.CylinderGeometry(0.012, 0.012, 0.75, 6), std(0x5a3a1a), cane, { y: -0.3 });
  }
  const skeleton = new THREE.Skeleton([...legs, ...knees, ...arms, ...elbows, head]);
  return { root, inner, legs, knees, arms, elbows, head, skeleton, animal: false };
}

function furTex(base, spot, seed, spots = 0) {
  const c = makeCanvas(128);
  const g = c.getContext('2d');
  const r = makeRng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < spots; i++) {
    g.fillStyle = spot;
    g.beginPath();
    g.ellipse(r.range(0, 128), r.range(0, 128), r.range(3, 7), r.range(3, 6), 0, 0, TAU);
    g.fill();
  }
  for (let i = 0; i < 500; i++) {
    g.strokeStyle = r.chance(0.5) ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.1)';
    const x = r.range(0, 128), y = r.range(0, 128);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 1, y + r.range(3, 7));
    g.stroke();
  }
  return texFromCanvas(c, { repeat: true });
}

function dog(seed) {
  const r = makeRng(seed);
  const cols = [['#c69a63', '#7a5230'], ['#3a2a20', '#1a120c'], ['#e8dcc4', '#b89a6a'], ['#8a8a8a', '#4a4a4a']];
  const [base, dark] = r.pick(cols);
  const fur = new THREE.MeshStandardMaterial({ map: furTex(base, dark, seed, 6), roughness: 0.9 });
  const darkM = std(new THREE.Color(dark), { roughness: 0.9 });
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  M(cap(0.13, 0.32), fur, inner, { y: 0.34, rx: Math.PI / 2, sx: 1, sz: 1.05 });
  const head = new THREE.Group();
  head.position.set(0, 0.46, 0.3);
  inner.add(head);
  M(sph(0.13), fur, head);
  M(sph(0.075), std(0xf0e0c8), head, { y: -0.03, z: 0.11, sx: 1, sz: 1.3 });
  M(sph(0.028, 8, 6), std(0x111111), head, { y: 0.0, z: 0.19 });
  for (const s of [-1, 1]) {
    M(sph(0.026, 8, 6), std(0x111111, { roughness: 0.2 }), head, { x: s * 0.06, y: 0.045, z: 0.11 });
    M(sph(0.06), darkM, head, { x: s * 0.11, y: 0.07, z: -0.02, sy: 1.6, sz: 0.6, rz: s * 0.4 });
  }
  M(new THREE.TorusGeometry(0.11, 0.018, 6, 14), std(0xd22a2a), head, { y: -0.1, z: -0.06, rx: Math.PI / 2 - 0.4 });
  const legs = [];
  for (const [x, z] of [[-0.08, 0.2], [0.08, 0.2], [-0.08, -0.2], [0.08, -0.2]]) {
    const lg = new THREE.Group();
    lg.position.set(x, 0.3, z);
    inner.add(lg);
    M(cap(0.035, 0.18), fur, lg, { y: -0.14 });
    legs.push(lg);
  }
  const tail = new THREE.Group();
  tail.position.set(0, 0.42, -0.32);
  tail.rotation.x = 0.9;
  inner.add(tail);
  M(cap(0.03, 0.2), fur, tail, { y: 0.1 });
  return { root, inner, legs, head, tail, animal: true, type: 'dog' };
}

function cat(seed) {
  const r = makeRng(seed);
  const [base, dark] = r.pick([['#8f8f98', '#4a4a52'], ['#e0913a', '#a85a18'], ['#2a2a2e', '#111114'], ['#e8e4dc', '#a8a49c']]);
  const fur = new THREE.MeshStandardMaterial({ map: furTex(base, dark, seed, 14), roughness: 0.9 });
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  M(cap(0.1, 0.26), fur, inner, { y: 0.26, rx: Math.PI / 2 });
  const head = new THREE.Group();
  head.position.set(0, 0.38, 0.24);
  inner.add(head);
  M(sph(0.11), fur, head, { sx: 1.1 });
  M(sph(0.025, 8, 6), std(0xd88a90), head, { y: -0.02, z: 0.105 });
  for (const s of [-1, 1]) {
    M(sph(0.028, 8, 6), std(0x40e060, { emissive: 0x20a040, emissiveIntensity: 0.5 }), head, { x: s * 0.05, y: 0.03, z: 0.095 });
    M(cone(0.04, 0.09, 4), fur, head, { x: s * 0.07, y: 0.12, z: 0, rz: -s * 0.25 });
  }
  const legs = [];
  for (const [x, z] of [[-0.06, 0.15], [0.06, 0.15], [-0.06, -0.15], [0.06, -0.15]]) {
    const lg = new THREE.Group();
    lg.position.set(x, 0.24, z);
    inner.add(lg);
    M(cap(0.028, 0.14), fur, lg, { y: -0.1 });
    legs.push(lg);
  }
  const tail = new THREE.Group();
  tail.position.set(0, 0.28, -0.26);
  tail.rotation.x = 1.0;
  inner.add(tail);
  M(cap(0.024, 0.3), fur, tail, { y: 0.16 });
  return { root, inner, legs, head, tail, animal: true, type: 'cat' };
}

function deer(seed) {
  const fur = new THREE.MeshStandardMaterial({ map: furTex('#a8703a', '#f0e0c0', seed, 26), roughness: 0.9 });
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  M(cap(0.17, 0.4), fur, inner, { y: 0.62, rx: Math.PI / 2, sx: 0.95 });
  const neck = new THREE.Group();
  neck.position.set(0, 0.7, 0.34);
  neck.rotation.x = 0.7;
  inner.add(neck);
  M(cap(0.075, 0.3), fur, neck, { y: 0.15 });
  const head = new THREE.Group();
  head.position.set(0, 0.34, 0.03);
  neck.add(head);
  M(sph(0.1), fur, head, { sz: 1.2 });
  M(sph(0.06), std(0xf0e0c8), head, { y: -0.04, z: 0.12, sz: 1.3 });
  M(sph(0.028, 8, 6), std(0x111111), head, { y: -0.02, z: 0.19 });
  for (const s of [-1, 1]) {
    M(sph(0.024, 8, 6), std(0x0a0a0a, { roughness: 0.15 }), head, { x: s * 0.07, y: 0.04, z: 0.06 });
    M(sph(0.06), fur, head, { x: s * 0.11, y: 0.08, z: -0.05, sy: 1.8, sz: 0.5, rz: s * 0.8 });
    M(cone(0.012, 0.16, 4), std(0x8a6a4a), head, { x: s * 0.05, y: 0.18, z: -0.04, rz: -s * 0.3 });
  }
  const legs = [];
  for (const [x, z] of [[-0.09, 0.26], [0.09, 0.26], [-0.09, -0.26], [0.09, -0.26]]) {
    const lg = new THREE.Group();
    lg.position.set(x, 0.55, z);
    inner.add(lg);
    M(cap(0.028, 0.44), fur, lg, { y: -0.3 });
    M(cap(0.024, 0.06), std(0x2a1a10), lg, { y: -0.56 });
    legs.push(lg);
  }
  M(sph(0.05, 8, 6), std(0xf5f0e0), inner, { y: 0.66, z: -0.42, sy: 1.3 });
  return { root, inner, legs, head, animal: true, type: 'deer', neck };
}

/* ------------------------------------------------------------------ */
/*  RESCATABLES CON MODELO 3D: Perro (border collie), Fox y Lince pequeño */
/*  Los modelos son cachorros sentados sin esqueleto: se animan con una  */
/*  deformación suave en el sombreador (cabeza que se inclina y asiente,  */
/*  cola que se mueve y respiración) más saltitos y giros del cuerpo.     */
/* ------------------------------------------------------------------ */
const GLB_ANIMALS = {
  collie: { file: 'props/collie.glb', h: 0.62, tail: [0.12, 0.1, -0.12], head: 0.5 },
  zorro: { file: 'props/zorro.glb', h: 0.6, tail: [0.0, 0.1, -0.12], head: 0.5 },
  lince: { file: 'props/lince.glb', h: 0.6, tail: [0.0, 0.1, -0.2], head: 0.48 },
  // CHARACTER: sustituyen al perro y al gato hechos con piezas, y añaden gatos, caballo, oveja y vaca
  perro: { file: 'props/golden.glb', h: 0.78, tail: [0.0, 0.5, -0.6], head: 0.55 },
  gato: { file: 'props/gato.glb', h: 0.42, tail: [0.0, 0.3, -0.5], head: 0.5 },
  gato_rojo: { file: 'props/gato_rojo.glb', h: 0.38, tail: [0.0, 0.3, -0.5], head: 0.5 },
  gato_blanco: { file: 'props/gato_blanco.glb', h: 0.45, tail: [0.0, 0.3, -0.5], head: 0.5 },
  caballo: { file: 'props/caballo.glb', h: 1.55, ry: -Math.PI / 2, tail: [0.0, 0.6, -0.6], head: 0.65 },
  oveja: { file: 'props/oveja.glb', h: 0.85, ry: Math.PI / 2, tail: [0.0, 0.5, -9], head: 0.55 },
  vaca: { file: 'props/vaca.glb', h: 1.35, tail: [0.0, 0.6, -0.6], head: 0.6 },
};
/*  RESCATABLES CON MODELO 3D (personas y cervatillo): sustituyen en TODO el juego al modelo hecho con piezas.
    · nino: el niño o la niña (mitad y mitad, como antes)   · anciano: el abuelo en su silla de ruedas
    · ciervo: el cervatillo                                  · abuela y bombero: rescatables nuevos
    PERSONAS CON ESQUELETO (rig: *_rig.glb): huesos de cadera, columna, cuello, cabeza, brazos, antebrazos, manos,
    piernas, rodillas y pies (el bastón de la abuela y la silla del abuelo con hueso propio) y animaciones propias:
    'wave' (pide ayuda), 'walk' (camina; también dentro de la burbuja mientras el héroe avanza y al cruzar el portal),
    'idle' (reposo) y 'cele' (contento al llegar). El abuelo empuja los aros de la silla con las manos.
    ry: giro para que miren a +Z como los demás; seated: va sentado (no salta). */
const GLB_PEOPLE = {
  hombre: [{ file: 'props/espeleologo.glb', h: 1.75 }],  // CHARACTER: espeleólogo (sustituye al hombre hecho con piezas)
  mujer: [{ file: 'props/mujer.glb', h: 1.65 }],        // CHARACTER: sustituye a la mujer hecha con piezas
  nino: [{ file: 'props/nino_rig.glb', h: 1.1, rig: true }, { file: 'props/nina_rig.glb', h: 1.1, rig: true }],
  anciano: [{ file: 'props/silla_rig.glb', h: 1.35, seated: true, rig: true }],
  abuela: [{ file: 'props/abuela_rig.glb', h: 1.5, rig: true }],
  bombero: [{ file: 'props/bombero_rig.glb', h: 1.75, rig: true }],
  nina_rizos: [{ file: 'props/nina_rizos_rig.glb', h: 1.2, rig: true }],
  nino_rojo: [{ file: 'props/nino_rojo_rig.glb', h: 1.15, rig: true }],
  nina_cyber: [{ file: 'props/nina_cyber_rig.glb', h: 1.0, rig: true }],
  ciervo: [{ file: 'props/cervatillo.glb', h: 1.1, ry: -Math.PI / 2, animal: true }],
};
export const GLB_VICTIMS = [...Object.keys(GLB_ANIMALS), ...Object.keys(GLB_PEOPLE)];
export function preloadVictimModels() {
  const files = [...Object.values(GLB_ANIMALS).map((a) => a.file), ...Object.values(GLB_PEOPLE).flat().map((a) => a.file)];
  return Promise.all(files.map((f) => loadGLB(modelUrl(f)).catch(() => null)));
}

function wiggleMaterial(src, toModel, cfg) {
  const m = src.clone();
  const U = { uHead: { value: new THREE.Vector2() }, uTail: { value: 0 }, uBreath: { value: 0 }, uM: { value: toModel.clone() }, uMi: { value: toModel.clone().invert() },
    uTailP: { value: new THREE.Vector3(...cfg.tail) }, uHeadY: { value: cfg.head } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 uHead; uniform float uTail; uniform float uBreath; uniform mat4 uM; uniform mat4 uMi; uniform vec3 uTailP; uniform float uHeadY;
        vec3 rotX(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x, c*p.y - s*p.z, s*p.y + c*p.z); }
        vec3 rotY(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(c*p.x + s*p.z, p.y, -s*p.x + c*p.z); }
        vec3 rotZ(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(c*p.x - s*p.y, s*p.x + c*p.y, p.z); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 mp = (uM * vec4(transformed, 1.0)).xyz;
          // respiración: el pecho se hincha un poco
          float wb = smoothstep(0.05, 0.3, mp.y) * (1.0 - smoothstep(0.45, 0.6, mp.y));
          mp.xz *= 1.0 + uBreath * 0.03 * wb;
          // cola (detrás y abajo): se mueve de lado a lado, más cuanto más lejos de su raíz
          float wt = smoothstep(uTailP.z + 0.04, uTailP.z - 0.12, mp.z) * (1.0 - smoothstep(0.42, 0.55, mp.y));
          vec3 tp = mp - vec3(0.0, uTailP.y, uTailP.z);
          float far = clamp(length(tp.xz) * 2.5, 0.0, 1.0);
          mp = mix(mp, rotY(tp, uTail * far) + vec3(0.0, uTailP.y, uTailP.z), wt);
          // cabeza: se inclina hacia los lados y asiente (el cuello la sostiene)
          float wh = smoothstep(uHeadY - 0.06, uHeadY + 0.08, mp.y);
          vec3 hp = mp - vec3(0.0, uHeadY - 0.04, 0.02);
          hp = rotZ(rotX(hp, uHead.y), uHead.x);
          mp = mix(mp, hp + vec3(0.0, uHeadY - 0.04, 0.02), wh);
          transformed = (uMi * vec4(mp, 1.0)).xyz;
        }`);
  };
  m.customProgramCacheKey = () => 'victim-wiggle';
  return { mat: m, U };
}

function glbAnimal(kind, seed) {
  const cfg = GLB_ANIMALS[kind];
  const gltf = cachedGLB(modelUrl(cfg.file));
  if (!gltf) return null;
  const r = makeRng(seed);
  const { root: norm } = normalizeModel(cloneSkinned(gltf.scene)); // cloneSkinned: caballo y gato blanco traen esqueleto y con clone() normal quedarían atados al original
  const holder = new THREE.Group();
  holder.add(norm);
  holder.rotation.y = cfg.ry || 0; // giro para que miren a +Z
  holder.scale.setScalar(cfg.h * r.range(0.94, 1.06));
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  inner.add(holder);
  norm.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(norm.matrixWorld).invert();
  const uniforms = [];
  norm.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false; // caballo y gato blanco traen esqueleto: sin esto el recorte de cámara los oculta
    const toModel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (o.isSkinnedMesh) { o.material = o.material.clone(); return; } // con esqueleto (caballo, gato blanco): sin deformación en el sombreador, solo el movimiento del cuerpo
    const { mat, U } = wiggleMaterial(o.material, toModel, cfg);
    o.material = mat;
    uniforms.push(U);
  });
  return { root, inner, legs: [], head: null, tail: null, animal: true, type: kind, glb: true, uniforms, ph: r.range(0, TAU) };
}

function glbPerson(kind, seed) {
  const r = makeRng(seed);
  const list = GLB_PEOPLE[kind];
  const cfg = list[Math.floor(r.next() * list.length) % list.length];
  const gltf = cachedGLB(modelUrl(cfg.file));
  if (!gltf) return null;
  const src = cfg.rig ? cloneSkinned(gltf.scene) : gltf.scene.clone(true);
  const { root: norm } = normalizeModel(src);
  norm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.isSkinnedMesh) o.frustumCulled = false; } });
  // esqueleto y animaciones
  let mixer = null, actions = null;
  if (cfg.rig && gltf.animations && gltf.animations.length) {
    mixer = new THREE.AnimationMixer(src);
    actions = {};
    for (const c of gltf.animations) actions[c.name] = mixer.clipAction(c);
  }
  const holder = new THREE.Group();
  holder.add(norm);
  holder.rotation.y = cfg.ry || 0;
  const h = cfg.h * r.range(0.96, 1.04);
  holder.scale.setScalar(h);
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  inner.add(holder);
  return { root, inner, legs: [], head: null, tail: null, animal: !!cfg.animal, type: kind, glb: true, person: !cfg.animal, seated: !!cfg.seated, uniforms: [], ph: r.range(0, TAU), h, mixer, actions, cur: null, curA: null };
}

// animación con esqueleto: elige el clip según lo que hace la persona y lo funde con el anterior
function animateRig(p, mode, dt, speed) {
  const clip = mode === 'wave' ? 'wave' : mode === 'happy' ? 'cele' : mode === 'walk' ? 'walk' : mode === 'carried' ? (speed > 0.6 ? 'walk' : 'idle') : 'idle';
  if (p.cur !== clip) {
    const a = p.actions[clip] || p.actions.idle;
    if (a) {
      a.reset(); a.setEffectiveWeight(1); a.fadeIn(p.cur ? 0.25 : 0); a.play();
      if (p.curA && p.curA !== a) p.curA.fadeOut(0.25);
      p.curA = a;
    }
    p.cur = clip;
  }
  // el paso va al ritmo de la marcha (dentro de la burbuja sigue la velocidad del héroe)
  if (p.curA) p.curA.timeScale = clip === 'walk' && mode === 'carried' ? Math.min(1.7, Math.max(0.7, speed / 2.4)) : 1;
  // un ligero balanceo del cuerpo completo acompaña (sin saltitos: las piernas ya caminan)
  p.inner.position.y = 0; p.inner.scale.set(1, 1, 1); p.inner.rotation.set(0, p.inner.rotation.y * 0.9, 0);
  p.mixer.update(dt);
}

// animación de los rescatables con modelo 3D (sin esqueleto)
function animateGLB(p, mode, t, dt) {
  if (p.seated) { // en la silla de ruedas: rueda un poco adelante y atrás, se inclina y gira para llamar la atención
    const inner = p.inner, ph = p.ph;
    const k = mode === 'wave' ? 1 : mode === 'carried' ? 0.25 : mode === 'happy' ? 1.4 : 0.8;
    inner.position.set(0, 0, Math.sin(t * 2.2 + ph) * 0.12 * k);
    inner.rotation.x = Math.sin(t * 2.2 + ph + 1.2) * 0.05 * k;
    inner.rotation.z = Math.sin(t * 1.6 + ph) * 0.03 * k;
    inner.rotation.y = lerp(inner.rotation.y, mode === 'happy' ? Math.sin(t * 3) * 0.5 : Math.sin(t * 0.7 + ph) * 0.3 * k, Math.min(1, dt * 4));
    return;
  }
  if (p.person) {
    // personas: el mismo ritmo que los animales (saltitos al pedir ayuda, brincos de alegría) más un balanceo de lado a lado
    const sway = mode === 'wave' ? Math.sin(t * 4.5 + p.ph) * 0.07 : mode === 'walk' ? Math.sin(t * 8) * 0.05 : mode === 'happy' ? Math.sin(t * 6) * 0.06 : Math.sin(t * 1.5) * 0.02;
    p.inner.rotation.z = sway;
  }
  const inner = p.inner;
  let head = 0, nod = 0, tail = 0, hop = 0, yaw = 0, lean = 0;
  const ph = p.ph;
  if (mode === 'wave') { // pide ayuda: saltitos nerviosos, mira a un lado y a otro y mueve la cola
    const jump = Math.max(0, Math.sin(t * 3.2 + ph)) ** 6;
    hop = jump * 0.09;
    head = Math.sin(t * 1.7 + ph) * 0.28;
    nod = -0.12 + Math.sin(t * 5 + ph) * 0.06;
    tail = Math.sin(t * 13) * 0.55;
    yaw = Math.sin(t * 0.8 + ph) * 0.35;
    lean = -jump * 0.12;
  } else if (mode === 'carried') { // dentro de la burbuja: tranquilo, curioso
    head = Math.sin(t * 1.1 + ph) * 0.18 + 0.12;
    nod = Math.sin(t * 2.2) * 0.05;
    tail = Math.sin(t * 5) * 0.3;
  } else { // contento / caminando: brincos alegres y cola a toda velocidad
    const jump = Math.abs(Math.sin(t * (mode === 'walk' ? 7 : 5.5)));
    hop = jump * (mode === 'walk' ? 0.07 : 0.12);
    head = Math.sin(t * 3 + ph) * 0.2;
    nod = -0.08 + Math.sin(t * 6) * 0.08;
    tail = Math.sin(t * 18) * 0.7;
    lean = (mode === 'walk' ? 0.12 : 0) - (1 - jump) * 0.05;
  }
  inner.position.y = hop;
  inner.rotation.y = lerp(inner.rotation.y, yaw, Math.min(1, dt * 4));
  inner.rotation.x = lean;
  const sq = 1 - Math.max(0, 0.03 - hop) * 1.5; // se agacha un poco antes de cada salto
  inner.scale.set(1 + (1 - sq) * 0.5, sq, 1 + (1 - sq) * 0.5);
  for (const U of p.uniforms) { U.uHead.value.set(head, nod); U.uTail.value = tail; U.uBreath.value = Math.sin(t * 3.4 + ph); }
}

export function createVictim(kind, seed = 1) {
  const info = VICTIM_KINDS[kind];
  const gp = GLB_PEOPLE[kind] ? glbPerson(kind, seed) : null; // si el modelo no ha cargado, se usa el de piezas de antes
  const parts = GLB_ANIMALS[kind] ? (glbAnimal(kind, seed) || (kind.startsWith('gato') ? cat(seed) : dog(seed))) : gp ? gp : kind === 'ciervo' ? deer(seed) : kind === 'abuela' || kind === 'bombero' ? human(kind === 'abuela' ? 'anciano' : 'hombre', seed) : kind === 'nina_rizos' || kind === 'nino_rojo' || kind === 'nina_cyber' ? human('nino', seed) : kind === 'perro' ? dog(seed) : kind === 'gato' ? cat(seed) : kind === 'ciervo' ? deer(seed) : human(kind, seed);
  const root = new THREE.Group();
  root.add(parts.root);
  parts.root.scale.setScalar(parts.glb && parts.h ? 1 : info.scale); // los modelos 3D ya vienen a su altura
  const victim = {
    kind, info, seed, root, parts,
    mode: 'wave', t: Math.random() * 10,
    height: parts.glb && parts.h ? parts.h : kind === 'ciervo' ? 1.2 : kind === 'perro' ? 0.7 : GLB_ANIMALS[kind] ? GLB_ANIMALS[kind].h : kind === 'gato' ? 0.5 : 1.35 * (kind === 'nino' ? 0.78 : 1),
    state: 'waiting', found: false, rescued: false, marker: null,
    setMode(m) { this.mode = m; },
    update(dt) {
      this.t += dt;
      const t = this.t;
      const p = this.parts;
      const mode = this.mode;
      const inner = p.inner;
      // velocidad real de la persona (para caminar dentro de la burbuja mientras el héroe avanza)
      {
        const e = this.root.matrixWorld.elements, px = e[12], pz = e[14];
        const sp = this._px === undefined || dt <= 0 ? 0 : Math.hypot(px - this._px, pz - this._pz) / dt;
        this._px = px; this._pz = pz;
        this.speed = lerp(this.speed || 0, Math.min(sp, 12), Math.min(1, dt * 6));
      }
      if (p.mixer) { animateRig(p, mode, dt, this.speed); return; }
      if (p.glb) { animateGLB(p, mode, t, dt); return; }
      if (!p.animal) {
        const kn = p.knees || [], el = p.elbows || [];
        const bend = (a, b, c, d) => { if (kn[0]) { kn[0].rotation.x = a; kn[1].rotation.x = b; } if (el[0]) { el[0].rotation.x = c; el[1].rotation.x = d; } };
        if (mode === 'wave') {
          bend(0, 0, 0, 0);
          if (el[0]) el[0].rotation.z = Math.sin(t * 9) * 0.45;
          inner.position.y = Math.abs(Math.sin(t * 4)) * 0.04;
          p.arms[0].rotation.z = -2.7 + Math.sin(t * 9) * 0.35;
          p.arms[1].rotation.z = kind === 'nino' ? 2.7 - Math.sin(t * 9 + 1) * 0.35 : 0.2;
          p.arms[1].rotation.x = kind === 'anciano' ? -0.3 : 0;
          p.head.rotation.z = Math.sin(t * 3) * 0.1;
          p.legs.forEach((l) => (l.rotation.x = 0));
        } else if (mode === 'carried' && this.speed > 0.6) {
          // dentro de la burbuja, mientras el héroe avanza: camina con él
          inner.position.y = Math.abs(Math.sin(t * 8)) * 0.03;
          p.legs[0].rotation.x = Math.sin(t * 8) * 0.6;
          p.legs[1].rotation.x = -Math.sin(t * 8) * 0.6;
          p.arms[0].rotation.set(-Math.sin(t * 8) * 0.5, 0, -0.1);
          p.arms[1].rotation.set(Math.sin(t * 8) * 0.5, 0, 0.1);
          bend(Math.max(0, Math.sin(t * 8 + 1.3)) * 0.9, Math.max(0, Math.sin(t * 8 + 1.3 + Math.PI)) * 0.9, -0.35, -0.35);
          p.head.rotation.z = 0;
        } else if (mode === 'carried') {
          bend(0.7, 0.55, -0.6, -0.6);
          inner.position.y = 0;
          p.arms[0].rotation.set(-1.9, 0, -0.5);
          p.arms[1].rotation.set(-1.9, 0, 0.5);
          p.legs[0].rotation.x = -0.4 + Math.sin(t * 3) * 0.08;
          p.legs[1].rotation.x = -0.25 + Math.sin(t * 3 + 1) * 0.08;
          p.head.rotation.z = 0.15;
        } else if (mode === 'happy') {
          const hop = Math.abs(Math.sin(t * 5));
          bend((1 - hop) * 0.5, (1 - hop) * 0.5, 0, 0);
          if (el[0]) { el[0].rotation.z = -0.3; el[1].rotation.z = 0.3; }
          inner.position.y = Math.abs(Math.sin(t * 5)) * 0.08;
          p.arms[0].rotation.z = -2.9 + Math.sin(t * 10) * 0.3;
          p.arms[1].rotation.z = 2.9 - Math.sin(t * 10) * 0.3;
        } else if (mode === 'walk') {
          bend(Math.max(0, Math.sin(t * 8 + 1.3)) * 0.9, Math.max(0, Math.sin(t * 8 + 1.3 + Math.PI)) * 0.9, -0.35, -0.35);
          if (el[0]) { el[0].rotation.z = 0; el[1].rotation.z = 0; }
          inner.position.y = Math.abs(Math.sin(t * 8)) * 0.03;
          p.legs[0].rotation.x = Math.sin(t * 8) * 0.6;
          p.legs[1].rotation.x = -Math.sin(t * 8) * 0.6;
          p.arms[0].rotation.set(-Math.sin(t * 8) * 0.5, 0, -0.1);
          p.arms[1].rotation.set(Math.sin(t * 8) * 0.5, 0, 0.1);
        }
      } else {
        if (mode === 'wave') {
          inner.position.y = Math.abs(Math.sin(t * 5)) * 0.05;
          if (p.tail) p.tail.rotation.z = Math.sin(t * 14) * 0.5;
          p.head.rotation.x = Math.sin(t * 5) * 0.2 - 0.1;
          p.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 5 + i) * 0.15));
        } else if (mode === 'carried') {
          inner.position.y = 0;
          p.legs.forEach((l, i) => (l.rotation.x = 0.5 + Math.sin(t * 2 + i) * 0.05));
          if (p.tail) p.tail.rotation.z = Math.sin(t * 6) * 0.25;
        } else if (mode === 'happy' || mode === 'walk') {
          inner.position.y = Math.abs(Math.sin(t * 7)) * 0.06;
          if (p.tail) p.tail.rotation.z = Math.sin(t * 16) * 0.6;
          if (mode === 'walk') p.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 9 + (i % 2) * Math.PI) * 0.5));
        }
      }
    },
  };
  return victim;
}
