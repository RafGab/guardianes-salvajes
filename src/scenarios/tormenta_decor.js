import * as THREE from 'three';
import { CFG, terrainH } from './common.js';
import { M4, unitBox } from '../kit.js';
import { modelBatch, placeModel, halfSize, pieceInfo } from './modelos3d.js';
import { freeSpot, slope } from './mundos_decor.js';

/* ======================================================================
   HURRICANE FORCE · LA TORMENTA SOBRE LA ALDEA COSTERA
   · ROCK.glb: formaciones de roca batidas por el mar en el cabo, en la barra de arena del puerto (al subir la
     marejada quedan como farallones en el agua) y en el pie de las colinas del borde. Sólidas.
   · ARBOL_CAIDO.glb: árboles arrancados por el viento, tumbados en claros de la aldea (sólidos y bajos: se saltan).
   · CASA DEL PANTANO.glb: la casa del manglar en la orilla del caño, con su persona a rescatar en la puerta.
   · Restos del temporal: tablones, chapas y ramas por el suelo (decorado, sin colisión).
   · La pared de nubes del huracán girando en el horizonte y escombros volando a lo lejos, fuera del tablero
     (solo imagen: el viento de juego sigue apagado).
   Todo respeta los senderos, el inicio, el refugio, la arena del jefe y los rescatables.
   ====================================================================== */
const TAU = Math.PI * 2;

export function decorTormenta(K, scene, { swamp, creekC, creekK, riverX, cape, isBlocked, nearRoute, inWater }) {
  const rng = K.rng, rr = (a, b) => a + rng.next() * (b - a);
  const group = new THREE.Group(); group.name = 'tormenta';
  scene.add(group);
  const M = modelBatch();
  const placed = [];                                     // huellas de lo colocado aquí (para no apilar)
  const clashes = (x, z, r) => placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r);
  const ok = (x, z, r, { water = false, maxSlope = 2.5, cand = 5 } = {}) => {
    if (Math.abs(x) > 118 || Math.abs(z) > 118) return false;
    if (!water && inWater(x, z)) return false;
    if (isBlocked(x, z, r) || nearRoute(x, z, r) || clashes(x, z, r)) return false;
    if (Math.abs(x - 2) < r + 4 && z > -96 && z < 70) return false;     // sendero principal hacia el refugio
    if (slope(x, z, r * 0.7) > maxSlope) return false;
    return freeSpot(K, x, z, r, { cand });
  };
  const used = { rock: 0, arbol_caido: 0, casa_pantano: 0 };

  /* ---- ROCK: formaciones de roca ---- */
  const rockAt = (x, z, h, opts = {}) => {
    const r = halfSize('rock', 'roca', h);
    if (r == null || !ok(x, z, r + 0.6, opts)) return false;
    const p = placeModel(K, M, 'rock', 'roca', { x, z, h, ry: rr(0, TAU), sink: h * 0.12, solidK: 0.72, topK: 0.85, tag: 'mundo' });
    if (!p) return false;
    placed.push({ x, z, r }); used.rock++;
    return true;
  };
  if (pieceInfo('rock', 'roca')) {
    // el cabo del faro: rocas grandes alrededor del promontorio, fuera de la torre y la casa del farero
    for (let i = 0, k = 0; i < 120 && k < (K.mobile ? 4 : 7); i++) {
      const a = rr(0, TAU), d = rr(11, 17), x = cape.x + Math.cos(a) * d, z = cape.z + Math.sin(a) * d;
      if (rockAt(x, z, rr(3.2, 5.5), { water: true, maxSlope: 6 })) k++;
    }
    // farallones en la barra de arena del puerto (la marejada los rodea de agua)
    for (let i = 0, k = 0; i < 160 && k < (K.mobile ? 5 : 9); i++) {
      const x = rr(106, 117), z = rr(-80, 104);
      if (Math.abs(z + 30) < 7 || Math.abs(z - 30) < 7 || Math.abs(z) < 16) continue;   // puentes y muelle libres
      if (rockAt(x, z, rr(3.5, 7.5), { water: true, maxSlope: 4 })) k++;
    }
    // rocas al pie de las colinas del borde (oeste, norte y sur) y piedras sueltas en la ladera
    for (let i = 0, k = 0; i < 260 && k < (K.mobile ? 6 : 12); i++) {
      const side = rng.next();
      const x = side < 0.4 ? rr(-112, -92) : rr(-90, 60), z = side < 0.4 ? rr(-100, 100) : (rng.chance(0.5) ? rr(92, 112) : rr(-112, -98));
      if (rockAt(x, z, rr(2.6, 5), { maxSlope: 5 })) k++;
    }
  }

  /* ---- ARBOL_CAIDO: árboles arrancados por el viento ---- */
  const ti = pieceInfo('arbol_caido', 'arbol');
  if (ti) {
    const L = 7.5, h = L / Math.max(ti.w, ti.d);          // ~7,5 m de tronco, escala uniforme
    for (let i = 0, k = 0; i < 300 && k < (K.mobile ? 5 : 10); i++) {
      const x = rr(-90, 58), z = rr(-96, 96);
      if (terrainH(x, z) > 6.5) continue;
      const r = halfSize('arbol_caido', 'arbol', h) + 0.4;
      if (!ok(x, z, r, { maxSlope: 1.4, cand: 4 })) continue;
      const p = placeModel(K, M, 'arbol_caido', 'arbol', { x, z, h, ry: rr(0, TAU), sink: 0.12, solidK: 0.55, topK: 0.7, tag: 'mundo' });
      if (p) { placed.push({ x, z, r }); used.arbol_caido++; k++; }
    }
  }

  /* ---- CASA DEL PANTANO en la orilla del caño (solares reservados por coast.js antes de cabañas y manglares) ---- */
  if (pieceInfo('casa_pantano', 'casa')) {
    const H = 7.5;
    for (const { x, z, side } of swamp || []) {
      const ry = side > 0 ? Math.PI : 0;                  // la puerta mira al caño
      const p = placeModel(K, M, 'casa_pantano', 'casa', { x, z, h: H, ry, sink: 0.3, solidK: 0.8, topK: 0.9, tag: 'building' });
      if (!p) continue;
      placed.push({ x, z, r: Math.max(p.hx, p.hz) }); used.casa_pantano++;
      // persona a rescatar delante de la puerta (hacia el caño), en tierra firme
      const pz = z - side * (p.hz + 2.2);
      if (!inWater(x, pz)) K.cand('street', x, terrainH(x, pz), pz, { zone: 'casa del pantano', type: 'ground' });
      K.buildings.push({ x, z, w: p.hx * 1.6, d: p.hz * 1.6, h: H * 0.9, roofY: p.y + H * 0.9, kind: 'casa del pantano', solid: null, model: 'casa_pantano' });
    }
  }
  M.flush(scene);

  /* ---- restos del temporal: tablones, chapas y ramas por el suelo (sin colisión) ---- */
  const debrisCols = [0x8a6a48, 0x6a4a30, 0x9aa0a4, 0x7a8a8c, 0x4e5a3a];
  for (let i = 0, k = 0; i < 500 && k < (K.mobile ? 40 : 90); i++) {
    const x = rr(-95, 105), z = rr(-100, 100);
    if (inWater(x, z) || isBlocked(x, z, 0.5) || clashes(x, z, 0.5) || Math.abs(x - 2) < 3) continue;
    const g = terrainH(x, z), sheet = rng.chance(0.35);
    K.batch.add(unitBox, 'flat', M4(x, g + 0.02, z, sheet ? rr(1.2, 2) : rr(1.6, 3.2), 0.07, sheet ? rr(0.9, 1.4) : rr(0.18, 0.3), rr(0, TAU), rr(-0.12, 0.12), rr(-0.12, 0.12)), rng.pick(debrisCols));
    k++;
  }

  /* ---- la pared de nubes del huracán y los escombros que vuelan lejos ---- */
  const wall = makeEyewall();
  group.add(wall.mesh);
  const flying = makeFlyingDebris(K.mobile ? 26 : 60, rng);
  group.add(flying.mesh);

  return {
    group, used,
    tick(dt, t) { wall.update(t); flying.update(t); },
  };
}

