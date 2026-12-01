import * as THREE from 'three';
import { Skill, lerp, clamp } from './base.js';
import { Audio3D as audio } from '../audio.js';
import { ui } from '../ui.js';

/* ======================================================================
   JAGLION — ROCA EMERGENTE (botón de la Transformación en Roca, DOBLE pulsación)
   (Antes era el pilar de Dona al pulsar su velocidad quieta; Dona conserva solo el subterranismo.)
   Fases:
   1 TEMBLOR   (0,35 s) Jaglion se agacha y apoya; el suelo se agrieta en estrella alrededor, polvo y piedrecitas.
   2 EMERGE    la roca sale de debajo del terreno de forma progresiva (no de golpe) y lo eleva; salen despedidos
               fragmentos de piedra y tierra por la base, la cámara tiembla con el empuje.
   3 CORONA    al llegar arriba, un golpe seco: anillo de polvo, chispas de piedra y Jaglion se yergue con un pequeño
               rebote, estable sobre la roca (la roca es un sólido: se puede estar encima y bajar de ella).
   La roca la gestiona el mundo (W.spawnPillar: sólido dinámico que eleva a quien está encima y se hunde sola).
   ====================================================================== */
export class RockPillarSkill extends Skill {
  begin() {
    const p = this.p, w = this.g.world;
    if (!w || !w.spawnPillar || p.fly || p.swimming || !p.grounded) {
      if (!p.grounded) ui.banner('find', '🪨', 'Necesitas estar en el suelo para levantar la roca');
      return false;
    }
    this.dur = this.def.quakeT + this.def.riseT + this.def.settleT;
    this.start();
    return true;
  }
  build() {
    const d = this.def;
    return [
      { name: 'temblor', dur: d.quakeT, enter: this.enterQuake, tick: this.tickQuake },
      { name: 'emerge', dur: d.riseT, enter: this.enterRise, tick: this.tickRise },
      { name: 'corona', dur: d.settleT, enter: this.enterTop, tick: this.tickTop },
    ];
  }
  enterQuake() {
    const p = this.p, q = p.pos, gy = p.floorY(q.x, q.z, q.y + 0.5);
    this.at = new THREE.Vector3(q.x, gy, q.z);
    audio.sfx && audio.sfx('rumble');
    this.shake(0.12);
    // grietas en estrella que se abren desde sus pies
    if (this.v2 && this.v2.crack) for (let i = 0; i < 7; i++) this.v2.crack(q.x, q.z, 2.2 + Math.random() * 1.6, (i / 7) * Math.PI * 2 + Math.random() * 0.3, { life: this.def.quakeT + this.def.riseT + 0.8, width: 0.16, color: 0x8a6a3a });
    this.vfx.ring(q.x, gy + 0.05, q.z, { r0: 2.6, r1: 0.6, dur: this.def.quakeT, color: 0xb89a6a, opacity: 0.55, additive: false });
  }
  tickQuake(dt, k) {
    const pose = this.pose, q = this.at;
    pose.sy = 1 - 0.12 * Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5); // se agacha y se prepara
    pose.rz = Math.sin(this.t * 38) * 0.02 * k;                          // tiembla con el suelo
    if (Math.random() < dt * 30) this.g.fx.dustPuff(q.x + (Math.random() - 0.5) * 2.4, q.y + 0.05, q.z + (Math.random() - 0.5) * 2.4, 0.7);
    if (Math.random() < dt * 12) this.g.fx.rock(q.x + (Math.random() - 0.5) * 1.6, q.y, q.z + (Math.random() - 0.5) * 1.6);
  }
  enterRise() {
    const d = this.def, p = this.p, q = this.at;
    // la roca sube progresivamente: altura / tiempo de subida
    this.pillar = this.g.world.spawnPillar(q.x, q.z, p.pos.y, { rise: d.height / d.riseT, height: d.height, crystals: false, life: d.life });
    audio.sfx && audio.sfx('avalanche');
    this.shake(0.3);
    for (let i = 0; i < 14; i++) { this.g.fx.rock(q.x, q.y + 0.2, q.z); this.g.fx.dustPuff(q.x, q.y, q.z, 1.4); }
  }
  tickRise(dt, k) {
    const pose = this.pose, q = this.at, fx = this.g.fx;
    pose.sy = 0.88 + 0.04 * k;                                            // agachado, aguantando el empuje
    pose.rz = Math.sin(this.t * 30) * 0.025 * (1 - k);
    // fragmentos que se desprenden por la base y la tierra que se abre a su alrededor
    if (Math.random() < dt * 26) { const a = Math.random() * Math.PI * 2; fx.rock(q.x + Math.cos(a) * 1.3, q.y + 0.1, q.z + Math.sin(a) * 1.3); }
    if (Math.random() < dt * 22) { const a = Math.random() * Math.PI * 2; fx.dustPuff(q.x + Math.cos(a) * 1.6, q.y + 0.05, q.z + Math.sin(a) * 1.6, 1.1); }
    if (this.pillar) { const top = this.pillar.base + this.pillar.height; if (Math.random() < dt * 10) fx.rock(q.x + (Math.random() - 0.5) * 1.8, top - 0.3, q.z + (Math.random() - 0.5) * 1.8); }
    this.g.chase.shake(0.03);
  }
  enterTop() {
    const q = this.at, top = this.pillar ? this.pillar.base + this.pillar.height : this.p.pos.y;
    this.shake(0.22);
    audio.sfx && audio.sfx('land');
    this.vfx.ring(q.x, top + 0.04, q.z, { r0: 0.4, r1: 2.6, dur: 0.45, color: 0xd8c09a, opacity: 0.7, additive: false });
    this.vfx.ring(q.x, q.y + 0.06, q.z, { r0: 1.2, r1: 4.2, dur: 0.6, color: 0xb89a6a, opacity: 0.5, additive: false });
    for (let i = 0; i < 10; i++) { this.g.fx.rock(q.x, top, q.z); this.g.fx.dustPuff(q.x, q.y, q.z, 1.6); }
    ui.alert('🪨 Roca emergente', 800);
  }
  tickTop(dt, k) {
    const pose = this.pose;
    // se yergue con un pequeño rebote y queda estable sobre la roca
    pose.sy = lerp(0.92, 1, clamp(k * 1.4, 0, 1)) + Math.sin(k * Math.PI) * 0.05;
  }
}
