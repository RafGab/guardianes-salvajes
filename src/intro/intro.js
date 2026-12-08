import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Score } from './score.js';
import { RELIEF_VS_HEAD, RELIEF_VS_BODY, RELIEF_FS_HEAD, reliefUniforms } from '../relief.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { holdHeroTextures, heroTexturesOk } from '../glb.js';

/* ======================================================================
   CATAC 7 · INTRO CINEMATOGRÁFICA
   Narrativa: «Algo despierta en la oscuridad». Unos ojos se encienden (Lira) y, uno a uno, los siete
   guardianes despiertan rodeados de su elemento: agua (Nilo), arena (Halley), aire (Ámbar), hielo y
   estaciones (Kyra). La música crece; el líder (Jago) cae con un impacto y el fuego (Kairo) estalla.
   Un montaje rítmico los une, se reúnen en formación… silencio… y se revela el logotipo CATAC 7.
   Las imágenes originales no se alteran: solo se recortan de su fondo negro (máscara), se colocan en un
   espacio 3D (parallax real con la cámara) y se iluminan con luz, niebla, partículas y destellos.
   ====================================================================== */
const DUR = 52;
const H = 10; // altura de cada personaje en el espacio 3D
const IMG = '/img/intro/';
// cara de cada guardián en su imagen (u, v desde arriba-izquierda) y escala relativa en la formación
// ILUSTRACIONES HD ANIMADAS: en sus planos en solitario, Dona (fondo azul), Nilo (rojo), Ámbar (amarillo) y Jaglion
// (naranja) aparecen con su ilustración original (carpeta «imagenes para crear 3D», recortada del fondo negro) y
// cobran vida con una deformación suave por zonas: la cabeza mira y se ladea, las orejas se sacuden, la cola se mece
// con su peso, las alas se abren y cierran un poco y el pecho respira. (Bada, Kyra y Kairo siguen como estaban.)
const PNG_SHOT = { lira: 'dona_hd', nilo: 'nilo_hd', ambar: 'ambar_hd', jago: 'jago_hd' };
// zonas en coordenadas de la imagen (u: izquierda→derecha, y: arriba→abajo). c: centro, r: radios (elipse de la zona),
// p: punto de giro, bend: longitud de doblado (0 = giro rígido), kind: cómo se anima
const PNG_ANIM = {
  dona_hd: { breath: { c: [0.38, 0.36], r: 0.18, a: 0.012 }, zones: [
    { kind: 'head', c: [0.36, 0.13], r: [0.32, 0.15], p: [0.36, 0.27], bend: 0, amp: 0.05 },
    { kind: 'earL', c: [0.15, 0.05], r: [0.11, 0.07], p: [0.2, 0.1], bend: 0.08, amp: 0.16 },
    { kind: 'earR', c: [0.55, 0.05], r: [0.11, 0.07], p: [0.5, 0.1], bend: 0.08, amp: 0.16 },
    { kind: 'tail', c: [0.8, 0.7], r: [0.24, 0.18], p: [0.62, 0.66], bend: 0.28, amp: 0.12 } ] },
  nilo_hd: { breath: { c: [0.5, 0.38], r: 0.2, a: 0.014 }, zones: [
    { kind: 'head', c: [0.5, 0.13], r: [0.34, 0.16], p: [0.5, 0.29], bend: 0, amp: 0.06 },
    { kind: 'earL', c: [0.2, 0.12], r: [0.08, 0.08], p: [0.27, 0.14], bend: 0.06, amp: 0.2 },
    { kind: 'earR', c: [0.8, 0.12], r: [0.08, 0.08], p: [0.73, 0.14], bend: 0.06, amp: 0.2 },
    { kind: 'tail', c: [0.15, 0.82], r: [0.22, 0.11], p: [0.37, 0.73], bend: 0.3, amp: 0.16 } ] },
  ambar_hd: { breath: { c: [0.5, 0.27], r: 0.14, a: 0.012 }, zones: [
    { kind: 'head', c: [0.5, 0.1], r: [0.18, 0.11], p: [0.5, 0.2], bend: 0, amp: 0.07 },
    { kind: 'wingL', c: [0.16, 0.42], r: [0.22, 0.32], p: [0.36, 0.2], bend: 0.35, amp: 0.05 },
    { kind: 'wingR', c: [0.84, 0.42], r: [0.22, 0.32], p: [0.64, 0.2], bend: 0.35, amp: 0.05 } ] },
  jago_hd: { breath: { c: [0.45, 0.33], r: 0.18, a: 0.012 }, zones: [
    { kind: 'head', c: [0.45, 0.12], r: [0.26, 0.14], p: [0.45, 0.25], bend: 0, amp: 0.05 },
    { kind: 'tail', c: [0.85, 0.72], r: [0.2, 0.16], p: [0.7, 0.6], bend: 0.25, amp: 0.13 } ] },
};
const HERO = {
  lira: { face: [0.5, 0.235], s: 0.95 },
  nilo: { face: [0.5, 0.21], s: 0.9 },
  halley: { face: [0.5, 0.25], s: 0.84 },
  ambar: { face: [0.475, 0.19], s: 1.02 },
  ambar_grupo: { face: [0.44, 0.15], s: 1.02 }, // Ámbar de frente: solo en el plano final con todo el grupo
  kyra: { face: [0.5, 0.2], s: 0.97 },
  jago: { face: [0.49, 0.155], s: 1.0 },
  kairo: { face: [0.42, 0.14], s: 1.05 },
  voya: { face: [0.5, 0.2], s: 1.0 }, // solo modelo 3D (no tiene ilustración en la intro)
  dona_hd: { face: [0.36, 0.175], s: 0.95 }, nilo_hd: { face: [0.5, 0.15], s: 0.9 }, ambar_hd: { face: [0.5, 0.1], s: 1.06 }, jago_hd: { face: [0.45, 0.13], s: 1.0 },
};
const ORDER = ['nilo', 'halley', 'ambar', 'kyra', 'jago', 'kairo', 'lira'];
const LINE = ['halley', 'kairo', 'kyra', 'jago', 'lira', 'ambar_grupo', 'nilo']; // plano final del grupo
const ease = (k) => k * k * (3 - 2 * k);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;
// guardianes que aparecen con SU MODELO 3D DEL JUEGO (el resto conserva su ilustración con relieve)
const LIGHT3 = { voya: 0.5, kyra: 0.8, ambar: 0.85 }; // luz de cine relativa (los de pelaje blanco o armadura muy brillante, menos)
const REAL3D = ['lira', 'nilo', 'halley', 'ambar', 'kyra', 'jago', 'kairo']; // (Voya no aparece en la intro)
// SEPARACIÓN DE LOS BRAZOS: los brazos se abren un poco desde el hombro y el codo se dobla levemente, para que se lean
// separados del torso (sin la sensación de extremidades pegadas). Bada y Kairo se quedan como estaban.
const ARMS = { jago: 0.2, nilo: 0.3, ambar: 0.16, lira: 0.12, kyra: 0.1 };
function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const C = (h) => new THREE.Color(h);

/* ---------------- shaders ---------------- */
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SNOISE = `
vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x){ return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0); const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy)); vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz); vec3 l = 1.0 - g; vec3 i1 = min(g.xyz, l.zxy); vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx; vec3 x2 = x0 - i2 + C.yyy; vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857; vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z); vec4 x_ = floor(j * ns.z); vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy; vec4 y = y_ * ns.x + ns.yyyy; vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy); vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0; vec4 s1 = floor(b1) * 2.0 + 1.0; vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy; vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x); vec3 p1 = vec3(a0.zw, h.y); vec3 p2 = vec3(a1.xy, h.z); vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0); m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * (0.5 + 0.5 * snoise(p)); p *= 2.02; a *= 0.5; } return s; }`;

// personaje: la imagen original sobre una malla con RELIEVE 3D (volumen según su silueta, luz y sombra propias:
// relief.js) + luz de contorno, barrido de luz y aparición (sin cambiar el diseño ni recolorear)
const HERO_VS = `${RELIEF_VS_HEAD}
varying vec2 vUv;
uniform float uAnim; uniform vec4 uRg[4]; uniform vec4 uRp[4]; uniform vec4 uBr; uniform float uAspU;
// desplazamiento (en unidades de la imagen) de cada zona animada: giro alrededor de su punto, con caída suave en el
// borde de la zona (nada se rompe ni se despega) y doblado progresivo para colas, orejas y alas
vec2 animOff(vec2 q){
  vec2 off = vec2(0.0); vec2 A = vec2(uAspU, 1.0);
  for (int i = 0; i < 4; i++) {
    vec4 g = uRg[i]; vec4 pv = uRp[i];
    if (g.z > 0.0) {
      float w = 1.0 - smoothstep(0.55, 1.0, length((q - g.xy) / g.zw));
      vec2 r = (q - pv.xy) * A; float dist = length(r);
      float ang = pv.z * w * (pv.w > 0.0 ? clamp(dist / pv.w, 0.0, 1.0) : 1.0);
      float c = cos(ang), s = sin(ang);
      off += (vec2(c * r.x - s * r.y, s * r.x + c * r.y) - r) / A;
    }
  }
  vec2 bd = (q - uBr.xy) / vec2(uBr.z / uAspU, uBr.z); float bw = 1.0 - smoothstep(0.3, 1.0, length(bd));
  off += (q - uBr.xy) * uBr.w * bw;
  return off;
}
void main(){ vUv = uv; ${RELIEF_VS_BODY} if (uAnim > 0.5) rp.xy += animOff(uv) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(rp, 1.0); }`;
const HERO_FS = `${RELIEF_FS_HEAD}
uniform sampler2D map; uniform vec2 uTexel; uniform float uExp; uniform float uAlpha; uniform float uRim; uniform vec3 uRimCol;
uniform float uSweep; uniform vec3 uSweepCol; uniform float uFlash; uniform float uRefl; uniform float uReveal; uniform float uRevealOn; uniform float uGlint; varying vec2 vUv;
void main(){
  vec4 tx = texture2D(map, vUv);
  float a = tx.a;
  vec2 o = uTexel * 7.0; float s = 0.0;
  s += texture2D(map, vUv + vec2(o.x, 0.0)).a; s += texture2D(map, vUv - vec2(o.x, 0.0)).a;
  s += texture2D(map, vUv + vec2(0.0, o.y)).a; s += texture2D(map, vUv - vec2(0.0, o.y)).a;
  s += texture2D(map, vUv + o).a; s += texture2D(map, vUv - o).a;
  s += texture2D(map, vUv + vec2(o.x, -o.y)).a; s += texture2D(map, vUv + vec2(-o.x, o.y)).a;
  float edge = clamp(a * (1.0 - s / 8.0) * 3.0, 0.0, 1.0);
  vec3 col = tx.rgb * reliefLight();
  col += uRimCol * reliefRim() * 0.25 * a;
  col += uRimCol * edge * uRim;
  float d = vUv.x * 0.62 + (1.0 - vUv.y) * 0.38 - uSweep;
  col += uSweepCol * exp(-d * d * 500.0) * 0.32 * a;
  // destello en el metal (logo): solo en zonas claras y poco saturadas
  float l = dot(tx.rgb, vec3(0.299, 0.587, 0.114)); float sat = max(tx.r, max(tx.g, tx.b)) - min(tx.r, min(tx.g, tx.b));
  float dg = vUv.x * 0.8 + vUv.y * 0.35 - uGlint;
  col += vec3(1.0) * exp(-dg * dg * 400.0) * smoothstep(0.35, 0.8, l) * (1.0 - sat) * 1.4 * a;
  col = col * uExp + uFlash * a;
  float vis = a;
  if (uRevealOn > 0.5) {
    float front = uReveal - vUv.x;
    vis = a * smoothstep(-0.005, 0.03, front);
    float fr = exp(-front * front * 1400.0);
    col += vec3(0.75, 0.9, 1.0) * fr * 2.5 * a;
    vis = max(vis, a * fr);
  }
  if (uRefl > 0.0) vis *= uRefl * (1.0 - smoothstep(0.0, 0.32, vUv.y));
  gl_FragColor = vec4(col, vis * uAlpha * smoothstep(0.0, 0.2, uExp));
}`;

