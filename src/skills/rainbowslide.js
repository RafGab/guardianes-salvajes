import * as THREE from 'three';
import { Skill, lerp, clamp } from './base.js';
import { BUTTON_TIMES, envSpeedMul } from './config.js';
import { Audio3D as audio } from '../audio.js';
import { ui } from '../ui.js';

/* ======================================================================
   KYRA — TOBOGÁN ARCOÍRIS (botón Primavera, UNA pulsación)
   Kyra invoca bajo sus patas una pista de arcoíris y se desliza sobre ella a gran velocidad. NO hay tabla ni
   ningún objeto: los pies apoyan directamente en la superficie mágica.
   · VELOCIDAD Y DURACIÓN: las del botón VELOCIDAD (mismo temporizador del jugador, speedBoost; misma duración
     BUTTON_TIMES.velocidad × hábitat y mismo multiplicador que el impulso normal de Kyra). Al acabar, el propio
     impulso decae poco a poco (sin frenazos) y la pista deja de crecer.
   · PISTA: se genera en tiempo real. Delante de Kyra se proyecta un tramo que se va formando; bajo sus patas
     queda la pista, que sigue el terreno y su trayectoria; lo que queda atrás brilla un momento y se desvanece.
   · CUERPO: postura de snowboard (de medio lado, rodillas flexionadas, brazos abiertos para el equilibrio),
     inclinación hacia el giro y pequeños ajustes de equilibrio sincronizados con la velocidad real.
   Fases: aparición → deslizamiento → desaceleración → final (vuelve a su locomoción normal).
   ====================================================================== */
const BANDS = 'vec3 rb(float v){ v = clamp(v, 0.0, 0.999); float i = floor(v * 7.0);' +
  ' if (i < 1.0) return vec3(1.0, 0.18, 0.22); if (i < 2.0) return vec3(1.0, 0.55, 0.1); if (i < 3.0) return vec3(1.0, 0.9, 0.2);' +
  ' if (i < 4.0) return vec3(0.25, 0.9, 0.35); if (i < 5.0) return vec3(0.2, 0.7, 1.0); if (i < 6.0) return vec3(0.35, 0.35, 1.0); return vec3(0.75, 0.35, 1.0); }';
const RAINBOW = [0xff2e38, 0xff8c1a, 0xffe633, 0x40e65a, 0x33b3ff, 0x5a5aff, 0xc05aff];
const MAXP = 150, AHEAD = 9;
// OLAS DE LA PISTA: cada cresta sube suavemente durante WAVE_W metros hasta su altura y termina en un labio corto
// (como una ola que rompe). u = (distancia − cresta) / WAVE_W
const WAVE_W = 3.4;
const waveShape = (u) => (u < -1 || u > 0.3 ? 0 : u < 0 ? 0.5 - 0.5 * Math.cos(Math.PI * (u + 1)) : 1 - (u / 0.3) * (u / 0.3) * (3 - 2 * (u / 0.3)));   // puntos de la pista (cada ~0,3 m) y del tramo que se proyecta delante

// cinta de arcoíris que sigue el suelo (geometría dinámica reutilizada: no crea objetos cada fotograma)
function makeRibbon(scene) {
  const n = MAXP + AHEAD;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), al = new Float32Array(n * 2);
  const idx = [];
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aA', new THREE.BufferAttribute(al, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: { uT: { value: 0 } },
    vertexShader: 'attribute float aA; varying vec2 vUv; varying float vA; void main(){ vUv = uv; vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; varying vec2 vUv; varying float vA; ${BANDS}
      void main(){
        float v = vUv.y, u = vUv.x;
        vec3 c = rb(v);
        float edgeBand = abs(fract(v * 7.0) - 0.5);                         // franjas definidas con un filo de luz entre ellas
        c = mix(c, c * 1.2 + 0.05, smoothstep(0.44, 0.5, edgeBand));
        float shimmer = pow(0.5 + 0.5 * sin(u * 2.2 - uT * 14.0 + v * 3.0), 10.0); // destellos que corren por la pista
        c += mix(c, vec3(1.0), 0.5) * shimmer * 0.3;
        float side = smoothstep(0.0, 0.07, v) * smoothstep(1.0, 0.93, v);     // bordes suaves
        float glowEdge = (1.0 - side) * 0.6;
        gl_FragColor = vec4(c * 0.85 + glowEdge * c * 0.3, (0.9 * side + glowEdge * 0.3) * vA);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  return { mesh, geo, mat, pos, uv, al, dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); } };
}

