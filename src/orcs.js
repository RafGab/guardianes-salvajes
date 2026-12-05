import * as THREE from 'three';
import { Soldier } from './soldier.js';
import { terrainH, CFG } from './terrain.js';
import { NPC_KINDS } from './skills/config.js';

/* ======================================================================
   ORCOS DE LOS TABLEROS
   Campamentos de orcos (el modelo 3D del soldado, public/models/props/soldado.glb) repartidos por algunos
   mundos. Cada orco usa el mismo esqueleto, animaciones, barra de vida, reacción al daño y derrota que los
   soldados del jefe (soldier.js), así que todas las armas y poderes de los héroes les afectan igual, cada uno
   con su propio efecto.
   · Patrullan alrededor de su campamento; si el héroe entra en su rango (AGGRO) le persiguen y le atacan.
   · Si el héroe se aleja mucho de su campamento (LEASH), vuelven a patrullar.
   · Aurora Polar (Kira): los orcos alcanzados se quedan congelados (no se mueven ni atacan) y al terminar
     siguen como antes si les queda vida.
   ====================================================================== */
// campamentos por mundo (solo en algunos tableros)
export const ORC_WORLDS = { sandstorm: 2, quake: 2, rockslide: 3, fire: 2, extreme: 3 };
// JEFE DEL CAMPAMENTO con modelo propio en estos mundos: [modelo, altura (m) antes del tamaño de jefe ×1,25].
// ESCALA: el jefe mide unos 1,8 m de pie (1,25 × tamaño de jefe 1,25 con su volumen), como los héroes más altos (Voya 1,85, Kairo 1,9): nunca más grande que ellos
const ORC_BOSS = { fire: ['jefe_lava', 1.25], rockslide: ['jefe_orco', 1.25], quake: ['jefe_orco', 1.25], extreme: ['jefe_apocalia', 1.25] };
// SOLDADOS con modelo propio en algunos mundos (se alternan): Apocalia → alienígena (1,8 m, brazos en T) y monstruo (1,2 m encorvado, brazos ya caídos)
const ORC_SOLDIERS = { extreme: [['alien', 1.8, { down: 0.9 }], ['monstruo', 1.2, { down: 0 }]] };
// ESCORPIONES (carpeta MUNDOS: SCORPION.glb, con esqueleto propio de 13 huesos): sustituyen a los orcos en Dust Storm (Haboob).
// Mide 1 m con la cola alzada y 1 m de largo; el jefe del campamento es un escorpión mayor (×1,25: 1,25 m, por debajo de los héroes)
const SCORPION_WORLDS = new Set(['sandstorm']);
const SCORP_KINDS = { soldier: { ...NPC_KINDS.orco, name: 'Escorpión' }, boss: { ...NPC_KINDS.orcoJefe, name: 'Escorpión jefe' } };
let soldierN = 0;
const orcModel = (id, boss) => boss ? ORC_BOSS[id] : ORC_SOLDIERS[id] ? ORC_SOLDIERS[id][soldierN++ % ORC_SOLDIERS[id].length] : null;
const AGGRO = 11, LEASH = 26;
const rnd = (a, b) => a + Math.random() * (b - a);
const SKIP = new Set(['tree', 'rail', 'fence', 'obstacle']);