// fondo: niebla de color animada con una luz principal detrás del personaje y, encima, la COMPOSICIÓN DE SU
// ELEMENTO (uMode): 1 tormenta de arena en remolino · 2 fuego y brasas · 3 roca: grietas de magma y polvo ·
// 4 tormenta eléctrica · 5 hielo: cristales, escarcha y aurora · 6 agua: cáusticas, rayos de luz y ondas ·
// 7 eclipse con corona y relámpagos · 8 gravedad del Éter: lente que curva el espacio y anillos
const BG_FS = `uniform float uT; uniform vec3 uA; uniform vec3 uB; uniform vec3 uKey; uniform vec2 uKeyPos; uniform float uKeyI; uniform vec2 uOff; uniform float uLevel; uniform float uMode; uniform float uModeK; uniform vec2 uAsp; varying vec2 vUv;
${SNOISE}
float h1(float x){ return fract(sin(x * 91.7) * 43758.5453); }
float vor(vec2 p, out vec2 cid){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = vec2(h1(dot(i + g, vec2(7.1, 157.3))), h1(dot(i + g, vec2(113.2, 31.7))));
    float d = length(g + o - f); if (d < d1) { d2 = d1; d1 = d; cid = i + g; } else if (d < d2) d2 = d; }
  return d2 - d1; }
void main(){
  vec2 p = vUv * vec2(2.2, 1.2) + uOff;
  float n = fbm(vec3(p * 1.6, uT * 0.05));
  float n2 = fbm(vec3(p * 3.4 + 7.0, uT * 0.08));
  vec3 col = mix(uA, uB, smoothstep(0.35, 0.9, n) * (0.5 + 0.5 * n2)) * 0.55;
  vec2 dk = (vUv - uKeyPos) * vec2(1.8, 1.0);
  float k = exp(-dot(dk, dk) * 7.0);
  col += uKey * (k * 0.32 + pow(k, 6.0) * 0.35) * uKeyI * (0.7 + 0.6 * n2);
  // composición del elemento (centrada detrás del personaje, con la proporción real de la pantalla)
  vec2 q = (vUv - vec2(0.5, 0.5)) * uAsp + uOff * 2.0; float r = length(q), a = atan(q.y, q.x);
  vec3 e = vec3(0.0); float M = uMode;
  if (abs(M - 1.0) < 0.5) { // ARENA: remolino de arena en capas
    float sw = fbm(vec3(a * 1.6 + r * 5.0 - uT * 0.9, r * 3.0, uT * 0.1));
    float band = smoothstep(0.45, 0.9, sw) * smoothstep(1.6, 0.25, r);
    float streak = smoothstep(0.6, 1.0, fbm(vec3(q.x * 1.2 - uT * 0.7, q.y * 9.0, 2.0)));
    e = uKey * band * 0.55 + vec3(1.0, 0.75, 0.45) * (streak * 0.22 + pow(band, 3.0) * 0.3);
  } else if (abs(M - 2.0) < 0.5) { // FUEGO: llamas que suben y brasas
    float f = fbm(vec3(q.x * 2.4, q.y * 1.6 - uT * 0.9, uT * 0.15));
    float fl = clamp(f * 1.6 - (q.y + 0.25) * 1.15, 0.0, 1.0);
    float emb = smoothstep(0.82, 1.0, snoise(vec3(q * 22.0 + vec2(0.0, -uT * 2.5), uT)));
    e = mix(vec3(0.8, 0.1, 0.0), vec3(1.0, 0.62, 0.15), fl) * fl * fl * 1.2 + vec3(1.0, 0.6, 0.2) * emb * 0.5;
  } else if (abs(M - 3.0) < 0.5) { // ROCA: suelo agrietado con magma y polvo suspendido
    vec2 cid; float cr = vor(q * vec2(9.0, 16.0) + vec2(0.0, 3.0), cid);
    float crack = smoothstep(0.045, 0.0, cr) * smoothstep(-0.12, -0.5, q.y) * (0.5 + 0.5 * fbm(vec3(q * 4.0, 2.0))) * (0.6 + 0.4 * sin(uT * 2.0 + h1(dot(cid, vec2(3.1, 7.7))) * 6.0));
    float dust = fbm(vec3(q * 2.5 + vec2(uT * 0.05, uT * 0.03), uT * 0.05));
    e = vec3(1.0, 0.45, 0.1) * crack * 0.9 + uKey * pow(dust, 2.0) * 0.35;
  } else if (abs(M - 4.0) < 0.5) { // ELECTRICIDAD: rayos que caen entre nubes de tormenta
    float cloud = fbm(vec3(q * 2.0 + vec2(uT * 0.04, 0.0), uT * 0.06)) * smoothstep(-0.1, 0.5, q.y);
    float bolt = 0.0;
    for (int i = 0; i < 3; i++) { float fi = float(i); float slot = floor(uT * 1.3 + fi * 0.37);
      float on = step(0.55, h1(slot * 3.1 + fi * 17.0)) * exp(-fract(uT * 1.3 + fi * 0.37) * 6.0);
      float bx = (h1(slot + fi * 5.0) - 0.5) * 1.8 + (snoise(vec3(q.y * 6.0, slot, fi)) * 0.08 + snoise(vec3(q.y * 22.0, slot, fi + 3.0)) * 0.025);
      bolt += on * (smoothstep(0.012, 0.0, abs(q.x - bx)) + smoothstep(0.08, 0.0, abs(q.x - bx)) * 0.25) * smoothstep(-0.6, 0.5, q.y); }
    e = uKey * cloud * 0.35 + vec3(0.85, 0.92, 1.0) * bolt * 1.4 + uKey * bolt * 0.6;
  } else if (abs(M - 5.0) < 0.5) { // HIELO: pared de cristales, escarcha y aurora
    vec2 cid; float ed = vor(q * vec2(9.0, 12.0), cid);
    float fac = smoothstep(0.05, 0.0, ed) * smoothstep(0.7, -0.4, q.y) * (0.4 + 0.6 * fbm(vec3(q * 3.0, 4.0)));
    float glint = pow(max(0.0, sin(uT * 1.5 + h1(dot(cid, vec2(1.7, 9.2))) * 30.0)), 20.0) * step(0.6, h1(dot(cid, vec2(4.1, 2.3))));
    float au = smoothstep(0.1, 0.9, sin(q.x * 3.0 + fbm(vec3(q.x, 0.0, uT * 0.1)) * 6.0 + uT * 0.3) * 0.5 + 0.5) * exp(-pow((q.y - 0.42) * 4.0, 2.0));
    float frost = smoothstep(0.55, 1.0, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0) * fbm(vec3(q * 9.0, 1.0));
    e = vec3(0.7, 0.9, 1.0) * (fac * 0.16 * smoothstep(0.3, -0.3, q.y) + glint * fac * 1.6) + mix(vec3(0.3, 0.9, 1.0), vec3(1.0, 0.45, 0.85), sin(q.x * 2.0 + uT * 0.2) * 0.5 + 0.5) * au * 0.4 + vec3(0.85, 0.95, 1.0) * frost * 0.4;
  } else if (abs(M - 6.0) < 0.5) { // AGUA: cáusticas, rayos de luz desde la superficie y ondas
    float c1 = fbm(vec3(q * 4.0, uT * 0.25)), c2 = fbm(vec3(q * 4.0 + 3.0, uT * 0.2 + 5.0));
    float caus = smoothstep(0.55, 0.9, c1) * smoothstep(0.3, 0.7, c2) * 0.8; // manchas de luz que ondulan (luz filtrada por el agua)
    float shaft = pow(max(0.0, sin(q.x * 6.0 + q.y * 1.5 + sin(uT * 0.3))), 10.0) * smoothstep(-0.4, 0.6, q.y);
    float wave = smoothstep(0.9, 1.0, sin(q.y * 30.0 - uT * 1.5 + sin(q.x * 5.0 + uT) * 1.4)) * smoothstep(0.2, -0.5, q.y);
    col = mix(col, col * vec3(0.55, 0.75, 1.0), 0.45 * uModeK);
    e = vec3(0.3, 0.75, 1.0) * (caus * 0.35 + shaft * 0.4 + wave * 0.3);
  } else if (abs(M - 7.0) < 0.5) { // ECLIPSE: disco oscuro con corona, filamentos y destellos eléctricos
    vec2 c = q - vec2(0.0, 0.12); float rr = length(c), aa = atan(c.y, c.x);
    float corona = exp(-max(0.0, rr - 0.34) * 9.0) * step(0.34, rr) * (0.6 + 0.4 * fbm(vec3(aa * 3.0, rr * 4.0, uT * 0.3)));
    float fil = pow(fbm(vec3(aa * 6.0, rr * 2.0 - uT * 0.4, 1.0)), 3.0) * exp(-max(0.0, rr - 0.34) * 4.0) * step(0.34, rr);
    float disc = smoothstep(0.345, 0.33, rr);
    col *= 1.0 - disc * 0.85 * uModeK;
    e = mix(uKey, vec3(1.0), 0.35) * (corona * 0.9 + fil * 1.2) + vec3(1.0, 0.95, 0.7) * smoothstep(0.012, 0.0, abs(rr - 0.345)) * 0.8;
  } else if (abs(M - 8.0) < 0.5) { // GRAVEDAD: el espacio se curva hacia el centro (lente), anillos y estrellas
    float lens = 0.18 / (r + 0.18);
    vec2 w = q * (1.0 - lens * 0.6) + vec2(cos(a + uT * 0.2), sin(a + uT * 0.2)) * lens * 0.08;
    float stars = smoothstep(0.985, 1.0, snoise(vec3(w * 40.0, 1.0))) * 1.2;
    float rings = 0.0;
    for (int i = 0; i < 4; i++) { float fi = float(i); float rr = fract(uT * 0.18 + fi * 0.25); rings += smoothstep(0.012, 0.0, abs(r - (1.0 - rr) * 1.2)) * rr; }
    float arc = smoothstep(0.01, 0.0, abs(length(q * vec2(1.0, 3.2)) - 0.62)) * (0.5 + 0.5 * sin(a * 3.0 - uT * 1.4));
    float swirl = pow(fbm(vec3(a * 2.0 - uT * 0.3 + lens * 4.0, r * 3.0, 2.0)), 2.0) * smoothstep(1.4, 0.2, r);
    e = vec3(0.85, 0.92, 1.0) * stars + uKey * (rings * 0.8 + arc * 0.9 + swirl * 0.8) + vec3(1.0, 0.88, 0.62) * arc * 0.25;
  }
  col += e * uModeK;
  col *= 0.35 + 0.65 * smoothstep(1.1, 0.2, vUv.y) ;
  gl_FragColor = vec4(col * uLevel, 1.0);
}`;

// haz de luz volumétrico
const BEAM_FS = `uniform float uT; uniform vec3 uCol; uniform float uI; uniform float uSeed; varying vec2 vUv;
${SNOISE}
void main(){
  float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float along = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
  float st = 0.5 + 0.5 * snoise(vec3(vUv.x * 7.0 + uSeed, vUv.y * 1.5 - uT * 0.25, uT * 0.1));
  float v = pow(max(across, 0.0), 2.2) * along * (0.45 + 0.55 * st);
  gl_FragColor = vec4(uCol * v * uI, 1.0);
}`;

// capa de niebla baja (deriva lateral: parallax)
const FOG_FS = `uniform float uT; uniform vec3 uCol; uniform float uI; uniform float uSeed; varying vec2 vUv;
${SNOISE}
void main(){
  float n = fbm(vec3(vUv.x * 3.0 + uT * 0.04 + uSeed, vUv.y * 1.6, uT * 0.06));
  float m = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y) * smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
  gl_FragColor = vec4(uCol, smoothstep(0.35, 0.9, n) * m * uI);
}`;

// suelo oscuro con brillo de color bajo el personaje
const GROUND_FS = `uniform vec3 uCol; uniform float uI; uniform vec2 uC; varying vec2 vUv;
void main(){ vec2 d = (vUv - 0.5) * 140.0 - uC; float r = length(d * vec2(1.0, 1.6));
  float g = exp(-r * r * 0.012) * uI; float fade = smoothstep(70.0, 10.0, length((vUv - 0.5) * 140.0));
  gl_FragColor = vec4(uCol * g * 0.5 + vec3(0.004, 0.005, 0.01) * fade, (0.85 * fade + g * 0.3)); }`;

// rayos de luz radiales (detrás del logo)
const RAYS_FS = `uniform float uT; uniform vec3 uCol; uniform float uI; varying vec2 vUv;
${SNOISE}
void main(){ vec2 p = vUv - 0.5; float r = length(p); float a = atan(p.y, p.x);
  float ray = pow(0.5 + 0.5 * snoise(vec3(a * 3.0, uT * 0.15, 0.0)), 3.0) + 0.5 * pow(0.5 + 0.5 * snoise(vec3(a * 9.0, uT * 0.3, 4.0)), 4.0);
  float v = ray * smoothstep(0.5, 0.05, r) * smoothstep(0.0, 0.08, r) + exp(-r * r * 60.0) * 0.6;
  gl_FragColor = vec4(uCol * v * uI, 1.0); }`;

// partículas con desenfoque de profundidad (bokeh fuera del plano de foco)
const PART_VS = `attribute float aSize; attribute vec4 aCol; uniform float uPR; uniform float uFocus; varying vec4 vCol; varying float vBlur;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); float dist = -mv.z;
  float blur = clamp(abs(dist - uFocus) / max(uFocus, 1.0) * 1.6, 0.0, 1.6);
  vBlur = blur; vCol = aCol; vCol.a /= (1.0 + blur * 2.5);
  gl_PointSize = aSize * uPR * (300.0 / max(dist, 0.5)) * (1.0 + blur * 2.2); gl_Position = projectionMatrix * mv; }`;
const PART_FS = `varying vec4 vCol; varying float vBlur;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float core = smoothstep(1.0, mix(0.15, 0.75, clamp(vBlur, 0.0, 1.0)), d);
  gl_FragColor = vec4(vCol.rgb, vCol.a * core); }`;

// postproducción cinematográfica: bandas, viñeta, grano, aberración cromática, fundidos, destellos y estela anamórfica
const CINE = {
  uniforms: { tDiffuse: { value: null }, uFade: { value: 1 }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 1, 1) }, uT: { value: 0 }, uAspect: { value: 1.78 }, uBars: { value: 1 }, uStreak: { value: 0 }, uStreakCol: { value: new THREE.Color(0.4, 0.7, 1) } },
  vertexShader: VS,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uFade, uFlash, uT, uAspect, uBars, uStreak; uniform vec3 uFlashCol, uStreakCol; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r = length(c);
      vec2 off = c * r * 0.003;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.95, 0.25, r * 1.15), 0.75);
      col += (h(vUv * 900.0 + uT * 37.0) - 0.5) * 0.018;
      col += uStreakCol * exp(-pow(c.y * 90.0, 2.0)) * smoothstep(0.55, 0.0, abs(c.x)) * uStreak;
      col = col * (1.0 - uFade) + uFlashCol * uFlash;
      float want = 2.39; float bar = max(0.0, (1.0 - uAspect / want) * 0.5) * uBars;
      if (vUv.y < bar || vUv.y > 1.0 - bar) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/* ---------------- partículas ---------------- */
