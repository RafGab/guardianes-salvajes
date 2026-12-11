import * as THREE from 'three';
import { terrainH } from './common.js';
import { propModel } from '../props.js';
import { makeRng } from '../utils.js';

/* ======================================================================
   APOCALIA — LO QUE SE VE (la física está en apocalia.js)
   · el modelo del mundo con sus propias luces encendidas (las ventanas y grietas rojas y naranjas de su textura brillan)
   · el ANILLO flotante girando muy despacio y, en su centro, el OJO VIGILANTE (ojo.glb): sigue a los héroes cuando
     pasan cerca, como si el planeta estuviera vivo; cuando no hay nadie, vigila el horizonte
   · el ABISMO DE ENERGÍA bajo la isla, restos flotantes y rascacielos derrumbados en el vacío
   · la barrera de energía del borde (los sólidos invisibles que impiden caer), humo y brasas en los incendios
   · dos escaleras tecnológicas que unen la terraza sur con la plataforma central
   Paleta: negro volcánico, gris metal, rojo y naranja incandescentes, violeta cósmico, azul eléctrico.
   ====================================================================== */

const COL = { red: 0xff3a24, orange: 0xff8a2a, purple: 0x9a4cff, blue: 0x3aa8ff, metal: 0x4a4e58, black: 0x1c1a20 };

// las zonas rojas/naranjas de la textura del propio modelo (ventanas, lava, señales) emiten su color, con un pulso lento
// grade: la piedra clara del modelo pasa a metal gris oscuro con manchas de hollín negro volcánico (la catástrofe)
function lightUp(mat, uT, k, grade = false) {
  const m = mat.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = uT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uT; varying vec3 vWp;
        float aH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float aN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(aH(i), aH(i+vec2(1,0)), f.x), mix(aH(i+vec2(0,1)), aH(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${grade ? `{
          vec3 c = diffuseColor.rgb;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          float mx = max(c.r, max(c.g, c.b));
          float sat = (mx - min(c.r, min(c.g, c.b))) / max(mx, 1e-3);
          // lo claro y poco saturado (piedra blanca, calles) pasa a metal gris; los colores vivos (luces, cristales) se conservan
          float pale = smoothstep(0.3, 0.7, l) * (1. - smoothstep(0.18, 0.45, sat));
          c = mix(c * 0.85, vec3(l) * vec3(0.5, 0.5, 0.56), pale);
          // hollín y quemaduras en manchas (negro volcánico)
          float n = aN(vWp.xz * 0.06) * 0.6 + aN(vWp.xz * 0.21) * 0.4;
          c = mix(c, c * vec3(0.2, 0.17, 0.18), smoothstep(0.52, 0.72, n) * 0.85);
          diffuseColor.rgb = c;
        }` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float warm = c.r - max(c.g * 0.85, c.b);
          float m = smoothstep(0.16, 0.42, warm) * smoothstep(0.25, 0.6, c.r);
          float cool = c.b - max(c.r, c.g * 0.9);
          float mb = smoothstep(0.14, 0.4, cool) * smoothstep(0.3, 0.7, c.b);
          float pulse = 0.8 + 0.2 * sin(uT * 1.7 + vViewPosition.x * 0.05);
          totalEmissiveRadiance += c * (m * ${k.toFixed(2)} * pulse + mb * ${(k * 0.6).toFixed(2)});
        }`);
  };
  m.customProgramCacheKey = () => 'apocLit' + k + (grade ? 'g' : '');
  return m;
}

// el abismo de energía (también bajo la arena del Leviatán): venas violetas y azules y un núcleo rojo y naranja en (cx, cz)
export function abyssMaterial(uT, cx = 0, cz = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uT, uFog: { value: new THREE.Color(0x5a3050) }, uC: { value: new THREE.Vector2(cx, cz) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uT; uniform vec3 uFog; uniform vec2 uC; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= .5; } return s; }
      void main(){
        vec2 p = vW.xz * 0.012;
        float d = length(vW.xz - uC);
        float f1 = fbm(p + vec2(uT * 0.02, -uT * 0.015));
        float f2 = fbm(p * 2.2 - vec2(uT * 0.03, uT * 0.01) + f1);
        float vein = pow(1. - abs(f2 * 2. - 1.), 14.);            // venas finas de energía
        float vein2 = pow(1. - abs(fbm(p * 4.3 + f2 + uT * 0.04) * 2. - 1.), 22.);
        vec3 base = mix(vec3(0.05, 0.02, 0.09), vec3(0.16, 0.05, 0.22), f1);
        vec3 col = base + vec3(0.55, 0.22, 1.0) * vein * 0.9 + vec3(0.2, 0.62, 1.0) * vein2 * 0.8;
        // bajo la isla, el núcleo de energía rojo y naranja que la sostiene
        float core = exp(-d * d / 9000.);
        col += vec3(1.0, 0.28, 0.12) * core * (0.35 + 0.15 * sin(uT * 0.8)) + vec3(1., 0.5, 0.15) * core * vein * 0.9;
        float fogK = 1. - exp(-pow(max(d - 150., 0.) * 0.0045, 2.));
        gl_FragColor = vec4(mix(col, uFog * 0.55, fogK), 1.);
        #include <colorspace_fragment>
      }`,
    depthWrite: true,
  });
}