export class RainbowSlideSkill extends Skill {
  static background = true; // el jugador sigue controlando a Kyra (dirección, salto) y puede usar otros poderes
  begin() {
    const p = this.p, g = this.g;
    if (!p.model || p.fly || p.swimming) return false;
    // MISMA DURACIÓN QUE EL BOTÓN VELOCIDAD (y doble en su hábitat), mismo temporizador del jugador
    const w = g.world;
    this.dur = BUTTON_TIMES.velocidad.act * envSpeedMul(g.hero && g.hero.id, w && w.sc && w.sc.id);
    p.speedBoost(this.dur, this.def.boost, this.def.ramp);
    this.pts = [];                      // { x, y, z, rx, rz, t, d } puntos de la pista ya creada
    this.dist = 0;                      // metros recorridos (coordenada u de la cinta)
    this.ahead = 0;                     // 0 → 1: el tramo de delante se va formando
    this.grow = true;                   // la pista sigue creciendo delante de ella
    this.yawRate = 0; this.lastYaw = p.facing; this.bank = 0; this.dy = 0; this.stance = 0;
    this.crests = []; this.lastCrest = 2.5; this.airK = 0; this.wasAir = false; this.landT = 0; // olas, vuelo y aterrizaje
    this.camD = this.g.chase.distTarget;
    this.ribbon = makeRibbon(g.scene);
    this.track({ kill: () => { this.ribbon.dispose(); if (this.p.model) this.p.model.skate = 0; } });
    this.start();
    return true;
  }
  build() {
    const d = this.def;
    return [
      // APARICIÓN: destello mágico bajo las patas y la superficie se forma bajo ella
      { name: 'aparicion', dur: d.appear, enter: this.enterAppear, tick: (dt, k) => { this.ride(dt, 0.35 + 0.65 * k); this.pose.dy += Math.sin(k * Math.PI) * 0.28; this.pose.rx -= Math.sin(k * Math.PI) * 0.12; } }, // entrada: pequeño salto sobre la pista
      // DESLIZAMIENTO: mientras dura el impulso de velocidad (menos la parte final, en la que decae)
      { name: 'deslizar', dur: Math.max(0.2, this.dur - d.appear - 0.9), tick: (dt) => this.ride(dt, 1) },
      // DESACELERACIÓN: el impulso decae poco a poco, la pista deja de crecer y la postura se relaja
      { name: 'frenar', dur: 0.9, enter: () => { this.grow = false; }, tick: (dt, k) => { this.ride(dt, 1 - k); this.pose.rx -= Math.sin(k * Math.PI) * 0.1; } }, // salida: frena echando el peso atrás
      // FINAL: Kyra ya corre con normalidad; la pista que queda detrás se desvanece
      { name: 'final', dur: d.fadeOut, enter: () => { this.clearBones(); if (this.p.model) this.p.model.skate = 0; }, tick: (dt) => this.updateRibbon(dt, 0) },
    ];
  }
  enterAppear() {
    const p = this.p.pos, g = this.g, gy = this.p.floorY(p.x, p.z, p.y + 0.5);
    RAINBOW.forEach((c, i) => this.vfx.ring(p.x, gy + 0.06, p.z, { r0: 0.2, r1: 1.2 + i * 0.25, dur: 0.45 + i * 0.03, color: c, opacity: 0.75 }));
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; g.fx.sparkle(p.x + Math.cos(a) * 0.5, gy + 0.15, p.z + Math.sin(a) * 0.5, RAINBOW[i % 7], 0.9); }
    this.sfx('shimmer'); this.sfx('chime'); audio.whoosh && audio.whoosh();
    ui.alert('🌈 Tobogán Arcoíris', 900);
    this.pushPoint(true);
    this.setBones((B, dt, t, fx) => this.boardPose(B, dt, t, fx));
  }
  // altura de la pista ondulante a `d` metros del inicio (suma de las crestas cercanas)
  waveY(d) { let y = 0; for (const c of this.crests) y += c.h * waveShape((d - c.d) / WAVE_W); return y; }
  // crea las crestas que van apareciendo por delante (separación y altura variables: nunca un ritmo mecánico)
  growWaves() {
    while (this.lastCrest < this.dist + 14) {
      this.lastCrest += 7 + Math.random() * 3.5;
      this.crests.push({ d: this.lastCrest, h: 0.26 + Math.random() * 0.16, used: false });
    }
    while (this.crests.length && this.crests[0].d < this.dist - 30) this.crests.shift();
  }
  // IMPULSO: al pasar por la cresta, la propia ola la lanza hacia delante y un poco hacia arriba (física real del salto)
  waveLaunch() {
    const p = this.p, sp = Math.hypot(p.vx, p.vz);
    for (const c of this.crests) {
      if (c.used || this.dist < c.d) continue;
      c.used = true;
      if (!p.grounded || sp < 4 || !this.grow) continue;
      const f = this.fwd;
      p.vy = Math.min(5.2, 2.6 + c.h * 4 + sp * 0.06);       // salto pequeño y elegante: depende de la ola y la velocidad
      p.vx += f.x * 2.2; p.vz += f.z * 2.2;                  // empujón hacia delante (sensación de aceleración)
      p.grounded = false; p.support = null;
      // estallido prismático en la cresta: destellos arcoíris, cristales de hielo y un aro de luz
      const q = p.pos, g = this.g;
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; g.fx.sparkle(q.x + Math.cos(a) * 0.4, q.y + 0.2 + c.h, q.z + Math.sin(a) * 0.4, RAINBOW[i % 7], 1.6); }
      for (let i = 0; i < 5; i++) g.fx.iceShard(q.x, q.y + 0.2 + c.h, q.z, 0.7);
      this.vfx.ring(q.x, q.y + 0.08 + c.h, q.z, { r0: 0.3, r1: 1.6, dur: 0.35, color: RAINBOW[(Math.random() * 7) | 0], opacity: 0.7 });
      this.sfx('flap'); this.g.chase.fovKick = Math.max(this.g.chase.fovKick, 3);
    }
  }
  // un paso del deslizamiento; w = intensidad de la postura (0 normal … 1 surfeando)
  ride(dt, w) {
    const p = this.p, m = p.model;
    this.stance = lerp(this.stance, w, 1 - Math.exp(-8 * dt));
    if (m) m.skate = Math.max(m.skate || 0, 0.9 * this.stance); // zancadas casi quietas: se desliza, no corre
    // giro: velocidad angular suavizada → inclinación hacia la curva
    const dYaw = Math.atan2(Math.sin(p.facing - this.lastYaw), Math.cos(p.facing - this.lastYaw));
    this.lastYaw = p.facing;
    this.yawRate = lerp(this.yawRate, dYaw / Math.max(dt, 1e-3), 1 - Math.exp(-6 * dt));
    const sp = Math.hypot(p.vx, p.vz), spK = clamp(sp / 12, 0, 1);
    this.bank = lerp(this.bank, clamp(-this.yawRate * 0.12 * (0.4 + spK), -0.35, 0.35), 1 - Math.exp(-7 * dt));
    const k = this.stance, pose = this.pose;
    pose.spin += 0.55 * k;                                       // de medio lado, como en una tabla (sin tabla)
    pose.rz += this.bank * k + Math.sin(this.t * 5.3) * 0.025 * k * spK; // se inclina hacia el giro y corrige el equilibrio
    pose.rx += 0.1 * k * (0.5 + 0.5 * spK);                       // cuerpo adelantado con la velocidad
    pose.dy += this.dy * k;
    // OLAS: crecen por delante; sobre el suelo, Kyra sube y baja con la superficie (sus patas siempre encima)
    this.growWaves();
    this.waveLaunch();
    const air = !p.grounded;
    this.airK = lerp(this.airK, air ? 1 : 0, 1 - Math.exp(-(air ? 10 : 14) * dt));
    if (!air) pose.dy += this.waveY(this.dist) * k;
    pose.rx += 0.2 * this.airK * k;                       // en el aire: postura aerodinámica, cuerpo adelantado
    // ATERRIZAJE: amortigua con las piernas y suelta un destello en la pista; sigue deslizando sin parar
    if (this.wasAir && !air && this.stance > 0.5) {
      this.landT = 0.22;
      const q = p.pos; for (let i = 0; i < 10; i++) this.g.fx.sparkle(q.x + (Math.random() - 0.5), q.y + 0.1, q.z + (Math.random() - 0.5), RAINBOW[i % 7], 0.9);
      this.vfx.ring(q.x, q.y + 0.06, q.z, { r0: 0.2, r1: 1.1, dur: 0.3, color: 0xffffff, opacity: 0.5 });
      this.sfx('land');
    }
    this.wasAir = air;
    if (this.landT > 0) { this.landT -= dt; pose.sy *= 1 - 0.07 * Math.sin((1 - this.landT / 0.22) * Math.PI); }
    // cámara: se aleja un poco mientras surfea para que no se pierda de vista en los saltos (vuelve sola al final)
    if (this.camD) this.g.chase.distTarget = lerp(this.g.chase.distTarget, this.camD + 0.8 * k, 1 - Math.exp(-3 * dt));
    this.ahead = Math.min(1, this.ahead + dt * 2.5);
    if (this.grow) this.pushPoint(false);
    this.updateRibbon(dt, this.grow ? this.ahead : 0);
    // partículas brillantes y destellos bajo los pies, más cuanto más rápido va
    const g = this.g, q = p.pos;
    if (this.grow && Math.random() < dt * (10 + 30 * spK)) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.6;
      g.fx.sparkle(q.x + Math.cos(a) * r, q.y + 0.1 + Math.random() * 0.3, q.z + Math.sin(a) * r, RAINBOW[(Math.random() * 7) | 0], 0.7);
    }
    if (this.grow && spK > 0.5 && Math.random() < dt * 6) { // estela de velocidad: aro fugaz detrás
      const f = p.facing; this.vfx.ring(q.x - Math.sin(f) * 0.8, null, q.z - Math.cos(f) * 0.8, { r0: 0.2, r1: 0.9, dur: 0.3, color: RAINBOW[(Math.random() * 7) | 0], opacity: 0.5 });
    }
  }
  // POSTURA DE SNOWBOARD sobre la animación (sin tabla): rodillas flexionadas con un pequeño rebote de equilibrio,
  // brazos abiertos que compensan la inclinación y cabeza mirando hacia delante. Los pies se mantienen sobre la pista.
  boardPose(B, dt, t, fx) {
    const k = this.stance, p = this.p;
    if (k < 0.01) return;
    const spK = clamp(Math.hypot(p.vx, p.vz) / 12, 0, 1), bob = Math.sin(t * (6 + 4 * spK)) * 0.05 * k;
    const air = this.airK || 0;
    const flex = (0.3 + 0.12 * spK) * k + bob + 0.3 * air * k; // en el aire recoge las piernas
    for (const s of ['L', 'R']) {
      const front = s === 'L' ? 1 : 0.8;                          // pie adelantado algo más flexionado
      fx.rot(B[`thigh_${s}`], 1, 0, 0, -flex * front);
      fx.rot(B[`shin_${s}`], 1, 0, 0, flex * 1.5 * front);
      fx.rot(B[`foot_${s}`], 1, 0, 0, -flex * 0.7 * front);
      const sg = s === 'L' ? 1 : -1;
      fx.rot(B[`upper_arm_${s}`], 0, 0, 1, sg * (1.25 * k + this.bank * 0.8 * sg + Math.sin(t * 2.3 + sg) * 0.1 * k)); // brazos abiertos
      fx.rot(B[`upper_arm_${s}`], 1, 0, 0, 0.5 * k);              // y separados del pecho (no por delante)
      fx.rot(B[`forearm_${s}`], 0, 1, 0, -sg * 0.35 * k);
      fx.rot(B[`upper_arm_${s}`], 1, 0, 0, 0.55 * air * k);     // brazos hacia atrás en el salto
      fx.rot(B[`ear_${s}_1`], 1, 0, 0, 0.45 * air * k);        // orejas pegadas por el viento
    }
    fx.rot(B.spine, 1, 0, 0, 0.12 * k);
    fx.rot(B.head, 0, 1, 0, -0.45 * k);                          // mira hacia donde avanza (el cuerpo va de medio lado)
    // pies apoyados: la flexión acorta las piernas → se baja el cuerpo lo justo (suavizado)
    const leg = (p.H || 1.6) * 0.5;
    const drop = leg * (1 - Math.cos(flex)) * 0.9;
    this.dy = lerp(this.dy, -drop / Math.max(k, 0.01), 1 - Math.exp(-12 * dt));
  }
  // nuevo punto de la pista bajo las patas (cada 0,3 m)
  pushPoint(force) {
    const p = this.p, q = p.pos, P = this.pts, last = P[P.length - 1];
    const d = last ? Math.hypot(q.x - last.x, q.z - last.z) : 0;
    if (!force && d < 0.3) return;
    this.dist += d;
    const dir = last ? Math.atan2(q.x - last.x, q.z - last.z) : p.facing;
    const y = p.floorY(q.x, q.z, (p.grounded ? q.y : q.y - 1.5) + 0.5) + 0.05; // en el aire: la pista sigue en el suelo
    P.push({ x: q.x, y, z: q.z, rx: Math.cos(dir), rz: -Math.sin(dir), t: this.t, d: this.dist });
    if (P.length > MAXP) P.shift();
  }
  // reconstruye la cinta: pista ya creada (se apaga con la edad) + tramo que se proyecta delante
  updateRibbon(dt, aheadK) {
    const R = this.ribbon, P = this.pts, p = this.p, W = this.def.width / 2, life = this.def.trailLife;
    R.mat.uniforms.uT.value = this.t;
    let n = 0;
    const put = (x, y, z, rx, rz, u, a) => {
      const i = n * 2;
      R.pos.set([x + rx * W, y, z + rz * W, x - rx * W, y, z - rz * W], i * 3);
      R.uv.set([u, 0, u, 1], i * 2);
      R.al[i] = a; R.al[i + 1] = a;
      n++;
    };
    for (const s of P) {
      const age = this.t - s.t, a = clamp(1 - (age - life) / 0.9, 0, 1) * clamp(age / 0.12 + 0.3, 0, 1);
      put(s.x, s.y + this.waveY(s.d), s.z, s.rx, s.rz, s.d, a);
    }
    // delante: se forma progresivamente (crece en longitud y en brillo), sigue el suelo y la dirección
    if (aheadK > 0 && P.length) {
      const last = P[P.length - 1], f = p.facing, sp = Math.hypot(p.vx, p.vz);
      const L = (1.2 + 0.18 * sp) * aheadK;
      const fx = Math.sin(f), fz = Math.cos(f), rx = Math.cos(f), rz = -Math.sin(f);
      for (let j = 1; j <= AHEAD; j++) {
        const u = j / AHEAD, x = p.pos.x + fx * L * u, z = p.pos.z + fz * L * u;
        const y = p.floorY(x, z, p.pos.y + 1) + 0.05, dd = last.d + Math.hypot(x - last.x, z - last.z);
        put(x, y + this.waveY(dd), z, rx, rz, dd, aheadK * (1 - u * 0.85));
      }
    }
    // los vértices que no se usan quedan invisibles
    for (let i = n * 2; i < R.al.length; i++) R.al[i] = 0;
    const geo = R.geo;
    geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
    geo.attributes.position.needsUpdate = true; geo.attributes.uv.needsUpdate = true; geo.attributes.aA.needsUpdate = true;
  }
  dispose() {
    if (this.camD) this.g.chase.distTarget = this.camD;
    if (this.p.model) this.p.model.skate = 0;
    super.dispose();
  }
}
