import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { terrainH } from '../terrain.js';
import { cloudMat } from './fx3.js';

/* ======================================================================
   EFECTOS AVANZADOS DE HABILIDADES (4.ª tanda)
   · MirageWard  — ESPEJISMOS de la Fénec: copias ilusorias que orbitan a su
                   alrededor, la protegen desde todas las direcciones y se
                   interponen y estallan al recibir un golpe (escudo real)
   · TsunamiWave — TSUNAMI de la Nutria: ola con volumen y sombreador de agua
                   (profundidad, translucidez, espuma, vetas), cortina de
                   espuma en la cresta y lengua de espuma por delante
   · WaterVortex — columna de agua que gira alrededor de la Nutria mientras
                   acumula energía
   · FoamPool    — charco de espuma que queda en el suelo tras la rompiente
   · WaterShield — MAELSTROM de la Nutria: cúpula de agua en remolino que la protege
   · MagmaGeyser — GÉISER del Komodo: columna de magma con volumen, corona, gotas y charco
   · ObsidianSpikes / CrystalDebris — OBSIDIANA de Jaglion: estalactitas que brotan y fragmentos
   Todo usa geometrías y materiales propios que se liberan en dispose().
   ====================================================================== */

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const lerp = (a, b, k) => a + (b - a) * k;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };

const NOISE = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1,0)), u.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), u.x), u.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

/* ================================================================== */
/*  FÉNEC — ESCUDO DE ESPEJISMOS                                       */
/* ================================================================== */
// Material de ilusión: la copia conserva sus colores, pero se tiñe, brilla en el
// borde (fresnel), muestra líneas de interferencia y se vuelve translúcida.
function illusionize(m0, U) {
  const m = m0.clone();
  m.transparent = true; m.depthWrite = false;
  m.opacity = 1;
  if (m.emissive) { m.emissive = new THREE.Color(0x6a2aa8); m.emissiveIntensity = 0.35; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMT = U.uMT; sh.uniforms.uMCol = U.uMCol; sh.uniforms.uMOp = U.uMOp; sh.uniforms.uMFlash = U.uMFlash; sh.uniforms.uMMix = U.uMMix;
    const lit = sh.fragmentShader.includes('vViewPosition') && sh.fragmentShader.includes('#include <normal_fragment_begin>');
    sh.fragmentShader = 'uniform float uMT; uniform vec3 uMCol; uniform float uMOp; uniform float uMFlash; uniform float uMMix;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `
      #include <dithering_fragment>
      float rimF = ${lit ? '1.0 - abs(dot(normalize(normal), normalize(vViewPosition)))' : '0.5'};
      float scan = 0.82 + 0.18 * sin(gl_FragCoord.y * 0.85 - uMT * 38.0);
      float band = smoothstep(0.92, 1.0, sin(gl_FragCoord.y * 0.045 + uMT * 6.0)); // franja de interferencia que recorre la figura
      vec3 col = mix(gl_FragColor.rgb, uMCol, uMMix) * scan + uMCol * (pow(rimF, 2.2) * 1.7 + band * 0.55);
      col = mix(col, vec3(1.0), uMFlash);
      gl_FragColor = vec4(col, gl_FragColor.a * uMOp * (0.42 + 0.58 * pow(rimF, 0.9) + band * 0.3 + uMFlash));`);
  };
  m.customProgramCacheKey = () => 'mirage-illusion-' + (m0.type || '');
  return m;
}

// CLON REAL DE BADA: su mismo modelo (geometría, proporciones, cara, orejas y cola) con su material original; solo
// cambia el color del TRAJE (los tonos morados del traje y de sus luces pasan al color del clon). Aparece y desaparece
// disolviéndose en partículas de su color; uMDim lo atenúa durante la selección y uMFlash lo ilumina.
const HSV_GLSL = `
  vec3 cRgb2hsv(vec3 c){ vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10; return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
  vec3 cHsv2rgb(vec3 c){ vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0); vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }
  float sMask = 0.0; // dónde está el TRAJE (se mide en el color base y se usa también para sus luces)
  float suitAmt(vec3 c){ vec3 h = cRgb2hsv(c); return smoothstep(0.64, 0.7, h.x) * (1.0 - smoothstep(0.94, 0.99, h.x)) * smoothstep(0.15, 0.32, h.y); }
  vec3 suitShift(vec3 c, float k){ vec3 h = cRgb2hsv(c); h.x = uHue; h.z = min(1.0, h.z * uVal); h.y = min(1.0, h.y * (uHue > 0.1 && uHue < 0.2 ? 0.92 : 1.08)); return mix(c, cHsv2rgb(h), k); }`;
function cloneMat(m0, U) {
  const m = m0.clone();
  m.transparent = false; m.opacity = 1; m.depthWrite = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uMT: U.uMT, uMCol: U.uMCol, uMOp: U.uMOp, uMFlash: U.uMFlash, uMDim: U.uMDim, uHue: U.uHue, uVal: U.uVal });
    const vp = sh.fragmentShader.includes('vViewPosition');
    sh.fragmentShader = 'uniform float uMT; uniform vec3 uMCol; uniform float uMOp; uniform float uMFlash; uniform float uMDim; uniform float uHue; uniform float uVal;\n' + HSV_GLSL + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n sMask = suitAmt(diffuseColor.rgb); diffuseColor.rgb = suitShift(diffuseColor.rgb, sMask);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = suitShift(totalEmissiveRadiance, sMask);')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float vis = clamp(uMOp / 0.9, 0.0, 1.0);
        vec3 dp = ${vp ? 'vViewPosition * 34.0' : 'vec3(gl_FragCoord.xy * 0.08, 0.0)'};
        float nz = fract(sin(dot(floor(dp), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        if (nz > vis) discard;
        float edge = smoothstep(vis - 0.18, vis, nz) * step(vis, 0.999);
        vec3 col = gl_FragColor.rgb * (1.0 - uMDim);
        col = mix(col, uMCol * 2.2, edge);
        col = mix(col, vec3(1.0), min(0.6, uMFlash));
        gl_FragColor = vec4(col, 1.0);`);
  };
  m.customProgramCacheKey = () => 'bada-clone-' + (m0.type || '');
  return m;
}
const CLONE_HUE = { power: [0.6, 1.0], rescue: [0.995, 1.05], shield: [0.125, 1.8] }; // azul · rojo · amarillo (tono, brillo)

// Copia animada del héroe: un clon del esqueleto que copia la pose del original
// (con un retraso propio, para que cada espejismo se mueva como un eco).
class Echo {
  constructor(src, tint, opacity, mix = 0.38, real = null) {
    this.U = { uMT: { value: 0 }, uMCol: { value: new THREE.Color(tint) }, uMOp: { value: opacity }, uMFlash: { value: 0 }, uMMix: { value: mix }, uMDim: { value: 0 }, uHue: { value: real ? real[0] : 0 }, uVal: { value: real ? real[1] : 1 } };
    this.real = !!real;
    this.copy = SkeletonUtils.clone(src);
    this.mats = [];
    this.bones = [];
    this.copy.traverse((o) => {
      if (o.isBone) this.bones.push(o);
      if (o.isLight) { o.visible = false; return; }
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false;
      o.renderOrder = 3;
      o.userData.own = true;
      if (real) { o.castShadow = true; } // copia real: proyecta sombra como Bada
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      const nm = arr.map((m0) => { const m = this.real ? cloneMat(m0, this.U) : illusionize(m0, this.U); this.mats.push(m); return m; });
      o.material = Array.isArray(o.material) ? nm : nm[0];
    });
    this.group = new THREE.Group();
    this.group.add(this.copy);
    this.base = this.copy.scale.clone();
  }
  pose(frame) {
    if (!frame) return;
    const n = Math.min(this.bones.length, frame.length / 7);
    for (let i = 0; i < n; i++) {
      const b = this.bones[i], k = i * 7;
      b.position.set(frame[k], frame[k + 1], frame[k + 2]);
      b.quaternion.set(frame[k + 3], frame[k + 4], frame[k + 5], frame[k + 6]);
    }
  }
  dispose() { for (const m of this.mats) m.dispose(); }
}