// zona del avión junto al portal (x, z en metros; y mínima = por encima del suelo de la plataforma, que está a ≈4 m)
export const AVION = { x0: -82, x1: -56, z0: -20, z1: 10.5, y0: 4.35 };
export const AVION_N = { x0: -78, x1: -58, z0: -32, z1: -19.9, y0: 5.5 };
// rocas pegadas a la malla que rodean el portal de rescate (estorbaban el paso): solo se quitan las que están sobre el suelo
export const ROCAS_PORTAL = { x0: -84, x1: -62, z0: 10.6, z1: 33, y0: 4.7 };
function cullZone(mesh, Z) {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
  if (!idx) return;
  const m = mesh.matrixWorld, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const src = idx.array, keep = [];
  for (let i = 0; i < src.length; i += 3) {
    a.fromBufferAttribute(pos, src[i]).applyMatrix4(m); b.fromBufferAttribute(pos, src[i + 1]).applyMatrix4(m); c.fromBufferAttribute(pos, src[i + 2]).applyMatrix4(m);
    const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
    if (x > Z.x0 && x < Z.x1 && z > Z.z0 && z < Z.z1 && y > Z.y0) continue;
    keep.push(src[i], src[i + 1], src[i + 2]);
  }
  if (keep.length === src.length) return;
  g.setIndex(new THREE.BufferAttribute(src instanceof Uint32Array ? Uint32Array.from(keep) : Uint16Array.from(keep), 1));
}

