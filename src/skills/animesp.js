import * as THREE from 'three';
import { Skill, ease, lerp, clamp, V, boneWorld } from './base.js';
import { rnd, TAU } from './attack.js';

/* ======================================================================
   ANIMACIONES ESPECIALES (Dona, Voya, Nilo y Ámbar)
   · Dona  — COLA MUELLE (doble pulsación de VELOCIDAD): rebotes elásticos impulsados por la cola
   · Dona  — COLA TALADRO (se engancha al túnel de tierra de siempre: attachDrill)
   · Voya  — PUÑOS TELESCÓPICOS (doble pulsación de VELOCIDAD)
   · Nilo  — GOLPE DE COLA del Tsunami y MEJILLAS INFLADAS del Maelstrom (attachNiloExtras)
   Todo es una capa procedural de huesos encima de la animación y las habilidades que ya existen: no se cambia
   ningún modelo, ni poder, ni efecto. Las capas extra de Nilo y Dona se enganchan en `model.tailFx` mediante un
   pequeño registro (addExtra) para no pisar ninguna habilidad que use boneFx.
   ====================================================================== */

// Registro de capas extra sobre el hueso: varias a la vez sin pisarse entre sí
function addExtra(model, fn) {
  if (!model) return () => {};
  if (!model.__extra) model.__extra = new Set();
  model.__extra.add(fn);
  if (!model.tailFx || !model.tailFx.__runner) {
    const prev = model.tailFx && !model.tailFx.__runner ? model.tailFx : null;
    const runner = (B, dt, t, fx) => { if (prev) prev(B, dt, t, fx); for (const f of [...model.__extra]) f(B, dt, t, fx); };
    runner.__runner = true;
    model.tailFx = runner;
  }
  return () => {
    model.__extra.delete(fn);
    if (!model.__extra.size && model.tailFx && model.tailFx.__runner) model.tailFx = null;
  };
}

// Resorte amortiguado (ω rad/s, ζ amortiguación): da retraso y rebase a la punta de la cola
function spring(s, target, w, z, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
  for (let i = 0; i < n; i++) { const a = -w * w * (s.x - target) - 2 * z * w * s.v; s.v += a * h; s.x += s.v * h; }
}