class Particles {
  constructor(n, blending) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.base = new Float32Array(n * 4); this.kind = new Uint8Array(n); this.ph = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.u = { uPR: { value: Math.min(window.devicePixelRatio || 1, 2) }, uFocus: { value: 15 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PART_VS, fragmentShader: PART_FS, transparent: true, depthWrite: false, blending }));
    this.points.frustumCulled = false;
    this.g = g; this.i = 0;
  }
  clear() { this.life.fill(0); this.col.fill(0); }
  spawn(p, v, col, a, size, life, kind = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set(p, i * 3); this.vel.set(v, i * 3);
    this.base[i * 4] = col.r; this.base[i * 4 + 1] = col.g; this.base[i * 4 + 2] = col.b; this.base[i * 4 + 3] = a;
    this.size[i] = size; this.life[i] = life; this.max[i] = life; this.kind[i] = kind; this.ph[i] = Math.random() * 6.28;
  }
  update(dt, t) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      const k = this.kind[i], j = i * 3;
      if (k === 1) { this.vel[j] += Math.sin(t * 1.3 + this.ph[i]) * dt * 1.2; this.vel[j + 2] += Math.cos(t * 1.1 + this.ph[i]) * dt * 0.8; } // remolino suave
      if (k === 2) { this.vel[j + 1] -= 9.8 * dt; } // gravedad (escombros)
      if (k === 3) { this.vel[j] *= 1 - dt * 0.6; this.vel[j + 1] *= 1 - dt * 0.6; this.vel[j + 2] *= 1 - dt * 0.6; } // frenado (estallido)
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const lf = this.life[i] / this.max[i];
      const fade = Math.min(1, lf * 4) * Math.min(1, (1 - lf) * 6);
      const fl = k === 4 ? 0.6 + 0.4 * Math.sin(t * 18 + this.ph[i] * 7) : 1; // parpadeo de brasa
      this.col[i * 4] = this.base[i * 4]; this.col[i * 4 + 1] = this.base[i * 4 + 1]; this.col[i * 4 + 2] = this.base[i * 4 + 2];
      this.col[i * 4 + 3] = this.base[i * 4 + 3] * fade * fl;
    }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.aCol.needsUpdate = true; this.g.attributes.aSize.needsUpdate = true;
  }
}

/* ---------------- guion de planos ---------------- */
// cada plano: personajes, ambiente (colores, luz, haces, partículas) y movimiento de cámara
const ATM = {
  void: { a: '#020306', b: '#0a1220', key: '#3a6aaa', keyI: 0.25, keyPos: [0.5, 1.0], rim: '#7ab8ff', beam: '#6a9ad8', beamI: 0.12, fog: '#4a6a9a', fogI: 0.12, emit: ['dust'] },
  lira: { a: '#03060e', b: '#0d2038', key: '#2a6aff', keyI: 0.8, keyPos: [0.5, 0.62], rim: '#5aa8ff', beam: '#4a8aff', beamI: 0.35, fog: '#2a4a8a', fogI: 0.25, emit: ['dust', 'bolts'], mode: 7 },
  nilo: { a: '#020c16', b: '#0a3352', key: '#ff2a1a', keyI: 0.9, keyPos: [0.5, 0.6], rim: '#ff6a5a', beam: '#ff3a2a', beamI: 0.45, fog: '#1a6a9a', fogI: 0.3, emit: ['bubbles', 'dust'], mode: 6 },
  halley: { a: '#0c0612', b: '#2e1438', key: '#a050ff', keyI: 0.85, keyPos: [0.4, 0.6], rim: '#c890ff', beam: '#ffa040', beamI: 0.4, fog: '#6a3a5a', fogI: 0.3, emit: ['sand'], mode: 1 },
  ambar: { a: '#100902', b: '#3e2806', key: '#ffb030', keyI: 1.0, keyPos: [0.5, 0.75], rim: '#ffe090', beam: '#ffd070', beamI: 0.6, fog: '#8a6a2a', fogI: 0.25, emit: ['gold', 'wind', 'bolts'], mode: 4 },
  kyra: { a: '#08050f', b: '#26123a', key: '#ff5ad0', keyI: 0.8, keyPos: [0.35, 0.6], rim: '#9ad0ff', beam: '#6ab0ff', beamI: 0.4, fog: '#6a4a9a', fogI: 0.3, emit: ['snow', 'petals', 'leaves'], mode: 5 },
  jago: { a: '#0e0602', b: '#36180a', key: '#ff7020', keyI: 1.0, keyPos: [0.5, 0.55], rim: '#ffa050', beam: '#ff8a3a', beamI: 0.5, fog: '#7a4a2a', fogI: 0.35, emit: ['dust', 'sparks'], mode: 3 },
  kairo: { a: '#120302', b: '#480e04', key: '#20ff40', keyI: 1.1, keyPos: [0.5, 0.45], rim: '#80ff70', beam: '#3aff5a', beamI: 0.55, fog: '#8a2a0a', fogI: 0.35, emit: ['embers'], mode: 2 },
  voya: { a: '#02040e', b: '#0c1a40', key: '#8ab4ff', keyI: 0.9, keyPos: [0.5, 0.55], rim: '#dfe8ff', beam: '#9fc0ff', beamI: 0.45, fog: '#3a4a8a', fogI: 0.3, emit: ['ether', 'dust'], mode: 8 },
  lineup: { a: '#05040b', b: '#1c1232', key: '#ff8a3a', keyI: 0.9, keyPos: [0.5, 0.55], rim: '#ffd0a0', beam: '#8ab0ff', beamI: 0.45, fog: '#4a3a6a', fogI: 0.3, emit: ['multi'] },
  logo: { a: '#01030a', b: '#081a3a', key: '#2a70ff', keyI: 1.0, keyPos: [0.5, 0.52], rim: '#6ab0ff', beam: '#3a8aff', beamI: 0.0, fog: '#1a3a7a', fogI: 0.25, emit: ['logo'] },
};
function faceXY(id, img) { const f = HERO[id].face, w = H * img.aspect; return [(f[0] - 0.5) * w, (1 - f[1]) * H]; }

export class CinematicIntro {
  constructor({ onDone, getModel } = {}) {
    this.onDone = onDone;
    this.getModel = getModel; // modelos 3D del juego (Bada, Kairo, Jaglion)
    this.m3d = {}; this.springs = {};
    this.active = false;
    this.buildDom();
  }

