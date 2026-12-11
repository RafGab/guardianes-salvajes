import * as THREE from 'three';
import { Skill, DEG, ease, lerp, clamp, V, boneWorld, makeElastic } from './base.js';
import { findSwingAnchor, swingStages, SwingMixin } from './swing.js';
import { rnd, TAU } from './attack.js';

/* ======================================================================
   ANIMACIONES ESPECIALES (Dona, Voya, Nilo y Ámbar)
   · Dona  — COLA MUELLE (doble pulsación de VELOCIDAD): rebotes elásticos impulsados por la cola
   · Dona  — COLA TALADRO (se engancha al túnel de tierra de siempre: attachDrill)
   · Voya  — BRAZOS DE GOMA (doble pulsación de VELOCIDAD): se alargan para agarrarse y balancearse, como la cola de Jaglion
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
  tipFx(r1, n) { // la punta de la cola golpea el suelo: onda y polvo donde toca
    const t = boneWorld(this, 'tail_end') || boneWorld(this, 'tail_6'), p = this.p;
    if (!t) return;
    const y = p.floorY(t.x, t.z, p.pos.y + 1);
    this.vfx.ring(t.x, y + 0.05, t.z, { r0: 0.15, r1, dur: 0.3, color: 0xd8c8a0, opacity: 0.6, additive: false });
    for (let i = 0; i < n; i++) this.g.fx.dustPuff(t.x + rnd(-0.3, 0.3), y, t.z + rnd(-0.3, 0.3), 1);
  }
  launch() {
    const p = this.p, d = this.def;
    this.tipFx(1.4, 4);
    const f = 1 + d.heightGain * this.n; // cada rebote sube un poco más
    p.vy = Math.max(p.vy, p.stats.jump * d.jump * f);
    const fw = this.fwd; p.vx += fw.x * d.fwd; p.vz += fw.z * d.fwd; // sale hacia arriba y hacia delante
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
        K.coil = u; K.push = 0; pose.sy = 1; pose.rx = 0.1 * u; pose.dy = 0.1 * u; // la cola se apoya en el suelo y la levanta
        if (this.t >= d.coilT) { this.phase = 'squash'; this.t = 0; this.sfx('crack'); this.tipFx(1.0, 3); }
        break;
      }
      case 'squash': { // se comprime como un muelle que acumula energía (tiembla)
        const u = Math.min(1, this.t / d.squashT);
        K.coil = 1 + 0.12 * u; pose.sy = 1; pose.dy = 0.1 + 0.08 * Math.sin(u * 14) * u; pose.rx = 0.1 + 0.12 * u; // la cola es la que se comprime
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
        K.coil = 0.85 * Math.sin(u * Math.PI * 0.5); K.push = 0; pose.sy = 1; pose.dy = 0.14 * Math.sin(u * Math.PI * 0.5); pose.rx = 0.18 * u;
        if (this.t >= d.landT) this.launch();
        break;
      }
      case 'recover': {
        const u = Math.min(1, this.t / d.recover);
        K.coil = 0.6 * (1 - ease(u)); K.push = 0; pose.sy = 1 + Math.sin(u * Math.PI) * 0.03; pose.dy = 0.1 * (1 - u); pose.rx = 0.1 * (1 - u);
        if (this.t >= d.recover) this.phase = 'done';
        break;
      }
      default: break;
    }
    return this.phase === 'done';
  }
  land() {
    const p = this.p;
    this.tipFx(1.8, 5);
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
      fx.rot(B[`thigh_${S}`], 1, 0, 0, airborne ? -0.3 * (1 - Math.abs(up) * 0.4) : 0.06);   // las piernas solo acompañan: en el suelo quedan rectas (no hacen fuerza)
      fx.rot(B[`shin_${S}`], 1, 0, 0, airborne ? 0.4 : 0);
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
/*  VOYA — BRAZOS DE GOMA (doble pulsación de VELOCIDAD)                   */
/*  Los dos brazos se alargan como goma, igual que la cola de Jaglion:      */
/*   · hacia un saliente alto → se agarran y Voya se BALANCEA (skills/swing.js, encadenable)  */
/*   · hacia un enemigo ligero → lo traen de un tirón; pesado → lo golpean   */
/*   · sin nada a la vista → puñetazo de goma hacia delante                  */
/*  Los brazos reales se recogen (como la cola de Jaglion) y salen dos brazos elásticos desde los hombros. */
/* ---------------------------------------------------------------------- */
export class TelescopicFistsSkill extends Skill {
  begin() {
    const p = this.p, d = this.def;
    if (p.swimming || p.fly || p.scripted) return false;
    const b = (p.model && p.model.bones) || {};
    this.arms = ['L', 'R'].map((S) => ({ S, up: b[`upper_arm_${S}`] })).filter((a) => a.up);
    if (!this.arms.length) return false;
    this.target = this.combat.aimTarget(p.pos.x, p.pos.z, p.facing, d.coneDeg * DEG, d.range);
    if (this.target) this.mode = this.target.heavy ? 'hit' : 'pull';
    else {
      const web = findSwingAnchor(this, d.swingRange, d.swingCone);
      if (web) { this.anchor = web; this.mode = 'web'; this.cdFactor = 0.3; this.swingColor = 0xbfd4ff; } // recarga corta: se encadena
      else this.mode = 'punch';
    }
    // dos brazos de goma (piel clara de Voya, puño más grueso al final)
    this.ropes = this.arms.map(() => makeElastic(this, { n: 22, r0: 0.105, r1: 0.085, color: 0xe6e2f4, rough: 0.85, tipR: 0.19, tipColor: 0xbcd0ff }));
    const ropes = this.ropes, self = this;
    this.rope = {
      set(a, bb, o = {}) { self.setArms(bb, o); },
      kill() { ropes.forEach((r) => r.kill()); },
      get dead() { return ropes.every((r) => r.dead); },
    };
    this.setBones((B, dt, t, fx) => {
      // el brazo real se recoge dentro del de goma mientras este está fuera
      const out = this.stageName !== 'preparacion' && this.stageName !== 'recuperacion';
      for (const a of this.arms) {
        if (out) fx.scale(a.up, 0.04);
        else { fx.rot(a.up, 1, 0, 0, 0.9 * (this.prepK || 0)); }
      }
    });
    this.start();
    return true;
  }
  shoulder(S) { return boneWorld(this, `upper_arm_${S}`); }
  origin() {
    const L = this.shoulder('L'), R = this.shoulder('R');
    if (L && R) return L.clone().add(R).multiplyScalar(0.5);
    const p = this.p; return V(p.pos.x, p.pos.y + p.H * 0.7, p.pos.z);
  }
  // los dos brazos salen de los hombros y se juntan en el destino (b), con ondulación elástica
  setArms(b, { wobble = 0, phase = 0, sag = 0, waves = 2 } = {}) {
    const mid = this.origin(), dir = b.clone().sub(mid); dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(this.fwd.x, 0, this.fwd.z);
    dir.normalize();
    const side = V(dir.z, 0, -dir.x); // izquierda del héroe
    this.arms.forEach((a, i) => {
      const sh = this.shoulder(a.S) || mid, sg = a.S === 'L' ? 1 : -1;
      const end = b.clone().addScaledVector(side, sg * 0.22);
      this.ropes[i].set(sh, end, { wobble: wobble * (i ? -1 : 1), phase: phase + i * 1.3, sag, waves });
    });
  }
  hookPoint() {
    const p = this.p, d = this.def, f = this.fwd;
    if (this.mode === 'web') return this.anchor;
    if (this.target) return V(this.target.pos.x, this.target.pos.y + (this.target.heavy ? this.target.S.height * 0.45 : 0.6), this.target.pos.z);
    return V(p.pos.x + f.x * d.punchReach, p.pos.y + p.H * 0.62, p.pos.z + f.z * d.punchReach);
  }
  build() {
    const d = this.def, p = this.p, pose = this.pose;
    const st = [{ name: 'preparacion', dur: d.prepT, enter: () => { this.sfx('shimmer'); if (this.target) this.face(this.target.pos.x, this.target.pos.z); }, tick: (dt, k) => {
      this.prepK = ease(k); pose.rx = -0.2 * k; pose.sy = 1 - 0.06 * k; // los brazos se echan atrás cargando el estirón
    } }];
    if (this.mode === 'web') {
      st.push(...swingStages(this, { color: 0xbfd4ff, shoot: d.hookSpeed }));
      st.push({ name: 'recuperacion', dur: d.recover, enter: () => { this.rope.kill(); }, tick: (dt, k) => { pose.rx = lerp(pose.rx, 0, k); pose.sy = lerp(pose.sy, 1, k); } });
      return st;
    }
    const dist = this.origin().distanceTo(this.hookPoint());
    st.push({ name: 'extension', dur: Math.max(0.12, dist / d.hookSpeed), enter: () => { this.sfx('blast'); this.g.chase.fovKick = Math.max(this.g.chase.fovKick, 5); }, tick: (dt, k) => {
      const o = this.origin(), h = this.hookPoint(), e = 1 - Math.pow(1 - k, 3) + 0.1 * Math.sin(k * Math.PI) * k;
      this.rope.set(o.clone().lerp(h, 0), o.clone().lerp(h, Math.min(1.1, e)), { wobble: 0.35 * (1 - k * 0.7), phase: this.t * 26, waves: 2.5 });
      pose.rx = lerp(-0.2, 0.3, k); pose.sy = 1 + 0.1 * k;
    }, exit: () => this.grab() });
    if (this.mode === 'pull') st.push({ name: 'atraer', dur: Math.min(0.9, dist / d.pullSpeed + 0.2), tick: this.tickPull, exit: this.exitPull });
    else if (this.mode === 'hit') st.push({ name: 'golpe', dur: 0.3, enter: this.enterHit, tick: (dt, k) => { this.rope.set(this.origin(), this.hookPoint(), { wobble: 0.3 * (1 - k), phase: this.t * 30 }); pose.rx = lerp(0.5, 0, k); } });
    else st.push({ name: 'punetazo', dur: 0.18, enter: this.enterPunch, tick: (dt, k) => { this.rope.set(this.origin(), this.hookPoint(), { wobble: 0.15 * (1 - k), phase: this.t * 30 }); pose.rx = lerp(0.35, 0.1, k); } });
    st.push({ name: 'retraccion', dur: Math.max(0.15, dist / d.hookSpeed * 0.9), tick: (dt, k) => {
      if (this.rope.dead) return;
      const o = this.origin(), h = this.lastTip || this.hookPoint();
      this.rope.set(o, h.clone().lerp(o, ease(k)), { wobble: 0.4 * (1 - k), phase: this.t * 22, waves: 3 }); // vuelven con rebote de goma
      pose.sy = lerp(pose.sy, 1, k);
    } });
    st.push({ name: 'recuperacion', dur: d.recover, enter: () => { this.rope.kill(); }, tick: (dt, k) => { pose.rx = lerp(pose.rx, 0, k); pose.sy = lerp(pose.sy, 1, k); } });
    return st;
  }
  grab() {
    const h = this.hookPoint();
    this.sfx('stick');
    this.vfx.ring(h.x, h.y + 0.05, h.z, { r0: 0.15, r1: 0.9, dur: 0.35, color: 0xbfd4ff });
    this.vfx.dust(h.x, h.y, h.z, 4, 1);
  }
  tickPull(dt) {
    const t = this.target, p = this.p, f = this.fwd;
    if (t.dead) { this.endStage(); return; }
    this.lastTip = V(t.pos.x, t.pos.y + 0.6, t.pos.z);
    this.rope.set(this.origin(), this.lastTip, { wobble: 0.08, phase: this.t * 18, sag: 0.25 });
    const to = V(p.pos.x + f.x * (p.R + t.radius + 0.2), p.pos.y, p.pos.z + f.z * (p.R + t.radius + 0.2));
    this.combat.pull(t, to, this.def.pullSpeed, 0.2);
    this.pose.rx = 0.2; this.pose.sy = 1.05;
    if (Math.hypot(t.pos.x - to.x, t.pos.z - to.z) < 0.5) this.endStage();
  }
  exitPull() {
    const t = this.target; if (t.dead) return;
    this.hit(t, this.def.damage);
    const f = this.fwd; this.combat.push(t, f.x, f.z, this.def.force);
    this.shake(0.15); this.vfx.sparks(t.pos.x, t.pos.y + 0.6, t.pos.z, 0xbfd4ff, 10, 3);
    this.vfx.ring(t.pos.x, null, t.pos.z, { r0: 0.4, r1: 2.2, dur: 0.3, color: 0xbfd4ff });
  }
  enterHit() {
    const t = this.target, d = this.def;
    this.hit(t, d.damage); this.combat.push(t, t.pos.x - this.p.pos.x, t.pos.z - this.p.pos.z, d.force);
    this.shake(0.28); this.sfx('boom');
    this.vfx.sparks(t.pos.x, t.pos.y + t.S.height * 0.45, t.pos.z, 0xbfd4ff, 14, 3.4);
    this.vfx.ring(t.pos.x, null, t.pos.z, { r0: 0.6, r1: 3.4, dur: 0.4, color: 0xbfd4ff });
  }
  // sin nada que agarrar: puñetazo de goma hacia delante (golpea lo que haya en el punto final)
  enterPunch() {
    const h = this.hookPoint(), d = this.def, f = this.fwd;
    this.sfx('boom'); this.shake(0.2);
    this.vfx.ring(h.x, h.y, h.z, { r0: 0.1, r1: 1.2, dur: 0.25, color: 0xcfe0ff, opacity: 0.7 });
    for (let i = 0; i < 6; i++) this.g.fx.sparkle(h.x, h.y, h.z, 0xbfd4ff, 2.4);
    for (const t of this.combat.inCircle(h.x, h.z, d.hitRadius)) { this.hit(t, d.damage); this.combat.push(t, f.x, f.z, d.force); }
  }
}
Object.defineProperties(TelescopicFistsSkill.prototype, Object.getOwnPropertyDescriptors(SwingMixin));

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