/* ---------------------------------------------------------------------- */
/*  DONA — COLA MUELLE                                                     */
/* ---------------------------------------------------------------------- */
export class SpringTailSkill extends Skill {
  begin() {
    const p = this.p, d = this.def;
    if (p.swimming || p.fly || p.scripted || !p.grounded) { return false; }
    this.tail = this.chain('tail_');
    this.dur = d.coilT + d.squashT + d.bounces * (d.landT + 0.75) + d.recover;
    this.phase = 'coil'; this.t = 0; this.n = 0; this.air = 0; this.k = { coil: 0, push: 0 };
    this.sp = this.tail.map(() => ({ x: 0, v: 0 }));
    this.prevVy = 0; this.acc = 0;
    this.setBones((B, dt, t, fx) => this.bones(B, dt, fx));
    this.sfx('rumble');
    return true;
  }
  launch() {
    const p = this.p, d = this.def;
    const f = 1 + d.heightGain * this.n; // cada rebote sube un poco más
    p.vy = Math.max(p.vy, p.stats.jump * d.jump * f);
    p.grounded = false; p.support = null;
    this.phase = 'air'; this.t = 0; this.air = 0; this.sy = 1.22;
    this.sfx('flap'); this.shake(0.12 + 0.03 * this.n);
    this.vfx.ring(p.pos.x, p.pos.y + 0.05, p.pos.z, { r0: 0.2, r1: 1.7, dur: 0.3, color: 0xd8c8a0, opacity: 0.55, additive: false });
    for (let i = 0; i < 5; i++) this.g.fx.dustPuff(p.pos.x + rnd(-0.4, 0.4), p.pos.y, p.pos.z + rnd(-0.4, 0.4), 1.1);
  }
  update(dt) {
    const p = this.p, d = this.def, pose = this.pose;
    this.t += dt;
    // aceleración vertical (para el retraso de la punta de la cola)
    this.acc = (p.vy - this.prevVy) / Math.max(dt, 1e-3); this.prevVy = p.vy;
    if (p.swimming || p.fly || p.scripted) { this.phase = 'done'; }
    const K = this.k;
    switch (this.phase) {
      case 'coil': { // recoge la cola bajo el cuerpo y la enrolla en espiral
        const u = ease(Math.min(1, this.t / d.coilT));
        K.coil = u; K.push = 0; pose.sy = 1 - 0.1 * u; pose.rx = 0.1 * u;
        if (this.t >= d.coilT) { this.phase = 'squash'; this.t = 0; this.sfx('crack'); }
        break;
      }
      case 'squash': { // se comprime como un muelle que acumula energía (tiembla)
        const u = Math.min(1, this.t / d.squashT);
        K.coil = 1 + 0.12 * u; pose.sy = 0.9 - 0.2 * ease(u); pose.rx = 0.1 + 0.12 * u;
        pose.rz = Math.sin(this.t * 60) * 0.03 * u;
        if (this.t >= d.squashT) this.launch();
        break;
      }
      case 'air': {
        this.air += dt;
        K.coil = Math.max(0, K.coil - dt * 6); K.push = Math.max(0, 1 - this.air * 5); // la cola se estira y empuja al soltarse
        const stretch = clamp(p.vy / (p.stats.jump * 1.2), -1, 1); // estiramiento al subir, se recoge al caer
        pose.sy = 1 + 0.2 * Math.max(0, stretch) - 0.05 * Math.max(0, -stretch);
        pose.rx = -0.12 * stretch;
        if ((p.grounded && this.air > 0.12) || this.air > 3) { this.n++; this.phase = this.n >= d.bounces ? 'recover' : 'land'; this.t = 0; this.land(); }
        break;
      }
      case 'land': { // la cola vuelve a comprimirse y amortigua el golpe
        const u = Math.min(1, this.t / d.landT);
        K.coil = 0.85 * Math.sin(u * Math.PI * 0.5); K.push = 0; pose.sy = 1 - 0.3 * Math.sin(u * Math.PI * 0.5); pose.rx = 0.18 * u;
        if (this.t >= d.landT) this.launch();
        break;
      }
      case 'recover': {
        const u = Math.min(1, this.t / d.recover);
        K.coil = 0.6 * (1 - ease(u)); K.push = 0; pose.sy = lerp(0.82, 1, ease(u)) + Math.sin(u * Math.PI) * 0.04; pose.rx = 0.1 * (1 - u);
        if (this.t >= d.recover) this.phase = 'done';
        break;
      }
      default: break;
    }
    return this.phase === 'done';
  }
  land() {
    const p = this.p;
    this.shake(0.18); this.sfx('land');
    this.vfx.ring(p.pos.x, p.pos.y + 0.05, p.pos.z, { r0: 0.3, r1: 2.2, dur: 0.35, color: 0xd8c8a0, opacity: 0.6, additive: false });
    for (let i = 0; i < 6; i++) this.g.fx.dustPuff(p.pos.x + rnd(-0.5, 0.5), p.pos.y, p.pos.z + rnd(-0.5, 0.5), 1.3);
  }
  // capa de huesos: la cola es la que impulsa; el cuerpo, las orejas, los brazos y las piernas reaccionan
  bones(B, dt, fx) {
    const K = this.k, n = this.tail.length, p = this.p, vy = p.vy, airborne = this.phase === 'air';
    // la cola cae por debajo y se enrolla (coil), empuja recta hacia el suelo al soltarse (push) o cuelga relajada
    const CURL = -0.98, PUSH = -0.27;
    this.tail.forEach((b, i) => {
      const w = 7 - i * 0.7, z = 0.28 + i * 0.02; // la punta responde más tarde (menos rigidez) y rebasa
      const base = K.coil * CURL + K.push * PUSH * (1 - K.coil) + (airborne ? 0.09 * clamp(-vy / 8, -1, 1) : 0);
      const inertia = clamp(-this.acc * 0.012, -0.5, 0.5) * (0.4 + 0.2 * i);
      spring(this.sp[i], base + inertia, w, z, dt);
      fx.rot(b, 1, 0, 0, this.sp[i].x);
      fx.rot(b, 0, 1, 0, Math.sin(this.t * 14 - i * 0.9) * 0.05 * (K.coil > 0.5 ? 1 : 0.3)); // vibración lateral del resorte
    });
    const up = clamp(vy / 10, -1, 1), crouch = this.phase === 'coil' || this.phase === 'squash' || this.phase === 'land' ? 1 : 0;
    fx.rot(B.spine, 1, 0, 0, 0.18 * crouch * K.coil - 0.1 * Math.max(0, up));
    fx.rot(B.chest, 1, 0, 0, 0.12 * crouch * K.coil + 0.08 * Math.min(0, up));
    fx.rot(B.head, 1, 0, 0, -0.12 * crouch * K.coil + 0.1 * up);
    for (const S of ['L', 'R']) {
      const sg = S === 'L' ? 1 : -1;
      fx.rot(B[`ear_${S}_1`], 1, 0, 0, -0.45 * up + 0.2 * crouch * K.coil);       // las orejas se echan atrás al subir y rebotan al caer
      fx.rot(B[`ear_${S}_2`], 1, 0, 0, -0.35 * up * (1 + 0.5 * Math.sin(this.t * 16)));
      fx.rot(B[`upper_arm_${S}`], 1, 0, 0, -0.9 * Math.max(0, up) + 0.5 * crouch * K.coil); // brazos arriba al estirarse
      fx.rot(B[`upper_arm_${S}`], 0, 0, 1, sg * (0.35 * Math.max(0, up) + 0.15 * Math.max(0, -up)));
      fx.rot(B[`thigh_${S}`], 1, 0, 0, airborne ? -0.5 * (1 - Math.abs(up) * 0.4) : -0.5 * crouch * K.coil);   // piernas recogidas en el aire, flexionadas al comprimir
      fx.rot(B[`shin_${S}`], 1, 0, 0, airborne ? 0.7 : 0.9 * crouch * K.coil);
    }
  }
}