class Orc extends Soldier {
  constructor(combat, x, z, cat, home, glb) {
    const boss = cat === NPC_KINDS.orcoJefe || cat === SCORP_KINDS.boss;
    super(combat, x, z, cat, { accent: 0xff4a3a, kind: boss ? 'bruto' : 'orco', glb: glb || orcModel(combat.game.mission && combat.game.mission.id, boss) || 'soldado' });
    this.orc = true;
    this.home = home;
    this.aggro = false;
    this.frozenUntil = 0;
    this.patrol = new THREE.Vector3(x, 0, z);
    this.patrolT = rnd(0, 3);
    this.state = 'move';
    this.ice = null;
  }
  get frozen() { return performance.now() < this.frozenUntil; }
  // CONGELADO (Aurora Polar): no se mueve ni ataca durante `secs` segundos reales, cubierto de hielo
  // (el bloque de hielo, los cristales de los pies y el resplandor azul los pone la congelación general: freeze.js)
  freeze(secs) {
    if (this.dead) return;
    this.thawed = false;
    this.frozenUntil = Math.max(this.frozenUntil, performance.now() + secs * 1000);
    if (this.state === 'windup' || this.state === 'strike') this.setState('move');
    const vfx = this.combat.vfx;
    if (vfx.ice) vfx.ice(this.pos.x, this.pos.y + 0.6, this.pos.z, 6);
  }
  target() {
    const g = this.combat.game, p = g.player;
    if (this.aggro && p) return super.target();
    return { pos: this.patrol, R: 0, patrol: true };
  }
  update(dt) {
    if (this.dead) return;
    const g = this.combat.game, p = g.player;
    // congelado: inmóvil y sin atacar (el hielo se va al terminar)
    if (this.frozen) { this.speed = 0; this.flash = 0; this.group.position.copy(this.pos); return; }
    if (this.frozenUntil && !this.thawed) { this.thawed = true; this.st.slow = Math.max(this.st.slow, 0.9); this.st.slowF = Math.min(this.st.slowF, 0.4); } // recupera el movimiento poco a poco
    // detección del héroe
    if (p && g.state === 'playing') {
      const d = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z), dh = Math.hypot(p.pos.x - this.home.x, p.pos.z - this.home.z);
      if (!this.aggro && (d < AGGRO || this.hp < this.hpMax) && dh < LEASH) {
        this.aggro = true; this.atkCd = Math.max(this.atkCd, 0.5);
        if (g.floatAt) g.floatAt(this.pos, this.barH + 0.5, '¡!', 'big');
        for (const o of this.combat.orcs) if (o !== this && !o.dead && o.home === this.home) o.aggro = true; // avisa a su campamento
      } else if (this.aggro && (dh > LEASH + 6 || d > LEASH)) { this.aggro = false; this.hp = Math.min(this.hpMax, this.hp + this.hpMax * 0.3); }
    } else this.aggro = false;
    // patrulla tranquila alrededor del campamento
    if (!this.aggro) {
      this.patrolT -= dt;
      if (this.patrolT <= 0) { this.patrolT = rnd(3, 6); const a = rnd(0, Math.PI * 2), r = rnd(1, 5); this.patrol.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r); }
      this.atkCd = Math.max(this.atkCd, 0.4); // patrullando no ataca
      this.st.slow = Math.max(this.st.slow, 0.1); this.st.slowF = Math.min(this.st.slowF, 0.35); // camina despacio
    }
    super.update(dt);
  }
  // DERROTA: además de caer y desvanecerse, se rompe en fragmentos
  kill() {
    if (this.dead) return;
    const fx = this.combat.game.fx;
    if (fx && !this.iced) for (let i = 0; i < 8; i++) fx.rock(this.pos.x + rnd(-0.4, 0.4), this.pos.y + rnd(0.4, 1.4), this.pos.z + rnd(-0.4, 0.4));
    if (this.combat.vfx.dust) this.combat.vfx.dust(this.pos.x, this.pos.y + 0.5, this.pos.z, 8, 1.6);
    if (this.ice) this.ice.visible = false;
    super.kill();
  }
}

/* ESCORPIÓN: misma IA, vida, daño y reacciones que el orco (todas las armas y poderes le afectan igual), con su
   propio esqueleto (cuerpo, cola en 5 huesos, dos pinzas y cuatro patas) animado hueso a hueso:
   · andar: patas en dos grupos alternos (adelante-atrás y arriba-abajo) y el cuerpo se mece;
   · ataque: anticipación con la cola arqueada hacia atrás y las pinzas abiertas → picotazo de la cola hacia delante;
   · impacto: el cuerpo se encoge y la cola se recoge; derribado: vuelca de lado y se endereza. */
