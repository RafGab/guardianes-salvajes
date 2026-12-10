import * as THREE from 'three';

const VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
attribute float aRot;
varying vec4 vColor;
varying float vRot;
uniform float uScale;
void main() {
  vColor = aColor;
  vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 110.0);
}`;
const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec4 vColor;
varying float vRot;
void main() {
  // el sprite gira sobre sí mismo: humo, polvo y llamas no repiten siempre la misma silueta
  vec2 q = gl_PointCoord - 0.5;
  float cs = cos(vRot), sn = sin(vRot);
  q = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) + 0.5;
  vec4 t = texture2D(uMap, q);
  float a = vColor.a * t.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb * t.rgb, a);
}`;

const _c0 = new THREE.Color();
const _c1 = new THREE.Color();

export class ParticleSystem {
  constructor(scene, { max = 600, texture, additive = true, depthTest = true, turb = 0, turbFreq = 1.3, spin = 0, billow = true } = {}) {
    this.max = max;
    this.turb = turb;          // intensidad de la turbulencia (remolinos suaves que desvían cada partícula)
    this.turbFreq = turbFreq;
    this.spin = spin;          // giro máximo del sprite (rad/s)
    this.billow = billow;      // el tamaño crece rápido al nacer y se asienta (volumen), en vez de lineal
    this.t = 0;
    this.seed = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.rotV = new Float32Array(max);
    this.i = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max);
    this.a1 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aColor', this.colAttr);
    this.rotAttr = new THREE.BufferAttribute(this.rot, 1);
    this.rotAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aSize', this.sizeAttr);
    this.geo.setAttribute('aRot', this.rotAttr);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uMap: { value: texture }, uScale: { value: 800 } },
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 15;
    scene.add(this.points);
  }

  setScale(s) {
    this.mat.uniforms.uScale.value = s;
  }

  emit(x, y, z, vx, vy, vz, life, s0, s1, color0, color1, a0 = 1, a1 = 0, grav = 0, drag = 0, spin) {
    const i = this.i;
    this.i = (this.i + 1) % this.max;
    const p = i * 3;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.s0[i] = s0; this.s1[i] = s1;
    _c0.set(color0);
    _c1.set(color1 === undefined ? color0 : color1);
    this.c0[p] = _c0.r; this.c0[p + 1] = _c0.g; this.c0[p + 2] = _c0.b;
    this.c1[p] = _c1.r; this.c1[p + 1] = _c1.g; this.c1[p + 2] = _c1.b;
    this.a0[i] = a0; this.a1[i] = a1;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.seed[i] = Math.random();
    this.rot[i] = Math.random() * 6.283;
    this.rotV[i] = spin !== undefined ? spin : (this.spin ? (Math.random() * 2 - 1) * this.spin : 0);
  }

  update(dt) {
    const { pos, vel, col, size, life, maxLife } = this;
    this.t += dt;
    const T = this.t, tb = this.turb, tf = this.turbFreq;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) {
        size[i] = 0;
        continue;
      }
      life[i] -= dt;
      const p = i * 3;
      if (life[i] <= 0) {
        size[i] = 0;
        col[i * 4 + 3] = 0;
        continue;
      }
      const k = 1 - life[i] / maxLife[i];
      const d = this.drag[i];
      if (d > 0) {
        const f = Math.exp(-d * dt);
        vel[p] *= f; vel[p + 1] *= f; vel[p + 2] *= f;
      }
      vel[p + 1] -= this.grav[i] * dt;
      if (tb > 0) { // turbulencia: tres ondas desfasadas por partícula (remolinos suaves, sin ruido blanco)
        const sd = this.seed[i] * 40, w = tb * dt * (0.35 + k);
        vel[p] += Math.sin(T * tf + sd + pos[p + 1] * 0.8) * w;
        vel[p + 1] += Math.sin(T * tf * 0.8 + sd * 1.7 + pos[p] * 0.6) * w * 0.5;
        vel[p + 2] += Math.cos(T * tf + sd * 0.6 + pos[p + 1] * 0.7) * w;
      }
      this.rot[i] += this.rotV[i] * dt;
      pos[p] += vel[p] * dt;
      pos[p + 1] += vel[p + 1] * dt;
      pos[p + 2] += vel[p + 2] * dt;
      const ks = this.billow ? 1 - (1 - k) * (1 - k) : k;   // curva de salida: se hincha rápido y se asienta
      size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * ks;
      const c = i * 4;
      col[c] = this.c0[p] + (this.c1[p] - this.c0[p]) * k;
      col[c + 1] = this.c0[p + 1] + (this.c1[p + 1] - this.c0[p + 1]) * k;
      col[c + 2] = this.c0[p + 2] + (this.c1[p + 2] - this.c0[p + 2]) * k;
      // transparencia suave: entra en un instante (sin pop) y sale con curva, sin cortes bruscos
      const ka = k * k * (3 - 2 * k), born = k < 0.06 ? k / 0.06 : 1;
      col[c + 3] = (this.a0[i] + (this.a1[i] - this.a0[i]) * ka) * (born * born * (3 - 2 * born));
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.rotAttr.needsUpdate = true;
  }
}