/* ---------------------------------------------------------------------- */
/*  DONA — COLA TALADRO (dentro del túnel de tierra existente)             */
/*  `st` es el estado del túnel (ph: dive / under / out / done). La cola    */
/*  gira sobre su eje en hélice y la tierra sube en espiral a su alrededor. */
/* ---------------------------------------------------------------------- */
export function attachDrill(skill, st) {
  const m = skill.p.model;
  if (!m || !m.bones) return null;
  const tail = [];
  for (let k = 1; k <= 8; k++) if (m.bones[`tail_${k}`]) tail.push(m.bones[`tail_${k}`]);
  if (!tail.length) return null;
  const S = { a: 0, w: 0 }; // fase de giro y velocidad angular (acelera al clavarse y se frena al salir)
  const off = addExtra(m, (B, dt, t, fx) => {
    const target = st.ph === 'drill' ? 40 : st.ph === 'dive' ? 44 : st.ph === 'under' ? 46 : st.ph === 'out' ? 22 : 0;
    S.w += (target - S.w) * Math.min(1, dt * 12); S.a += S.w * dt;
    const amp = clamp(S.w / 38, 0, 1);
    tail.forEach((b, i) => {
      const ph = S.a - i * 0.85, r = 0.16 * amp * (0.6 + 0.12 * i); // hélice: el radio crece hacia la punta
      fx.rot(b, 0, 1, 0, Math.sin(ph) * r);
      fx.rot(b, 1, 0, 0, Math.cos(ph) * r - 0.05 * amp);
      fx.rot(b, 0, 0, 1, S.a * 0 + Math.sin(ph * 0.5) * 0.25 * amp); // balanceo sobre el propio eje (el volumen no cambia)
    });
  });
  let dust = 0;
  const h = {
    // tierra que sube en espiral alrededor de la perforación (se llama cada fotograma desde el túnel)
    tick(dt, x, y, z) {
      if (st.ph !== 'under' && st.ph !== 'dive' && st.ph !== 'drill') return;
      dust -= dt; if (dust > 0) return; dust = 0.03;
      const a = S.a * 0.6, r = 0.55;
      skill.g.fx.rock(x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r);
      skill.g.fx.dustPuff(x + Math.cos(a + Math.PI) * r, y + 0.05, z + Math.sin(a + Math.PI) * r, 0.9);
    },
    kill: off,
  };
  skill.track(h);
  return h;
}