// pared de nubes del ojo del huracán: un anillo completo de nubes que gira alrededor del tablero, con bandas en espiral
function makeEyewall() {
  const R = 300, H = 170;
  const geo = new THREE.CylinderGeometry(R, R * 0.82, H, 128, 10, true);
  geo.translate(0, H / 2 - 20, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: { uT: { value: 0 }, uLo: { value: new THREE.Color(0x2a3440) }, uHi: { value: new THREE.Color(0x8a98a8) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT; uniform vec3 uLo, uHi; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=.5; } return s; }
      void main(){
        // bandas inclinadas (espiral) que se desplazan: la nube gira y sube
        vec2 p = vec2(vUv.x*34. + vUv.y*6., vUv.y*4.);
        float b = fbm(p + vec2(-uT*0.09, -uT*0.05)) * 0.7 + fbm(p*2.4 + vec2(uT*0.05, -uT*0.11)) * 0.4;
        float band = 0.6 + 0.4 * sin((vUv.x*18. + vUv.y*5. - uT*0.04) * 6.2831);
        float a = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
        a *= 0.5 + 0.5 * b * band;
        vec3 c = mix(uLo, uHi, clamp(b * 0.9 + vUv.y * 0.35, 0., 1.));
        gl_FragColor = vec4(c, clamp(a, 0., 1.) * 0.9);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -1;
  return { mesh, update: (t) => { mat.uniforms.uT.value = t; mesh.rotation.y = t * 0.012; } };
}

// escombros (tablas, chapas, ramas) dando vueltas en el viento del huracán, lejos del tablero (150–230 m)
function makeFlyingDebris(n, rng) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0x3a3a3a, fog: false });
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.frustumCulled = false;
  const items = [];
  for (let i = 0; i < n; i++) items.push({ r: 150 + rng.next() * 80, a: rng.next() * TAU, y: 18 + rng.next() * 55, w: 0.06 + rng.next() * 0.08, s: [1 + rng.next() * 3, 0.15 + rng.next() * 0.3, 0.4 + rng.next() * 1.4], sp: rng.next() * 3, bob: rng.next() * TAU });
  const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const update = (t) => {
    items.forEach((it, i) => {
      const a = it.a + t * it.w;
      P.set(Math.cos(a) * it.r, it.y + Math.sin(t * 0.4 + it.bob) * 6, Math.sin(a) * it.r);
      E.set(t * it.sp, t * it.sp * 0.7, t * it.sp * 0.4);
      Mx.compose(P, Q.setFromEuler(E), S.set(it.s[0], it.s[1], it.s[2]));
      mesh.setMatrixAt(i, Mx);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, update };
}
