import * as THREE from 'three';
import { terrainH } from '../terrain.js';

/* ======================================================================
   KYRA — LAS CUATRO COLAS DE LAS ESTACIONES (sobre el modelo actual, sin cambiar geometría ni rig)
   El modelo trae cuatro cadenas de huesos (tail_pink_1…5, tail_red_…, tail_orange_…, tail_blue_… + _end) y una malla
   propia para las colas (material «kyra_colas»). Esto añade, encima de la animación del GLB:
   1) FÍSICA SECUNDARIA: cada cola tiene su muelle amortiguado (por hueso, de la raíz a la punta, con más retraso y
      flexibilidad hacia la punta) que reacciona a la aceleración, los giros, los saltos y los aterrizajes del cuerpo,
      más un movimiento propio en reposo (frecuencias, fases y amplitudes distintas: nunca se mueven a la vez).
   2) PARTÍCULAS DE SU ESTACIÓN alrededor de cada cola (copos y cristales · motas incandescentes · hojas · pétalos),
      con motas de luz. Siguen a su hueso con retraso (reaccionan a la trayectoria) y, con movimientos rápidos,
      se sueltan formando una estela que cae, sube o se aleja según la estación; luego vuelven a la cola.
      Pools fijos (sin crear objetos durante el juego) y menos partículas en móviles (TAIL_FX).
   3) MATERIAL: brillo de borde del color de cada estación, punta algo más luminosa y pequeños destellos en el
      pelaje, calculados por hueso en el sombreador (los colores de la textura no cambian).
   4) INTERACCIONES poco frecuentes: cuando dos puntas se acercan mezclan sus motas, y en giros bruscos o
      aterrizajes las cuatro puntas destellan a la vez.
   Se aplica después de la animación del GLB y antes de la capa de la cola que lanza un poder (tailFx), que
   sigue mandando cuando Kyra usa un poder.
   ====================================================================== */
const LITE = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 900;
export const TAIL_FX = {
  shapes: LITE ? 5 : 11,       // partículas 3D por cola (copos, ascuas, hojas, pétalos)
  motes: LITE ? 4 : 9,         // motas de luz por cola
  glow: 1,                     // intensidad del brillo del material (0 = apagado)
  physics: 1,                  // intensidad de la física secundaria
};
// identidad de cada cola: color (el de sus poderes), muelle y movimiento propio en reposo
const TAILS = {
  blue:   { season: 'winter', col: 0x6ad0ff, k: 26, z: 0.55, idle: [0.7, 0.05, 1.3], phase: 0.0 },  // invierno: lenta, contenida
  red:    { season: 'summer', col: 0xff5a2a, k: 34, z: 0.42, idle: [1.9, 0.07, 3.1], phase: 1.7 },  // verano: viva, chispeante
  orange: { season: 'autumn', col: 0xffa030, k: 22, z: 0.38, idle: [1.25, 0.09, 2.2], phase: 3.1 }, // otoño: ondula como la brisa
  pink:   { season: 'spring', col: 0xff8ad0, k: 24, z: 0.48, idle: [1.0, 0.08, 1.7], phase: 4.6 }, // primavera: suave, en flor
};
const COLORS = {
  winter: [0xe8f6ff, 0xbfe6ff, 0x8fd2ff, 0xffffff],
  summer: [0xffb02a, 0xff6a1a, 0xffd860, 0xff3a1a],
  autumn: [0xd8742a, 0xc8a02a, 0xe8902a, 0xa84a1a],
  spring: [0xff9ad0, 0xffc0e0, 0xff7ab8, 0xfff0f6],
};
const UP = new THREE.Vector3(0, 1, 0), WHITE = new THREE.Color(1, 1, 1);