/* ---------------------------------------------------------------------- */
/*  VOYA — PUÑOS TELESCÓPICOS                                              */
/* ---------------------------------------------------------------------- */
export class TelescopicFistsSkill extends Skill {
  begin() {
    const p = this.p;
    if (p.swimming || p.fly || p.scripted) return false;
    const b = (p.model && p.model.bones) || {};
    this.arms = ['L', 'R'].map((S) => ({ S, up: b[`upper_arm_${S}`], fa: b[`forearm_${S}`], hand: b[`hand_${S}`] })).filter((a) => a.fa && a.hand);
    if (!this.arms.length) return false;
    // eje del antebrazo (hacia la mano) en el espacio local del hueso: es el que se alarga
    this.arms.forEach((a) => {
      const q = a.hand.userData.p0 || a.hand.position, ax = [Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)];
      a.axis = ax.indexOf(Math.max(...ax));
      a.len = q.length() || 0.3;
    });
    this.dur = this.def.prepT + this.def.chargeT + this.def.extendT + this.def.holdT + this.def.retractT + this.def.recover;
    this.e = 0; this.pull = 0; this.lean = 0; this.phase = 'prep';
    this.sleeves = this.makeSleeves();
    this.setBones((B, dt, t, fx) => this.bones(B, fx));
    this.start();
    this.sfx('shimmer');
    return true;
  }
  build() {
    const d = this.def, pose = this.pose;
    return [
      { name: 'preparacion', dur: d.prepT, tick: (dt, k) => { this.phase = 'prep'; this.pull = 0.3 * ease(k); this.lean = ease(k); pose.sy = 1 - 0.06 * ease(k); pose.rx = 0.08 * ease(k); } },
      { name: 'carga', dur: d.chargeT, enter: () => { this.sfx('crack'); }, tick: (dt, k) => { this.pull = 0.3 + 0.7 * ease(k); this.lean = 1 + 0.4 * ease(k); pose.sy = 0.94 - 0.04 * ease(k); pose.rx = 0.08 + 0.12 * ease(k); pose.rz = Math.sin(this.t * 70) * 0.012; } },
      { name: 'extension', dur: d.extendT, enter: () => { this.phase = 'ext'; this.sfx('blast'); this.g.chase.fovKick = Math.max(this.g.chase.fovKick, 6); }, tick: (dt, k) => {
        const e = 1 - Math.pow(1 - k, 4); this.e = e; this.pull = 1 - e; this.lean = 1.4 - 0.2 * e; pose.sy = 0.9 + 0.1 * e; pose.rx = lerp(0.2, -0.1, e);
      }, exit: () => this.impact() },
      { name: 'impacto', dur: d.holdT, tick: (dt, k) => { this.e = 1 + 0.04 * Math.sin(k * 30) * (1 - k); this.pull = 0; pose.rx = -0.12 * (1 - k); pose.dy = 0.03 * Math.sin(k * Math.PI); } },
      { name: 'retraccion', dur: d.retractT, enter: () => { this.phase = 'ret'; this.sfx('flap'); }, tick: (dt, k) => {
        // regreso telescópico con inercia: se pasa un poco y asienta
        this.e = Math.max(0, 1 - ease(k) * 1.0 - 0.1 * Math.sin(k * Math.PI)) ; this.pull = 0.25 * Math.sin(k * Math.PI); this.lean = 1.2 * (1 - k);
      } },
      { name: 'recuperacion', dur: d.recover, tick: (dt, k) => { this.e = 0; this.pull = 0.12 * (1 - k); this.lean = 0.2 * (1 - k); pose.sy = 1 + 0.02 * Math.sin(k * Math.PI); } },
    ];
  }
  impact() {
    const p = this.p, d = this.def, f = this.fwd;
    for (const a of this.arms) {
      const w = boneWorld(this, a.hand.name);
      if (!w) continue;
      this.vfx.ring(w.x, w.y, w.z, { r0: 0.1, r1: 1.1, dur: 0.22, color: 0xcfe0ff, opacity: 0.7 });
      for (let i = 0; i < 6; i++) this.g.fx.sparkle(w.x, w.y, w.z, 0xbfd4ff, 2.4);
    }
    this.shake(0.28); this.sfx('boom');
    // el golpe también empuja a lo que haya delante (poco daño: es la animación del movimiento)
    const x = p.pos.x + f.x * d.reach, z = p.pos.z + f.z * d.reach;
    for (const t of this.combat.inCircle(x, z, d.hitRadius)) { this.hit(t, d.damage); this.combat.push(t, f.x, f.z, d.force); }
  }
  // dos fundas metálicas encajadas por brazo (efecto telescópico) que siguen al codo y a la mano
  makeSleeves() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8d4ee, metalness: 0.85, roughness: 0.28, emissive: 0x3a5aa0, emissiveIntensity: 0.35 });
    const out = [];
    for (const a of this.arms) {
      const segs = [];
      for (let i = 0; i < 3; i++) {
        const geo = new THREE.CylinderGeometry(0.075 - i * 0.012, 0.075 - i * 0.012, 1, 14, 1, true); geo.rotateX(Math.PI / 2); // eje +Z, longitud 1
        const m = new THREE.Mesh(geo, mat); m.castShadow = false; m.visible = false; m.userData.own = true; this.prop(m); segs.push(m);
      }
      out.push({ a, segs });
    }
    this.track({ kill: () => mat.dispose() });
    return out;
  }
  update(dt) {
    const done = super.update(dt);
    const e = clamp(this.e, 0, 1.05);
    for (const { a, segs } of this.sleeves) {
      const el = boneWorld(this, a.fa.name), h = boneWorld(this, a.hand.name);
      if (!el || !h || e < 0.03) { segs.forEach((s) => { s.visible = false; }); continue; }
      const dir = h.clone().sub(el), L = dir.length(); if (L < 1e-3) continue;
      dir.divideScalar(L);
      segs.forEach((s, i) => {
        const u0 = 0.15 + i * 0.28, u1 = u0 + 0.42; // tramos que se solapan a lo largo del antebrazo extendido
        s.visible = true;
        s.position.copy(el).addScaledVector(dir, L * (u0 + u1) / 2);
        s.scale.set(1, 1, L * (u1 - u0));
        s.quaternion.setFromUnitVectors(V(0, 0, 1), dir);
      });
    }
    return done;
  }
  bones(B, fx) {
    const e = this.e, pull = this.pull, lean = this.lean;
    for (const a of this.arms) {
      const sg = a.S === 'L' ? 1 : -1;
      // brazos al frente (guardia) y recogidos al cargar; en la extensión el brazo queda recto al frente
      fx.rot(a.up, 1, 0, 0, -1.2 * clamp(lean, 0, 1.2) - 0.35 * pull + 0.0);
      fx.rot(a.up, 0, 0, 1, sg * (0.18 * (1 - e) + 0.05 * pull));
      fx.rot(a.fa, 1, 0, 0, -1.0 * pull * (1 - e) + 0.0);            // el codo se pliega al cargar y se abre al golpear
      // TELESCOPIO: el antebrazo se alarga en su propio eje y el puño conserva su tamaño (escala inversa)
      const s = 1 + 1.45 * e;
      const sc = a.fa.userData.s0, hs = a.hand.userData.s0;
      const v = [sc.x, sc.y, sc.z]; v[a.axis] *= s; a.fa.scale.set(v[0], v[1], v[2]);
      const w = [hs.x, hs.y, hs.z]; w[a.axis] /= s; a.hand.scale.set(w[0], w[1], w[2]);
      this.p.model._touched.add(a.fa); this.p.model._touched.add(a.hand); // se restauran solos al siguiente fotograma
    }
    fx.rot(B.spine, 1, 0, 0, 0.12 * lean - 0.05 * e);
    fx.rot(B.chest, 1, 0, 0, 0.1 * lean * (1 - e) - 0.06 * e);
    fx.rot(B.head, 1, 0, 0, -0.1 * lean);
    // piernas: apoyo ancho y flexionado
    for (const S of ['L', 'R']) {
      fx.rot(B[`thigh_${S}`], 1, 0, 0, -0.18 * lean - 0.1 * e);
      fx.rot(B[`shin_${S}`], 1, 0, 0, 0.28 * lean);
    }
  }
}