  /* ---------------- DOM: capa, puerta de inicio y botón de saltar ---------------- */
  buildDom() {
    const el = document.createElement('div');
    el.id = 'intro';
    el.innerHTML = `<canvas id="intro-cv"></canvas>
      <div id="intro-gate" class="intro-gate"><div class="ig-dot"></div><div class="ig-txt">PULSA PARA COMENZAR</div><div class="ig-sub">🔊 con sonido</div></div>
      <button id="intro-skip" class="intro-skip" type="button">SALTAR ›</button>`;
    document.body.appendChild(el);
    this.el = el; this.cv = el.querySelector('#intro-cv');
    this.gate = el.querySelector('#intro-gate'); this.skipBtn = el.querySelector('#intro-skip');
    this.skipBtn.onclick = (e) => { e.stopPropagation(); this.finish(true); };
    this.onKey = (e) => { if (!this.playing) return; if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.finish(true); } };
    window.addEventListener('keydown', this.onKey);
  }

  // Muestra la capa negra con «Pulsa para comenzar»; el primer gesto arranca la intro con sonido
  showGate() {
    this.active = true;
    this.el.classList.add('show');
    this.gate.classList.add('show');
    const go = (e) => {
      if (e && e.target === this.skipBtn) return;
      ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.removeEventListener(n, go, true));
      if (e && e.type === 'keydown' && (e.code === 'Escape')) { this.finish(true); return; }
      this.play();
    };
    ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.addEventListener(n, go, true));
  }

  async play() {
    this.active = true; this.playing = true;
    this.el.classList.add('show', 'playing');
    this.gate.classList.remove('show');
    let seen = false; try { seen = localStorage.getItem('catac7_intro_seen') === '1'; } catch (e) { /* */ }
    this.skipBtn.classList.toggle('show', true);
    this.skipBtn.classList.toggle('late', !seen);
    // el sonido se crea y se activa DENTRO del gesto del jugador (requisito de los navegadores)
    try { this.score = new Score(); this.score.wake(); } catch (e) { this.score = null; }
    if (!this.three) await this.setup();
    if (this.score) this.score.wake();
    this.reset();
    if (this.score) this.score.play(0.25);
    this.clock0 = performance.now() / 1000 + 0.25;
    this.last = performance.now() / 1000;
    // si el sonido quedó en pausa, el siguiente toque o tecla lo reactiva (sin reiniciar la intro)
    this.wakeAudio = () => { if (this.score) this.score.wake(); };
    ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.addEventListener(n, this.wakeAudio, { passive: true }));
    const loop = () => { if (!this.playing) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  async setup() {
    const r = new THREE.WebGLRenderer({ canvas: this.cv, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); // HD: máxima nitidez
    r.toneMapping = THREE.NoToneMapping; // los colores de las imágenes se respetan
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.r = r;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 400);
    this.scene.add(this.cam);
    // texturas
    const loader = new THREE.TextureLoader();
    const load = (n) => new Promise((res) => loader.load(IMG + n + '.webp', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, () => res(null)));
    const names = [...ORDER, 'ambar_grupo', 'logo', ...Object.values(PNG_SHOT)];
    const texs = await Promise.all(names.map(load));
    this.tex = {}; names.forEach((n, i) => { this.tex[n] = texs[i]; });
    // fondo pegado a la cámara (siempre llena el encuadre)
    this.bgU = { uT: { value: 0 }, uA: { value: C('#000') }, uB: { value: C('#000') }, uKey: { value: C('#000') }, uKeyPos: { value: new THREE.Vector2(0.5, 0.6) }, uKeyI: { value: 0 }, uOff: { value: new THREE.Vector2() }, uLevel: { value: 1 }, uMode: { value: 0 }, uModeK: { value: 0 }, uAsp: { value: new THREE.Vector2(1.78, 1) } };
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.bgU, vertexShader: VS, fragmentShader: BG_FS, depthWrite: false, depthTest: false }));
    bg.position.z = -150; bg.renderOrder = -10; this.cam.add(bg); this.bg = bg;
    // suelo
    this.groundU = { uCol: { value: C('#000') }, uI: { value: 0 }, uC: { value: new THREE.Vector2() } };
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.ShaderMaterial({ uniforms: this.groundU, vertexShader: VS, fragmentShader: GROUND_FS, transparent: true, depthWrite: false }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.renderOrder = -5; this.scene.add(ground);
    // haces de luz volumétricos
    this.beams = [0, 1, 2].map((k) => {
      const u = { uT: { value: 0 }, uCol: { value: C('#fff') }, uI: { value: 0 }, uSeed: { value: k * 13.1 } };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 40), new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: BEAM_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.renderOrder = -3; this.scene.add(m);
      return { m, u, k };
    });
    // niebla en capas (detrás y delante, a ras de suelo)
    this.fogs = [[-6, 1.0], [-14, 1.3], [3.5, 0.6]].map(([z, sc], k) => {
      const u = { uT: { value: 0 }, uCol: { value: C('#fff') }, uI: { value: 0 }, uSeed: { value: k * 5.3 } };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(80 * sc, 9 * sc), new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: FOG_FS, transparent: true, depthWrite: false }));
      m.position.set(0, 2.6 * sc, z); m.renderOrder = z > 0 ? 6 : -2; this.scene.add(m);
      return { m, u, z };
    });
    // rayos del logo
    this.raysU = { uT: { value: 0 }, uCol: { value: C('#3a8aff') }, uI: { value: 0 } };
    this.rays = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShaderMaterial({ uniforms: this.raysU, vertexShader: VS, fragmentShader: RAYS_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.rays.position.set(0, 5, -3); this.rays.renderOrder = -1; this.scene.add(this.rays);
    // onda expansiva
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: 0x8ac8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.ring.position.set(0, 5, 0.5); this.scene.add(this.ring);
    // personajes (y su reflejo en el suelo)
    this.cards = {};
    for (const n of [...ORDER, 'ambar_grupo', 'logo', ...Object.values(PNG_SHOT)]) {
      const t = this.tex[n]; if (!t) continue;
      const aspect = t.image.width / t.image.height;
      const AN = PNG_ANIM[n];
      const animU = { uAnim: { value: AN ? 1 : 0 }, uAspU: { value: aspect }, uBr: { value: new THREE.Vector4() },
        uRg: { value: [0, 1, 2, 3].map((i) => { const z = AN && AN.zones[i]; return z ? new THREE.Vector4(z.c[0], 1 - z.c[1], z.r[0], z.r[1]) : new THREE.Vector4(0, 0, 0, 0); }) },
        uRp: { value: [0, 1, 2, 3].map((i) => { const z = AN && AN.zones[i]; return z ? new THREE.Vector4(z.p[0], 1 - z.p[1], 0, z.bend) : new THREE.Vector4(); }) } };
      if (AN) animU.uBr.value.set(AN.breath.c[0], 1 - AN.breath.c[1], AN.breath.r, 0);
      const mk = (refl) => {
        const u = { map: { value: t }, uTexel: { value: new THREE.Vector2(1 / t.image.width, 1 / t.image.height) }, uExp: { value: 0 }, uAlpha: { value: 1 }, uRim: { value: 0 }, uRimCol: { value: C('#fff') }, uSweep: { value: -2 }, uSweepCol: { value: C('#fff') }, uFlash: { value: 0 }, uRefl: { value: refl ? 0.22 : 0 }, uReveal: { value: 0 }, uRevealOn: { value: 0 }, uGlint: { value: -2 } };
        const w = n === 'logo' ? 18 : H * aspect, h = n === 'logo' ? 18 / aspect : H;
        // relieve 3D: la imagen se abomba según su silueta y recibe luz y sombra (el reflejo usa el mismo relieve)
        Object.assign(u, reliefUniforms(t, w, h, n === 'logo' ? 0.45 : 1.1, { size: 128, light: [-0.5, 0.55, 0.7], relief: 0.9 }));
        Object.assign(u, animU); // zonas animadas (las mismas para la imagen y su reflejo)
        // LINCE (Lira): sin relieve 3D, se muestra con su imagen plana (el resto de la intro no cambia)
        if (n === 'lira') { u.uDepth.value = 0; u.uRelief.value = 0; }
        const geo = new THREE.PlaneGeometry(w, h, 110, 110); geo.translate(0, h / 2, 0);
        const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: HERO_VS, fragmentShader: HERO_FS, transparent: true, depthWrite: false }));
        if (refl) { m.scale.y = -1; m.renderOrder = 0; } else m.renderOrder = 2;
        m.visible = false; this.scene.add(m);
        return { m, u };
      };
      const main = mk(false), refl = n === 'logo' ? null : mk(true);
      this.cards[n] = { main, refl, aspect, w: n === 'logo' ? 18 : H * aspect, anim: AN ? animU : null };
    }
    // partículas: luminosas (aditivas) y sólidas (escombros, polvo)
    this.glow = new Particles(2600, THREE.AdditiveBlending);
    this.solid = new Particles(900, THREE.NormalBlending);
    this.scene.add(this.glow.points, this.solid.points);
    // MODELOS 3D REALES: entorno PBR (reflejos de armaduras), luces de cine y sombras de contacto
    try { const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); this.scene.environmentIntensity = 0.32; } catch (e) { /* sin entorno */ }
    this.hemi3 = new THREE.HemisphereLight(0xdfe6ff, 0x1a120c, 0); this.scene.add(this.hemi3);
    const dl = (c) => { const l = new THREE.DirectionalLight(c, 0); this.scene.add(l, l.target); return l; };
    this.key3 = dl(0xfff1e2); this.rim3a = dl(0xffffff); this.rim3b = dl(0xffffff); this.fill3 = dl(0xffffff);
    const blob = blobTexture();
    this.shadows3 = REAL3D.map(() => { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0 })); m.rotation.x = -Math.PI / 2; m.renderOrder = 1; m.visible = false; this.scene.add(m); return m; });
    // postproducción
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.42, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.cine = new ShaderPass(CINE);
    this.composer.addPass(this.cine);
    this.three = true;
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
  }

  resize() {
    if (!this.r) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.r.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.cine.uniforms.uAspect.value = w / h;
    this.bgU.uAsp.value.set(w / h, 1);
    // el fondo pegado a la cámara llena el encuadre
    const d = 150, hh = 2 * d * Math.tan(THREE.MathUtils.degToRad(70) / 2);
    this.bg.scale.set(hh * (w / h) * 0.6, hh * 0.6, 1);
  }

  reset() {
    this.shot = null; this.cut = -1; this.emitAcc = {}; this.shake = 0; this.flash = 0; this.lastT = 0; this.withVoya = null;
    this.glow.clear(); this.solid.clear();
    for (const n in this.cards) { const c = this.cards[n]; c.main.m.visible = false; if (c.refl) c.refl.m.visible = false; }
    this.cine.uniforms.uFade.value = 1;
  }

  /* ---------------- MODELOS 3D REALES DEL JUEGO (los ocho guardianes) ----------------
     Son los MISMOS objetos que controla el jugador (getHeroModel): mismo modelo, materiales, texturas, esqueleto y
     animaciones (idle, walk, run, jump). La intro solo los coloca, los ilumina, los anima con sus propios clips y añade
     encima movimiento secundario con intención: respiración, cabeza que mira y se ladea, orejas que se sacuden,
     cola con peso e inercia. Manos y brazos se quedan con la animación natural del modelo (sin gestos añadidos).
     Al terminar vuelven al juego tal como estaban. Si un modelo aún no ha cargado (o sus texturas ya no están en
     memoria), se usa su ilustración de siempre. */
  pollModels() {
    if (!this.getModel || this._m3dAll) return;
    let all = true;
    for (const id of REAL3D) {
      if (this.m3d[id]) continue;
      let m = null;
      try { m = this.getModel(id); } catch (e) { m = null; }
      if (!m || !m.mixer || !m.bones) { all = false; continue; }
      if (!heroTexturesOk(m.root)) { this.m3d[id] = { bad: true }; continue; }
      holdHeroTextures(m.root, true);
      const r = m.root;
      const e = (this.m3d[id] = { model: m, ready: false, saved: { parent: r.parent, p: r.position.clone(), q: r.quaternion.clone(), s: r.scale.clone(), vis: r.visible } });
      // precompilación (sin bloquear la intro): sombreadores y texturas en la GPU de la intro antes de su plano
      const vis = r.visible; r.visible = true;
      const done = () => {
        // Si la intro ya terminó (o se saltó) mientras se precompilaba, NO subir las texturas: el gancho que suelta la
        // imagen ya está restaurado, la intro la liberaría y el héroe se vería «de cristal» en el juego (móvil).
        if (!this.playing || this.m3d[id] !== e) return;
        try { r.traverse((o) => { const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const mt of mats) for (const k in mt) { const t = mt[k]; if (t && t.isTexture) this.r.initTexture(t); } }); } catch (er) { /* */ }
        e.ready = true;
      };
      try { this.r.compileAsync(r, this.cam, this.scene).then(done, done); } catch (er) { done(); }
      r.visible = vis;
    }
    if (all) this._m3dAll = true;
  }
  is3D(id) { const e = this.m3d[id]; return !!(e && e.ready && !e.bad); }
  // escala del modelo en la intro (las ilustraciones miden H = 10)
  scale3D(id) { const m = this.m3d[id].model; return (H * HERO[id].s * 0.86) / (m.height || 1.8); }
  // coloca un modelo este fotograma: posición (unidades de la intro), giro, estado de animación del juego y capa de
  // movimiento secundario tw(bones, rot, model)
  put3D(id, x, y, z, ry, st = {}, tw = null) {
    const e = this.m3d[id], r = e.model.root;
    if (!this._used3D || this.shot && this.shot.id !== 'lineup') this.lightK = LIGHT3[id] ?? 1; // en la formación, la luz común
    this._used3D = true;
    if (r.parent !== this.scene) this.scene.add(r);
    r.visible = true;
    r.position.set(x, y, z); r.rotation.set(0, ry, 0); r.scale.setScalar(this.scale3D(id));
    e.st = st; e.tw = tw; e.used = true;
  }
  head3D(id) { const m = this.m3d[id].model, b = m.bones.head || m.bones.neck; const v = new THREE.Vector3(); m.root.updateMatrixWorld(true); if (b) b.getWorldPosition(v); else v.copy(m.root.position).setY(H * 0.8); return v; }
  // anima los modelos colocados este fotograma (y oculta los demás); luces y sombra de contacto
  update3D(dt) {
    let any = false, si = 0;
    for (const id of REAL3D) {
      const e = this.m3d[id];
      if (!e || !e.model) continue;
      const m = e.model, r = m.root;
      if (!e.used) { if (r.parent === this.scene) r.visible = false; continue; }
      any = true;
      e.used = false;
      m.update(dt, { grounded: true, ...e.st });
      if (e.tw) { r.updateMatrixWorld(true); e.tw(m.bones, m.boneTools.rot, m); }
      // sombra de contacto bajo sus pies (se aclara si está en el aire)
      const sh = this.shadows3[si++];
      if (sh) { const k = this.scale3D(id) * (m.height || 1.8); sh.visible = true; sh.position.set(r.position.x, 0.012, r.position.z); sh.scale.setScalar(k * 0.34 * (1 + r.position.y * 0.04)); sh.material.opacity = 0.62 * Math.max(0, 1 - r.position.y / 6); }
    }
    for (; si < this.shadows3.length; si++) this.shadows3[si].visible = false;
    // luces de cine para los modelos (colores del ambiente del plano); lit3: encendido gradual (Dona en la oscuridad)
    const A = this.atm || ATM.void, on = (any ? 1 : 0) * (this.lit3 ?? 1) * (this.lightK ?? 1);
    const f = this.focus3 || new THREE.Vector3(0, 4, 0);
    const place = (l, dx, dy, dz) => { l.target.position.copy(f); l.position.set(f.x + dx, f.y + dy, f.z + dz); };
    place(this.key3, -7, 12, 13); place(this.rim3a, 9, 8, -11); place(this.rim3b, -10, 6, -9); place(this.fill3, 9, 2, 10);
    const W = new THREE.Color(1, 1, 1);
    this.key3.intensity = 2.5 * on; this.rim3a.color.set(A.rim).lerp(W, 0.35); this.rim3a.intensity = 2.6 * on * (1 + (this.rimBoost || 0));
    this.rim3b.color.set(A.key).lerp(W, 0.55); this.rim3b.intensity = 1.3 * on;
    this.fill3.color.set(A.key).lerp(W, 0.7); this.fill3.intensity = 0.45 * on;
    this.hemi3.intensity = 0.75 * on;
  }
  // devuelve los modelos al juego exactamente como estaban
  release3D() {
    for (const id of REAL3D) {
      const e = this.m3d[id];
      if (!e || !e.model) continue;
      const r = e.model.root, sv = e.saved;
      if (r.parent === this.scene) this.scene.remove(r);
      if (sv) { if (sv.parent) sv.parent.add(r); r.position.copy(sv.p); r.quaternion.copy(sv.q); r.scale.copy(sv.s); r.visible = sv.vis; }
      holdHeroTextures(r, false);
    }
    this.m3d = {}; this._m3dAll = false;
  }
  // muelle sencillo para el movimiento secundario (cola, orejas): sigue a su objetivo con inercia y rebote
  spring(key, target, dt, k = 60, d = 9) {
    const s = (this.springs[key] ||= { x: target, v: 0 });
    s.v += ((target - s.x) * k - s.v * d) * dt; s.x += s.v * dt;
    return s.x;
  }
  // cola: peso e inercia (amt viene de un muelle) y un balanceo que recorre las vértebras con retraso
  tail3D(rot, bones, amt, t, sway = 0.12) {
    // una cola (tail_N) o varias (Kyra: tail_pink_N, tail_blue_N…, cada una con su propio desfase)
    ['tail_', 'tail_pink_', 'tail_blue_', 'tail_orange_', 'tail_red_'].forEach((pre, j) => {
      const ph = j * 1.3, k = j ? 0.6 : 1;
      for (let i = 1; i <= 6; i++) { const b = bones[pre + i]; if (b) rot(b, 0, 1, 0, (amt * 0.55 + Math.sin(t * 2.2 - i * 0.5 + ph) * sway) * (0.5 + i * 0.12) * k); }
      for (let i = 1; i <= 6; i++) { const b = bones[pre + i]; if (b) rot(b, 1, 0, 0, Math.sin(t * 1.4 - i * 0.6 + ph) * sway * 0.35 * k); }
    });
  }
  /* VIDA (capa común): respiración del pecho, cabeza que atiende (pequeños giros y ladeos), orejas que se sacuden de
     vez en cuando y reaccionan (o.ear: inclinación extra), cola con inercia (o.tail). o.look: cuánto mira alrededor;
     o.yaw/o.pitch: hacia dónde dirige la mirada. Nada de brazos ni manos. */
  life3D(B, rot, t, o = {}) {
    const br = Math.sin(t * (o.breath || 1.7));
    rot(B.chest, 1, 0, 0, -br * 0.03 * (o.chest ?? 1)); rot(B.spine, 1, 0, 0, br * 0.012);
    const look = o.look ?? 1;
    const hy = (Math.sin(t * 0.83 + 1.3) * 0.1 + Math.sin(t * 2.1) * 0.025) * look + (o.yaw || 0);
    const hp = (Math.sin(t * 1.13 + 0.4) * 0.035) * look + (o.pitch || 0);
    const tilt = Math.sin(t * 0.67 + 2.0) * 0.06 * (o.tilt ?? 1);
    rot(B.head, 0, 1, 0, hy); rot(B.head, 1, 0, 0, hp); rot(B.head, 0, 0, 1, tilt);
    rot(B.neck, 0, 1, 0, hy * 0.35);
    // orejas: dos sacudidas rápidas cada pocos segundos (izquierda y derecha desfasadas) + reacción
    const tw = (ph) => { const c = (t * 0.55 + ph) % 1; return c < 0.06 ? Math.sin(c / 0.06 * Math.PI * 2) : 0; };
    const eL = -0.3 * tw(0.1) + (o.ear || 0), eR = -0.3 * tw(0.55) + (o.ear || 0);
    rot(B.ear_L_1, 1, 0, 0, eL); rot(B.ear_R_1, 1, 0, 0, eR);
    rot(B.ear_L_2, 1, 0, 0, eL * 0.6); rot(B.ear_R_2, 1, 0, 0, eR * 0.6);
    if (o.tail !== undefined) this.tail3D(rot, B, o.tail, t, o.sway ?? 0.12);
    // brazos: abiertos desde el hombro y codo algo doblado (con un vaivén mínimo de la respiración)
    if (o.arm) {
      const a = o.arm * (1 + br * 0.04);
      rot(B.upper_arm_L, 0, 0, 1, a); rot(B.upper_arm_R, 0, 0, 1, -a);
      rot(B.upper_arm_L, 1, 0, 0, -0.06); rot(B.upper_arm_R, 1, 0, 0, -0.06);
      rot(B.forearm_L, 1, 0, 0, -o.arm * 1.1); rot(B.forearm_R, 1, 0, 0, -o.arm * 1.1);
    }
  }

  /* --- PRESENTACIONES (una por guardián, con su personalidad) --- */
  // DONA (lince): en la oscuridad se encienden sus ojos (primerísimo plano); la luz crece, la cámara retrocede y la
  // descubre entera: gira la cabeza hacia nosotros, las orejas se yerguen y la cola se mueve despacio.
  shotDona(lt, len, dt, P, L) {
    const TS = Math.min(4.2, len * 0.6); // paso de la imagen de los ojos al modelo 3D
    const c = this.cards.lira;
    if (lt < TS) {
      // OJOS: la imagen original de Dona, como siempre (se encienden en la oscuridad con un empuje lento)
      c.main.m.visible = true; if (c.refl) c.refl.m.visible = false;
      const [fx, fy] = faceXY('lira', c);
      const k = easeInOut(lt / TS);
      P.set(lerp(fx + 0.5, fx + 0.1, k), lerp(fy + 0.05, fy, k), lerp(4.4, 3.5, k)); L.set(fx, lerp(fy - 0.05, fy, k), 0);
      const u = c.main.u;
      u.uExp.value = clamp01((lt - 0.2) / 2.4) * (1 - clamp01((lt - TS + 0.25) / 0.25));
      u.uSweep.value = -0.4 + clamp01((lt - 0.3) / 2.6) * 1.6; u.uSweepCol.value.set('#9ad0ff');
      const zap = Math.exp(-Math.pow((lt - 2.5) * 9, 2));
      u.uRim.value = 0.25 + zap * 1.2;
      // transición: destello azul y blanco que crece justo antes del cambio
      this.flash = Math.max(this.flash, zap * 0.12, Math.pow(clamp01((lt - TS + 0.35) / 0.35), 2) * 0.85);
      this.cine.uniforms.uFlashCol.value.set('#d8ecff');
      this.lit3 = 0;
      return { x: 0, z: 0 };
    }
    // ILUSTRACIÓN HD ANIMADA: aparece tras el destello en primer plano de su cara y la cámara retrocede con suavidad
    // hasta verla entera sobre el fondo azul (respira, mira, sacude las orejas y mece la cola)
    c.main.m.visible = false; if (c.refl) c.refl.m.visible = false;
    const d = this.cards.dona_hd;
    if (!d) return { x: 0, z: 0 };
    d.main.m.visible = true; if (d.refl) d.refl.m.visible = true;
    for (const part of [d.main, d.refl]) { if (!part) continue; part.m.position.set(0, 0, 0); part.m.rotation.set(0, 0, 0); part.m.scale.set(HERO.dona_hd.s, part === d.refl ? -HERO.dona_hd.s : HERO.dona_hd.s, HERO.dona_hd.s); part.u.uRimCol.value.set(this.atm.rim); part.u.uRevealOn.value = 0; }
    const rev = clamp01((lt - TS) / (len - TS - 0.35));
    const u = d.main.u;
    u.uExp.value = clamp01((lt - TS) / 0.35) * clamp01((len - lt) / 0.5); d.refl.u.uExp.value = u.uExp.value;
    u.uRim.value = 0.35 + 0.2 * Math.exp(-(lt - TS) * 3); u.uSweep.value = -0.5 + clamp01((lt - TS - 0.3) / 1.6) * 2.0; u.uSweepCol.value.set('#9ad0ff');
    this.animPNG('dona_hd', lt);
    const [fx, fy] = faceXY('dona_hd', d);
    const fy2 = fy * HERO.dona_hd.s, fx2 = fx * HERO.dona_hd.s;
    const k = easeInOut(rev);
    P.set(lerp(fx2 + 0.15, 1.3, k), lerp(fy2, 5.4, k), lerp(4.2, 18.5, k)); L.set(lerp(fx2, 0, k), lerp(fy2, 5.0, k), 0);
    return { x: 0, z: 0 };
  }
  // VOYA (león blanco): el espacio se curva y Voya se materializa flotando, gira despacio en el aire y se posa con una
  // onda de gravedad; la melena y la cola se asientan y queda erguido, sereno y majestuoso.
  shotVoya(lt, len, dt, P, L) {
    const TL = Math.min(1.05, len * 0.62);
    const k = clamp01(lt / TL);
    const y = 3.2 * (1 - easeOut(k)), ry = lerp(Math.PI * 0.85, -0.15, easeOut(k));
    this.lit3 = clamp01(lt / 0.5);
    if (lt >= TL && !this._voyaLand) {
      this._voyaLand = true; this.shake = 0.35; this.flash = 0.4; this.cine.uniforms.uFlashCol.value.set('#cfe0ff');
      this.burst({ x: 0, y: 0.4, z: 0 }, ['#bfd4ff', '#ffffff', '#ffe2a8'], 160, 9);
    }
    if (lt < TL) for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, rr = 2 + Math.random() * 4; this.glow.spawn([Math.cos(a) * rr, y + Math.random() * 7, Math.sin(a) * rr * 0.6], [-Math.sin(a) * 3, -0.5, Math.cos(a) * 2], C(Math.random() < 0.6 ? '#cfe0ff' : '#ffe2a8'), 0.8, 0.05 + Math.random() * 0.05, 0.7 + Math.random() * 0.5, 1); }
    const tail = this.spring('voya_tail', lt < TL ? 0.45 : 0, dt, 25, 3.5);
    this.put3D('voya', 0, y, 0, ry, lt < TL ? { grounded: false, vy: -1 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: 0.4, pitch: lt < TL ? -0.1 : -0.04, ear: lt < TL ? -0.2 : 0, tail, breath: 1.2, chest: 1.3 });
    });
    const hd = this.head3D('voya');
    this.focus3 = new THREE.Vector3(0, 4.5, 0);
    const c = easeInOut(clamp01(lt / len));
    P.set(lerp(-1.5, hd.x + 1.6, c), lerp(4.2, hd.y - 1.1, c), lerp(20, hd.z + 12, c)); L.set(lerp(0, hd.x, c), lerp(5.2, hd.y - 0.9, c), lerp(0, hd.z, c));
    return { x: 0, z: 0 };
  }
  // NILO (nutria): llega caminando con paso alegre, se detiene, sacude las orejas, ladea la cabeza con curiosidad y su
  // cola larga se balancea; la cámara sube desde sus botas hasta su cara.
  shotNilo(lt, len, dt, P, L) {
    const TW = 1.9, walking = lt < TW;
    const k = clamp01(lt / TW), x = lerp(8, 0, k * 0.5 + easeOut(k) * 0.5);
    const turn = easeOut(clamp01((lt - TW + 0.35) / 0.5));
    const ry = lerp(-Math.PI / 2 + 0.25, -0.36, turn); // termina de tres cuartos
    const step = Math.floor(lt / 0.42);
    if (walking && step !== this._nStep) { this._nStep = step; for (let i = 0; i < 14; i++) this.glow.spawn([x + (Math.random() - 0.5) * 1.5, 0.15, (Math.random() - 0.5) * 1.2], [(Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5)], C('#9ae0ff'), 0.7, 0.04 + Math.random() * 0.05, 0.6 + Math.random() * 0.5, 2); }
    const tail = this.spring('nilo_tail', walking ? Math.sin(lt * 7) * 0.4 : 0, dt, 22, 3);
    const ear = this.spring('nilo_ear', walking ? 0 : (lt < TW + 0.5 ? -0.35 : 0), dt, 110, 6);
    const curious = clamp01((lt - TW - 0.3) / 0.6);
    this.put3D('nilo', x, 0, 0, ry, walking ? { speed: 0.45 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: walking ? 0.3 : 0.6, tilt: 1 + curious * 1.6, yaw: 0.2 * curious, ear, tail, sway: 0.18, arm: ARMS.nilo });
    });
    const hd = this.head3D('nilo');
    this.focus3 = new THREE.Vector3(x, 3.5, 0);
    const c = easeInOut(k);
    P.set(x * 0.6 + 0.8, lerp(1.2, hd.y - 0.3, easeInOut(clamp01(lt / len))), lerp(13, 11, c)); L.set(x * 0.85, lerp(1.5, hd.y - 0.2, easeInOut(clamp01(lt / len))), 0);
    return { x, z: 0 };
  }
  // ÁMBAR (águila): desciende del cielo entre la tormenta eléctrica, se posa con una ráfaga de viento y gira la cabeza
  // con los movimientos rápidos y precisos de un ave rapaz; la cámara, en contrapicado, la hace más imponente.
  shotAmbar(lt, len, dt, P, L) {
    const TL = 1.25, airborne = lt < TL;
    const k = clamp01(lt / TL), y = 13 * Math.pow(1 - easeOut(k), 1.4);
    if (!airborne && !this._aLand) {
      this._aLand = true; this.shake = 0.3; this.flash = 0.3; this.cine.uniforms.uFlashCol.value.set('#fff0c0');
      this.dustCloud({ x: 0, z: 0 }, '#c8a860', 50);
      for (let i = 0; i < 120; i++) { const a = Math.random() * 6.28, s = 6 + Math.random() * 8; this.glow.spawn([0, 0.3 + Math.random(), 0], [Math.cos(a) * s, 0.4 + Math.random(), Math.sin(a) * s * 0.6], C(Math.random() < 0.5 ? '#fff4d0' : '#ffd070'), 0.8, 0.03 + Math.random() * 0.04, 0.5 + Math.random() * 0.4, 3); }
    }
    // giros de cabeza de ave: cambios rápidos de mirada que se mantienen
    const slot = Math.floor(lt / 0.55), tgt = [0, 0.35, -0.25, 0.1, -0.4, 0.2, 0][slot % 7];
    const hy = this.spring('ambar_head', airborne ? 0 : tgt, dt, 260, 18);
    const wing = this.spring('ambar_wing', airborne ? 0.35 : 0, dt, 40, 7);
    this.put3D('ambar', 0, y, 0, airborne ? -0.1 : lerp(-0.1, -0.32, easeOut(clamp01((lt - TL) / 0.8))), airborne ? { grounded: false, vy: -2 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: 0.1, yaw: hy, pitch: airborne ? -0.12 : -0.03, chest: 1.4, arm: ARMS.ambar });
      for (let i = 1; i <= 2; i++) { rot(B['wing_L_' + i], 0, 0, 1, wing * (0.6 / i)); rot(B['wing_R_' + i], 0, 0, 1, -wing * (0.6 / i)); }
    });
    const hd = this.head3D('ambar');
    this.focus3 = new THREE.Vector3(0, 4.5 + y * 0.5, 0);
    const c = easeOut(clamp01((lt - TL) / (len - TL)));
    P.set(lerp(0.6, 1.2, c), lerp(0.8, 2.2, c), lerp(20, 14, c)); L.set(0, Math.max(hd.y - 1.2, 5.5) + (airborne ? y * 0.2 : 0), 0);
    return { x: 0, z: 0 };
  }
  // KYRA (zorra ártica): avanza con paso sereno entre los cristales de hielo y se detiene; la cámara la rodea, ella la
  // sigue con la mirada, ladea la cabeza y sus orejas y su cola esponjosa se mecen con elegancia.
  shotKyra(lt, len, dt, P, L) {
    const TW = 1.7, walking = lt < TW;
    const z = lerp(-4.5, 0, easeOut(clamp01(lt / TW)));
    const a = -0.35 + 0.7 * easeInOut(clamp01(lt / len)), d = 16 - clamp01(lt / len) * 2.5;
    const tail = this.spring('kyra_tail', walking ? Math.sin(lt * 5) * 0.3 : Math.sin(lt * 1.6) * 0.2, dt, 26, 4);
    this.put3D('kyra', 0, 0, z, a * 0.45, walking ? { speed: 0.4 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: 0.35, yaw: a * 0.35, tilt: 1.6, tail, sway: 0.16, arm: ARMS.kyra });
    });
    this.focus3 = new THREE.Vector3(0, 4.5, z);
    P.set(Math.sin(a) * d, 5.6, z + Math.cos(a) * d); L.set(0, 5.2, z);
    return { x: 0, z };
  }
  // BADA (fénec): entra corriendo a toda velocidad, derrapa, sus orejas y su cola reaccionan y queda en una pose
  // segura y carismática (pecho fuera, cabeza ladeada); la cámara termina en un primer plano de su cara.
  shotBada(lt, len, dt, P, L) {
    const T1 = 1.05;
    const k = clamp01(lt / T1), x = -15 + 15 * easeOut(k);
    const turn = clamp01((lt - T1 + 0.1) / 0.45);
    const ry = Math.PI / 2 * (1 - easeOut(turn)) + 0.32 * easeOut(turn);
    const running = lt < T1 - 0.05;
    const settle = clamp01((lt - 1.6) / 0.5);
    if (Math.abs(lt - T1) < dt * 1.5 && !this._badaSkid) { this._badaSkid = true; this.dustCloud({ x: 0.5, z: 0 }, '#a87a50', 70); this.burst({ x: 0.5, y: 0.4, z: 0 }, ['#ffc070', '#d090ff', '#ffe0a0'], 90, 7); this.shake = Math.max(this.shake, 0.25); }
    if (running && Math.random() < 0.9) for (let i = 0; i < 3; i++) this.glow.spawn([x - 0.8 + Math.random(), Math.random() * 0.8, (Math.random() - 0.5) * 1.5], [-2 - Math.random() * 3, Math.random() * 1.5, (Math.random() - 0.5)], C(Math.random() < 0.7 ? '#ffc070' : '#d090ff'), 0.6, 0.05 + Math.random() * 0.05, 0.8 + Math.random() * 0.6, 3);
    const earT = running ? -0.75 : (lt < T1 + 0.4 ? 0.35 : 0);
    const ear = this.spring('bada_ear', earT, dt, 140, 7);
    const tailT = running ? -0.6 : 0.5 * Math.exp(-(lt - T1) * 2.5) * Math.cos((lt - T1) * 9);
    const tail = this.spring('bada_tail', tailT, dt, 70, 6);
    this.put3D('halley', x, 0, 0, ry, running ? { speed: 1.5 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: running ? 0 : 0.4, ear, tail, sway: running ? 0.05 : 0.1, yaw: -0.25 * settle, tilt: 1 + settle * 3, chest: 1 + settle });
      rot(B.chest, 1, 0, 0, -0.06 * settle); // pecho fuera: segura de sí misma
      if (!running && lt < T1 + 0.5) rot(B.spine, 1, 0, 0, 0.25 * Math.exp(-(lt - T1) * 6)); // frenazo: el tronco sigue por inercia
    });
    this.focus3 = new THREE.Vector3(x, 4, 0);
    const hd = this.head3D('halley');
    if (lt < T1 + 0.3) { P.set(x * 0.85 + 1.5, 3.2, 21); L.set(x * 0.95, 3.6, 0); }
    else {
      const c = easeInOut(clamp01((lt - T1 - 0.3) / (len - T1 - 0.6)));
      P.set(lerp(1.5, hd.x + 1.8, c), lerp(3.2, hd.y - 0.2, c), lerp(21, hd.z + 10.5, c));
      L.set(lerp(0, hd.x + 0.2, c), lerp(3.6, hd.y + 0.4, c), lerp(0, hd.z, c));
    }
    return { x, z: 0 };
  }
  // JAGLION (líder): salta desde lo alto, aterriza con un impacto que levanta polvo y rocas, absorbe la caída con el
  // tronco y se yergue en su pose dominante (pecho fuera, mentón alto) mirando a cámara; la cola reacciona al golpe.
  shotJago(lt, len, dt, P, L) {
    const TL = 0.62;
    const k = clamp01(lt / TL);
    const x = lerp(-9, 0, easeOut(k)), z = lerp(-7, 0, easeOut(k)), y = lt < TL ? 9 * Math.sin(Math.PI * (0.45 + 0.55 * k)) : 0;
    const airborne = lt < TL;
    if (!airborne && !this._jagLand) {
      this._jagLand = true;
      this.shake = 0.9; this.flash = 0.8; this.cine.uniforms.uFlashCol.value.set('#ffd0a0');
      this.dustCloud({ x: 0, z: 0 }, '#6a4a34', 90);
      this.burst({ x: 0, y: 0.5, z: 0 }, ['#4a3a2e', '#6a5040', '#2e241c'], 120, 10, true);
      this.burst({ x: 0, y: 1, z: 0 }, ['#ff9a3a', '#ffd080'], 120, 9);
    }
    const sinceL = lt - TL;
    const ry = airborne ? Math.atan2(9, 7) : lerp(Math.atan2(9, 7), -0.34, easeOut(clamp01(sinceL / 0.7))); // termina de tres cuartos
    const crouch = airborne ? -0.15 : 0.55 * Math.exp(-sinceL * 4.5) * (sinceL < 0.08 ? sinceL / 0.08 : 1);
    const rise = clamp01((sinceL - 0.5) / 0.7);
    const tail = this.spring('jag_tail', airborne ? -0.5 : 0, dt, 50, 4);
    const ear = this.spring('jag_ear', airborne ? -0.5 : 0, dt, 120, 8);
    this.put3D('jago', x, y, z, ry, airborne ? { grounded: false, vy: y > 4 ? 2 : -3 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: 0.3 * rise, ear, tail, pitch: -0.08 * rise, yaw: 0.22 * rise, chest: 1.3, arm: ARMS.jago * (airborne ? 0.6 : 1) });
      rot(B.spine, 1, 0, 0, crouch); rot(B.chest, 1, 0, 0, crouch * 0.6 - 0.08 * rise); rot(B.head, 1, 0, 0, -crouch * 0.9);
    });
    this.focus3 = new THREE.Vector3(x, 4.5, z);
    const hd = this.head3D('jago');
    if (airborne || sinceL < 0.5) { P.set(5, 3, 24); L.set(x * 0.6, Math.max(4.5, y * 0.9 + 4), z * 0.5); }
    else {
      const c = easeInOut(clamp01((sinceL - 0.5) / (len - TL - 0.8)));
      P.set(lerp(5, hd.x + 1.6, c), lerp(3, hd.y - 1.0, c), lerp(24, hd.z + 11, c));
      L.set(lerp(0, hd.x, c), lerp(4.5, hd.y - 0.6, c), lerp(0, hd.z, c));
    }
    return { x: 0, z: 0 };
  }
  // KAIRO (komodo): avanza hacia la cámara con pasos pesados que hacen temblar el suelo, se detiene, toma aire
  // (anticipación) y lanza la cabeza y el pecho hacia delante en un gesto intimidante mientras estalla el fuego.
  shotKairo(lt, len, dt, P, L) {
    const TW = 1.55, walking = lt < TW;
    const z = lerp(-9, 0, easeOut(clamp01(lt / TW)) * 0.6 + clamp01(lt / TW) * 0.4);
    const step = Math.floor(lt / 0.52);
    if (walking && step !== this._kStep) { this._kStep = step; if (step > 0) { this.shake = Math.max(this.shake, 0.32); this.dustCloud({ x: step % 2 ? 1.2 : -1.2, z }, '#5a2a14', 26); for (let i = 0; i < 30; i++) this.glow.spawn([(Math.random() - 0.5) * 4, 0.2, z + (Math.random() - 0.5) * 2], [(Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 2], C(Math.random() < 0.5 ? '#ff6a1a' : '#ffb030'), 0.9, 0.04 + Math.random() * 0.05, 0.6 + Math.random() * 0.8, 4); } }
    const TP = 2.0;
    if (lt >= TP && !this._kPow) {
      this._kPow = true;
      this.burst({ x: 0, y: 4, z: 0.5 }, ['#ff6a1a', '#ffb030', '#fff0a0'], 240, 11); this.shake = 0.55; this.flash = 0.45; this.cine.uniforms.uFlashCol.value.set('#ffc080');
    }
    const antic = clamp01((lt - TW) / (TP - TW)) * (lt < TP ? 1 : 0);
    const thrust = lt < TP ? 0 : Math.sin(clamp01((lt - TP) / 0.9) * Math.PI) ; // embestida de cabeza y pecho
    const tail = this.spring('kai_tail', walking ? Math.sin(lt * 6) * 0.35 : (lt > TP ? 0.4 * Math.sin((lt - TP) * 7) * Math.exp(-(lt - TP) * 2) : 0), dt, 30, 4);
    this.put3D('kairo', 0, 0, z, -0.12, walking ? { speed: 0.42 } : { speed: 0 }, (B, rot) => {
      this.life3D(B, rot, lt, { look: 0.2, tail, chest: 1.5, breath: 1.2, pitch: lt > TP + 0.9 ? 0.08 : 0 });
      rot(B.spine, 1, 0, 0, -0.22 * antic + 0.16 * thrust); rot(B.chest, 1, 0, 0, -0.12 * antic + 0.1 * thrust); rot(B.head, 1, 0, 0, -0.2 * antic - 0.12 * thrust);
    });
    this.focus3 = new THREE.Vector3(0, 4.5, z);
    const hd = this.head3D('kairo');
    if (lt < TP) { P.set(3.2, 1.4, z + 15); L.set(0, 5.6, z); }
    else {
      const c = easeOut(clamp01((lt - TP) / 0.6));
      P.set(lerp(3.2, hd.x + 2.2, c), lerp(1.4, hd.y - 2.2, c), lerp(z + 15, hd.z + 12.5, c));
      L.set(lerp(0, hd.x, c), lerp(5.6, hd.y - 1.2, c), lerp(z, hd.z, c));
    }
    return { x: 0, z };
  }

  /* ---------------- guion ---------------- */
  // Devuelve el plano activo y su progreso
  shotAt(t) {
    const S = [
      ...(this.withVoya ? [['void', 0, 3], ['lira', 3, 8.4], ['voya', 8.4, 10]] : [['void', 0, 3], ['lira', 3, 10]]), ['nilo', 10, 14.5], ['halley', 14.5, 19], ['ambar', 19, 23.5], ['kyra', 23.5, 28],
      ['jago', 28, 31.5], ['kairo', 31.5, 35], ['montage', 35, 37.38], ['lineup', 37.38, 40], ['pause', 40, 41.2], ['logo', 41.2, DUR],
    ];
    for (const s of S) if (t >= s[1] && t < s[2]) return { id: s[0], t0: s[1], t1: s[2], k: (t - s[1]) / (s[2] - s[1]), lt: t - s[1] };
    return { id: 'end', t0: DUR, t1: DUR + 1, k: 1, lt: 0 };
  }

  setAtmosphere(name, instant = true) {
    const A = ATM[name] || ATM.void;
    this.atm = A;
    const u = this.bgU;
    u.uMode.value = A.mode || 0;
    u.uA.value.set(A.a); u.uB.value.set(A.b); u.uKey.value.set(A.key); u.uKeyI.value = A.keyI; u.uKeyPos.value.set(...A.keyPos);
    for (const b of this.beams) { b.u.uCol.value.set(A.beam); b.u.uI.value = A.beamI; }
    for (const f of this.fogs) { f.u.uCol.value.set(A.fog); f.u.uI.value = A.fogI * (f.z > 0 ? 0.6 : 1); }
    this.groundU.uCol.value.set(A.key); this.groundU.uI.value = 0.9;
    void instant;
  }

  showOnly(list, place = {}) {
    for (const n in this.cards) {
      const c = this.cards[n], on = list.includes(n);
      c.main.m.visible = on; if (c.refl) c.refl.m.visible = on;
      if (!on) continue;
      const p = place[n] || { x: 0, z: 0, s: 1 };
      for (const part of [c.main, c.refl]) {
        if (!part) continue;
        part.m.position.set(p.x, n === 'logo' ? 0.5 : 0, p.z);
        part.m.scale.set(p.s, part === c.refl ? -p.s : p.s, p.s);
        part.m.rotation.set(0, 0, 0);
        part.u.uRimCol.value.set(this.atm.rim);
        part.u.uRevealOn.value = n === 'logo' ? 1 : 0;
      }
    }
  }

  animPNG(n, t, o = {}) {
    const c = this.cards[n], AN = PNG_ANIM[n];
    if (!c || !c.anim || !AN) return;
    const U = c.anim;
    const tw = (ph, per = 3.1) => { const x = ((t + ph) % per) / per; return x < 0.07 ? Math.sin(x / 0.07 * Math.PI * 2) * (1 - x / 0.07) : 0; }; // sacudida rápida
    AN.zones.forEach((z, i) => {
      let a = 0;
      if (z.kind === 'head') a = (Math.sin(t * 0.8 + 0.6) * 0.6 + Math.sin(t * 1.9) * 0.2) * z.amp + (o.headTilt || 0);
      else if (z.kind === 'earL') a = (tw(0.3) * 0.9 + Math.sin(t * 1.3) * 0.15) * z.amp;
      else if (z.kind === 'earR') a = -(tw(1.6) * 0.9 + Math.sin(t * 1.2 + 1) * 0.15) * z.amp;
      else if (z.kind === 'tail') a = (Math.sin(t * 1.5) * 0.8 + Math.sin(t * 3.1 + 1.3) * 0.2) * z.amp;
      else if (z.kind === 'wingL') a = -(Math.sin(t * 1.7) * 0.7 + 0.3) * z.amp * (o.wing ?? 1);
      else if (z.kind === 'wingR') a = (Math.sin(t * 1.7) * 0.7 + 0.3) * z.amp * (o.wing ?? 1);
      U.uRp.value[i].z = a;
    });
    U.uBr.value.w = Math.sin(t * 1.6) * AN.breath.a;
  }
  hideCard(n) { const c = this.cards[n]; if (!c) return; c.main.m.visible = false; if (c.refl) c.refl.m.visible = false; }

  // emisores de partículas según el ambiente del plano
  emit(dt, t, name, center) {
    const A = ATM[name]; if (!A) return;
    const cx = center ? center.x : 0, cz = center ? center.z : 0;
    const R = (a, b) => a + Math.random() * (b - a);
    const rate = (key, perSec, fn) => { this.emitAcc[key] = (this.emitAcc[key] || 0) + dt * perSec; while (this.emitAcc[key] >= 1) { this.emitAcc[key]--; fn(); } };
    const col = (h) => C(h);
    for (const e of A.emit) {
      if (e === 'dust') rate('dust', 40, () => this.glow.spawn([cx + R(-14, 14), R(0, 14), cz + R(-10, 12)], [R(-0.2, 0.2), R(-0.05, 0.25), R(-0.1, 0.1)], col(Math.random() < 0.5 ? '#cfe0ff' : '#ffe0c0'), R(0.15, 0.4), R(0.04, 0.09), R(4, 8), 1));
      if (e === 'bolts' && Math.random() < dt * 1.5) for (let k = 0; k < 6; k++) this.glow.spawn([cx + R(-3, 3), R(5, 10), cz + R(-1, 1)], [R(-3, 3), R(-3, 3), R(-1, 1)], col(Math.random() < 0.5 ? '#6ab0ff' : '#ffe060'), 0.9, R(0.05, 0.1), R(0.2, 0.5), 3);
      if (e === 'bubbles') rate('bub', 70, () => this.glow.spawn([cx + R(-10, 10), R(-1, 2), cz + R(-6, 8)], [R(-0.2, 0.2), R(1.2, 3), R(-0.2, 0.2)], col('#9ae0ff'), R(0.25, 0.6), R(0.06, 0.16), R(4, 7), 1));
      if (e === 'sand') rate('sand', 150, () => this.glow.spawn([cx + R(10, 16), R(0, 11), cz + R(-6, 7)], [R(-11, -6), R(-0.5, 0.6), R(-0.5, 0.5)], col(Math.random() < 0.7 ? '#ffc070' : '#d090ff'), R(0.12, 0.32), R(0.025, 0.06), R(2.2, 3.5), 0));
      if (e === 'wind') rate('wind', 120, () => this.glow.spawn([cx + R(-14, -9), R(0, 13), cz + R(-5, 8)], [R(12, 18), R(1, 3), 0], col('#fff4d0'), R(0.12, 0.3), R(0.03, 0.05), R(1.3, 2), 0));
      if (e === 'gold') rate('gold', 90, () => this.glow.spawn([cx + R(-6, 6), R(0, 3), cz + R(-3, 4)], [R(-0.6, 0.6), R(2, 4.5), R(-0.4, 0.4)], col(Math.random() < 0.5 ? '#ffd060' : '#fff0a0'), R(0.5, 0.9), R(0.04, 0.09), R(2.5, 4), 1));
      if (e === 'snow') rate('snow', 110, () => this.glow.spawn([cx + R(-12, 12), R(9, 15), cz + R(-6, 8)], [R(-0.6, 0.6), R(-1.6, -0.7), R(-0.3, 0.3)], col('#e8f4ff'), R(0.5, 0.9), R(0.04, 0.09), R(6, 9), 1));
      if (e === 'petals') rate('pet', 45, () => this.glow.spawn([cx + R(-12, 2), R(8, 14), cz + R(-5, 7)], [R(0.5, 1.6), R(-1.2, -0.5), R(-0.3, 0.3)], col('#ff8ad8'), R(0.55, 0.9), R(0.06, 0.11), R(6, 9), 1));
      if (e === 'leaves') rate('lea', 25, () => this.glow.spawn([cx + R(0, 12), R(1, 8), cz + R(-4, 6)], [R(-1, 0.4), R(-0.3, 0.8), R(-0.3, 0.3)], col('#ff8a2a'), R(0.6, 0.9), R(0.05, 0.1), R(4, 7), 4));
      if (e === 'sparks') rate('spk', 60, () => this.glow.spawn([cx + R(-6, 6), R(0, 2), cz + R(-3, 4)], [R(-1, 1), R(1.5, 4), R(-0.5, 0.5)], col(Math.random() < 0.6 ? '#ff9a3a' : '#ffd080'), R(0.6, 1), R(0.03, 0.07), R(1.5, 3), 4));
      if (e === 'embers') rate('emb', 200, () => this.glow.spawn([cx + R(-9, 9), R(-0.5, 2), cz + R(-5, 6)], [R(-0.8, 0.8), R(2.5, 6.5), R(-0.6, 0.6)], col(Math.random() < 0.5 ? '#ff6a1a' : (Math.random() < 0.6 ? '#ffb030' : '#fff0a0')), R(0.6, 1), R(0.03, 0.09), R(1.5, 3.2), 4));
      if (e === 'multi') rate('mul', 160, () => { const cs = ['#ff7a2a', '#3ab8ff', '#c070ff', '#ffd060', '#ff6ad0', '#ff4010', '#4a8aff']; this.glow.spawn([cx + R(-22, 22), R(-0.5, 3), cz + R(-12, 6)], [R(-0.5, 0.5), R(2, 5), R(-0.4, 0.4)], col(cs[(Math.random() * 7) | 0]), R(0.5, 0.9), R(0.04, 0.09), R(2, 3.5), 4); });
      if (e === 'ether') rate('eth', 90, () => { const a0 = Math.random() * 6.28, rr = R(3, 9); this.glow.spawn([cx + Math.cos(a0) * rr, R(0, 12), cz + Math.sin(a0) * rr * 0.6], [-Math.sin(a0) * 2.5, R(-0.3, 0.6), Math.cos(a0) * 1.5], col(Math.random() < 0.6 ? '#cfe0ff' : '#ffe2a8'), R(0.5, 0.9), R(0.03, 0.08), R(2, 4), 1); });
      if (e === 'logo') rate('lg', 80, () => this.glow.spawn([R(-16, 16), R(-2, 3), R(-8, 6)], [R(-0.4, 0.4), R(1, 2.6), R(-0.2, 0.2)], col(Math.random() < 0.65 ? '#5aa8ff' : '#ff9a3a'), R(0.4, 0.8), R(0.03, 0.07), R(3, 5.5), 4));
    }
  }

  burst(center, cols, n = 160, speed = 9, solid = false) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * 1.2, s = speed * (0.4 + Math.random() * 0.8);
      const v = [Math.cos(a) * Math.cos(e) * s, Math.abs(Math.sin(e)) * s * 0.9 + 1.5, Math.sin(a) * Math.cos(e) * s * 0.6];
      if (solid) this.solid.spawn([center.x + (Math.random() - 0.5), center.y, center.z], v, C(cols[k % cols.length]), 0.9, 0.06 + Math.random() * 0.1, 1.2 + Math.random(), 2);
      else this.glow.spawn([center.x, center.y, center.z], v, C(cols[k % cols.length]), 1, 0.04 + Math.random() * 0.07, 0.8 + Math.random() * 1.2, 3);
    }
  }
  dustCloud(center, col, n = 60) {
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, s = 3 + Math.random() * 6; this.solid.spawn([center.x, 0.3 + Math.random() * 0.6, center.z], [Math.cos(a) * s, 0.5 + Math.random() * 1.5, Math.sin(a) * s * 0.5], C(col), 0.35, 0.5 + Math.random() * 0.6, 1.4 + Math.random() * 1.2, 3); }
  }

  /* ---------------- fotograma ---------------- */
  frame(debugT = null, debugDt = null) {
    const now = performance.now() / 1000;
    const dt = debugDt ?? Math.min(0.05, now - this.last); this.last = now;
    let t = debugT ?? (this.score && this.score.ctx.state === 'running' ? this.score.time : now - this.clock0);
    if (t < 0) t = 0;
    if (t >= DUR) { if (debugT == null) this.finish(false); return; }
    this.pollModels();
    this._used3D = false; this.lightK = 1;
    this.withVoya = false; // Voya no aparece en la intro
    const S = this.shotAt(t);
    const cine = this.cine.uniforms;
    cine.uT.value = t;
    // cambio de plano: preparar escena
    if (!this.shot || this.shot.id !== S.id) this.enterShot(S, t);
    this.shot = S;
    const cam = this.cam;
    const P = new THREE.Vector3(), L = new THREE.Vector3();
    let fov = 35, focus = 16, fade = 0, emitName = S.id, center = { x: 0, z: 0 };
    const set = (p0, l0, p1, l1, k) => { P.lerpVectors(new THREE.Vector3(...p0), new THREE.Vector3(...p1), k); L.lerpVectors(new THREE.Vector3(...l0), new THREE.Vector3(...l1), k); };
    const card = (n) => this.cards[n];
    const heroU = (n) => card(n).main.u;
    const k = S.k, lt = S.lt, len = S.t1 - S.t0;
    // fundidos de entrada/salida de cada plano
    const inOut = (fi = 0.35, fo = 0.35) => clamp01(lt / fi) * clamp01((len - lt) / fo);
    switch (S.id) {
      case 'void': {
        set([0, 6, 30], [0, 6, 0], [0, 6.2, 27], [0, 6.3, 0], ease(k));
        fade = 1 - 0.85 * clamp01(lt / 2.5);
        emitName = 'void'; focus = 12;
        break;
      }
      case 'lira': {
        if (this.cards.dona_hd) { center = this.shotDona(lt, len, dt, P, L); focus = P.distanceTo(L); fade = clamp01(1 - lt / 1.2) * 0.4; break; }
        const [fx, fy] = faceXY('lira', card('lira'));
        // 3–7 s: los ojos se encienden en la oscuridad (empuje lento) · 7–10 s: retroceso revelando a Lira
        if (lt < 4.2) set([fx + 0.5, fy + 0.05, 4.4], [fx, fy - 0.05, 0], [fx + 0.1, fy, 3.5], [fx, fy, 0], easeInOut(lt / 4.2));
        else set([fx + 0.1, fy, 3.5], [fx, fy, 0], [1.2, 5.6, 19], [0, 5.2, 0], easeInOut(clamp01((lt - 4.2) / 2.6)));
        const u = heroU('lira');
        u.uExp.value = clamp01((lt - 0.2) / 2.4) * clamp01((len - lt) / 0.5);
        card('lira').refl.u.uExp.value = u.uExp.value;
        u.uSweep.value = -0.4 + clamp01((lt - 0.3) / 2.6) * 1.6;
        u.uSweepCol.value.set('#9ad0ff');
        const zap = Math.max(Math.exp(-Math.pow((lt - 2.5) * 9, 2)), Math.exp(-Math.pow((lt - 4.5) * 9, 2)));
        u.uRim.value = 0.25 + zap * 1.2;
        this.flash = Math.max(this.flash, zap * 0.12);
        focus = P.distanceTo(L);
        fade = clamp01(1 - lt / 1.2) * 0.4;
        break;
      }
      case 'voya': {
        center = this.shotVoya(lt, len, dt, P, L); focus = P.distanceTo(L); fov = 34;
        break;
      }
      case 'nilo': {
        const cn = this.cards.nilo_hd ? 'nilo_hd' : 'nilo';
        if (cn === 'nilo' && this.is3D('nilo')) { center = this.shotNilo(lt, len, dt, P, L); focus = P.distanceTo(L); break; }
        this.animPNG(cn, lt, { headTilt: 0.04 * Math.sin(clamp01((lt - 2.4) / 1.2) * Math.PI) });
        const [fx, fy] = faceXY(cn, card(cn));
        set([0.6, 1.4, 10], [0.2, 1.6, 0], [0, fy - 0.4, 9.2], [fx, fy, 0], easeInOut(k)); // panorámica vertical: de las botas a la cara
        const u = heroU(cn); u.uExp.value = inOut(0.45, 0.4); card(cn).refl.u.uExp.value = u.uExp.value; u.uRim.value = 0.35;
        u.uSweep.value = 1.6 - k * 2.2; u.uSweepCol.value.set('#7ad8ff');
        focus = 9.5;
        break;
      }
      case 'halley': {
        if (this.is3D('halley')) { center = this.shotBada(lt, len, dt, P, L); focus = P.distanceTo(L); fov = 34; break; }
        set([-8, 5.2, 19], [-1.2, 5.4, 0], [7, 5.6, 17], [0.9, 5.4, 0], easeInOut(k)); // travelling lateral
        const u = heroU('halley'); u.uExp.value = inOut(0.35, 0.35); card('halley').refl.u.uExp.value = u.uExp.value; u.uRim.value = 0.4;
        u.uSweep.value = -0.5 + k * 2.2; u.uSweepCol.value.set('#ffc080');
        focus = 18;
        break;
      }
      case 'ambar': {
        const ca = this.cards.ambar_hd ? 'ambar_hd' : 'ambar';
        if (ca === 'ambar' && this.is3D('ambar')) { center = this.shotAmbar(lt, len, dt, P, L); focus = P.distanceTo(L); fov = 36 - k * 3; break; }
        this.animPNG(ca, lt, { wing: 1 + 0.6 * Math.exp(-lt * 1.5) });
        set([0, 0.7, 22], [0, 6.4, 0], [0.6, 2.8, 13], [-0.2, 7.8, 0], easeOut(k)); // contrapicado heroico
        fov = 35 - k * 3;
        const u = heroU(ca); u.uExp.value = inOut(0.35, 0.35); card(ca).refl.u.uExp.value = u.uExp.value; u.uRim.value = 0.45;
        u.uSweep.value = -0.4 + k * 2; u.uSweepCol.value.set('#fff0b0');
        focus = 14;
        break;
      }
      case 'kyra': {
        if (this.is3D('kyra')) { center = this.shotKyra(lt, len, dt, P, L); focus = P.distanceTo(L); break; }
        const a = -0.3 + 0.6 * easeInOut(k), d = 15.5 - k * 2; // cámara envolvente
        set([Math.sin(a) * d, 6.2, Math.cos(a) * d], [0, 6.0, 0], [Math.sin(a) * d, 6.2, Math.cos(a) * d], [0, 6.0, 0], 0);
        card('kyra').main.m.rotation.y = a * 0.85; card('kyra').refl.m.rotation.y = a * 0.85; // el personaje sigue de frente a la cámara
        const u = heroU('kyra'); u.uExp.value = inOut(0.35, 0.3); card('kyra').refl.u.uExp.value = u.uExp.value; u.uRim.value = 0.4;
        u.uSweep.value = 1.5 - k * 2; u.uSweepCol.value.set('#ffd0f0');
        focus = d;
        break;
      }
      case 'jago': {
        const cj = this.cards.jago_hd ? 'jago_hd' : 'jago';
        if (cj === 'jago' && this.is3D('jago')) { center = this.shotJago(lt, len, dt, P, L); focus = P.distanceTo(L); fov = 36 - 4 * clamp01((lt - 1) / 2); break; }
        this.animPNG(cj, lt);
        set([0.4, 4.6, 9.5], [0, 6.4, 0], [0, 6.0, 15], [0, 6.0, 0], easeOut(clamp01(lt / 1.6))); // impacto: el líder llega y la cámara retrocede
        this.shake = Math.max(this.shake * Math.exp(-dt * 4), 0);
        const u = heroU(cj); u.uExp.value = clamp01(lt / 0.12) * clamp01((len - lt) / 0.3); card(cj).refl.u.uExp.value = u.uExp.value;
        u.uRim.value = 0.5; u.uSweep.value = -0.3 + clamp01(lt / 1.4) * 1.8; u.uSweepCol.value.set('#ffb070');
        focus = P.distanceTo(L);
        break;
      }
      case 'kairo': {
        if (this.is3D('kairo')) { center = this.shotKairo(lt, len, dt, P, L); focus = P.distanceTo(L); fov = 38 - 5 * clamp01((lt - 2) / 1); break; }
        const kk = easeOut(clamp01(lt / 1.2));
        set([-10, 5.4, 13], [-4, 6.5, 0], [0.8, 6.2, 12.5], [0.3, 6.8, 0], kk); // barrido rápido que se frena sobre Kairo
        set([P.x, P.y, P.z], [L.x, L.y, L.z], [0.6, 6.6, 10.5], [0.3, 7.2, 0], easeInOut(clamp01((lt - 1.2) / (len - 1.2))) * 0.6);
        const u = heroU('kairo'); u.uExp.value = inOut(0.15, 0.25) * 0.8; card('kairo').refl.u.uExp.value = u.uExp.value; // sus llamas ya son muy luminosas
        u.uRim.value = 0.55 + 0.25 * Math.sin(t * 23) * Math.sin(t * 7); u.uSweep.value = 1.6 - clamp01(lt / 1.6) * 2.2; u.uSweepCol.value.set('#ffd080');
        focus = 12;
        break;
      }
      case 'montage': {
        const ord = this.is3D('voya') ? [...ORDER, 'voya'] : ORDER, cutL = len / ord.length;
        const i = Math.min(ord.length - 1, Math.floor(lt / cutL)), n = ord[i], sub = (lt - i * cutL) / cutL;
        if (i !== this.cut) { this.cut = i; this.setAtmosphere(n); this.showOnly([n]); if (this.is3D(n)) this.hideCard(n); this.flash = 0.55; this.glow.clear(); }
        if (this.is3D(n)) {
          this.put3D(n, 0, 0, 0, -0.15, { speed: 0 }, (B, rot) => this.life3D(B, rot, t, { look: 0.6, tail: 0, arm: ARMS[n] || 0 }));
          const hd = this.head3D(n); this.focus3 = new THREE.Vector3(0, hd.y, 0);
          set([hd.x + 0.6, hd.y - 0.2, hd.z + 7], [hd.x, hd.y + 0.2, hd.z], [hd.x + 0.25, hd.y, hd.z + 6], [hd.x, hd.y + 0.2, hd.z], sub);
          emitName = n; focus = 4;
          break;
        }
        const [fx, fy] = faceXY(n, card(n));
        set([fx + 0.4, fy - 0.1, 4.6], [fx, fy, 0], [fx + 0.15, fy, 3.9], [fx, fy, 0], sub);
        const u = heroU(n); u.uExp.value = 1; card(n).refl.u.uExp.value = 1; u.uRim.value = 0.5; u.uSweep.value = -2;
        emitName = n; focus = 4.2;
        break;
      }
      case 'lineup': {
        set([-5, 4.6, 35], [-1.4, 4.9, -3], [3.5, 4.9, 34], [0.4, 4.9, -3], easeInOut(k)); // travelling suave ante los siete guardianes (todos a la vista)
        for (const n of LINE) {
          const c = card(n), u = c.main.u;
          u.uExp.value = clamp01(lt / 0.25); c.refl.u.uExp.value = u.uExp.value; u.uRim.value = 0.4;
          u.uSweep.value = -0.6 + clamp01((lt - 1.2) / 1.2) * 2.4; u.uSweepCol.value.set('#ffffff');
          const ry = Math.atan2(P.x - c.main.m.position.x, P.z - c.main.m.position.z) * 0.9;
          c.main.m.rotation.y = ry; c.refl.m.rotation.y = ry;
          const n3 = n === 'ambar_grupo' ? 'ambar' : n;
          if (this.is3D(n3)) { const mp = c.main.m.position; this.put3D(n3, mp.x, 0, mp.z, ry, { speed: 0 }, (B, rot) => this.life3D(B, rot, t + mp.x, { look: 0.35, tail: 0, arm: ARMS[n3] || 0 })); }
        }
        center = { x: 0, z: -4 }; focus = 32; this.focus3 = new THREE.Vector3(0, 4.5, -4); // enfoque en los siete (nítidos)
        fade = clamp01((lt - (len - 0.18)) / 0.18);
        break;
      }
      case 'pause': {
        set([0, 5, 30], [0, 5, 0], [0, 5, 30], [0, 5, 0], 0);
        fade = 1;
        emitName = null;
        break;
      }
      case 'logo': {
        set([0, 5.2, 34], [0, 5.0, 0], [0, 5.0, 27.5], [0, 5.0, 0], easeOut(clamp01(lt / 9)));
        const c = card('logo'), u = c.main.u;
        u.uReveal.value = -0.05 + easeOut(clamp01(lt / 1.25)) * 1.12;
        u.uExp.value = 1;
        u.uRim.value = 0.3 + Math.exp(-lt * 2) * 1.2;
        u.uFlash.value = Math.exp(-lt * 3.5) * 0.25;
        u.uGlint.value = lt > 3 ? -0.4 + ((lt - 3.3) % 3) * 0.75 : -2;
        this.raysU.uI.value = clamp01(lt / 0.6) * (0.55 + Math.exp(-lt * 1.5) * 1.5);
        this.raysU.uT.value = t;
        this.rays.rotation.z = lt * 0.03;
        const rk = clamp01(lt / 1.4);
        this.ring.scale.setScalar(1 + rk * 26); this.ring.material.opacity = (1 - rk) * 0.85 * (lt < 1.4 ? 1 : 0);
        cine.uStreak.value = Math.exp(-lt * 2.2) * 1.4 + 0.12;
        fade = clamp01((lt - 9.3) / 1.4);
        focus = 30; emitName = 'logo';
        this.bgU.uKeyI.value = 0.4 + Math.exp(-lt * 1.2) * 1.6 + 0.15 * Math.sin(lt * 1.3);
        break;
      }
      default: break;
    }
    // planos con modelo 3D en pantallas estrechas (móvil en vertical): la cámara se aleja para que quepa el personaje
    if (this._used3D && cam.aspect < 1.5) { const kd = Math.min(3, 1.6 / cam.aspect); P.sub(L).multiplyScalar(kd).add(L); }
    // temblor de cámara
    if (this.shake > 0.001) { P.x += (Math.random() - 0.5) * this.shake; P.y += (Math.random() - 0.5) * this.shake; L.x += (Math.random() - 0.5) * this.shake * 0.5; this.shake *= Math.exp(-dt * 5); }
    // respiración de cámara (cámara al hombro muy sutil)
    P.x += Math.sin(t * 0.7) * 0.04; P.y += Math.sin(t * 0.53) * 0.03;
    cam.position.copy(P); cam.lookAt(L);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // fondo, haces, niebla y suelo
    this.bgU.uT.value = t; this.bgU.uOff.value.set(P.x * 0.004, P.y * 0.004);
    this.bgU.uLevel.value = S.id === 'pause' ? 0 : 1;
    this.bgU.uModeK.value = S.id === 'montage' ? 0.8 : (this.bgU.uMode.value > 0 ? clamp01(lt / 0.6) * clamp01((len - lt) / 0.3) : 0);
    this.beams.forEach((b) => {
      b.u.uT.value = t;
      b.m.position.set(center.x + (b.k - 1) * 4.5, 14, center.z - 5 - b.k * 1.5);
      b.m.rotation.set(0, 0, (b.k - 1) * 0.22 + Math.sin(t * 0.2 + b.k) * 0.05);
      b.m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(P.x - b.m.position.x, P.z - b.m.position.z)));
    });
    this.fogs.forEach((f) => { f.u.uT.value = t; f.m.position.x = center.x; f.m.position.z = center.z + f.z; });
    this.groundU.uC.value.set(center.x, -center.z);
    // partículas
    if (emitName) this.emit(dt, t, emitName, center);
    this.glow.u.uFocus.value = focus; this.solid.u.uFocus.value = focus;
    this.glow.update(dt, t); this.solid.update(dt, t);
    // destellos y fundidos
    this.flash *= Math.exp(-dt * 7);
    cine.uFlash.value = this.flash;
    cine.uFade.value = Math.max(fade, S.id === 'end' ? 1 : 0);
    if (S.id !== 'logo') cine.uStreak.value *= Math.exp(-dt * 4);
    if (this.three) this.update3D(dt);
    this.composer.render(dt);
  }

  // Pruebas: dibuja el fotograma del segundo t (simulando los segundos anteriores para las partículas)
  async preview(t) {
    if (!this.three) await this.setup();
    this.el.classList.add('show'); this.gate.classList.remove('show');
    this.reset();
    for (let x = Math.max(0, t - 2.5); x < t; x += 1 / 30) this.frame(x, 1 / 30);
    this.frame(t, 1 / 30);
  }

  enterShot(S, t) {
    void t;
    const card = (n) => this.cards[n];
    this.cut = -1;
    this.raysU.uI.value = 0; this.ring.material.opacity = 0;
    this._badaSkid = this._jagLand = this._kPow = this._voyaLand = this._aLand = false; this._kStep = this._nStep = -1; this.springs = {}; this.lit3 = 1;
    const use3D = REAL3D.includes(S.id) && this.is3D(S.id) && !(PNG_SHOT[S.id] && this.cards && this.cards[PNG_SHOT[S.id]]);
    const solo = ['lira', 'voya', 'nilo', 'halley', 'ambar', 'kyra', 'jago', 'kairo'];
    if (S.id === 'void') { this.setAtmosphere('void'); this.showOnly([]); }
    else if (solo.includes(S.id)) {
      this.setAtmosphere(S.id); this.showOnly([S.id]);
      if (use3D && S.id !== 'lira') this.hideCard(S.id); // modelo 3D del juego en lugar de la ilustración (Dona: shotDona)
      if (PNG_SHOT[S.id] && this.cards[PNG_SHOT[S.id]] && S.id !== 'lira') this.showOnly([PNG_SHOT[S.id]]); // ilustración HD animada
      if (S.id !== 'lira') this.flash = Math.max(this.flash, 0.35);
      if (S.id === 'jago' && !use3D) { // el líder cae: impacto, polvo y rocas
        this.shake = 0.9; this.flash = 0.8; this.cine.uniforms.uFlashCol.value.set('#ffd0a0');
        this.dustCloud({ x: 0, z: 0 }, '#6a4a34', 90);
        this.burst({ x: 0, y: 0.5, z: 0 }, ['#4a3a2e', '#6a5040', '#2e241c'], 120, 10, true);
        this.burst({ x: 0, y: 1, z: 0 }, ['#ff9a3a', '#ffd080'], 120, 9);
      } else this.cine.uniforms.uFlashCol.value.set('#ffffff');
      if (S.id === 'kairo' && !use3D) { this.burst({ x: 0, y: 2, z: 0 }, ['#ff6a1a', '#ffb030', '#fff0a0'], 220, 10); this.shake = 0.35; }
    } else if (S.id === 'montage') { this.glow.clear(); }
    else if (S.id === 'lineup') {
      this.setAtmosphere('lineup');
      const xs = [-17.5, -11.2, -5.6, 0, 5.6, 11.2, 16.8], line = LINE;
      const place = {};
      line.forEach((n, i) => { place[n] = { x: xs[i], z: -Math.abs(i - 3) * 0.9 + (n === 'halley' ? 1.2 : 0), s: HERO[n].s }; }); // arco suave: nadie tapa a nadie (Bada, la más pequeña, un paso por delante)
      this.showOnly(line, place);
      for (const n of LINE) if (this.is3D(n === 'ambar_grupo' ? 'ambar' : n)) this.hideCard(n);
      this.flash = 0.6; this.cine.uniforms.uFlashCol.value.set('#ffffff');
      this.glow.clear();
    } else if (S.id === 'pause') { this.showOnly([]); this.glow.clear(); this.solid.clear(); }
    else if (S.id === 'logo') {
      this.setAtmosphere('logo');
      this.showOnly(['logo']);
      this.flash = 1.0; this.cine.uniforms.uFlashCol.value.set('#cfe4ff');
      this.shake = 0.5;
      this.burst({ x: 0, y: 5, z: 0.5 }, ['#8ac8ff', '#ffffff', '#ffb050', '#3a8aff'], 420, 16);
    }
    void card;
  }

  // La intro tiene su PROPIO motor gráfico (imágenes, efectos y destinos de dibujo: ~180 MB). Al terminar se destruye
  // entero; si se vuelve a ver, se crea de nuevo. Dejarlo vivo cerraba la página en el iPhone al entrar en los mundos.
  destroy3D() {
    if (!this.three || !this.r) return;
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    const seen = new Set();
    const drop = (x) => { if (x && x.dispose && !seen.has(x)) { seen.add(x); x.dispose(); } };
    this.scene.traverse((o) => {
      drop(o.geometry);
      for (const m of o.material ? [].concat(o.material) : []) drop(m);
    });
    for (const n in this.tex) drop(this.tex[n]);
    drop(this.scene.environment);
    for (const pass of this.composer.passes) pass.dispose?.();
    this.composer.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
    // un lienzo que perdió su contexto no se puede reutilizar: se pone otro igual en su sitio
    const cv = this.cv.cloneNode(false);
    cv.width = cv.height = 1;
    this.cv.replaceWith(cv);
    this.cv = cv;
    this.r = this.composer = this.scene = this.cam = this.glow = this.solid = null;
    this.tex = {}; this.cards = {}; this.three = false;
  }

  finish(skipped) {
    if (!this.active) return;
    this.playing = false; this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.release3D();
    if (this.score) { this.score.stop(skipped ? 0.4 : 0.2); this.score = null; }
    if (this.wakeAudio) { ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.removeEventListener(n, this.wakeAudio)); this.wakeAudio = null; }
    try { localStorage.setItem('catac7_intro_seen', '1'); } catch (e) { /* */ }
    this.el.classList.add('out');
    setTimeout(() => { if (this.active) return; this.el.classList.remove('show', 'playing', 'out'); this.skipBtn.classList.remove('show'); this.destroy3D(); }, 900);
    if (this.onDone) this.onDone(skipped);
  }
}