export class MirageWard {
  // g: juego · p: jugador · n: número de espejismos · radius: radio de la órbita · life: duración
  // roles: [{ id, color, trail }] → cada copia tiene su color propio (clones de Bada: azul, rojo y amarillo)
  constructor(g, p, { n = 3, radius = 2.3, life = 6.5, tint = 0xc89aff, gold = 0xffd890, roles = null } = {}) {
    this.g = g; this.p = p; this.n = n; this.R = radius; this.life = life;
    this.tint = tint; this.gold = gold;
    this.t = 0; this.rot = p.facing; this.ending = 0; this.done = false;
    this.group = new THREE.Group();
    g.vfx.group.add(this.group);
    this.src = p.model.body || p.model.root;
    this.srcBones = [];
    this.src.traverse((o) => { if (o.isBone) this.srcBones.push(o); });
    // historial de poses (para el retraso de cada eco)
    this.hist = []; this.histMax = 26;
    this.record();
    this.mirrors = [];
    for (let i = 0; i < n; i++) {
      const role = roles && roles[i];
      const main = new Echo(this.src, role ? role.color : tint, 0.9, role ? 0.74 : 0.38, role ? CLONE_HUE[role.id] : null), trail = new Echo(this.src, role ? role.trail : gold, 0.32, role ? 0.55 : 0.38);
      this.group.add(main.group, trail.group);
      const a = this.rot + (i / n) * TAU;
      this.mirrors.push({ i, role, main, trail, ang: a, tAng: a, trailAng: a, alive: true, state: 'spawn', st: 0, r: 0, blinkT: rnd(1.2, 2.2) + i * 0.4, delay: 3 + i * 4, x: p.pos.x, y: p.pos.y, z: p.pos.z, from: null, job: null, face: 0 });
    }
    this.sel = null;     // copia resaltada durante la selección (o 'cancel')
    this.buildDome();
    this.buildSelect();
  }
  get alive() { return this.mirrors.filter((m) => m.alive && m.state !== 'shatter' && m.state !== 'vanish' && !m.job); }
  // copias que están haciendo su especialidad (se mueven por su cuenta)
  get jobs() { return this.mirrors.filter((m) => m.alive && m.job); }
  // desaparición de una copia (una sola vez): destello, se estira hacia arriba y se deshace en arena de su color
  vanish(m) {
    if (!m || !m.alive || m.state === 'vanish') return false;
    m.state = 'vanish'; m.st = 0; m.vanishJob = m.job; m.job = m.job || 'vanish';
    this.puff(m.x, m.y, m.z, 1.1, m.role ? m.role.color : this.tint);
    this.g.vfx.ring(m.x, null, m.z, { r0: 0.2, r1: 1.8, dur: 0.45, color: m.role ? m.role.color : this.tint, opacity: 0.8 });
    return true;
  }
  // SELECCIÓN: aro de color bajo la copia elegida y cartel con su especialidad
  buildSelect() {
    this.selRingGeo = new THREE.RingGeometry(0.55, 0.8, 40); this.selRingGeo.rotateX(-Math.PI / 2);
    this.selRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
    this.selRing = new THREE.Mesh(this.selRingGeo, this.selRingMat); this.selRing.renderOrder = 59; this.selRing.visible = false;
    this.labelCanvas = document.createElement('canvas'); this.labelCanvas.width = 512; this.labelCanvas.height = 128;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas); this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.labelMat = new THREE.SpriteMaterial({ map: this.labelTex, depthTest: false, depthWrite: false, transparent: true });
    this.label = new THREE.Sprite(this.labelMat); this.label.renderOrder = 61; this.label.scale.set(2.6, 0.65, 1); this.label.visible = false;
    this.group.add(this.selRing, this.label);
    this.labelText = '';
  }
  setLabel(text, color) {
    if (this.labelText === text) return;
    this.labelText = text;
    const c = this.labelCanvas, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    x.fillStyle = 'rgba(10,8,20,0.72)'; x.beginPath(); x.roundRect ? x.roundRect(8, 14, 496, 100, 40) : x.rect(8, 14, 496, 100); x.fill();
    x.lineWidth = 8; x.strokeStyle = '#' + new THREE.Color(color).getHexString(); x.stroke();
    x.fillStyle = '#ffffff'; x.font = 'bold 52px "Segoe UI","Segoe UI Emoji",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 256, 66);
    this.labelTex.needsUpdate = true;
  }

  record() {
    const B = this.srcBones, f = new Float32Array(B.length * 7);
    for (let i = 0; i < B.length; i++) { const b = B[i], k = i * 7; f[k] = b.position.x; f[k + 1] = b.position.y; f[k + 2] = b.position.z; f[k + 3] = b.quaternion.x; f[k + 4] = b.quaternion.y; f[k + 5] = b.quaternion.z; f[k + 6] = b.quaternion.w; }
    this.hist.unshift(f);
    if (this.hist.length > this.histMax) this.hist.pop();
  }
  frame(delay) { return this.hist[Math.min(this.hist.length - 1, delay)]; }

  // Cúpula de distorsión (bruma de calor violeta y dorada) y círculo rúnico en el suelo
  buildDome() {
    const H = Math.max(1.6, this.p.H * 1.35), R = this.R + 0.45;
    this.domeGeo = new THREE.CylinderGeometry(R, R * 0.9, H, 48, 1, true);
    this.domeGeo.translate(0, H / 2, 0);
    this.domeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uT: { value: 0 }, uOp: { value: 0 }, uHit: { value: 0 }, uHitAng: { value: 0 }, uA: { value: new THREE.Color(this.tint) }, uB: { value: new THREE.Color(this.gold) } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: NOISE + `uniform float uT; uniform float uOp; uniform float uHit; uniform float uHitAng; uniform vec3 uA; uniform vec3 uB;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          float x = vUv.x * 6.2831853;
          float haze = fbm(vec2(vUv.x * 14.0 + uT * 0.4, vUv.y * 3.0 - uT * 1.6));
          float bands = smoothstep(0.55, 0.95, sin(vUv.y * 38.0 - uT * 7.0 + haze * 6.0) * 0.5 + 0.5);
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float edge = pow(1.0 - facing, 2.0);
          float vert = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
          float d = abs(atan(sin(x - uHitAng), cos(x - uHitAng)));
          float hit = uHit * (1.0 - smoothstep(0.0, 1.4, d)) * (0.6 + 0.4 * sin(vUv.y * 30.0 - uT * 30.0));
          vec3 c = mix(uA, uB, haze) * (0.35 + bands * 0.65) + vec3(1.0) * hit;
          float a = (edge * 0.7 + bands * 0.18 + haze * 0.08) * vert * uOp + hit * vert;
          gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
        }`,
    });
    this.dome = new THREE.Mesh(this.domeGeo, this.domeMat);
    this.dome.renderOrder = 5;
    this.group.add(this.dome);

    this.runeGeo = new THREE.RingGeometry(this.R - 0.35, this.R + 0.55, 96, 1);
    this.runeGeo.rotateX(-Math.PI / 2);
    this.runeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uT: { value: 0 }, uOp: { value: 0 }, uA: { value: new THREE.Color(this.tint) }, uB: { value: new THREE.Color(this.gold) }, uR0: { value: this.R - 0.35 }, uR1: { value: this.R + 0.55 } },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uT; uniform float uOp; uniform vec3 uA; uniform vec3 uB; uniform float uR0; uniform float uR1; varying vec3 vP;
        void main(){
          float r = length(vP.xz), q = (r - uR0) / (uR1 - uR0), a = atan(vP.z, vP.x);
          float line = smoothstep(0.08, 0.0, abs(q - 0.3)) + smoothstep(0.06, 0.0, abs(q - 0.78));
          float seg = step(0.5, fract(a * 6.0 / 6.2831853 * 4.0 + uT * 0.35)) * smoothstep(0.12, 0.0, abs(q - 0.54));
          float tick = smoothstep(0.9, 1.0, sin(a * 36.0 - uT * 2.0)) * smoothstep(0.2, 0.0, abs(q - 0.54));
          float glow = (1.0 - abs(q - 0.5) * 2.0) * 0.18;
          vec3 c = mix(uA, uB, 0.5 + 0.5 * sin(a * 3.0 + uT));
          gl_FragColor = vec4(c * 0.7, (line * 0.5 + seg * 0.4 + tick * 0.45 + glow * 0.5) * uOp);
        }`,
    });
    this.rune = new THREE.Mesh(this.runeGeo, this.runeMat);
    this.rune.renderOrder = 4;
    this.group.add(this.rune);
  }

  fx() { return this.g.fx; }
  puff(x, y, z, big = 1, col = null) {
    const fx = this.g.fx;
    for (let i = 0; i < Math.round(5 * big); i++) fx.mist(x + rnd(-0.5, 0.5), y + rnd(0.2, 1.5), z + rnd(-0.5, 0.5), col || (Math.random() < 0.5 ? 0xe8c8ff : 0xffe6b0), 1.1 * big);
    for (let i = 0; i < Math.round(8 * big); i++) fx.sparkle(x + rnd(-0.4, 0.4), y + rnd(0.2, 1.4), z + rnd(-0.4, 0.4), col || (Math.random() < 0.5 ? this.tint : this.gold), 2.2 * big);
  }

  // Un golpe llega desde `from`: el espejismo más cercano a esa dirección se interpone y lo absorbe.
  absorb(from) {
    const live = this.alive;
    if (!live.length || this.ending) return false;
    const p = this.p.pos;
    const hitAng = from ? Math.atan2(from.x - p.x, from.z - p.z) : this.rot;
    let best = live[0], bd = Infinity;
    for (const m of live) { const d = Math.abs(angDiff(m.ang, hitAng)); if (d < bd) { bd = d; best = m; } }
    best.state = 'shatter'; best.st = 0; best.hitAng = hitAng;
    this.domeMat.uniforms.uHit.value = 1;
    this.domeMat.uniforms.uHitAng.value = Math.atan2(Math.sin(hitAng), Math.cos(hitAng)); // ángulo del cilindro (u) ≈ atan2(x, z)
    this.g.chase.shake(0.12);
    return true;
  }

  // Halley salta al espejismo más alineado con su mirada; devuelve su posición
  takeForBlink() {
    const live = this.alive;
    if (!live.length) return null;
    const f = this.p.facing;
    let best = live[0], bd = Infinity;
    for (const m of live) { const d = Math.abs(angDiff(m.ang, f)); if (d < bd) { bd = d; best = m; } }
    const pos = new THREE.Vector3(best.x, best.y, best.z);
    best.state = 'shatter'; best.st = 0.12; best.hitAng = best.ang; best.quiet = true;
    return { pos, facing: best.ang };
  }

  end() { if (!this.ending) this.ending = 0.0001; }

  update(dt) {
    if (this.done) return true;
    this.t += dt;
    const p = this.p, P = p.pos, t = this.t;
    this.record();
    const live = this.alive;
    // la órbita gira despacio; los vivos se reparten de nuevo cuando uno cae
    this.rot += dt * 1.1;
    live.forEach((m, j) => { m.tAng = this.rot + (j / live.length) * TAU + m.i * 0.0001; });
    const fadeIn = clamp01(t / 0.35);
    let endK = 0;
    if (this.ending) { this.ending += dt; endK = clamp01(this.ending / 0.45); }
    const domeOp = fadeIn * (1 - endK) * (live.length || !this.ending ? 1 : 0.4);
    const du = this.domeMat.uniforms, ru = this.runeMat.uniforms;
    du.uT.value = t; ru.uT.value = t;
    du.uOp.value = lerp(du.uOp.value, domeOp * 0.55, Math.min(1, dt * 8));
    ru.uOp.value = lerp(ru.uOp.value, domeOp * 0.6, Math.min(1, dt * 8));
    du.uHit.value = Math.max(0, du.uHit.value - dt * 3.2);
    const gy = Math.max(terrainH(P.x, P.z), P.y - 3);
    this.dome.position.set(P.x, P.y - 0.05, P.z);
    this.dome.scale.setScalar(1 - endK * 0.6 + 0.04 * Math.sin(t * 3));
    this.rune.position.set(P.x, Math.min(P.y, gy + 0.6) + 0.06, P.z);
    this.rune.rotation.y = -t * 0.6;
    this.rune.scale.setScalar(lerp(0.4, 1, easeOut(fadeIn)) * (1 - endK * 0.7));

    for (const m of this.mirrors) {
      if (!m.alive) continue;
      m.st += dt;
      const E = m.main, T = m.trail;
      E.U.uMT.value = t + m.i * 1.7; T.U.uMT.value = t + m.i * 1.7 + 0.5;
      // COPIA CON ESPECIALIDAD (o desapareciendo): la mueve su controlador (m.x/y/z, m.face); no orbita
      if (m.job) {
        let op = 0.95, flash = 0.08 + 0.06 * Math.sin(t * 6 + m.i), sy = 1;
        if (m.state === 'vanish') {
          const k = clamp01(m.st / 0.55);
          op = 0.95 * (1 - k); flash = k < 0.3 ? 1 : 1 - (k - 0.3) / 0.7; sy = 1 + k * 0.8;
          if (Math.random() < 0.6) this.g.fx.sparkle(m.x + rnd(-0.4, 0.4), m.y + rnd(0.2, p.H * 1.4), m.z + rnd(-0.4, 0.4), m.role ? m.role.color : this.tint, 1.2);
          if (k >= 1) { m.alive = false; E.group.visible = false; T.group.visible = false; continue; }
        } else if (m.st < 0.3 && !m.jobStarted) flash = 0.8 * (1 - m.st / 0.3);
        m.jobStarted = true;
        E.group.visible = true;
        E.group.position.set(m.x, m.y, m.z);
        E.group.rotation.y = m.face;
        if (E.real) E.copy.scale.copy(E.base); else E.copy.scale.set(E.base.x * (1 - (sy - 1) * 0.3), E.base.y * sy * (1 + 0.03 * Math.sin(t * 17 + m.i)), E.base.z);
        E.U.uMOp.value = op; E.U.uMFlash.value = flash + (m.glow || 0);
        if (m.mixer) m.mixer.update(dt); else E.pose(this.frame(m.poseDelay || 0));
        T.group.visible = false;
        if (op > 0.2 && Math.random() < dt * 6) this.g.fx.sparkle(m.x + rnd(-0.3, 0.3), m.y + rnd(0.1, p.H), m.z + rnd(-0.3, 0.3), m.role ? m.role.color : this.tint, 0.6);
        continue;
      }
      // ángulo, radio y altura
      if (m.state !== 'shatter') m.ang += angDiff(m.ang, m.tAng) * Math.min(1, dt * 6);
      let r = this.R * (1 + 0.07 * Math.sin(t * 2.3 + m.i * 2.1)), op = 0.9, flash = 0, stretch = 1;
      if (m.state === 'spawn') {
        const k = clamp01(m.st / 0.42);
        r *= easeOut(k);
        op = 0.25 + 0.65 * k;
        flash = (1 - k) * 0.8;
        if (k >= 1) { m.state = 'guard'; this.puff(m.x, m.y, m.z, 0.6); }
      } else if (m.state === 'guard') {
        // desaparece y reaparece en otro punto del círculo (ilusión inestable)
        m.blinkT -= dt;
        if (m.blinkT <= 0 && !m.blinking) { m.blinking = 0.0001; this.puff(m.x, m.y, m.z, 0.5); }
        if (m.blinking) {
          m.blinking += dt;
          const b = m.blinking;
          op = b < 0.1 ? 0.9 * (1 - b / 0.1) : b < 0.22 ? 0 : 0.9 * clamp01((b - 0.22) / 0.12);
          if (b >= 0.1 && !m.jumped) { m.jumped = true; m.ang += rnd(0.7, 1.2) * (Math.random() < 0.5 ? -1 : 1); m.trailAng = m.ang; }
          if (b >= 0.22 && !m.landed) { m.landed = true; flash = 0.8; this.puff(P.x + Math.sin(m.ang) * r, P.y, P.z + Math.cos(m.ang) * r, 0.7); }
          if (b >= 0.34) { m.blinking = 0; m.jumped = m.landed = false; m.blinkT = rnd(1.6, 2.6); }
        }
      } else if (m.state === 'shatter') {
        // se lanza hacia el golpe, destella y estalla en arena y cristales de luz
        const k = clamp01(m.st / 0.3);
        if (!m.quiet) { m.ang += angDiff(m.ang, m.hitAng) * Math.min(1, dt * 20); r = lerp(this.R, this.R * 0.62, easeOut(clamp01(m.st / 0.1))); }
        flash = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65;
        op = 1 - k;
        stretch = 1 + k * 0.9;
        if (!m.burst && m.st >= 0.1) {
          m.burst = true;
          const hx = P.x + Math.sin(m.ang) * r, hz = P.z + Math.cos(m.ang) * r, hy = m.y + p.H * 0.55;
          this.puff(hx, m.y, hz, 1.6);
          const fx = this.g.fx, ox = Math.sin(m.hitAng), oz = Math.cos(m.hitAng);
          for (let i = 0; i < 14; i++) fx.spray(hx, hy, hz, ox * rnd(2, 6) + rnd(-2, 2), rnd(1, 4), oz * rnd(2, 6) + rnd(-2, 2), 0.7); // el golpe se desvía hacia fuera
          this.g.vfx.ring(hx, null, hz, { r0: 0.3, r1: 2.6, dur: 0.45, color: this.gold });
          this.g.vfx.ring(hx, null, hz, { r0: 0.2, r1: 1.6, dur: 0.35, color: this.tint });
          if (this.g.vfx2) this.g.vfx2.shell(new THREE.Vector3(hx, hy, hz), { r: 1.1, color: this.tint, rim: 0xffffff, opacity: 0.7, life: 0.3 });
        }
        if (k >= 1) { m.alive = false; E.group.visible = false; T.group.visible = false; continue; }
      }
      if (endK > 0) { r *= 1 - endK; op *= 1 - endK; flash = Math.max(flash, endK * 0.6); stretch *= 1 + endK * 0.5; }
      op *= fadeIn > 0 ? 1 : 0;
      m.x = P.x + Math.sin(m.ang) * r; m.z = P.z + Math.cos(m.ang) * r;
      m.y = P.y + 0.06 * Math.sin(t * 2.6 + m.i);
      // distorsión óptica: la figura tiembla, se estira y se desplaza
      const jit = E.real ? 0 : 0.04 + flash * 0.08;
      E.group.position.set(m.x + rnd(-jit, jit) * 0.5, m.y, m.z + rnd(-jit, jit) * 0.5);
      E.group.rotation.y = m.ang; // mira hacia fuera: guarda a Halley desde su lado
      if (E.real) E.copy.scale.copy(E.base);
      else E.copy.scale.set(E.base.x * (1 + 0.035 * Math.sin(t * 23 + m.i) - (stretch - 1) * 0.35), E.base.y * (1 + 0.05 * Math.sin(t * 17 + m.i * 3)) * stretch, E.base.z * (1 + 0.035 * Math.cos(t * 21)));
      E.U.uMDim.value = 0;
      if (this.sel === m) { flash = Math.max(flash, 0.25 + 0.2 * Math.sin(t * 9)); if (!E.real) E.copy.scale.multiplyScalar(1.14); op = Math.max(op, 0.95); }
      else if (this.sel) { if (E.real) E.U.uMDim.value = 0.5; else op *= 0.55; } // las demás se atenúan: se ve claramente cuál está elegida
      E.U.uMOp.value = op; E.U.uMFlash.value = E.real ? flash * 0.5 : flash;
      // APARICIÓN: chispas de su color que convergen mientras se materializa
      if (E.real && m.state === 'spawn' && Math.random() < 0.8) { const a = rnd(0, TAU); this.g.fx.sparkle(m.x + Math.cos(a) * 0.8, m.y + rnd(0.1, p.H), m.z + Math.sin(a) * 0.8, m.role.color, 1.4); }
      E.pose(this.frame(m.delay));
      // rastro: un eco dorado más tenue que llega con retraso
      m.trailAng += angDiff(m.trailAng, m.ang) * Math.min(1, dt * 3.2);
      const tr = r * 0.97;
      T.group.position.set(P.x + Math.sin(m.trailAng) * tr, m.y, P.z + Math.cos(m.trailAng) * tr);
      T.group.rotation.y = m.trailAng;
      T.copy.scale.copy(E.copy.scale);
      const lag = Math.abs(angDiff(m.trailAng, m.ang));
      T.U.uMOp.value = op * clamp01(0.15 + lag * 1.8) * 0.5; T.U.uMFlash.value = flash * 0.5;
      T.pose(this.frame(m.delay + 8));
      // granos de arena brillante que se desprenden
      if (op > 0.2 && Math.random() < dt * 9) this.g.fx.sparkle(m.x + rnd(-0.3, 0.3), m.y + rnd(0.1, p.H), m.z + rnd(-0.3, 0.3), Math.random() < 0.5 ? this.tint : this.gold, 0.7);
    }
    // aro y cartel de la selección
    const S = this.sel;
    if (S && !this.ending) {
      const tgt = S === 'cancel' ? { x: P.x, y: P.y, z: P.z, col: 0xffffff, txt: '✖ CANCELAR' } : { x: S.x, y: S.y, z: S.z, col: S.role ? S.role.color : this.tint, txt: S.role ? S.role.icon + ' ' + S.role.label : '' };
      this.selRing.visible = this.label.visible = true;
      this.selRing.position.set(tgt.x, tgt.y + 0.06, tgt.z);
      this.selRing.scale.setScalar((S === 'cancel' ? 1.6 : 1) * (1 + 0.08 * Math.sin(t * 8)));
      this.selRing.rotation.y = t;
      this.selRingMat.color.setHex(tgt.col);
      this.label.position.set(tgt.x, tgt.y + p.H * 1.45 + 0.35, tgt.z);
      this.setLabel(tgt.txt, tgt.col);
    } else { this.selRing.visible = this.label.visible = false; }
    if (endK >= 1 && !this.jobs.length) { this.done = true; return true; }
    return false;
  }

  dispose() {
    this.g.vfx.group.remove(this.group);
    for (const m of this.mirrors) { m.main.dispose(); m.trail.dispose(); }
    this.domeGeo.dispose(); this.domeMat.dispose(); this.runeGeo.dispose(); this.runeMat.dispose();
    if (this.selRingGeo) { this.selRingGeo.dispose(); this.selRingMat.dispose(); this.labelTex.dispose(); this.labelMat.dispose(); }
    for (const m of this.mirrors) if (m.mixer) { m.mixer.stopAllAction(); m.mixer = null; }
    this.done = true;
  }
}

/* ================================================================== */
/*  NUTRIA — TSUNAMI                                                   */
/* ================================================================== */
const WATER_VS = /* glsl */`
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main(){
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vec4 mv = viewMatrix * w;
    vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const WAVE_FS = NOISE + /* glsl */`
  uniform float uT; uniform float uOp; uniform float uFoam; uniform vec2 uDir; uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uLight; uniform vec3 uSun;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main(){
    float v = vUv.y, u = vUv.x;
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    // ondulaciones que suben por la cara de la ola
    float rip = fbm(vec2(u * 26.0, v * 7.0 - uT * 2.4));
    float rip2 = vnoise(vec2(u * 70.0 + uT * 0.6, v * 18.0 - uT * 4.0));
    n = normalize(n + vec3(rip - 0.5, 0.0, rip2 - 0.5) * 0.35);
    float facing = clamp(abs(dot(n, normalize(vV))), 0.0, 1.0);
    float fres = pow(1.0 - facing, 3.0);
    // color: fondo oscuro → azul → turquesa translúcido cerca de la cresta
    vec3 c = mix(uDeep, uMid, smoothstep(0.0, 0.7, v));
    float thin = smoothstep(0.45, 0.85, v) * (0.4 + 0.6 * (1.0 - facing));
    c = mix(c, uLight, thin * 0.7);
    float dif = clamp(dot(n, normalize(uSun)) * 0.5 + 0.5, 0.0, 1.0);
    c *= 0.65 + 0.5 * dif;
    vec3 hv = normalize(normalize(uSun) + normalize(vV));
    float spec = pow(clamp(dot(n, hv), 0.0, 1.0), 60.0) * 1.4;
    c += vec3(spec) + fres * vec3(0.55, 0.8, 1.0) * 0.6;
    // espuma: cresta, vetas que caen por la cara y bordes laterales
    float fn = fbm(vec2(u * 18.0 + uT * 0.3, v * 5.0 - uT * 1.5));
    float crest = smoothstep(0.74, 0.9, v + (fn - 0.5) * 0.22);
    float streak = smoothstep(0.58, 0.86, fbm(vec2(u * 22.0 + v * 3.0, v * 2.2 + uT * 1.8))) * smoothstep(0.3, 0.8, v) * 0.45;
    float side = 1.0 - smoothstep(0.0, 0.12, min(u, 1.0 - u));
    float foam = clamp((crest + streak + side * 0.6 * (fn + 0.3)) * uFoam, 0.0, 1.0);
    c = mix(c, vec3(0.95, 0.99, 1.0), foam);
    float a = smoothstep(0.0, 0.28, v) * smoothstep(0.0, 0.08, min(u, 1.0 - u));
    a *= mix(0.8, 1.0, foam) * uOp;
    // vista desde detrás de la ola (la cámara sigue a la nutria): más translúcida para no tapar el combate
    float behind = smoothstep(0.05, -0.6, dot(normalize(vV.xz), uDir));
    a *= mix(1.0, 0.42, behind);
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }`;
const FOAM_FS = NOISE + /* glsl */`
  uniform float uT; uniform float uOp; uniform float uScale;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main(){
    vec2 q = vW.xz * uScale;
    float f = fbm(q + vec2(uT * 0.4, -uT * 0.7));
    float cells = smoothstep(0.42, 0.7, fbm(q * 2.3 - vec2(uT * 0.9, uT * 0.2)));
    float edge = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y) * smoothstep(0.0, 0.12, min(vUv.x, 1.0 - vUv.x));
    float a = (cells * 0.75 + f * 0.35) * edge * uOp;
    vec3 c = mix(vec3(0.62, 0.86, 0.98), vec3(1.0), cells);
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }`;

function waterMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: true, side: THREE.DoubleSide, fog: false,
    uniforms: { uT: { value: 0 }, uOp: { value: 0.94 }, uFoam: { value: 1 }, uDir: { value: new THREE.Vector2(0, 1) }, uDeep: { value: new THREE.Color(0x06305e) }, uMid: { value: new THREE.Color(0x157fc0) }, uLight: { value: new THREE.Color(0x5fe0ea) }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.35) } },
    vertexShader: WATER_VS, fragmentShader: WAVE_FS,
  });
}
function foamMat(op = 0.9, scale = 0.55) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: { uT: { value: 0 }, uOp: { value: op }, uScale: { value: scale } },
    vertexShader: WATER_VS, fragmentShader: FOAM_FS,
  });
}