/* ---------------------------------------------------------------------- */
/*  NILO — GOLPE DE COLA (Tsunami) y MEJILLAS INFLADAS (Maelstrom)         */
/* ---------------------------------------------------------------------- */
function avgFurColor(model) {
  if (model.__fur) return model.__fur;
  let c = new THREE.Color(0x8a6a50);
  try {
    model.root.traverse((o) => {
      if (!o.isMesh || !o.material || !o.material.map || !o.material.map.image) return;
      const img = o.material.map.image, cv = document.createElement('canvas'); cv.width = cv.height = 8;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
      if (n) c = new THREE.Color(r / n / 255, gg / n / 255, b / n / 255);
    });
  } catch (e) { /* color por defecto */ }
  model.__fur = c;
  return c;
}

export function attachNiloExtras(sk) {
  const id = sk.def && sk.def.id, p = sk.p, m = p.model;
  if (!m || !m.bones) return;
  if (id === 'tsunami') tailSlap(sk, m);
  else if (id === 'maelstrom') puffCheeks(sk, m);
}

// GOLPE DE COLA: siempre la misma secuencia (tiempos fijos) y sincronizada con la acumulación del Tsunami
function tailSlap(sk, m) {
  const tail = []; for (let k = 1; k <= 6; k++) if (m.bones[`tail_${k}`]) tail.push(m.bones[`tail_${k}`]);
  if (!tail.length) return;
  const T = { prep: 0.18, raise: 0.42, slam: 0.5, rec: 0.95 }; // s: prepara · eleva · golpea (impacto a 0,5 s) · recupera
  let t = 0, hit = false;
  const sp = tail.map(() => ({ x: 0, v: 0 }));
  const off = addExtra(m, (B, dt, tt, fx) => {
    t += dt;
    // objetivo de arco de la cola: reposo 0 → arqueada hacia atrás y arriba (+) → golpe seco hacia el suelo (−)
    let tg = 0, body = 0;
    if (t < T.prep) { body = ease(t / T.prep); }
    else if (t < T.raise) { const u = ease((t - T.prep) / (T.raise - T.prep)); tg = 0.62 * u; body = 1 - 0.3 * u; }
    else if (t < T.slam) { const u = (t - T.raise) / (T.slam - T.raise); tg = lerp(0.62, -0.5, u * u); body = 0.7 - 0.7 * u; }
    else if (t < T.rec) { const u = ease((t - T.slam) / (T.rec - T.slam)); tg = lerp(-0.5, 0, u); }
    if (!hit && t >= T.slam) {
      hit = true;
      const tip = boneWorld(sk, tail[tail.length - 1].name) || V(p0(sk).x, p0(sk).y, p0(sk).z);
      const y = sk.p.floorY(tip.x, tip.z, sk.p.pos.y + 1);
      sk.vfx.ring(tip.x, y + 0.06, tip.z, { r0: 0.2, r1: 3.6, dur: 0.5, color: 0xcfeeff, opacity: 0.7 });
      sk.vfx.ring(tip.x, y + 0.08, tip.z, { r0: 0.1, r1: 2.2, dur: 0.35, color: 0xffffff, opacity: 0.6 });
      sk.vfx.splash(tip.x, y + 0.1, tip.z, 22, 1.6);
      sk.shake(0.25); sk.sfx('wave');
    }
    tail.forEach((b, i) => { spring(sp[i], tg, 22 - i, t > T.raise && t < T.slam ? 0.9 : 0.35, dt); fx.rot(b, 1, 0, 0, sp[i].x); });
    fx.rot(B.spine, 1, 0, 0, 0.16 * body - 0.05 * (t > T.slam && t < T.rec ? 1 : 0));    // se inclina hacia delante mientras la cola sube
    fx.rot(B.chest, 1, 0, 0, 0.1 * body);
    fx.rot(B.head, 1, 0, 0, -0.08 * body);
    if (t > T.rec + 0.2) off();
  });
  sk.track({ kill: off });
}
const p0 = (sk) => sk.p.pos;