class Scorpion extends Orc {
  constructor(combat, x, z, cat, home) {
    super(combat, x, z, cat, home, ['escorpion', 1.0, {}]);
    this.sb = {};
    if (this.glbM) {
      this.glbM.traverse((o) => { if (o.isBone) { this.sb[o.name] = o; o.userData.r0 = o.rotation.clone(); } });
      // el modelo va unido a la cadera (no a la columna): sin el balanceo de un cuerpo humano
      this.rig.B.hips.add(this.glbM); this.glbM.position.set(0, -0.62, 0);
    }
    this.barH = 1.2 * cat.scale;
  }
  animate(dt) {
    const B = this.rig.B, S = this.sb;
    if (!S.body) return super.animate(dt);
    const k = Math.min(1, this.speed / (this.cat.speed * 1.1));
    this.phase += dt * (3 + this.speed * 4.5);
    const ph = this.phase, t = this.t;
    let tailX = Math.sin(t * 1.6) * 0.05, tipX = Math.sin(t * 1.6 + 0.8) * 0.08, clawOpen = 0.1 + 0.08 * Math.sin(t * 3.1), clawUp = 0, bodyX = 0, roll = 0, hipY = 0.62;
    if (this.state === 'windup') { const e = Math.min(1, this.stateT / 0.42); tailX = -0.32 * e; tipX = -0.4 * e; clawOpen = 0.1 + 0.45 * e; clawUp = 0.35 * e; bodyX = -0.1 * e; }
    else if (this.state === 'strike') { const e = Math.min(1, this.stateT / 0.18); tailX = -0.32 + 0.8 * e; tipX = -0.4 + 1.0 * e; clawOpen = 0.55 - 0.55 * e; clawUp = 0.35 * (1 - e); bodyX = -0.1 + 0.2 * e; }
    else if (this.state === 'recover') { const e = Math.min(1, this.stateT / 0.35); tailX = 0.48 * (1 - e); tipX = 0.6 * (1 - e); bodyX = 0.1 * (1 - e); }
    else if (this.state === 'spawn') { const e = Math.min(1, this.stateT / 0.6); hipY = 0.3 + 0.32 * e; }
    else if (this.state === 'down') { const e = Math.min(1, this.stateT / 0.25); roll = 2.6 * e; hipY = 0.62 + 0.25 * Math.sin(e * Math.PI); }
    else if (this.state === 'getup') { const e = Math.min(1, this.stateT / 0.45); roll = 2.6 * (1 - e); hipY = 0.62 + 0.25 * Math.sin(e * Math.PI); }
    if (this.hurtT > 0) { const h = Math.sin((this.hurtT / 0.28) * Math.PI); bodyX -= 0.15 * h; tailX -= 0.2 * h; clawUp += 0.3 * h; }
    B.hips.position.y = hipY; B.hips.rotation.set(0, 0, roll); B.spine.rotation.set(0, 0, 0); B.chest.rotation.set(0, 0, 0);
    S.body.rotation.x = bodyX + Math.sin(ph * 2) * 0.025 * k;
    S.body.position.y = S.body.userData.y0 ?? (S.body.userData.y0 = S.body.position.y);
    S.body.position.y = S.body.userData.y0 + Math.abs(Math.sin(ph)) * 0.012 * k;
    for (let i = 0; i < 5; i++) { const b = S['tail' + i]; if (b) b.rotation.x = (i < 3 ? tailX : tipX) * (0.6 + i * 0.2) + Math.sin(ph + i * 0.6) * 0.03 * k; }
    // patas: grupos alternos (delantera izq. + trasera dcha. / delantera dcha. + trasera izq.)
    const leg = (b, side, off) => { if (!b) return; const s = Math.sin(ph + off); b.rotation.y = s * 0.45 * k; b.rotation.z = side * Math.max(0, Math.cos(ph + off)) * 0.35 * k; };
    leg(S.leg_FL, -1, 0); leg(S.leg_BR, 1, 0); leg(S.leg_FR, 1, Math.PI); leg(S.leg_BL, -1, Math.PI);
    if (S.claw_L) { S.claw_L.rotation.y = -clawOpen; S.claw_L.rotation.x = -clawUp + Math.sin(ph) * 0.06 * k; }
    if (S.claw_R) { S.claw_R.rotation.y = clawOpen; S.claw_R.rotation.x = -clawUp - Math.sin(ph) * 0.06 * k; }
  }
}

// Coloca los campamentos de orcos del mundo actual (lejos del inicio, en terreno firme y despejado)
export function spawnOrcs(game) {
  const combat = game.combat, w = game.world, id = game.mission && game.mission.id;
  const n = ORC_WORLDS[id];
  if (!n) return;
  const S = CFG.START, tmp = [], camps = [];
  const victims = game.victims || [];
  // mundos con campamentos fijos (Apocalia: plazas elegidas sobre el suelo alcanzable de la isla)
  const fixed = w.city && w.city.orcCamps;
  if (fixed) for (const c of fixed) if (camps.length < n && !victims.some((v) => v.root && Math.hypot(v.root.position.x - c.x, v.root.position.z - c.z) < 6)) camps.push(new THREE.Vector3(c.x, terrainH(c.x, c.z), c.z));
  for (let tries = 0; tries < 600 && camps.length < n; tries++) {
    const a = Math.random() * Math.PI * 2, r = rnd(24, 78);
    const x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
    if (Math.abs(x) > 100 || Math.abs(z) > 100) continue;
    if (w.city && w.city.noSpawn && w.city.noSpawn(x, z)) continue;
    const th = terrainH(x, z);
    if (w.hasWater && th < w.waterY + 0.3) continue;
    let flat = true;
    for (const [ox, oz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (Math.abs(terrainH(x + ox, z + oz) - th) > 1.4) flat = false;
    if (!flat) continue;
    if (w.solidsNear && w.solidsNear(x - 3.5, x + 3.5, z - 3.5, z + 3.5, tmp).some((s) => !SKIP.has(s.tag) && s.y1 > th + 0.3 && s.y0 < th + 2)) continue;
    if (camps.some((c) => Math.hypot(c.x - x, c.z - z) < 26)) continue;
    if (victims.some((v) => v.root && Math.hypot(v.root.position.x - x, v.root.position.z - z) < 9)) continue;
    camps.push(new THREE.Vector3(x, th, z));
  }
  camps.forEach((home, ci) => {
    const count = 2 + (ci % 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd(0, 0.6), r = rnd(1.2, 2.6);
      const scorp = SCORPION_WORLDS.has(id), isBoss = i === count - 1 && count === 3;
      const cat = scorp ? (isBoss ? SCORP_KINDS.boss : SCORP_KINDS.soldier) : isBoss ? NPC_KINDS.orcoJefe : NPC_KINDS.orco;
      const o = new (scorp ? Scorpion : Orc)(combat, home.x + Math.cos(a) * r, home.z + Math.sin(a) * r, cat, home);
      o.facing = Math.random() * Math.PI * 2;
      combat.orcs.push(o);
    }
  });
}