// --- formas 3D de las partículas (muy pequeñas, unidad ≈ 1) ---
function flakeGeo() { // copo de nieve de seis brazos
  const s = new THREE.Shape(), n = 6;
  for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, r = i % 2 ? 0.28 : 1; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) s.lineTo(x, y); else s.moveTo(x, y); }
  return new THREE.ShapeGeometry(s);
}
function leafGeo() { // hoja con punta
  const s = new THREE.Shape();
  s.moveTo(0, -1); s.quadraticCurveTo(0.75, -0.2, 0, 1); s.quadraticCurveTo(-0.75, -0.2, 0, -1);
  return new THREE.ShapeGeometry(s, 4);
}
function petalGeo() { // pétalo redondeado con escotadura
  const s = new THREE.Shape();
  s.moveTo(0, -1); s.bezierCurveTo(0.9, -0.5, 0.7, 0.8, 0.18, 1); s.lineTo(0, 0.82); s.lineTo(-0.18, 1); s.bezierCurveTo(-0.7, 0.8, -0.9, -0.5, 0, -1);
  return new THREE.ShapeGeometry(s, 5);
}
const GEOS = { winter: flakeGeo, summer: () => new THREE.IcosahedronGeometry(0.6, 0), autumn: leafGeo, spring: petalGeo };