// MEJILLAS: dos volúmenes del color del pelaje pegados a la cabeza que se inflan y se recogen (sin tocar la malla)
function puffCheeks(sk, m) {
  const head = m.bones.head, end = m.bones.head_end;
  if (!head || !end) return;
  const mat = new THREE.MeshStandardMaterial({ color: avgFurColor(m).clone().lerp(new THREE.Color(0x7a5a45), 0.55), roughness: 0.92, metalness: 0 });
  const geo = new THREE.SphereGeometry(1, 22, 16);
  const L = new THREE.Mesh(geo, mat), R = new THREE.Mesh(geo, mat);
  for (const c of [L, R]) { c.visible = false; c.castShadow = true; c.userData.own = true; sk.prop(c); }
  sk.track({ kill: () => { mat.dispose(); geo.dispose(); } });
  const d = sk.def; let t = 0;
  const hp = new THREE.Vector3(), ep = new THREE.Vector3();
  const off = addExtra(m, (B, dt) => {
    t += dt;
    // hincha en `formar` (prep), mantiene el escudo y se deshincha al final del escudo y en la ruptura
    const hold = d.prep + d.exec - 0.9, end0 = d.prep + d.exec + d.recover;
    let k = t < d.prep ? ease(t / d.prep) : t < hold ? 1 : 1 - ease((t - hold) / Math.max(0.1, end0 - hold));
    k = clamp(k, 0, 1);
    if (k < 0.02) { L.visible = R.visible = false; if (t > d.prep) off(); return; }
    m.root.updateMatrixWorld(true);
    head.getWorldPosition(hp); end.getWorldPosition(ep);
    const up = ep.clone().sub(hp), len = up.length() || 0.3; up.divideScalar(len);
    const f = sk.p.facing, fw = V(Math.sin(f), 0, Math.cos(f)), lat = V(Math.cos(f), 0, -Math.sin(f));
    const puff = 1 + 0.08 * Math.sin(t * 9) * k; // respiración
    const r = len * (0.08 + 0.17 * k) * puff;
    const c = hp.clone().addScaledVector(up, len * 0.1).addScaledVector(fw, len * 0.3);
    [[L, 1], [R, -1]].forEach(([mesh, s]) => {
      mesh.visible = true;
      mesh.position.copy(c).addScaledVector(lat, s * len * (0.3 + 0.07 * k)).addScaledVector(up, -len * 0.12);
      mesh.scale.set(r, r * 0.88, r * 0.95);
    });
  });
  sk.track({ kill: off });
}

export const ANIMESP_CLASSES = { springtail: SpringTailSkill, telefists: TelescopicFistsSkill };