export function createApocaliaFX(scene, K, D, { safe, onIsland }) {
  const R = makeRng(4417), rr = (a, b) => a + R.next() * (b - a);
  const root = new THREE.Group(); root.name = 'apocalia'; scene.add(root);
  const uT = { value: 0 };
  const ticks = [];

  /* ---------- 1. el modelo del mundo ---------- */
  const world = D.glb.scene.clone(true); // (copia: el mundo se puede reconstruir al reintentar sin perder el anillo)
  let ring = null;
  world.traverse((o) => {
    if (o.name === 'anillo') ring = o;
    if (!o.isMesh) return;
    o.material = lightUp(o.material, uT, o.name === 'anillo' || (o.parent && o.parent.name === 'anillo') ? 1.6 : 1.1, true);
    o.receiveShadow = true;
    o.castShadow = o.name !== 'roca';
    o.frustumCulled = true;
  });
  root.add(world);
  world.updateMatrixWorld(true);
  // el AVIÓN grande que quedaba pegado a la malla de la ciudad junto al portal de rescate (estorbaba el paso y la vista): se
  // le quitan los triángulos que quedan sobre el suelo de esa zona; el suelo y todo lo demás de la malla se quedan como estaban
  world.traverse((o) => { if (o.isMesh && o.name === 'ciudad') { cullZone(o, AVION); cullZone(o, ROCAS_PORTAL); } });
  // el suelo bajo el avión no estaba modelado (se veía el reverso de la malla): se cubre con una losa de cubierta del mismo tono
  { const deck = new THREE.Mesh(new THREE.BoxGeometry(AVION.x1 - AVION.x0, 0.3, AVION.z1 - AVION.z0), new THREE.MeshStandardMaterial({ color: 0x4a4672, roughness: 0.9, metalness: 0.1 }));
    deck.position.set((AVION.x0 + AVION.x1) / 2, 3.9, (AVION.z0 + AVION.z1) / 2); deck.receiveShadow = true; root.add(deck); }

  // el anillo gira sobre su centro, muy despacio (no toca el suelo: no bloquea a nadie)
  const ringPivot = new THREE.Group();
  ringPivot.position.set(D.ring.x, D.ring.y, D.ring.z);
  root.add(ringPivot); ringPivot.updateMatrixWorld(true);
  if (ring) ringPivot.attach(ring);
  ticks.push((dt) => { ringPivot.rotation.y += dt * 0.025; });

  /* ---------- 2. el OJO VIGILANTE ---------- */
  const EYE_H = 15, eyeC = new THREE.Vector3(D.ring.x, D.ring.y + 3, D.ring.z);
  const eye = new THREE.Group(); eye.position.copy(eyeC); root.add(eye);
  const eyeModel = propModel('ojo');
  if (eyeModel) {
    eyeModel.scale.setScalar(EYE_H);
    eyeModel.position.y = -EYE_H * 0.5; // el centro del ojo en el pivote
    eyeModel.traverse((o) => { if (o.isMesh) { o.material = lightUp(o.material, uT, 1.4); o.castShadow = false; } });
    eye.add(eyeModel);
  } else {
    console.warn('Apocalia: no se encontró el modelo ojo.glb; el ojo vigilante no se muestra');
  }
  // halo violeta detrás del ojo y luz roja que baña la plaza cuando mira
  const haloTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: COL.purple, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.scale.setScalar(EYE_H * 3.2); halo.position.copy(eyeC); root.add(halo);
  const irisGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: COL.red, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  irisGlow.scale.setScalar(EYE_H * 0.9); root.add(irisGlow);
  const eyeLight = new THREE.PointLight(COL.red, 0, 90, 1.4); root.add(eyeLight);
  const look = new THREE.Vector3(eyeC.x, eyeC.y - 20, eyeC.z + 60), want = new THREE.Vector3(), fwd = new THREE.Vector3();
  const qTo = new THREE.Quaternion(), mtx = new THREE.Matrix4();
  let watch = 0;
  ticks.push((dt, t, cam, player) => {
    const near = player && Math.hypot(player.x - eyeC.x, player.z - eyeC.z) < 78;
    if (near) want.set(player.x, player.y + 1.2, player.z);
    else { const a = t * 0.12; want.set(eyeC.x + Math.cos(a) * 80, eyeC.y - 28, eyeC.z + Math.sin(a) * 80); } // vigila el horizonte
    watch += ((near ? 1 : 0) - watch) * Math.min(1, dt * 1.5);
    look.lerp(want, Math.min(1, dt * (near ? 2.6 : 0.6)));
    mtx.lookAt(look, eyeC, eye.up); qTo.setFromRotationMatrix(mtx);
    eye.quaternion.slerp(qTo, Math.min(1, dt * 4));
    fwd.set(0, 0, 1).applyQuaternion(eye.quaternion);
    irisGlow.position.copy(eyeC).addScaledVector(fwd, EYE_H * 0.5);
    irisGlow.material.opacity = 0.25 + 0.5 * watch + 0.08 * Math.sin(t * 6);
    eyeLight.position.copy(eyeC).addScaledVector(fwd, EYE_H * 0.9);
    eyeLight.intensity = 30 + 220 * watch;
    halo.material.opacity = 0.4 + 0.15 * Math.sin(t * 0.9) + 0.2 * watch;
  });

  /* ---------- 3. el ABISMO DE ENERGÍA ---------- */
  const abyssMat = abyssMaterial(uT, -8, 4);
  const abyss = new THREE.Mesh(new THREE.CircleGeometry(900, 64).rotateX(-Math.PI / 2), abyssMat);
  abyss.position.y = -72; abyss.renderOrder = -1; root.add(abyss);
  ticks.push(() => { if (scene.fog) abyssMat.uniforms.uFog.value.copy(scene.fog.color); });
  // luz del abismo desde abajo: un contraluz violeta en la roca y los bordes
  const under = new THREE.DirectionalLight(0xb070ff, 0.7); under.position.set(-8, -80, 4); under.target.position.set(-8, 0, 4);
  root.add(under, under.target);

  /* ---------- 4. restos flotantes y rascacielos derrumbados en el vacío ---------- */
  const rockMat = new THREE.MeshStandardMaterial({ color: COL.black, roughness: 0.95, metalness: 0.05, flatShading: true, emissive: 0x3a0a08, emissiveIntensity: 0.6 });
  const N_ROCK = 70, rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), rockMat, N_ROCK);
  const rockData = [];
  const dm = new THREE.Object3D();
  for (let i = 0; i < N_ROCK; i++) {
    const a = rr(0, Math.PI * 2), d = rr(130, 300), s = rr(1, 7);
    rockData.push({ x: -8 + Math.cos(a) * d, z: 4 + Math.sin(a) * d, y: rr(-55, 30), s, sx: rr(0.6, 1.4), sy: rr(0.5, 1.2), rs: rr(-0.15, 0.15), ph: rr(0, 6.28), ry: rr(0, 6.28) });
  }
  rocks.castShadow = false; root.add(rocks);
  // rascacielos rotos: torres de metal con ventanas encendidas, inclinadas y hundidas en el abismo
  const winTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#2a2a32'; g.fillRect(0, 0, 64, 256);
    for (let y = 4; y < 256; y += 10) for (let x = 4; x < 64; x += 10) {
      const r = Math.random(); g.fillStyle = r < 0.12 ? '#ff7a2a' : r < 0.2 ? '#ff3a24' : r < 0.25 ? '#6ab8ff' : '#15151a'; g.fillRect(x, y, 6, 6);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x8a8e98, map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.55 });
  const N_T = 16, towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, N_T);
  for (let i = 0; i < N_T; i++) {
    const a = (i / N_T) * Math.PI * 2 + rr(-0.15, 0.15), d = rr(150, 260), h = rr(40, 90), w = rr(8, 14);
    dm.position.set(-8 + Math.cos(a) * d, -72 + h * 0.35, 4 + Math.sin(a) * d);
    dm.rotation.set(rr(-0.35, 0.35), rr(0, 6.28), rr(-0.35, 0.35)); dm.scale.set(w, h, w * rr(0.7, 1.1)); dm.updateMatrix();
    towers.setMatrixAt(i, dm.matrix);
  }
  root.add(towers);
  ticks.push((dt, t) => {
    for (let i = 0; i < N_ROCK; i++) {
      const r = rockData[i];
      dm.position.set(r.x, r.y + Math.sin(t * 0.3 + r.ph) * 1.5, r.z);
      dm.rotation.set(t * r.rs, r.ry + t * r.rs * 0.7, 0); dm.scale.set(r.s * r.sx, r.s * r.sy, r.s); dm.updateMatrix();
      rocks.setMatrixAt(i, dm.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
  });

  /* ---------- 5. la barrera de energía del borde ---------- */
  {
    const P = D.outline, n = P.length, pos = [], uv = [], idx = [];
    const ys = P.map((_, i) => { let m = -1e9; for (let k = -4; k <= 4; k++) m = Math.max(m, P[(i + k + n) % n][2]); return m; });
    let L = 0;
    for (let i = 0; i <= n; i++) {
      const p = P[i % n], q = P[(i + n - 1) % n];
      if (i) L += Math.hypot(p[0] - q[0], p[1] - q[1]);
      const y = ys[i % n];
      pos.push(p[0], y - 1.2, p[1], p[0], y + 3.2, p[1]); uv.push(L, 0, L, 1);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { uT },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform float uT; varying vec2 vUv;
        void main(){
          float v = vUv.y, fade = smoothstep(0., .25, v) * (1. - smoothstep(.55, 1., v));
          float hex = abs(sin(vUv.x * 1.6 + v * 6.) * sin(vUv.x * 0.9 - v * 5.));
          float scan = smoothstep(.9, 1., sin(vUv.x * 0.08 - uT * 1.4));
          vec3 c = mix(vec3(0.6, 0.3, 1.), vec3(0.25, 0.7, 1.), hex);
          gl_FragColor = vec4(c, fade * (0.16 + 0.22 * hex + 0.45 * scan));
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    root.add(new THREE.Mesh(g, m));
  }

  /* ---------- 6. escaleras tecnológicas (sólidas: peldaños de 0,42 m como máximo) ---------- */
  const stepMat = new THREE.MeshStandardMaterial({ color: COL.metal, metalness: 0.7, roughness: 0.45 });
  const edgeMat = new THREE.MeshBasicMaterial({ color: COL.orange });
  for (const s of D.stairs) {
    // el pie de la escalera se mide sobre la terraza real (a 3 m del muro); si sus peldaños quedaran sobre otro
    // desnivel (la terraza es más corta que la escalera), no se construye: el paso sigue siendo posible trepando
    const lo = terrainH(s.x - s.dx * 3, s.z - s.dz * 3), n = Math.ceil((s.hi - lo) / 0.42), rise = (s.hi - lo) / n;
    const along = s.dx !== 0;
    let fits = n > 0;
    for (let k = 1; k <= n && fits; k++) { const back = s.run * (n - k + 0.5) - 0.5; if (terrainH(s.x - s.dx * back, s.z - s.dz * back) < lo - 0.6) fits = false; }
    if (!fits) continue;
    // (x, z) está al pie del muro; los peldaños bajan alejándose de él
    for (let k = 1; k <= n; k++) {
      const back = s.run * (n - k + 0.5) - 0.5, cx = s.x - s.dx * back, cz = s.z - s.dz * back;
      const top = lo + rise * k, bot = Math.min(lo, terrainH(cx, cz)) - 0.6;
      const hx = along ? s.run / 2 : s.w / 2, hz = along ? s.w / 2 : s.run / 2;
      K.solid(cx - hx, cx + hx, bot, top, cz - hz, cz + hz, 'static');
      const st = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, top - bot, hz * 2), stepMat);
      st.position.set(cx, (top + bot) / 2, cz); st.castShadow = st.receiveShadow = true; root.add(st);
      const e = new THREE.Mesh(new THREE.BoxGeometry(along ? 0.08 : s.w, 0.05, along ? s.w : 0.08), edgeMat);
      e.position.set(cx + s.dx * (s.run / 2 - 0.05), top + 0.02, cz + s.dz * (s.run / 2 - 0.05)); root.add(e);
    }
  }

  /* ---------- 7. humo y brasas sobre los incendios del mundo ---------- */
  const sites = (D.fire || []).map(([x, z]) => [x, terrainH(x, z), z]);
  if (sites.length) {
    const NS = sites.length * 26, sp = new Float32Array(NS * 3), sd = new Float32Array(NS * 2);
    for (let i = 0; i < NS; i++) { const s = sites[i % sites.length]; sp.set([s[0] + rr(-2, 2), s[1], s[2] + rr(-2, 2)], i * 3); sd[i * 2] = rr(0, 1); sd[i * 2 + 1] = rr(0, 1); }
    const mk = (count, size, color, add, speed, height, spread) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(sp.slice(0, count * 3), 3));
      g.setAttribute('aD', new THREE.BufferAttribute(sd.slice(0, count * 2), 2));
      const m = new THREE.ShaderMaterial({
        uniforms: { uT, uC: { value: new THREE.Color(color) } },
        vertexShader: `uniform float uT; attribute vec2 aD; varying float vA;
          void main(){
            float k = fract(aD.x + uT * ${speed.toFixed(3)});
            vec3 p = position + vec3(sin(aD.y * 40. + k * 3.) * ${spread.toFixed(1)} * k + k * 4., k * ${height.toFixed(1)}, cos(aD.y * 33. + k * 2.) * ${spread.toFixed(1)} * k);
            vA = sin(k * 3.1416);
            vec4 mv = modelViewMatrix * vec4(p, 1.);
            gl_PointSize = ${size.toFixed(1)} * (0.6 + k) * 300. / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `uniform vec3 uC; varying float vA;
          void main(){ float r = length(gl_PointCoord - .5); if (r > .5) discard; gl_FragColor = vec4(uC, vA * (1. - r * 2.) * ${add ? '0.9' : '0.32'}); }`,
        transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const p = new THREE.Points(g, m); p.frustumCulled = false; root.add(p);
    };
    mk(NS, 9, 0x3a3038, false, 0.05, 26, 3); // humo oscuro
    mk(NS, 0.5, COL.orange, true, 0.16, 14, 2); // brasas
    for (const s of sites.slice(0, 4)) { const l = new THREE.PointLight(COL.orange, 14, 18, 2); l.position.set(s[0], s[1] + 2, s[2]); root.add(l); }
  }

  /* ---------- 8. pilares tecnológicos junto al refugio (sin tocar su portal) ---------- */
  const pylonMat = new THREE.MeshStandardMaterial({ color: COL.metal, metalness: 0.75, roughness: 0.4 });
  const coreMat = new THREE.MeshBasicMaterial({ color: COL.blue });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, x = safe.x + Math.cos(a) * (safe.r + 3.5), z = safe.z + Math.sin(a) * (safe.r + 3.5), g = terrainH(x, z);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 5, 6), pylonMat); p.position.set(x, g + 2.5, z); p.castShadow = true; root.add(p);
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), coreMat); c.position.set(x, g + 5.6, z); root.add(c);
    ticks.push((dt, t) => { c.rotation.y = t * 1.5 + i; c.position.y = g + 5.6 + Math.sin(t * 2 + i) * 0.15; });
    K.solid(x - 0.5, x + 0.5, g - 1, g + 5, z - 0.5, z + 0.5, 'static');
  }

  /* ---------- 9. red de seguridad: nadie se queda en el abismo ----------
     La barrera del borde ya lo impide al andar, volar o ser empujado; si alguna habilidad (teletransporte, viaje bajo
     tierra…) dejara al héroe fuera de la isla, vuelve al último suelo firme que pisó. */
  const lastGood = new THREE.Vector3(safe.x, safe.y + 0.5, safe.z);
  let goodT = 0;
  ticks.push((dt, t, cam, player) => {
    if (!player || player.y > 45) return; // (arena del jefe, a 60 m)
    goodT -= dt;
    if (player.y > -20 && onIsland && onIsland(player.x, player.z) && Math.abs(player.y - terrainH(player.x, player.z)) < 0.6) {
      if (goodT <= 0) { lastGood.copy(player); goodT = 0.5; }
    } else if (player.y < -38) {
      player.copy(lastGood); player.y += 0.6;
    }
  });

  return {
    root, eye,
    tick(dt, t, cam, player) { uT.value = t; for (const f of ticks) f(dt, t, cam, player); },
  };
}