export function upgradeKyraTails(hero) {
  const B = hero.bones, root = hero.root;
  const tails = [];
  for (const [color, cfg] of Object.entries(TAILS)) {
    const chain = [];
    for (let k = 1; k <= 8; k++) if (B[`tail_${color}_${k}`]) chain.push(B[`tail_${color}_${k}`]);
    if (chain.length < 2) continue;
    const end = B[`tail_${color}_end`] || chain[chain.length - 1];
    // ejes de la cola en el espacio del cuerpo (como la cola del poder): dirección de reposo, alzar y lateral
    const dir = new THREE.Vector3();
    for (let i = 1; i < chain.length; i++) dir.add(chain[i].position);
    if (end !== chain[chain.length - 1]) dir.add(end.position);
    if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
    dir.normalize();
    const lift = new THREE.Vector3().crossVectors(dir, UP);
    if (lift.lengthSq() < 0.05) lift.crossVectors(dir, new THREE.Vector3(0, 0, 1));
    lift.normalize();
    const side = new THREE.Vector3().crossVectors(dir, lift).normalize();
    tails.push({
      color, cfg, chain, end, lift, side,
      st: chain.map(() => ({ a: 0, b: 0, va: 0, vb: 0 })), // ángulos (alzar, lateral) y velocidades de cada hueso
      tip: new THREE.Vector3(), lastTip: new THREE.Vector3(), tipSp: 0, bonesW: chain.map(() => new THREE.Vector3()),
    });
  }
  if (!tails.length) return null;

  /* ---------- material de las colas: borde y punta del color de su estación, destellos en el pelaje ---------- */
  let tailMesh = null;
  root.traverse((o) => { if (o.isSkinnedMesh && o.material && o.material.name === 'kyra_colas') tailMesh = o; });
  const glowU = { uTime: { value: 0 }, uGlow: { value: TAIL_FX.glow } };
  if (tailMesh) {
    const bones = tailMesh.skeleton.bones, N = bones.length;
    const tid = new Float32Array(N).fill(-1), tpos = new Float32Array(N);
    const order = ['blue', 'red', 'orange', 'pink'];
    bones.forEach((b, i) => {
      const m = /^tail_([a-z]+)_(\d+|end)$/.exec(b.name);
      if (!m || !order.includes(m[1])) return;
      tid[i] = order.indexOf(m[1]);
      tpos[i] = m[2] === 'end' ? 1 : Math.min(1, (+m[2] - 1) / 5);
    });
    const mat = tailMesh.material;
    const cols = order.map((c) => new THREE.Color(TAILS[c].col));
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = glowU.uTime; sh.uniforms.uGlow = glowU.uGlow;
      sh.uniforms.uTid = { value: Array.from(tid) }; sh.uniforms.uTpos = { value: Array.from(tpos) };
      sh.uniforms.uSC = { value: cols };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uTid[${N}]; uniform float uTpos[${N}]; uniform vec3 uSC[4]; varying vec3 vSeason; varying float vTip;`)
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>
          vSeason = vec3(0.0); vTip = 0.0;
          for (int k = 0; k < 4; k++) { int bi = int(skinIndex[k]); float w = skinWeight[k]; float id = uTid[bi];
            if (id >= 0.0) { vSeason += uSC[int(id + 0.5)] * w; vTip += uTpos[bi] * w; } }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uGlow; varying vec3 vSeason; varying float vTip;')
        .replace('#include <opaque_fragment>', `{
          vec3 Vd = normalize(vViewPosition);
          float fres = pow(1.0 - clamp(abs(dot(normal, Vd)), 0.0, 1.0), 2.5);
          // gradiente sutil hacia la punta + borde luminoso de su estación (reflejo suave)
          outgoingLight = mix(outgoingLight, outgoingLight * (0.85 + vSeason * 0.4), 0.18 * vTip);
          outgoingLight += vSeason * (fres * 0.45 + vTip * vTip * 0.12) * uGlow;
          #ifdef USE_MAP
            vec2 cell = floor(vMapUv * 420.0);
            float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
            float tw = step(0.992, h) * (0.5 + 0.5 * sin(uTime * (3.0 + h * 9.0) + h * 40.0));
            outgoingLight += (vSeason * 0.7 + 0.3) * tw * 0.9 * uGlow * smoothstep(0.1, 0.6, vTip); // destellos en el pelaje
          #endif
        }
        #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'kyra-colas-estaciones';
    mat.needsUpdate = true;
  }

  /* ---------- partículas: un InstancedMesh por estación + motas de luz (Points) ---------- */
  const sys = [];
  const nS = TAIL_FX.shapes, nM = TAIL_FX.motes;
  const motesN = tails.length * nM;
  const mPos = new Float32Array(motesN * 3), mCol = new Float32Array(motesN * 3), mSize = new Float32Array(motesN);
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3).setUsage(THREE.DynamicDrawUsage));
  mGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3).setUsage(THREE.DynamicDrawUsage));
  mGeo.setAttribute('aSize', new THREE.BufferAttribute(mSize, 1).setUsage(THREE.DynamicDrawUsage));
  const mMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: true,
    vertexShader: 'attribute float aSize; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * 300.0 / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); float a = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vC * a * 1.6, a); }',
  });
  const motes = new THREE.Points(mGeo, mMat);
  motes.frustumCulled = false; motes.renderOrder = 6;
  const tmpC = new THREE.Color(), dummy = new THREE.Object3D();
  tails.forEach((T, ti) => {
    const season = T.cfg.season, palette = COLORS[season];
    const geo = GEOS[season]();
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: season !== 'summer', transparent: true, opacity: season === 'winter' ? 0.92 : 1, depthWrite: season !== 'winter' });
    const inst = new THREE.InstancedMesh(geo, mat, nS);
    inst.frustumCulled = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < nS; i++) { tmpC.setHex(palette[i % palette.length]); inst.setColorAt(i, tmpC); }
    const P = [];
    for (let i = 0; i < nS + nM; i++) {
      const mote = i >= nS;
      P.push({
        mote, idx: mote ? ti * nM + (i - nS) : i, bone: 1 + (i % (T.chain.length)), // a lo largo de la cola
        r: 0.2 + Math.random() * 0.2, th: Math.random() * 6.28, w: (0.8 + Math.random() * 1.6) * (Math.random() < 0.5 ? -1 : 1),
        yo: (Math.random() - 0.5) * 0.12, vyo: (Math.random() - 0.5) * 0.05, size: 0.5 + Math.random() * 0.7,
        p: new THREE.Vector3(), v: new THREE.Vector3(), free: false, life: 0, age: 0, fade: 0,
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6), spin: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6),
        col: palette[i % palette.length], init: false,
      });
    }
    sys.push({ T, season, inst, P, palette });
  });

  /* ---------- estado del cuerpo (para la física) ---------- */
  const body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), yaw: 0, yawRate: 0, init: false, air: false, flashT: 0, mixT: 0, scale: 1 };
  const q = new THREE.Quaternion(), e = new THREE.Euler(), tmp = new THREE.Vector3(), lv = new THREE.Vector3();
  let parent = null;

  function attach() {
    const want = root.parent;
    if (want === parent) return;
    for (const s of sys) { if (s.inst.parent) s.inst.parent.remove(s.inst); if (want) want.add(s.inst); }
    if (motes.parent) motes.parent.remove(motes);
    if (want) want.add(motes);
    parent = want;
  }

  // -------- física secundaria de una cola (muelles por hueso) --------
  function tailPhysics(T, dt, t, fx, drive) {
    const c = T.cfg, n = T.chain.length;
    const [f, amp, f2] = c.idle;
    const idleA = (Math.sin(t * f + c.phase) * 0.6 + Math.sin(t * f2 * 0.73 + c.phase * 1.9) * 0.4) * amp;
    const idleB = (Math.sin(t * f * 0.81 + c.phase * 2.3) * 0.6 + Math.sin(t * f2 * 0.57 + c.phase) * 0.4) * amp;
    for (let i = 0; i < n; i++) {
      const s = T.st[i], w = i / Math.max(1, n - 1);
      // objetivo: el del cuerpo para la raíz; cada hueso sigue al anterior (onda que se propaga hacia la punta)
      const prev = i ? T.st[i - 1] : null;
      const ta = (prev ? prev.a * 0.82 : drive.a) + idleA * (0.4 + 0.6 * w) * (1 - drive.run * 0.5);
      const tb = (prev ? prev.b * 0.82 : drive.b) + idleB * (0.4 + 0.6 * w);
      const k = c.k * (1 - 0.45 * w), z = c.z * (1 - 0.35 * w), cd = 2 * z * Math.sqrt(k);  // la punta: más blanda y elástica
      s.va += (k * (ta - s.a) - cd * s.va) * dt; s.vb += (k * (tb - s.b) - cd * s.vb) * dt;
      s.a += s.va * dt; s.b += s.vb * dt;
      s.a = THREE.MathUtils.clamp(s.a, -0.55, 0.6); s.b = THREE.MathUtils.clamp(s.b, -0.55, 0.55);
      fx.rot(T.chain[i], T.lift.x, T.lift.y, T.lift.z, s.a * TAIL_FX.physics);
      fx.rot(T.chain[i], T.side.x, T.side.y, T.side.z, s.b * TAIL_FX.physics);
    }
  }

  // -------- partículas de una estación --------
  function particles(S, dt, t, visible) {
    const T = S.T, season = S.season, inst = S.inst;
    inst.visible = visible;
    const fast = T.tipSp > 2.2 * body.scale;  // movimiento rápido de la cola → estela
    for (const P of S.P) {
      const bw = T.bonesW[Math.min(P.bone, T.bonesW.length - 1)];
      if (!P.init) { P.p.copy(bw); P.init = true; P.fade = Math.random(); }
      if (!P.free) {
        // ÓRBITA irregular alrededor de su hueso (radio, velocidad y altura distintas; suben o bajan despacio)
        P.th += P.w * dt * (season === 'summer' ? 1.6 : 1);
        P.yo += P.vyo * dt; if (Math.abs(P.yo) > 0.09) P.vyo *= -1;
        const r = P.r * body.scale * (1 + 0.25 * Math.sin(t * 1.3 + P.th));
        tmp.set(bw.x + Math.cos(P.th) * r, bw.y + P.yo * body.scale + (season === 'summer' ? 0.04 * body.scale * Math.sin(t * 3 + P.th) : 0), bw.z + Math.sin(P.th) * r);
        // la sigue con retraso: reacciona a la trayectoria de la cola
        const kf = 1 - Math.exp(-(P.mote ? 7 : 5) * dt);
        lv.copy(P.p);
        P.p.lerp(tmp, kf);
        P.v.copy(P.p).sub(lv).divideScalar(Math.max(dt, 1e-3));
        P.fade = Math.min(1, P.fade + dt * 1.5);
        // ESTELA: con la cola en movimiento rápido algunas se sueltan
        if (fast && Math.random() < dt * (P.mote ? 3 : 2.2)) { P.free = true; P.age = 0; P.life = 0.9 + Math.random() * 1.1; P.v.multiplyScalar(0.35); }
        else if (!fast && Math.random() < dt * 0.04) { P.free = true; P.age = 0; P.life = 1.6 + Math.random(); P.v.set(0, 0, 0); } // alguna se aleja sola de vez en cuando
      } else {
        // SUELTA: cada estación a su manera
        P.age += dt;
        const sw = Math.sin(t * 2.4 + P.th);
        if (season === 'winter') { P.v.y += (-0.25 * body.scale - P.v.y) * dt * 2; P.v.x += sw * 0.05 * dt; }           // cae despacio girando
        else if (season === 'summer') { P.v.y += (0.55 * body.scale - P.v.y) * dt * 2.5; P.v.x *= 1 - dt; P.v.z *= 1 - dt; } // sube como el calor
        else if (season === 'autumn') { P.v.y += (-0.18 * body.scale - P.v.y) * dt * 1.5; P.v.x += Math.cos(t * 1.7 + P.th) * 0.25 * dt; P.v.z += sw * 0.25 * dt; } // brisa en remolino
        else { P.v.y += (0.12 * body.scale - P.v.y) * dt * 1.2; P.v.x += sw * 0.15 * dt; P.v.z += Math.cos(t * 1.3 + P.th) * 0.15 * dt; } // pétalos a la deriva
        P.p.addScaledVector(P.v, dt);
        const gy = terrainH(P.p.x, P.p.z) + 0.02;                     // nunca bajo el suelo
        if (P.p.y < gy) { P.p.y = gy; P.v.multiplyScalar(0.3); }
        P.fade = 1 - P.age / P.life;
        if (P.age >= P.life) { P.free = false; P.fade = 0; P.p.copy(bw); } // vuelve a su cola (aparece poco a poco)
      }
      const f = Math.max(0, P.fade);
      if (P.mote) {
        const j = P.idx * 3;
        mPos[j] = P.p.x; mPos[j + 1] = P.p.y; mPos[j + 2] = P.p.z;
        tmpC.setHex(T.cfg.col).lerp(WHITE, 0.35);
        const tw = 0.6 + 0.4 * Math.sin(t * (4 + P.w * 2) + P.th);
        mCol[j] = tmpC.r * f * tw; mCol[j + 1] = tmpC.g * f * tw; mCol[j + 2] = tmpC.b * f * tw;
        mSize[P.idx] = visible ? 0.05 * body.scale * P.size * (0.6 + 0.4 * f) : 0;
      } else {
        P.rot.x += P.spin.x * dt * (P.free ? 1 : 0.5); P.rot.y += P.spin.y * dt; P.rot.z += P.spin.z * dt * (season === 'winter' ? 0.3 : 1);
        const sz = (season === 'summer' ? 0.026 : season === 'winter' ? 0.042 : 0.05) * body.scale * P.size * f;
        dummy.position.copy(P.p); dummy.rotation.copy(P.rot); dummy.scale.setScalar(Math.max(sz, 1e-5));
        dummy.updateMatrix();
        inst.setMatrixAt(P.idx, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
  }

  // emite una mota suelta (interacciones entre estaciones): reutiliza la mota más apagada de esa cola
  function burst(S, at, col, size = 1.4) {
    let best = null;
    for (const P of S.P) if (P.mote && (!best || P.fade < best.fade)) best = P;
    if (!best) return;
    best.free = true; best.age = 0; best.life = 0.7 + Math.random() * 0.5; best.fade = 1;
    best.p.copy(at); best.v.set((Math.random() - 0.5) * 0.4, 0.25, (Math.random() - 0.5) * 0.4).multiplyScalar(body.scale);
    best.size = size; best.colOverride = col;
  }

  return {
    tails,
    update(dt, s, run, fx, t) {
      dt = Math.min(dt, 0.05);
      attach();
      glowU.uTime.value = t;
      // movimiento del cuerpo en el mundo (velocidad, aceleración, giro) → impulsos de las colas
      hero.body.getWorldPosition(tmp);
      hero.body.getWorldQuaternion(q);
      e.setFromQuaternion(q, 'YXZ');
      if (!body.init) { body.pos.copy(tmp); body.yaw = e.y; body.init = true; const h = hero.height || 1.6; body.scale = h / 1.6; }
      const v = lv.copy(tmp).sub(body.pos).divideScalar(Math.max(dt, 1e-3));
      if (v.lengthSq() > 900) v.set(0, 0, 0);                     // teletransporte / cambio de escena: sin latigazo
      body.acc.lerp(tmp.copy(v).sub(body.vel).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-10 * dt));
      body.vel.copy(v);
      hero.body.getWorldPosition(body.pos);
      let dy = e.y - body.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      body.yaw = e.y;
      body.yawRate += (dy / Math.max(dt, 1e-3) - body.yawRate) * (1 - Math.exp(-8 * dt));
      // aceleración en el espacio del cuerpo (adelante / lateral)
      const fwd = Math.sin(e.y) * body.acc.x + Math.cos(e.y) * body.acc.z, lat = Math.cos(e.y) * body.acc.x - Math.sin(e.y) * body.acc.z;
      const air = !s.grounded && !s.swimming;
      const runK = Math.min(1, run / 1.2);
      const drive = {
        run: runK,
        // alzar: bajan hacia atrás al correr (inercia), se elevan en el salto, ceden al acelerar
        a: -0.16 * runK + (air ? (s.vy > 0 ? 0.22 : 0.08) : 0) - THREE.MathUtils.clamp(fwd * 0.012, -0.15, 0.15),
        // lateral: van con retraso respecto al giro y a la aceleración lateral
        b: THREE.MathUtils.clamp(-body.yawRate * 0.07 - lat * 0.01, -0.4, 0.4),
      };
      // ATERRIZAJE: impulso hacia abajo y rebote secundario
      if (body.air && !air && (s.vy || 0) < -3) {
        for (const T of tails) T.st.forEach((st, i) => { st.va -= (1.5 + 0.4 * i) * Math.min(1, -(s.vy || 0) / 12); });
        body.flashT = Math.max(body.flashT, 0.01);
      }
      body.air = air;
      // PATINAJE (velocidad de Kyra): las colas se abren hacia el lado contrario de cada empuje para equilibrarla
      const sk = Math.min(1, hero.skate || 0);
      const sf = Math.min(1, hero.surf || 0);
      if (sk > 0.05) { drive.b += Math.sin(t * 4.2) * 0.22 * sk * (1 - sf); drive.a += 0.08 * sk * (1 - sf); }
      // SURF (Tobogán Arcoíris): colas estiradas hacia atrás, casi horizontales, que solo ceden con la inercia de los giros
      if (sf > 0.01) { drive.a = THREE.MathUtils.lerp(drive.a, -0.24 + (air ? 0.08 : 0), sf); drive.run = THREE.MathUtils.lerp(drive.run, 1, sf); }
      for (const T of tails) tailPhysics(T, dt, t, fx, drive);
      // posiciones en el mundo de los huesos y las puntas (para las partículas)
      root.updateMatrixWorld(true);
      for (const T of tails) {
        T.chain.forEach((b, i) => b.getWorldPosition(T.bonesW[i]));
        T.lastTip.copy(T.tip); T.end.getWorldPosition(T.tip);
        T.tipSp += (T.tip.distanceTo(T.lastTip) / Math.max(dt, 1e-3) - T.tipSp) * (1 - Math.exp(-10 * dt));
        if (T.tipSp > 40) T.tipSp = 0;
      }
      const visible = root.visible && (!tailMesh || tailMesh.visible);
      motes.visible = visible;
      for (const S of sys) particles(S, dt, t, visible);
      // INTERACCIONES (poco frecuentes): puntas que se cruzan mezclan sus motas; giros bruscos o aterrizajes → destello de las cuatro
      body.mixT -= dt;
      if (body.mixT <= 0 && visible) {
        for (let i = 0; i < sys.length && body.mixT <= 0; i++) for (let j = i + 1; j < sys.length; j++) {
          const A = sys[i].T, Bt = sys[j].T;
          if (A.tip.distanceTo(Bt.tip) < 0.16 * body.scale && Math.random() < 0.5) {
            const mid = tmp.copy(A.tip).add(Bt.tip).multiplyScalar(0.5);
            burst(sys[i], mid, Bt.cfg.col); burst(sys[j], mid, A.cfg.col);
            body.mixT = 2.5 + Math.random() * 3;
            break;
          }
        }
      }
      if ((Math.abs(body.yawRate) > 5 || body.flashT > 0) && visible && body.mixT < 1.5) {
        for (const S of sys) burst(S, S.T.tip, 0xffffff, 1.8);
        body.flashT = 0; body.mixT = 2;
      }
      // motas con color mezclado: se pintan después del paso normal
      for (const S of sys) for (const P of S.P) if (P.mote && P.colOverride !== undefined) {
        if (!P.free) { P.colOverride = undefined; P.size = 0.5 + Math.random() * 0.7; continue; }
        const j = P.idx * 3, f = Math.max(0, P.fade);
        tmpC.setHex(P.colOverride);
        mCol[j] = tmpC.r * f * 1.3; mCol[j + 1] = tmpC.g * f * 1.3; mCol[j + 2] = tmpC.b * f * 1.3;
      }
      mGeo.attributes.position.needsUpdate = true; mGeo.attributes.color.needsUpdate = true; mGeo.attributes.aSize.needsUpdate = true;
    },
    dispose() {
      for (const S of sys) { if (S.inst.parent) S.inst.parent.remove(S.inst); S.inst.geometry.dispose(); S.inst.material.dispose(); }
      if (motes.parent) motes.parent.remove(motes);
      mGeo.dispose(); mMat.dispose();
    },
  };
}

/* ======================================================================
   KYRA — PELAJE BLANCO NIEVE (material del cuerpo, sin tocar la textura ni la armadura)
   El pelaje se veía plateado: en la textura es gris claro y el material de Tripo le da brillo metálico. En el
   sombreador, SOLO los píxeles de pelaje (poca saturación y claros) pasan a blanco ártico (conservando su relieve
   de mechones), sin metal y con un acabado mate; la armadura, los ojos y los colores no cambian. Para que no se
   pierda sobre la nieve, el pelaje conserva el sombreado de los mechones y recibe un leve tono cálido en las zonas
   en sombra (la nieve del escenario es azulada), que la separa del fondo sin volverla gris.
   ====================================================================== */
export function snowFur(hero) {
  let body = null;
  hero.root.traverse((o) => { if (o.isSkinnedMesh && o.material && o.material.name !== 'kyra_colas' && !body) body = o; });
  if (!body || !body.material || !body.material.map) return false;
  const mat = body.material;
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nfloat furK = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
          float sat = (mx - mn) / max(mx, 1e-3), lum = dot(c, vec3(0.299, 0.587, 0.114));
          furK = smoothstep(0.38, 0.24, sat) * smoothstep(0.2, 0.4, lum);            // pelaje: gris claro o gris lila (≤ 30 % de saturación); la armadura es mucho más saturada
          float v = clamp(0.82 + (lum - 0.45) * 0.45, 0.55, 0.97);                     // blanco nieve conservando los mechones
          diffuseColor.rgb = mix(c, vec3(v, v * 0.995, v * 0.985), furK);
        }`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - furK;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.82, furK);')
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.0, 0.985, 0.955), furK * (1.0 - smoothstep(0.35, 0.8, dot(outgoingLight, vec3(0.333)))));
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.985, 0.96) * 0.2 * furK; // luz propia suave del pelaje blanco: no se agrisa con la luz azulada de la nieve
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'kyra-pelaje-nieve';
  mat.needsUpdate = true;
  return true;
}
