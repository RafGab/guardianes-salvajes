// Fogatas (FOGATA.glb) y animación de fuego para los modelos de llama
import * as THREE from 'three';
import { propModel } from './props.js';
import { terrainH } from './terrain.js';

const T = { value: 0 };

// hace ondular la parte alta de la malla (las lenguas de fuego); `desde` = fracción de altura que se queda quieta
export function fuegoMat(src, geo, desde, amp) {
  const mat = new THREE.MeshBasicMaterial({ map: src.map, fog: false });
  geo.computeBoundingBox();
  const y0 = geo.boundingBox.min.y, h = geo.boundingBox.max.y - y0 || 1;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = T;
    s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float kf = smoothstep(${desde.toFixed(2)}, 1.0, (position.y - ${y0.toFixed(4)}) / ${h.toFixed(4)});
      float fk = position.y * ${(11 / h).toFixed(3)} - uT * 9.0;
      transformed.x += sin(fk + position.z * 4.0) * kf * ${(amp * h).toFixed(4)};
      transformed.z += cos(fk * 1.3 + position.x * 4.0) * kf * ${(amp * h).toFixed(4)};
      transformed.y += sin(uT * 13.0 + position.x * 9.0 + position.z * 7.0) * kf * ${(amp * 0.8 * h).toFixed(4)};`);
  };
  mat.customProgramCacheKey = () => `fuego${desde}|${amp}|${y0}|${h}`;
  mat.userData.shared = true;
  return mat;
}
const CACHE = {};
export function fuegoModel(name, desde = 0.1, amp = 0.07) {
  const m = propModel(name);
  if (!m) return null;
  m.traverse((o) => {
    if (!o.isMesh) return;
    CACHE[name] ||= fuegoMat(o.material, o.geometry, desde, amp);
    o.material = CACHE[name]; o.userData.shared = true; o.geometry.userData.shared = true;
    o.castShadow = o.receiveShadow = false;
    o.onBeforeRender = () => { T.value = performance.now() / 1000; };
  });
  return m;
}

// resplandor cálido pintado sobre el suelo, siguiendo el relieve (no corta las pendientes)
let GLOW_TEX = null;
function glowTex() {
  if (GLOW_TEX) return GLOW_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,190,90,1)'); g.addColorStop(0.3, 'rgba(255,130,40,0.6)'); g.addColorStop(0.75, 'rgba(255,90,20,0.22)'); g.addColorStop(1, 'rgba(255,80,10,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  GLOW_TEX = new THREE.CanvasTexture(c); GLOW_TEX.colorSpace = THREE.SRGBColorSpace;
  return GLOW_TEX;
}
function resplandor(x, z, r) {
  const geo = new THREE.PlaneGeometry(r * 2, r * 2, 16, 16); geo.rotateX(-Math.PI / 2);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) P.setY(i, terrainH(x + P.getX(i), z + P.getZ(i)) + 0.09);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glowTex(), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, 0, z); m.renderOrder = 2;
  return m;
}

/*  list: [{ x, z, h, glow }]  ·  unas pocas luces reales que van siempre a las fogatas más cercanas al héroe  */
export class Fogatas {
  constructor(scene, list, { mobile = false } = {}) {
    this.group = new THREE.Group(); this.group.name = 'fogatas'; scene.add(this.group);
    this.list = list.map((f, i) => ({ h: 1.7, glow: 5, ...f, y: Math.min(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([a, b]) => terrainH(f.x + a, f.z + b))), ph: i * 2.1, m: null }));
    this.lights = Array.from({ length: Math.min(this.list.length, mobile ? 2 : 3) }, () => { const l = new THREE.PointLight(0xff8a30, 0, 20, 1.5); this.group.add(l); return l; });
    for (const f of this.list) { f.g = resplandor(f.x, f.z, f.glow); this.group.add(f.g); }
    this.t = 0; this.ensure();
  }
  ensure() {
    for (const f of this.list) {
      if (f.m) continue;
      const m = fuegoModel('ev_fogata', 0.42, 0.05);
      if (!m) return;
      m.scale.setScalar(f.h); m.position.set(f.x, f.y - 0.04, f.z); m.rotation.y = f.ph; this.group.add(m); f.m = m;
    }
  }
  update(dt, hero, cam, fx) {
    this.t += dt; this.ensure();
    for (const f of this.list) {
      const fl = Math.sin(this.t * 9 + f.ph) * 0.5 + Math.sin(this.t * 23 + f.ph * 3) * 0.3;
      f.g.material.opacity = 0.55 + 0.14 * fl;
      if (f.m) f.m.scale.set(f.h, f.h * (1 + 0.04 * fl), f.h);
      if (fx && cam && Math.hypot(cam.x - f.x, cam.z - f.z) < 60) {
        if (Math.random() < dt * 9) fx.flame(f.x + (Math.random() - 0.5) * 0.4, f.y + f.h * 0.55, f.z + (Math.random() - 0.5) * 0.4, 0.55, 0.1);
        if (Math.random() < dt * 6) fx.ember(f.x, f.y + f.h * 0.8, f.z, 0.8);
        if (Math.random() < dt * 1.2) fx.smokePuff(f.x, f.y + f.h * 1.2, f.z, 0.7, 0x6a6466);
      }
    }
    const near = [...this.list].sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    this.lights.forEach((l, i) => { const f = near[i]; l.position.set(f.x, f.y + f.h * 0.9 + 0.4, f.z); l.intensity = 16 + 5 * Math.sin(this.t * 11 + f.ph) + 3 * Math.sin(this.t * 27 + i); });
  }
  dispose() {
    for (const f of this.list) { f.g.geometry.dispose(); f.g.material.dispose(); }
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
