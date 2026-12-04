import * as THREE from 'three';
import { clamp, damp } from './utils.js';
import { terrainH } from './terrain.js';
import { MINIONS, TEAM, NPC_KINDS, POWER_BUFF } from './skills/config.js';
import { ui } from './ui.js';
import { Soldier } from './soldier.js';

// COMBATE COMPARTIDO: objetivos (jefes y esbirros), estados (empuje, ralentizar, inmovilizar, cegar, marcar),
// esbirros ligeros y proyectiles. Lo usan las habilidades de los héroes y los ataques de los jefes.

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);

export const newStatus = () => ({ slow: 0, slowF: 1, root: 0, blind: 0, mark: 0 });

// Reduce los contadores de estado de un objetivo
export function tickStatus(st, dt) {
  st.slow = Math.max(0, st.slow - dt);
  if (st.slow <= 0) st.slowF = 1;
  st.root = Math.max(0, st.root - dt);
  st.blind = Math.max(0, st.blind - dt);
  st.mark = Math.max(0, st.mark - dt);
}

/* ------------------------------------------------------------------ */
/*  Objeto destructible (escombros, troncos, tablones): recibe el daño  */
/*  de los poderes como un objetivo inmóvil y se rompe al llegar a 0.   */
/* ------------------------------------------------------------------ */
class Prop {
  constructor(combat, { x, y, z, radius = 1.2, hp = 10, height = 1.5, label = 'Escombro', onBreak, mesh = null }) {
    this.combat = combat;
    this.mesh = mesh; // objeto 3D del escenario (lo pueden arrastrar el agua o el remolino)
    this.prop = true;
    this.heavy = true; // inmóvil: no se empuja ni se atrae
    this.pos = new THREE.Vector3(x, y, z);
    this.radius = radius;
    this.hp = hp;
    this.hpMax = hp;
    this.S = { height };
    this.barH = height + 0.4;
    this.label = label;
    this.st = newStatus();
    this.state = 'idle';
    this.dead = false;
    this.onBreak = onBreak;
  }
  takeDamage(n) {
    if (this.dead) return;
    this.hp = Math.max(0, this.hp - n);
    this.combat.vfx.dust(this.pos.x, this.pos.y + 0.5, this.pos.z, 3, 1);
    if (this.hp <= 0) this.destroy();
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.state = 'dead';
    const c = this.combat;
    c.vfx.dust(this.pos.x, this.pos.y + 0.4, this.pos.z, 10, 2);
    c.vfx.sparks(this.pos.x, this.pos.y + 0.8, this.pos.z, 0xd8b878, 12, 3);
    if (this.onBreak) this.onBreak();
    c.game.addScore(5);
  }
}