export class TsunamiWave {
  // origin: dónde nace la ola · dir: hacia dónde avanza (unitario) · width: anchura
  constructor(origin, dir, { width = 12 } = {}) {
    this.o = origin.clone(); this.dir = { x: dir.x, z: dir.z }; this.width = width;
    this.front = origin.clone();
    this.group = new THREE.Group();
    this.t = 0; this.op = 1;
    const W = this.W = 56, P = this.P = 34;
    // cuerpo de la ola
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array((W + 1) * (P + 1) * 3);
    const uv = new Float32Array((W + 1) * (P + 1) * 2), idx = [];
    for (let i = 0; i <= W; i++) for (let j = 0; j <= P; j++) { const k = (i * (P + 1) + j) * 2; uv[k] = i / W; uv[k + 1] = j / P; }
    for (let i = 0; i < W; i++) for (let j = 0; j < P; j++) { const a = i * (P + 1) + j, b = a + P + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.mat = waterMat();
    this.mat.uniforms.uDir.value.set(dir.x, dir.z);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);
    // cortina de espuma y rocío que se levanta de la cresta
    this.lipGeo = this.stripGeo(W, 4);
    this.lipMat = cloudMat({ dark: 0xbfe6ff, light: 0xffffff, opacity: 0.75, scale: 4.5, rise: 1.6, swirl: 0.3, puff: 0.25 });
    this.lip = new THREE.Mesh(this.lipGeo, this.lipMat);
    this.lip.frustumCulled = false; this.lip.renderOrder = 6;
    this.group.add(this.lip);
    // lengua de espuma que corre por el suelo delante de la ola
    this.skirtGeo = this.stripGeo(W, 4);
    this.skirtMat = foamMat(0.9, 0.5);
    this.skirt = new THREE.Mesh(this.skirtGeo, this.skirtMat);
    this.skirt.frustumCulled = false; this.skirt.renderOrder = 3;
    this.group.add(this.skirt);
    this.shape(0.01, 0, 0);
  }
  stripGeo(W, R) {
    const g = new THREE.BufferGeometry(), pos = new Float32Array((W + 1) * (R + 1) * 3), uv = new Float32Array((W + 1) * (R + 1) * 2), idx = [];
    for (let i = 0; i <= W; i++) for (let j = 0; j <= R; j++) { const k = (i * (R + 1) + j) * 2; uv[k] = i / W; uv[k + 1] = j / R; }
    for (let i = 0; i < W; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
    g.userData.R = R;
    return g;
  }
  // height: altura de la cresta · curl: rizo (0..1.4) · dist: avance desde el origen · lipK: fuerza de la cortina de espuma
  shape(height, curl, dist, lipK = 1) {
    const { W, P, pos, dir, width } = this, sx = -dir.z, sz = dir.x;
    const fx = this.o.x + dir.x * dist, fz = this.o.z + dir.z * dist;
    this.front.set(fx, 0, fz);
    this.height = height;
    const t = this.t;
    const lip = this.lipGeo.attributes.position.array, lr = this.lipGeo.userData.R;
    const sk = this.skirtGeo.attributes.position.array, sr = this.skirtGeo.userData.R;
    for (let i = 0; i <= W; i++) {
      const u = i / W - 0.5;
      // el frente no es recto: unos tramos se adelantan y otros rompen antes
      const lead = Math.sin(u * 9 + dist * 0.35) * 0.5 + Math.sin(u * 23 - t * 1.3) * 0.25;
      const wx = fx + sx * u * width + dir.x * lead, wz = fz + sz * u * width + dir.z * lead;
      const hh = height * (1 - Math.pow(Math.abs(u) * 2, 2.6) * 0.6) * (0.9 + 0.1 * Math.sin(u * 13 + dist * 0.8 + t * 1.5));
      const gy = terrainH(wx, wz);
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j <= P; j++) {
        const v = j / P;
        // perfil: espalda larga con volumen que sube hasta la cresta; el labio se riza hacia delante
        let back = -Math.pow(1 - v, 1.25) * hh * 1.35, up = Math.pow(Math.sin(v * Math.PI * 0.5), 1.4) * hh;
        if (v > 0.62) { const q = (v - 0.62) / 0.38, a = q * Math.PI * 1.25 * curl; back += Math.sin(a) * hh * 0.55; up = hh * (0.94 + 0.06 * (1 - q)) - (1 - Math.cos(a)) * hh * 0.45; }
        const k = (i * (P + 1) + j) * 3;
        pos[k] = wx + dir.x * back; pos[k + 1] = gy + up + 0.03; pos[k + 2] = wz + dir.z * back;
        if (j === P) { cx = pos[k]; cy = pos[k + 1]; cz = pos[k + 2]; }
      }
      // cortina de espuma: sube desde la cresta y se inclina hacia delante
      for (let j = 0; j <= lr; j++) {
        const v = j / lr, k = (i * (lr + 1) + j) * 3, h = v * hh * 0.42 * lipK, f = v * v * hh * 0.25;
        lip[k] = cx + dir.x * f; lip[k + 1] = cy - hh * 0.06 + h; lip[k + 2] = cz + dir.z * f;
      }
      // lengua de espuma por delante, pegada al suelo
      for (let j = 0; j <= sr; j++) {
        const v = j / sr, ahead = -0.6 + v * (2.2 + hh * 0.45), x = wx + dir.x * ahead, z = wz + dir.z * ahead, k = (i * (sr + 1) + j) * 3;
        sk[k] = x; sk[k + 1] = terrainH(x, z) + 0.06; sk[k + 2] = z;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.lipGeo.attributes.position.needsUpdate = true;
    this.lipGeo.computeVertexNormals();
    this.skirtGeo.attributes.position.needsUpdate = true;
    this.lip.visible = lipK > 0.02 && height > 0.6;
    this.skirt.visible = dist > 0.2 && height > 0.5;
  }
  // punto de la cresta en la posición lateral s (-0.5..0.5)
  crestAt(s, out = new THREE.Vector3()) {
    const i = Math.round((s + 0.5) * this.W), k = (i * (this.P + 1) + this.P) * 3;
    return out.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
  }
  setOpacity(o) { this.op = o; }
  update(dt, { foam = 1 } = {}) {
    this.t += dt;
    this.mat.uniforms.uT.value = this.t; this.mat.uniforms.uOp.value = 0.94 * this.op; this.mat.uniforms.uFoam.value = foam;
    this.lipMat.uniforms.uT.value = this.t; this.lipMat.uniforms.uOp.value = 0.75 * this.op;
    this.skirtMat.uniforms.uT.value = this.t; this.skirtMat.uniforms.uOp.value = 0.9 * this.op;
  }
  dispose() {
    this.geo.dispose(); this.mat.dispose(); this.lipGeo.dispose(); this.lipMat.dispose(); this.skirtGeo.dispose(); this.skirtMat.dispose();
  }
}

// Columna de agua en espiral alrededor de la Nutria mientras acumula energía
export class WaterVortex {
  constructor(r = 1.5, h = 3.2) {
    this.group = new THREE.Group();
    this.r = r; this.h = h;
    this.geos = []; this.mats = [];
    const mk = (rr, hh, op, sc) => {
      const g = new THREE.CylinderGeometry(rr, rr * 1.25, hh, 40, 6, true);
      g.translate(0, hh / 2, 0);
      const m = cloudMat({ dark: 0x0c5a9a, light: 0x9ff0ff, opacity: op, scale: sc, rise: -1.4, swirl: 0.9, puff: 0.12, rim: 0.6 });
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 5;
      this.geos.push(g); this.mats.push(m); this.group.add(mesh);
      return mesh;
    };
    this.outer = mk(r, h, 0.62, 3);
    this.inner = mk(r * 0.7, h * 0.85, 0.5, 4.5);
    // anillo de energía en el suelo que se cierra
    const rg = new THREE.RingGeometry(0.92, 1, 64); rg.rotateX(-Math.PI / 2);
    const rm = new THREE.MeshBasicMaterial({ color: 0x8ae8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ring = new THREE.Mesh(rg, rm); this.geos.push(rg); this.mats.push(rm); this.group.add(this.ring);
    this.t = 0;
  }
  update(dt, k, x, y, z) {
    this.t += dt;
    this.group.position.set(x, y, z);
    const grow = easeOut(clamp01(k * 1.4));
    this.outer.scale.set(1 - k * 0.25, grow, 1 - k * 0.25); this.outer.rotation.y += dt * (3 + k * 6);
    this.inner.scale.set(1 - k * 0.3, grow * 1.05, 1 - k * 0.3); this.inner.rotation.y -= dt * (4 + k * 8);
    for (const m of this.mats) if (m.uniforms) { m.uniforms.uT.value = this.t * 1.5; m.uniforms.uOp.value = (m === this.mats[0] ? 0.62 : 0.5) * clamp01(k * 3); }
    this.ring.scale.setScalar(lerp(5, 1.3, easeOut(k))); this.ring.material.opacity = 0.7 * Math.sin(Math.PI * clamp01(k));
    this.ring.position.y = 0.08;
  }
  dispose() { for (const g of this.geos) g.dispose(); for (const m of this.mats) m.dispose(); }
}

// Charco de espuma que se queda en el suelo tras la rompiente y se va deshaciendo
export class FoamPool {
  constructor(x, z, r, dir) {
    const S = 18, g = new THREE.PlaneGeometry(r * 2, r * 2.6, S, S);
    g.rotateX(-Math.PI / 2);
    const a = g.attributes.position.array, ca = Math.atan2(dir.x, dir.z);
    const cs = Math.cos(ca), sn = Math.sin(ca);
    for (let i = 0; i < a.length; i += 3) {
      const lx = a[i], lz = a[i + 2], wx = x + lx * cs + lz * sn, wz = z - lx * sn + lz * cs;
      a[i] = wx; a[i + 2] = wz; a[i + 1] = terrainH(wx, wz) + 0.07;
    }
    g.computeVertexNormals();
    // uv radial: el borde se desvanece
    const uv = g.attributes.uv.array;
    for (let i = 0; i < uv.length; i += 2) { const dx = uv[i] - 0.5, dy = uv[i + 1] - 0.5, d = Math.min(1, Math.hypot(dx, dy) * 2); uv[i] = 0.5; uv[i + 1] = 0.55 * (1 - d); }
    this.geo = g; this.mat = foamMat(0.85, 0.42);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 3; this.mesh.frustumCulled = false;
    this.t = 0;
  }
  update(dt, k) { this.t += dt; this.mat.uniforms.uT.value = this.t * 0.6; this.mat.uniforms.uOp.value = 0.85 * (1 - k); }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

/* ================================================================== */
/*  NUTRIA — MAELSTROM: ESCUDO DE AGUA                                 */
/* ================================================================== */
// Cúpula de agua en remolino que envuelve a la Nutria y la sigue:
//  · se forma desde el suelo en espiral (el agua sube con un frente de espuma)
//  · superficie de agua con corrientes en espiral, cáusticas y brillo de borde
//  · tres corrientes helicoidales que giran a su alrededor y un anillo de espuma en el suelo
//  · cada golpe bloqueado lanza una onda que recorre la cúpula desde el punto de impacto
//  · al final parpadea, y al romperse el agua cae desde arriba y sale en una ola
export class WaterShield {
  constructor(g, p, { radius = 1.9, height = 2.6 } = {}) {
    this.g = g; this.p = p; this.R = radius; this.Hh = height;
    this.t = 0; this.grow = 0; this.fall = 0; this.hitIdx = 0;
    this.group = new THREE.Group();
    g.vfx.group.add(this.group);
    this.geos = []; this.mats = [];
    this.buildDome(); this.buildCurrents(); this.buildFoam();
  }

  buildDome() {
    const R = this.R, Hh = this.Hh;
    const geo = new THREE.SphereGeometry(1, 72, 48);
    this.geos.push(geo);
    const hits = [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 9));
    this.domeU = {
      uT: { value: 0 }, uOp: { value: 0 }, uGrow: { value: 0 }, uFall: { value: 0 }, uWarn: { value: 0 },
      uScale: { value: new THREE.Vector3(R, Hh / 2, R) }, uHits: { value: hits },
      uDeep: { value: new THREE.Color(0x0a4f96) }, uLight: { value: new THREE.Color(0x6fe2ff) }, uFoam: { value: new THREE.Color(0xeafcff) },
    };
    const vs = `uniform float uT; uniform vec3 uScale; uniform vec4 uHits[4];
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vRip;
      void main(){
        vec3 n = normalize(position);
        float th = atan(n.x, n.z);
        float rip = 0.0;
        for (int i = 0; i < 4; i++) { float d = acos(clamp(dot(n, normalize(uHits[i].xyz)), -1.0, 1.0)); float a = uHits[i].w;
          rip += exp(-pow((d - a * 3.2) * 7.0, 2.0)) * max(0.0, 1.0 - a * 1.1); }
        vRip = rip;
        float wave = sin(th * 5.0 + n.y * 6.0 - uT * 4.0) * 0.025 + sin(th * 9.0 - n.y * 4.0 + uT * 3.0) * 0.012;
        vec3 p = n * (1.0 + wave + rip * 0.07);
        vP = n;
        vec4 mv = modelViewMatrix * vec4(p * uScale, 1.0);
        vN = normalize(normalMatrix * (n / uScale));
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`;
    const fs = NOISE + `uniform float uT; uniform float uOp; uniform float uGrow; uniform float uFall; uniform float uWarn;
      uniform vec3 uDeep; uniform vec3 uLight; uniform vec3 uFoam; uniform float uBack;
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vRip;
      void main(){
        float h = vP.y * 0.5 + 0.5;
        float th = atan(vP.x, vP.z) / 6.2831853 + 0.5;
        vec2 sp = vec2(th * 3.0 + h * 1.4 - uT * 0.35, h * 2.2 - uT * 0.25);
        float flow = fbm(sp * vec2(4.0, 3.0));
        float streak = sin((th * 6.0 + h * 3.2 - uT * 1.1) * 6.2831853 + flow * 5.0) * 0.5 + 0.5;
        streak = smoothstep(0.72, 1.0, streak);
        float caus = pow(fbm(sp * 9.0 + flow * 2.0), 3.0) * 2.4;
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float edge = pow(1.0 - facing, 2.2);
        float front = uGrow * 1.12 - 0.06 + (flow - 0.5) * 0.08;
        float top = 1.0 - uFall * 1.15 + (flow - 0.5) * 0.1;
        float vis = smoothstep(front, front - 0.04, h) * smoothstep(top + 0.04, top - 0.02, h);
        float lip = exp(-pow((h - front) * 26.0, 2.0)) * step(uGrow, 0.995) + exp(-pow((h - top) * 22.0, 2.0)) * step(0.001, uFall);
        float flick = 1.0 - uWarn * (0.5 + 0.5 * sin(uT * 26.0));
        vec3 c = mix(uDeep, uLight, clamp(flow * 0.9 + edge * 0.8, 0.0, 1.0));
        c += uFoam * (streak * 0.55 + caus * 0.35 + vRip * 1.4 + lip * 1.2);
        // centro de la cúpula casi transparente (se ve a la Nutria y su animación); el agua se concentra en los bordes
        float clearC = 0.25 + 0.75 * edge;
        float a = (0.05 + edge * 0.62 + (streak * 0.22 + caus * 0.12) * clearC) * flick + vRip * 0.9 * clearC + lip * 0.8;
        c = mix(c, uLight, 0.0) * mix(0.75, 1.0, edge); // menos brillo en el centro
        a *= vis * uOp * mix(1.0, 0.45, uBack);
        gl_FragColor = vec4(c, clamp(a, 0.0, 0.95));
      }`;
    const mk = (side, back, order) => {
      const m = new THREE.ShaderMaterial({ uniforms: { ...this.domeU, uBack: { value: back } }, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, side, fog: false });
      this.mats.push(m);
      const mesh = new THREE.Mesh(geo, m); mesh.renderOrder = order; mesh.frustumCulled = false; this.group.add(mesh);
      return mesh;
    };
    this.back = mk(THREE.BackSide, 1, 4);
    this.front = mk(THREE.FrontSide, 0, 6);
  }

  // Tres corrientes helicoidales que rodean la cúpula
  buildCurrents() {
    const R = this.R, Hh = this.Hh, N = 90, turns = 1.35;
    this.curU = { uT: { value: 0 }, uOp: { value: 0 }, uGrow: { value: 0 }, uFall: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.curU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: NOISE + `uniform float uT; uniform float uOp; uniform float uGrow; uniform float uFall; varying vec2 vUv;
        void main(){
          float along = vUv.x, across = abs(vUv.y - 0.5) * 2.0;
          float body = 1.0 - smoothstep(0.35, 1.0, across);
          float pulse = 0.55 + 0.45 * sin((along * 5.0 - uT * 2.2) * 6.2831853);
          float n = vnoise(vec2(along * 30.0 - uT * 6.0, vUv.y * 4.0));
          float vis = smoothstep(uGrow + 0.02, uGrow - 0.06, along) * (uFall > 0.001 ? smoothstep(1.0 - uFall + 0.02, 1.0 - uFall - 0.06, along) : 1.0);
          float tip = smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.9, 1.0, along));
          vec3 c = mix(vec3(0.25, 0.75, 1.0), vec3(0.92, 1.0, 1.0), pulse * n);
          gl_FragColor = vec4(c, body * (0.35 + 0.65 * pulse * n) * vis * tip * uOp);
        }`,
    });
    this.mats.push(mat);
    this.currents = new THREE.Group(); this.group.add(this.currents);
    for (let k = 0; k < 3; k++) {
      const pos = [], uv = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const s = i / N, y = s * Hh * 0.96, a = k / 3 * TAU + s * turns * TAU;
        const yy = (y / (Hh / 2)) - 1, r = R * 1.04 * Math.sqrt(Math.max(0.06, 1 - yy * yy));
        const w = 0.16 + 0.1 * Math.sin(s * Math.PI);
        const cx = Math.sin(a) * r, cz = Math.cos(a) * r;
        pos.push(cx, y - w * 0.6, cz, cx, y + w * 0.6, cz);
        uv.push(s, 0, s, 1);
        if (i < N) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      this.geos.push(g);
      const m = new THREE.Mesh(g, mat); m.renderOrder = 7; m.frustumCulled = false; this.currents.add(m);
    }
  }

  // Anillo de espuma en el suelo, en la base de la cúpula
  buildFoam() {
    const R = this.R;
    const g = new THREE.RingGeometry(R * 0.7, R * 1.45, 96, 3); g.rotateX(-Math.PI / 2);
    this.geos.push(g);
    this.foamU = { uT: { value: 0 }, uOp: { value: 0 }, uR0: { value: R * 0.7 }, uR1: { value: R * 1.45 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.foamU, transparent: true, depthWrite: false, fog: false,
      vertexShader: `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: NOISE + `uniform float uT; uniform float uOp; uniform float uR0; uniform float uR1; varying vec2 vP;
        void main(){
          float r = length(vP), k = (r - uR0) / (uR1 - uR0);
          float a = atan(vP.x, vP.y);
          float f = fbm(vec2(a * 3.0 + uT * 1.6 - r * 1.5, r * 3.0 - uT * 0.8));
          float foam = smoothstep(0.42, 0.75, f) * (1.0 - smoothstep(0.55, 1.0, k)) * smoothstep(0.0, 0.25, k);
          vec3 c = mix(vec3(0.35, 0.8, 1.0), vec3(1.0), foam);
          gl_FragColor = vec4(c, (foam * 0.85 + 0.12 * (1.0 - k)) * uOp);
        }`,
    });
    this.mats.push(m);
    this.foam = new THREE.Mesh(g, m); this.foam.renderOrder = 3; this.foam.position.y = 0.05; this.group.add(this.foam);
  }

  // Un golpe bloqueado: onda que recorre la cúpula desde el punto de impacto
  impact(from) {
    const P = this.p.pos;
    let dx = 0, dz = 1;
    if (from) { dx = from.x - P.x; dz = from.z - P.z; }
    const l = Math.hypot(dx, dz) || 1;
    const h = this.domeU.uHits.value[this.hitIdx++ % 4];
    h.set(dx / l, 0.15, dz / l, 0);
    const R = this.R, y = P.y + this.Hh * 0.55;
    const x = P.x + (dx / l) * R, z = P.z + (dz / l) * R;
    for (let i = 0; i < 10; i++) this.g.fx.spray(x, y, z, (dx / l) * rnd(1, 4) + rnd(-1.5, 1.5), rnd(1, 4), (dz / l) * rnd(1, 4) + rnd(-1.5, 1.5), 1);
    this.g.fx.sparkle(x, y, z, 0xd8f6ff, 2.4);
  }

  // grow: aparición (0..1) · warn: aviso de fin (0..1) · fall: ruptura (0..1)
  update(dt, { grow = 1, warn = 0, fall = 0 } = {}) {
    this.t += dt;
    const P = this.p.pos, t = this.t;
    this.group.position.set(P.x, P.y, P.z);
    this.grow = grow; this.fall = fall;
    const pop = grow < 1 ? 0.82 + 0.18 * easeOut(grow) + 0.06 * Math.sin(grow * Math.PI) : 1 + 0.015 * Math.sin(t * 3.2);
    const spread = 1 + fall * 0.18;
    const u = this.domeU;
    u.uT.value = t; u.uGrow.value = grow; u.uFall.value = fall; u.uWarn.value = warn;
    u.uOp.value = 1 - fall * 0.4;
    u.uScale.value.set(this.R * pop * spread, (this.Hh / 2) * pop, this.R * pop * spread);
    for (const m of [this.back, this.front]) m.position.y = this.Hh / 2 - 0.12;
    for (const h of u.uHits.value) h.w = Math.min(9, h.w + dt);
    this.curU.uT.value = t; this.curU.uGrow.value = grow; this.curU.uFall.value = fall;
    this.curU.uOp.value = 0.6 * (1 - warn * 0.5 * (0.5 + 0.5 * Math.sin(t * 26))) * (1 - fall); // corrientes más suaves: no tapan a la Nutria
    this.currents.rotation.y += dt * (2.6 + (1 - grow) * 6);
    this.currents.scale.setScalar(pop * spread);
    this.foamU.uT.value = t; this.foamU.uOp.value = Math.min(1, grow * 1.5) * (1 - fall * 0.5);
    this.foam.scale.setScalar(0.6 + 0.4 * easeOut(grow) + fall * 0.9);
    // gotas que resbalan por la cúpula, y agua que sube en espiral mientras se forma
    const R = this.R * pop;
    if (fall <= 0 && grow > 0.6 && Math.random() < dt * 14) {
      const a = rnd(0, TAU); this.g.fx.spray(P.x + Math.sin(a) * R, P.y + 0.15, P.z + Math.cos(a) * R, Math.sin(a) * 1.2 + Math.cos(a) * 2, rnd(1, 2.5), Math.cos(a) * 1.2 - Math.sin(a) * 2, 0.7);
    }
    if (grow < 1 && Math.random() < dt * 40) {
      const a = t * 9 + rnd(-0.3, 0.3); this.g.fx.spray(P.x + Math.sin(a) * R, P.y + grow * this.Hh, P.z + Math.cos(a) * R, Math.cos(a) * 2, rnd(2, 4), -Math.sin(a) * 2, 0.9);
    }
  }

  dispose() {
    this.g.vfx.group.remove(this.group);
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}

/* ================================================================== */
/*  KOMODO — GÉISER DE MAGMA                                           */
/* ================================================================== */
// Geometrías compartidas (no se crean ni se liberan con cada géiser)
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const col = new THREE.CylinderGeometry(1, 1, 1, 28, 28, true); col.translate(0, 0.5, 0);
  const splash = new THREE.CylinderGeometry(1, 1, 1, 36, 4, true); splash.translate(0, 0.5, 0);
  const pool = new THREE.CircleGeometry(1, 40); pool.rotateX(-Math.PI / 2);
  SHARED = {
    col, splash, pool,
    crown: new THREE.IcosahedronGeometry(1, 3),
    drop: new THREE.IcosahedronGeometry(1, 1),
    spike: (() => { const g = new THREE.ConeGeometry(1, 1, 5, 1); g.translate(0, 0.5, 0); return g; })(),
    frag: new THREE.TetrahedronGeometry(1, 0),
  };
  return SHARED;
}
const MAGMA = /* glsl */`
  vec3 magma(float n, float vein, float boost){
    vec3 dark = vec3(0.35, 0.05, 0.02), hot = vec3(1.0, 0.42, 0.06), white = vec3(1.0, 0.85, 0.45);
    vec3 c = mix(dark, hot, smoothstep(0.25, 0.6, n));
    return mix(c, white, clamp(vein * 0.7 + boost, 0.0, 1.0));
  }`;

// Columna de magma con volumen: brota con fuerza, ondula y se retuerce, sube en pulsos,
// corona hirviente en lo alto, salpicaduras de gotas incandescentes que caen en arco,
// anillo de salpicadura y charco de lava en la base. Mismo manejador que vfx2.geyser().
export class MagmaGeyser {
  constructor(g, x, z, { r = 1.0, h = 7, life = 1.6 } = {}) {
    const S = shared();
    this.g = g; this.x = x; this.z = z; this.r = r; this.h = h; this.life = life;
    this.y = terrainH(x, z);
    this.height = 0; this.k = 0; this.prevK = 0; this.burst = false; this.t = 0;
    const group = this.group = new THREE.Group();
    group.position.set(x, this.y, z);
    this.mats = [];
    const U = this.U = { uT: { value: 0 }, uA: { value: 1 }, uH: { value: 0.01 }, uR: { value: r }, uSeed: { value: Math.random() * 10 } };
    // columna exterior y núcleo
    const colVS = NOISE + `uniform float uT; uniform float uH; uniform float uR; uniform float uSeed; uniform float uScale; varying vec2 vUv; varying float vY;
      void main(){
        vUv = uv; float t = position.y; vY = t;
        float y = t * uH;
        float prof = 0.55 + 0.6 * exp(-t * 7.0) + 0.35 * smoothstep(0.72, 1.0, t);   // ensanchada en la base y en la boca
        float surge = 0.16 * sin(y * 1.6 - uT * 13.0 + uSeed) + 0.1 * (vnoise(vec2(atan(position.x, position.z) * 2.0 + uSeed, y * 1.2 - uT * 6.0)) - 0.5);
        float rad = uR * uScale * prof * (1.0 + surge);
        vec2 sway = vec2(sin(t * 3.1 + uT * 2.3 + uSeed), cos(t * 2.7 + uT * 1.9 + uSeed)) * 0.22 * uR * t * t;
        vec3 p = vec3(position.x * rad + sway.x, y, position.z * rad + sway.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    const colFS = NOISE + MAGMA + `uniform float uT; uniform float uA; uniform float uH; uniform float uCore; varying vec2 vUv; varying float vY;
      void main(){
        float n = fbm(vec2(vUv.x * 8.0, vUv.y * uH * 0.55 - uT * 6.5));
        float vein = smoothstep(0.55, 0.8, n);
        float pulse = smoothstep(0.65, 1.0, sin(vUv.y * uH * 1.3 - uT * 15.0) * 0.5 + 0.5);   // pulsos que suben por la columna
        vec3 c = magma(n, vein, pulse * 0.28 + uCore * 0.3);
        float a = smoothstep(1.0, 0.82, vUv.y) * (0.86 + 0.14 * n) * uA;
        gl_FragColor = vec4(c, a);
      }`;
    const mkCol = (scale, core, order) => {
      const m = new THREE.ShaderMaterial({ uniforms: { ...U, uScale: { value: scale }, uCore: { value: core } }, vertexShader: colVS, fragmentShader: colFS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
      m.userData.own = true; this.mats.push(m);
      const mesh = new THREE.Mesh(S.col, m); mesh.renderOrder = order; mesh.frustumCulled = false; group.add(mesh);
      return mesh;
    };
    this.outer = mkCol(1, 0, 4);
    this.core = mkCol(0.45, 1, 5);
    // corona hirviente: magma que rebosa en lo alto y vuelve a caer
    const crownMat = new THREE.ShaderMaterial({
      uniforms: { uT: U.uT, uA: U.uA, uSeed: U.uSeed }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uT; uniform float uSeed; varying vec3 vN; varying float vB;
        void main(){ vec3 n = normalize(position);
          float b = sin(n.x * 5.0 + uT * 7.0 + uSeed) * sin(n.y * 6.0 - uT * 9.0) * sin(n.z * 4.0 + uT * 6.0);
          vB = b; vN = n;
          vec3 p = n * (1.0 + 0.32 * b) * vec3(1.0, 0.7, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: NOISE + MAGMA + `uniform float uT; uniform float uA; varying vec3 vN; varying float vB;
        void main(){ float n = fbm(vN.xz * 3.0 + vec2(uT * 1.5, -uT * 2.0)) * 0.7 + (vB * 0.5 + 0.5) * 0.3;
          vec3 c = magma(n * 1.1, smoothstep(0.5, 0.8, n), 0.2);
          gl_FragColor = vec4(c, (0.92 + 0.08 * n) * uA); }`,
    });
    crownMat.userData.own = true; this.mats.push(crownMat);
    this.crown = new THREE.Mesh(S.crown, crownMat); this.crown.renderOrder = 5; group.add(this.crown);
    // anillo de salpicadura en la base y charco de lava
    const splashMat = new THREE.ShaderMaterial({
      uniforms: { uT: U.uT, uA: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; p.xz *= 1.0 + p.y * 0.9; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: NOISE + MAGMA + `uniform float uT; uniform float uA; varying vec2 vUv;
        void main(){ float n = fbm(vec2(vUv.x * 14.0, vUv.y * 2.0 - uT * 3.0));
          float tear = smoothstep(0.35, 0.7, n + (1.0 - vUv.y) * 0.5);
          gl_FragColor = vec4(magma(n, smoothstep(0.6, 0.85, n), 0.2), tear * (1.0 - vUv.y) * uA); }`,
    });
    splashMat.userData.own = true; this.mats.push(splashMat); this.splashMat = splashMat;
    this.splash = new THREE.Mesh(S.splash, splashMat); this.splash.renderOrder = 4; group.add(this.splash);
    const poolMat = new THREE.ShaderMaterial({
      uniforms: { uT: U.uT, uA: { value: 0 } }, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4,
      vertexShader: `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: NOISE + MAGMA + `uniform float uT; uniform float uA; varying vec2 vP;
        void main(){ float r = length(vP); float n = fbm(vP * 3.0 + vec2(uT * 0.4, -uT * 0.3));
          float rim = smoothstep(1.0, 0.75, r) * (0.6 + 0.4 * smoothstep(0.55, 0.95, r + n * 0.2));
          gl_FragColor = vec4(magma(n, smoothstep(0.6, 0.8, n), 0.0), rim * uA * 0.9); }`,
    });
    poolMat.userData.own = true; this.mats.push(poolMat); this.poolMat = poolMat;
    this.pool = new THREE.Mesh(S.pool, poolMat); this.pool.position.y = 0.05; this.pool.renderOrder = 3; group.add(this.pool);
    // gotas incandescentes (instanciadas): salen de la boca y caen en arco, enfriándose
    const N = this.N = 48;
    const dropMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, fog: false });
    dropMat.userData.own = true; this.mats.push(dropMat);
    this.drops = new THREE.InstancedMesh(S.drop, dropMat, N);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.frustumCulled = false; this.drops.renderOrder = 6;
    this.dp = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, age: 0 }));
    this.dummy = new THREE.Object3D(); this.col = new THREE.Color();
    for (let i = 0; i < N; i++) { this.dummy.scale.setScalar(0); this.dummy.updateMatrix(); this.drops.setMatrixAt(i, this.dummy.matrix); this.drops.setColorAt(i, this.col.set(0xffa040)); }
    group.add(this.drops);
    this.it = g.vfx.add(group, life, (it, dt) => this.tick(it, dt || 1 / 60));
    this.setHeight(0.01);
  }
  setHeight(k) { this.k = k; this.height = this.h * k; }
  kill() { this.g.vfx.kill(this.it); }
  spawnDrop(vScale = 1) {
    const d = this.dp.find((p) => !p.on); if (!d) return;
    const top = Math.max(0.3, this.height), a = rnd(0, TAU), sp = rnd(1.5, 4.5) * vScale;
    d.on = true; d.age = 0; d.s = rnd(0.06, 0.14) * (0.7 + this.r * 0.4);
    d.x = Math.cos(a) * this.r * 0.4; d.z = Math.sin(a) * this.r * 0.4; d.y = top * rnd(0.85, 1.02);
    d.vx = Math.cos(a) * sp; d.vz = Math.sin(a) * sp; d.vy = rnd(2, 6) * vScale;
  }
  tick(it, dt) {
    const t = this.t = it.t, U = this.U, lk = it.t / this.life;
    const fade = lk > 0.7 ? (1 - lk) / 0.3 : 1;
    const rising = this.k > this.prevK + 1e-4, falling = this.k < this.prevK - 1e-4;
    this.prevK = this.k;
    // estallido inicial: al brotar, salpicadura y lluvia de gotas
    if (!this.burst && this.k > 0.05) {
      this.burst = true; this.burstT = t;
      for (let i = 0; i < 22; i++) this.spawnDrop(1.5);
    }
    const bt = this.burst ? t - this.burstT : 0;
    const throb = 1 + 0.06 * Math.sin(t * 9 + U.uSeed.value) + 0.04 * Math.sin(t * 23);
    const H = Math.max(0.01, this.height * throb);
    U.uT.value = t; U.uA.value = fade; U.uH.value = H;
    // corona: bulle en la boca; al caer el géiser se desploma con él
    const cs = this.r * (0.85 + 0.25 * Math.sin(t * 11)) * Math.min(1, this.k * 3) * (falling ? 0.8 : 1);
    this.crown.position.set(Math.sin(3.1 + t * 2.3 + U.uSeed.value) * 0.22 * this.r, H + cs * 0.15, Math.cos(2.7 + t * 1.9 + U.uSeed.value) * 0.22 * this.r);
    this.crown.scale.setScalar(Math.max(0.001, cs));
    this.crown.rotation.y += dt * 1.5;
    // anillo de salpicadura: se abre de golpe y se deshace
    const sk = clamp01(bt / 0.45);
    this.splash.scale.set(this.r * (0.8 + 2.2 * easeOut(sk)), this.r * (1.4 * Math.sin(Math.PI * sk) + 0.05), this.r * (0.8 + 2.2 * easeOut(sk)));
    this.splashMat.uniforms.uA.value = this.burst ? (1 - sk) * fade : 0;
    // charco de lava que se extiende en la base
    this.pool.scale.setScalar(this.r * (0.6 + 1.6 * easeOut(clamp01(bt / 0.6))));
    this.poolMat.uniforms.uA.value = (this.burst ? 1 : 0) * fade;
    // gotas: brotan mientras sube, llueven cuando cae
    if (this.burst && fade > 0.2) {
      const rate = falling ? 26 : rising ? 34 : 18;
      this.acc = (this.acc || 0) + dt * rate;
      while (this.acc >= 1) { this.acc--; this.spawnDrop(falling ? 0.6 : 1); }
    }
    const dm = this.dummy, col = this.col;
    for (let i = 0; i < this.N; i++) {
      const d = this.dp[i];
      if (d.on) {
        d.age += dt; d.vy -= 16 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        if (d.y <= 0.05) { // salpica en el suelo
          d.on = false;
          if (Math.random() < 0.35) this.g.fx.ember(this.x + d.x, this.y + 0.1, this.z + d.z, 0.8);
        }
      }
      const s = d.on ? d.s * (1 - clamp01(d.age / 2.2)) : 0;
      const sp = Math.hypot(d.vx, d.vy, d.vz);
      dm.position.set(d.x, d.y, d.z);
      dm.scale.set(s, s * (1 + Math.min(1.5, sp * 0.12)), s); // se estira con la velocidad
      dm.lookAt(d.x + d.vx, d.y + d.vy, d.z + d.vz); dm.rotateX(Math.PI / 2);
      dm.updateMatrix(); this.drops.setMatrixAt(i, dm.matrix);
      if (d.on) this.drops.setColorAt(i, col.setRGB(lerp(1, 0.5, clamp01(d.age / 1.4)), lerp(0.6, 0.08, clamp01(d.age / 0.9)), lerp(0.16, 0.02, clamp01(d.age / 0.6))));
    }
    this.drops.instanceMatrix.needsUpdate = true;
    if (this.drops.instanceColor) this.drops.instanceColor.needsUpdate = true;
  }
}

/* ================================================================== */
/*  JAGLION — ESTALACTITAS DE ROCA Y OBSIDIANA                         */
/* ================================================================== */
// Estalactita maciza: pirámide de 7 caras con aristas irregulares (roca tallada), base de piedra parda que
// se oscurece hasta una punta de obsidiana (colores por vértice).
let ROCK_SPIKE = null, RUBBLE = null;
function rockSpikeGeo() {
  if (ROCK_SPIKE) return ROCK_SPIKE;
  const g = new THREE.ConeGeometry(1, 1, 7, 5); g.translate(0, 0.5, 0);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), v = new THREE.Vector3();
  const base = new THREE.Color(0x6a5a4a), mid = new THREE.Color(0x3a3036), tip = new THREE.Color(0x0c0a12), c = new THREE.Color();
  const key = (x, y, z) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`, off = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = key(v.x, v.y, v.z);
    if (!off.has(k)) { const h = Math.sin(v.x * 91.7 + v.y * 37.3 + v.z * 53.1) * 43758.5; off.set(k, (h - Math.floor(h)) - 0.5); }
    const j = off.get(k), r = Math.hypot(v.x, v.z);
    if (r > 1e-4) { const f = 1 + j * 0.35 * (1 - v.y * 0.6); v.x *= f; v.z *= f; }
    v.y += j * 0.04 * (1 - v.y);
    p.setXYZ(i, v.x, v.y, v.z);
    const t = v.y;
    if (t < 0.45) c.copy(base).lerp(mid, t / 0.45); else c.copy(mid).lerp(tip, (t - 0.45) / 0.55);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  ROCK_SPIKE = g;
  return g;
}
const rockSpikeMat = () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, emissive: 0x140a20, emissiveIntensity: 0.25, envMapIntensity: 1.6, flatShading: true });
  m.userData.own = true;
  return m;
};
const rubbleMat = () => {
  const m = new THREE.MeshStandardMaterial({ color: 0x5e5044, roughness: 1, flatShading: true });
  m.userData.own = true;
  return m;
};
const obsidianMat = () => {
  const m = new THREE.MeshStandardMaterial({ color: 0x07060c, roughness: 0.06, metalness: 0.55, emissive: 0x1a0a2e, emissiveIntensity: 0.35, envMapIntensity: 2.4, flatShading: true });
  m.userData.own = true;
  return m;
};

// Púas de obsidiana que brotan del suelo con fuerza al paso del frente (con rebote),
// tiemblan al asentarse y, al final, estallan en fragmentos.
export class ObsidianSpikes {
  constructor(g, n = 72, life = 5) {
    this.g = g; this.n = n; this.count = 0;
    this.mesh = new THREE.InstancedMesh(rockSpikeGeo(), rockSpikeMat(), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    // collar de roca partida al pie de cada estalactita (el suelo se rompe al brotar)
    if (!RUBBLE) RUBBLE = new THREE.DodecahedronGeometry(1, 0);
    this.rub = new THREE.InstancedMesh(RUBBLE, rubbleMat(), n * 3);
    this.rub.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rub.castShadow = true; this.rub.frustumCulled = false;
    this.mesh.add(this.rub);
    this.list = [];
    this.dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) { this.dummy.scale.setScalar(0); this.dummy.updateMatrix(); this.mesh.setMatrixAt(i, this.dummy.matrix); for (let j = 0; j < 3; j++) this.rub.setMatrixAt(i * 3 + j, this.dummy.matrix); }
    this.it = g.vfx.add(this.mesh, life, (it, dt) => this.tick(dt || 1 / 60));
  }
  add(x, z, { h = 1.5, w = 0.35, tiltX = 0, tiltZ = 0 } = {}) {
    if (this.count >= this.n) return null;
    const s = { i: this.count++, x, z, y: terrainH(x, z) - 0.15, h, w, tiltX, tiltZ, yaw: rnd(0, TAU), age: 0, dying: false, wait: 0, dk: 0 };
    this.list.push(s);
    return s;
  }
  // estallan todas, de la primera a la última
  shatterAll(debris) {
    this.list.forEach((s, k) => { s.dying = true; s.wait = k * 0.012; s.debris = debris; });
  }
  tick(dt) {
    const dm = this.dummy;
    for (const s of this.list) {
      s.age += dt;
      let hk;
      if (s.dying) {
        s.wait -= dt;
        if (s.wait > 0) hk = 1;
        else {
          s.dk += dt;
          if (!s.burst) { s.burst = true; if (s.debris) for (let j = 0; j < 3; j++) s.debris.spawn(s.x, s.y + s.h * rnd(0.3, 0.9), s.z, rnd(-3, 3), rnd(3, 7), rnd(-3, 3), s.w * rnd(0.5, 0.9)); }
          hk = Math.max(0, 1 - s.dk / 0.14);
        }
      } else {
        // brote: sale disparada, se pasa un poco y rebota hasta asentarse
        const a = s.age / 0.22;
        hk = a < 1 ? easeOut(a) * 1.18 : 1 + 0.18 * Math.exp(-(s.age - 0.22) * 9) * Math.cos((s.age - 0.22) * 28);
      }
      const jit = s.age < 0.5 ? 0.04 * (1 - s.age / 0.5) * Math.sin(s.age * 90) : 0;
      dm.position.set(s.x, s.y, s.z);
      dm.rotation.set(s.tiltX + jit, s.yaw, s.tiltZ - jit, 'ZXY'); // primero gira sobre su eje, luego se inclina
      dm.scale.set(s.w * (0.8 + 0.2 * hk), Math.max(0.0001, s.h * hk), s.w * (0.8 + 0.2 * hk));
      dm.updateMatrix(); this.mesh.setMatrixAt(s.i, dm.matrix);
      // tres bloques de roca alrededor de la base
      const rk = Math.min(1, s.age / 0.12) * (s.dying ? hk : 1);
      for (let j = 0; j < 3; j++) {
        const a = s.yaw + j * 2.094, r = s.w * 0.95;
        dm.position.set(s.x + Math.cos(a) * r, s.y + 0.12, s.z + Math.sin(a) * r);
        dm.rotation.set(s.yaw + j, j * 1.3, s.yaw * 0.5);
        dm.scale.set(s.w * 0.55, s.w * 0.35, s.w * 0.5).multiplyScalar(Math.max(0.0001, rk) * (0.8 + 0.25 * j));
        dm.updateMatrix(); this.rub.setMatrixAt(s.i * 3 + j, dm.matrix);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.rub.instanceMatrix.needsUpdate = true;
  }
  kill() { this.g.vfx.kill(this.it); }
}

// Fragmentos de obsidiana que salen despedidos, giran, rebotan en el suelo y se desvanecen
export class CrystalDebris {
  constructor(g, n = 180, life = 6) {
    this.g = g; this.n = n;
    this.mesh = new THREE.InstancedMesh(shared().frag, obsidianMat(), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.p = Array.from({ length: n }, () => ({ on: false }));
    this.next = 0;
    this.dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) { this.dummy.scale.setScalar(0); this.dummy.updateMatrix(); this.mesh.setMatrixAt(i, this.dummy.matrix); }
    this.it = g.vfx.add(this.mesh, life, (it, dt) => this.tick(dt || 1 / 60));
  }
  spawn(x, y, z, vx, vy, vz, s = 0.2) {
    const q = this.p[this.next]; this.next = (this.next + 1) % this.n;
    Object.assign(q, { on: true, x, y, z, vx, vy, vz, s, age: 0, life: rnd(0.9, 1.5), rx: rnd(0, TAU), ry: rnd(0, TAU), wx: rnd(-12, 12), wy: rnd(-12, 12), bounced: false });
  }
  burst(x, y, z, n, power = 1, size = 0.18) {
    for (let i = 0; i < n; i++) { const a = rnd(0, TAU), s = rnd(2, 6) * power; this.spawn(x, y, z, Math.cos(a) * s, rnd(3, 8) * power, Math.sin(a) * s, size * rnd(0.5, 1.3)); }
  }
  tick(dt) {
    const dm = this.dummy;
    for (let i = 0; i < this.n; i++) {
      const q = this.p[i];
      if (!q.on) continue;
      q.age += dt; q.vy -= 20 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      q.rx += q.wx * dt; q.ry += q.wy * dt;
      const gy = terrainH(q.x, q.z) + q.s * 0.5;
      if (q.y < gy) { q.y = gy; if (!q.bounced && q.vy < -2) { q.vy *= -0.35; q.vx *= 0.5; q.vz *= 0.5; q.wx *= 0.4; q.wy *= 0.4; q.bounced = true; } else { q.vy = 0; q.vx *= 0.8; q.vz *= 0.8; q.wx *= 0.8; q.wy *= 0.8; } }
      const k = q.age / q.life;
      if (k >= 1) { q.on = false; dm.scale.setScalar(0); }
      else { dm.position.set(q.x, q.y, q.z); dm.rotation.set(q.rx, q.ry, 0); dm.scale.set(q.s, q.s * 1.6, q.s * 0.8).multiplyScalar(k > 0.75 ? (1 - k) / 0.25 : 1); }
      dm.updateMatrix(); this.mesh.setMatrixAt(i, dm.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  kill() { this.g.vfx.kill(this.it); }
}