/* ------------------------------------------------------------------ */
/*  Combat                                                             */
/* ------------------------------------------------------------------ */
export class Combat {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.vfx = game.vfx;
    this.minions = [];
    this.orcs = [];            // orcos de los tableros (orcs.js): fuera de los combates de jefe
    this.projectiles = [];
    this.lingering = [];
    this.damageMul = 1; // multiplicador global de daño del equipo (reservado para poderes)
    this.spawnT = 0;
    this._stoneAmt = 0;
    this._stoneMats = null;
    this.projGeo = new THREE.SphereGeometry(1, 12, 10);
    this.props = [];
    this.frame = 0;
    this.src = null; // habilidad que está golpeando ahora (evita daño duplicado del mismo impacto)
  }
  // Registra un objeto destructible; devuelve el objetivo creado
  addProp(o) { const p = new Prop(this, o); this.props.push(p); return p; }
  removeProp(p) { const i = this.props.indexOf(p); if (i >= 0) this.props.splice(i, 1); }
  clearProps() { this.props.length = 0; }

  reset() {
    for (const m of this.minions) { if (!m.dead) this.scene.remove(m.group); }
    this.minions.length = 0;
    for (const o of this.orcs) { if (!o.dead) this.scene.remove(o.group); }
    this.orcs.length = 0;
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0;
    this.clearLingering();
    this.damageMul = 1;
    this.spawnT = 0;
    this.setStone(0);
  }

  /* ---------- objetivos ---------- */
  targets() {
    const out = [];
    const b = this.game.boss;
    if (b && b.state !== 'dead' && b.state !== 'enter') out.push(b);
    for (const m of this.minions) if (!m.dead) out.push(m);
    for (const o of this.orcs) if (!o.dead) out.push(o);
    for (const p of this.props) if (!p.dead) out.push(p);
    return out;
  }
  // Solo enemigos (jefe y NPC hostiles), sin escombros
  enemies() { return this.targets().filter((t) => !t.prop); }
  // Objetivos dentro de un círculo (se cuenta el radio del cuerpo)
  inCircle(x, z, r) {
    return this.targets().filter((t) => Math.hypot(t.pos.x - x, t.pos.z - z) < r + t.radius);
  }
  // Objetivos dentro de un cono (ángulo de frente en radianes, medio ángulo, alcance)
  inCone(x, z, facing, half, range) {
    const fx = Math.sin(facing), fz = Math.cos(facing);
    return this.targets().filter((t) => {
      const dx = t.pos.x - x, dz = t.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range + t.radius) return false;
      if (d < 0.01) return true;
      const ang = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
      return ang <= half + Math.atan2(t.radius, Math.max(d, 0.5));
    });
  }
  // El objetivo más cercano dentro del cono de puntería
  aimTarget(x, z, facing, half, range) {
    let best = null, bd = 1e9;
    for (const t of this.inCone(x, z, facing, half, range)) {
      const d = Math.hypot(t.pos.x - x, t.pos.z - z) + (t.prop ? 1000 : 0); // los enemigos tienen prioridad sobre los escombros
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /* ---------- efectos sobre objetivos ---------- */
  damage(t, n, { quiet = false } = {}) {
    if (!t || (t.dead)) return;
    // un mismo impacto de una habilidad solo cuenta una vez por objetivo y fotograma
    if (!quiet && this.src) {
      if (t._hitSrc === this.src && t._hitF === this.frame) return;
      t._hitSrc = this.src; t._hitF = this.frame;
    }
    const buff = !(this.src && this.src.member) && this.game.player && this.game.player.powerBuffT > 0 ? POWER_BUFF : 1; // botón PODER activo
    const mul = (t.st.mark > 0 ? 1.5 : 1) * this.damageMul * buff;
    // PESO DEL GOLPE: un instante de cámara lenta y una pequeña sacudida cuando el héroe del jugador acierta
    if (!quiet && !t.prop && !(this.src && this.src.member) && this.game.boss) { this.game.slowT = Math.max(this.game.slowT || 0, 0.06); this.game.chase.shake(0.1); }
    if (!t.prop && this.game.impactFx) this.game.impactFx.hit(t, n * mul, quiet); // el impacto se ve en el enemigo
    if (t.heavy) {
      t.takeDamage(n * mul, quiet);
      // número de daño sobre el jefe: los golpes sueltos siempre; el daño continuo se acumula
      t._acc = (t._acc || 0) + n * mul;
      if (!quiet || t._acc >= 2) {
        const shown = Math.round(t._acc);
        t._acc = 0;
        if (shown >= 1) this.game.floatAt(t.pos, t.S.height * 0.85 + (t.flyHeight || 0), `-${shown}`, shown >= 10 ? 'big' : 'dmg');
      }
    } else {
      const dmg = n * mul;
      t.hurt(dmg);
      t._acc = (t._acc || 0) + dmg;
      if (!quiet || t._acc >= 2) { const shown = Math.round(t._acc); t._acc = 0; if (shown >= 1) this.game.floatAt(t.pos, t.barH + 0.2, `-${shown}`, 'dmg'); }
    }
  }
  push(t, dx, dz, force) {
    const l = Math.hypot(dx, dz) || 1;
    const k = t.heavy ? 0.1 : 1; // los jefes casi no se mueven
    if (t.heavy) { t.kbx = (t.kbx || 0) + (dx / l) * force * k; t.kbz = (t.kbz || 0) + (dz / l) * force * k; }
    else { t.vel.x += (dx / l) * force; t.vel.z += (dz / l) * force; }
  }
  slow(t, f, s) {
    const sec = t.heavy ? s * 0.7 : s;
    t.st.slow = Math.max(t.st.slow, sec);
    t.st.slowF = Math.min(t.st.slowF, t.heavy ? Math.max(f, 0.55) : f);
  }
  root(t, s) { t.st.root = Math.max(t.st.root, t.heavy ? s * 0.5 : s); }
  blind(t, s) { t.st.blind = Math.max(t.st.blind, s); }
  mark(t, s) { t.st.mark = Math.max(t.st.mark, s); }
  // Atrae a un esbirro ligero hasta un punto (los pesados no se pueden atraer)
  pull(t, toPos, speed, secs = 0.5) {
    if (t.heavy) return false;
    t.pullTo.copy(toPos); t.pullSpeed = speed; t.pullT = secs;
    return true;
  }

  /* ---------- efectos sobre el héroe ---------- */
  hurtPlayer(from) { this.game.hitPlayer(1, from); }
  slowPlayer(f, s) { const p = this.game.player; p.slowT = Math.max(p.slowT, s); p.slowF = Math.min(p.slowF, f); }
  petrifyPlayer(s, fade = 1) { const p = this.game.player; if (p.petrifyT > 0.3 || p.shieldT > 0) return; p.petrifyT = s; p.petrifyFade = fade; ui.banner('find', '🗿 ¡Petrificado!', 'No puedes moverte unos segundos'); }
  pushPlayer(dx, dz, force) { const p = this.game.player; const l = Math.hypot(dx, dz) || 1; p.vx += (dx / l) * force; p.vz += (dz / l) * force; }
  // Tirón continuo (m/s) mientras se llame cada fotograma: remolino, ráfagas de viento
  dragPlayer(dx, dz, speed) { const p = this.game.player; const l = Math.hypot(dx, dz) || 1; p.driftX += (dx / l) * speed; p.driftZ += (dz / l) * speed; }

  /* ---------- objetos que sobreviven al ataque que los creó (muros, estatuas...) ---------- */
  // obj: { life, update?(dt), end() } — se retiran solos al agotarse la vida o al limpiar el combate
  linger(obj) { this.lingering.push(obj); return obj; }
  clearLingering() {
    for (const o of this.lingering) o.end();
    this.lingering.length = 0;
  }

  // Piedra: oscurece y apaga el color del modelo del héroe (amt 0..1) — desaparece progresivamente al terminar
  setStone(amt) {
    const model = this.game.player && this.game.player.model;
    if (!model) return;
    if (!this._stoneMats || this._stoneModel !== model) {
      this._stoneModel = model;
      this._stoneMats = [];
      model.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m.color) continue;
          if (!m.userData.stoneBase) m.userData.stoneBase = { c: m.color.clone(), r: m.roughness, mt: m.metalness };
          this._stoneMats.push(m);
        }
      });
    }
    if (Math.abs(amt - this._stoneAmt) < 0.004) return;
    this._stoneAmt = amt;
    const stone = new THREE.Color(0.46, 0.46, 0.5);
    for (const m of this._stoneMats) {
      const b = m.userData.stoneBase;
      m.color.copy(b.c).lerp(stone, amt);
      if (m.roughness !== undefined) m.roughness = b.r + (1 - b.r) * amt;
      if (m.metalness !== undefined) m.metalness = b.mt * (1 - amt);
    }
  }

  /* ---------- esbirros ---------- */
  // SOLDADOS del jefe de zona (src/soldier.js): esqueleto propio, animaciones, IA y barra de vida.
  // around: punto cerca del que aparecen (por defecto, junto al jefe, uno a cada lado)
  spawnMinions(n, around, kind = null) {
    const b = this.game.boss;
    const c = around || (b ? b.pos : this.game.player.pos);
    const color = b ? b.color : 0xb070ff;
    for (let i = 0; i < n && this.minions.filter((m) => !m.dead).length < MINIONS.max; i++) {
      const a = (b ? b.facing : 0) + (i - (n - 1) / 2) * 1.1 + Math.PI * 0.5 * (i % 2 ? 1 : -1) * 0.4, r = (b ? b.radius : 0) + 2.4 + i * 0.6;
      const k = kind || (i === n - 1 && n >= 3 ? 'bruto' : 'esbirro'); // el tercero es un bruto (más vida, más fuerte)
      const m = new Soldier(this, c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, NPC_KINDS[k] || NPC_KINDS.esbirro, { color, accent: 0xff4a3a, kind: k, glb: b && b.kind === 'kerberos' ? 'soldado' : b && b.kind === 'fenrir' ? (k === 'bruto' ? ['jefe_jeti', 1.16] : ['jeti', 1.5]) : b && b.kind === 'leviatan' ? (i % 2 ? ['monstruo', 1.2, { down: 0 }] : ['alien', 1.8, { down: 0.9 }]) : null }); // Leviatán (Apocalia): alienígenas y monstruos // Kerberos: soldados; Fenrir (nieve): jetis (1,5 m) y su jefe (1,16 × bruto 1,55 = 1,8 m, como los héroes más altos)
      // soldados del jefe: más resistentes que un NPC suelto (+10 % por zona), para que el combate dure
      if (b) { const k2 = 3 * (1 + ((this.game.mission && (this.game.mission.d ?? this.game.mission.n)) || 1) * 0.1); m.hp = m.hpMax = Math.round(m.hpMax * k2); }
      this.minions.push(m);
      this.vfx.sparks(m.pos.x, m.pos.y + 0.5, m.pos.z, color, 12, 2.5);
      if (this.vfx.ring) this.vfx.ring(m.pos.x, null, m.pos.z, { r0: 0.3, r1: 1.8, dur: 0.5, color });
    }
  }
  // soldados vivos (para la condición de victoria y la interfaz)
  aliveSoldiers() { return this.minions.filter((m) => !m.dead); }

  /* ---------- proyectiles ---------- */
  // owner: 'boss' (daña al héroe) | 'hero' (daña a los enemigos). light = se puede desviar con viento.
  fire({ pos, vel, radius = 0.6, color = 0xb070ff, life = 4, owner = 'boss', light = true, homing = 0, damage = 8 }) {
    const mesh = new THREE.Mesh(this.projGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2) }));
    mesh.scale.setScalar(radius);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    const halo = new THREE.Mesh(this.projGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(1.9);
    mesh.add(halo);
    const p = { mesh, pos: mesh.position, vel: vel.clone(), radius, life, owner, light, homing, damage, color, dead: false };
    this.projectiles.push(p);
    return p;
  }
  // Desvía los proyectiles ligeros que haya dentro de un círculo (los devuelve contra los enemigos)
  deflect(x, z, r) {
    let n = 0;
    for (const p of this.projectiles) {
      if (p.dead || !p.light || p.owner !== 'boss') continue;
      if (Math.hypot(p.pos.x - x, p.pos.z - z) < r) {
        p.vel.multiplyScalar(-1);
        p.owner = 'hero';
        p.life = Math.max(p.life, 2.5);
        this.vfx.sparks(p.pos.x, p.pos.y, p.pos.z, 0xffe9a0, 8, 2);
        n++;
      }
    }
    return n;
  }
  killProjectile(p) {
    p.dead = true;
    this.scene.remove(p.mesh);
    this.vfx.sparks(p.pos.x, p.pos.y, p.pos.z, p.color, 8, 2.4);
  }

  /* ---------- actualización ---------- */
  update(dt) {
    const g = this.game;
    const { player } = g;
    this.frame++;
    // (los soldados ya no aparecen sin fin: el jefe llega con 2-3 al empezar y hay que derrotarlos a todos)
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (m.dead) { this.minions.splice(i, 1); continue; }
      m.update(dt * (this.game.frost && this.game.frost.area ? this.game.frost.factor(m.group) : 1)); // Aurora Polar: solo los de dentro del aro
    }
    for (let i = this.orcs.length - 1; i >= 0; i--) {
      if (this.game.arena && this.game.arena.active) break; // en la arena del jefe los orcos del escenario quedan en pausa
      const o = this.orcs[i];
      if (o.dead) { this.orcs.splice(i, 1); continue; }
      o.update(dt * (this.game.frost && this.game.frost.area ? this.game.frost.factor(o.group) : 1));
    }
    for (let i = this.lingering.length - 1; i >= 0; i--) {
      const o = this.lingering[i];
      o.life -= dt;
      if (o.update) o.update(dt);
      if (o.life <= 0) { o.end(); this.lingering.splice(i, 1); }
    }
    // proyectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.dead) { this.projectiles.splice(i, 1); continue; }
      p.life -= dt;
      if (p.homing > 0 && p.owner === 'boss') {
        const dx = player.pos.x - p.pos.x, dz = player.pos.z - p.pos.z, dy = player.pos.y + player.H * 0.5 - p.pos.y;
        const l = Math.hypot(dx, dz, dy) || 1, sp = p.vel.length();
        p.vel.x += (dx / l) * sp * p.homing * dt * 2; p.vel.z += (dz / l) * sp * p.homing * dt * 2; p.vel.y += (dy / l) * sp * p.homing * dt * 2;
        p.vel.setLength(sp);
      }
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.rotation.y += dt * 4;
      if (p.life <= 0 || Math.abs(p.pos.x) > 130 || Math.abs(p.pos.z) > 130) { this.killProjectile(p); continue; }
      const gy = terrainH(p.pos.x, p.pos.z);
      if (p.pos.y < gy + 0.1) { this.killProjectile(p); continue; }
      if (p.owner === 'boss') {
        const dx = player.pos.x - p.pos.x, dz = player.pos.z - p.pos.z, dy = player.pos.y + player.H * 0.5 - p.pos.y;
        if (Math.hypot(dx, dz) < p.radius + player.R && Math.abs(dy) < player.H * 0.6 + p.radius) { this.killProjectile(p); g.hitPlayer(TEAM.projectileHit, p.pos); }
      } else {
        for (const t of this.targets()) {
          if (Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) < t.radius + p.radius) { const s0 = this.src; this.src = null; this.damage(t, t.heavy ? 8 : 4, { quiet: false }); this.src = s0; this.killProjectile(p); break; }
        }
      }
    }
    // piedra del héroe (petrificado)
    if (player.petrifyT > 0) this.setStone(player.petrifyT > player.petrifyFade ? 1 : player.petrifyT / player.petrifyFade);
    else if (this._stoneAmt > 0) this.setStone(0);
  }
}
