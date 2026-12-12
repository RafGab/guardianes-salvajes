import * as THREE from 'three';
import { fuegoModel } from './fogata.js';
import { terrainH, CFG } from './terrain.js';
import { HEALTH } from './skills/config.js';
import { propModel } from './props.js';

// MODELOS DE LOS EVENTOS (carpeta MUNDOS: AGUA_SALPICADURA, CARAMBANO, FALLA_TECTONICA). Si aún no han cargado, se usa
// la geometría de reserva de cada evento. Las copias comparten geometría y materiales (no se liberan al terminar).
const EV_MAT = {};
const FALLA_W = 0.06185;   // el cargador normaliza la altura a 1 y la falla es plana: así 1 de escala vuelve a ser 1 m de ancho
function evModel(name, tune) {
  const m = propModel(name);
  if (!m) return null;
  m.traverse((o) => {
    if (!o.isMesh) return;
    if (!EV_MAT[name]) { EV_MAT[name] = o.material.clone(); tune(EV_MAT[name]); }
    o.material = EV_MAT[name];
    if (name === 'ev_falla' && !o.geometry.attributes.color) pintaFalla(o.geometry);
    o.userData.shared = true; o.geometry.userData.shared = true; o.material.userData.shared = true;
  });
  return m;
}
// la falla no trae textura (es una placa lobulada con anillos): se le pinta una fisura central a lo largo de su eje z,
// de borde quebrado (hondo = negro, labios = tierra oscura, exterior = tierra revuelta)
function pintaFalla(geo) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  geo.computeBoundingBox();
  const bb = geo.boundingBox, cx = (bb.min.x + bb.max.x) / 2, hw = (bb.max.x - bb.min.x) / 2 || 1;
  const negro = new THREE.Color(0x070302), labio = new THREE.Color(0x3a2313), tierra = new THREE.Color(0x8a6238);
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) / hw, x = (p.getX(i) - cx) / hw - 0.13 * Math.sin(z * 7) - 0.07 * Math.sin(z * 17);
    const d = Math.abs(x);
    if (d < 0.17) c.copy(negro); else if (d < 0.42) c.copy(negro).lerp(labio, (d - 0.17) / 0.25); else c.copy(labio).lerp(tierra, Math.min(1, (d - 0.42) / 0.35));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
// quita una copia sin liberar lo compartido
function drop(o) { if (o && o.parent) o.parent.remove(o); }
const waterTune = (m) => { m.transparent = true; m.opacity = 0.9; m.roughness = 0.2; m.metalness = 0.05; m.depthWrite = true; if (m.map) { m.emissive = new THREE.Color(0x7fd8ff); m.emissiveMap = m.map; m.emissiveIntensity = 0.3; } };
const iceTune = (m) => { m.transparent = true; m.opacity = 0.93; m.roughness = 0.15; if (m.map) { m.emissive = new THREE.Color(0xbfe8ff); m.emissiveMap = m.map; m.emissiveIntensity = 0.28; } };
const rockTune = (m) => { m.color = new THREE.Color(0xffffff); m.vertexColors = true; m.roughness = 0.95; m.metalness = 0; m.flatShading = true; };
const glow = (col, k) => (m) => { if (m.map) { m.emissive = new THREE.Color(col); m.emissiveMap = m.map; m.emissiveIntensity = k; } };
const rayoTune = (m) => { glow(0xfff2b0, 0.9)(m); m.fog = false; };
const lluviaTune = (m) => { m.transparent = true; m.opacity = 0.3; m.depthWrite = false; m.color = new THREE.Color(0xcfe6ff); glow(0x9fd0ff, 0.8)(m); };
const troncoTune = (m) => { m.roughness = 0.95; m.metalness = 0; if (m.color) m.color.setHex(0xc8a888); glow(0x3a1406, 0.35)(m); };
// masa de agua: una fila de salpicaduras de `width` m de frente y `h` m de alto, orientada con el frente a lo largo de z
export function mkSplashFront(width, h, n) {
  const g = new THREE.Group(), parts = [];
  for (let i = 0; i < n; i++) {
    const m = evModel('ev_salpicadura', waterTune);
    if (!m) return null;
    const k = 1 - 0.3 * Math.abs((i + 0.5) / n - 0.5) * 2;
    const hh = h * k * rnd(0.85, 1.15), wx = (width / n) * 1.6;
    m.scale.set(wx / 1.64, hh, wx / 1.64); m.position.set(rnd(-0.4, 0.4), -hh * 0.08, ((i + 0.5) / n - 0.5) * width);
    m.rotation.y = rnd(0, 6.283);
    g.add(m); parts.push({ m, h: hh, w: wx / 1.64, ph: rnd(0, 6.283) });
  }
  g.userData.parts = parts;
  return g;
}
// hace bullir la masa de agua: cada salpicadura sube, baja y se abre a su ritmo
export function churn(front, t) {
  for (const q of front.userData.parts || []) { const a = Math.sin(t * 5 + q.ph); q.m.scale.set(q.w * (1 + 0.1 * a), q.h * (1 + 0.22 * a), q.w * (1 - 0.08 * a)); q.m.rotation.y += 0.01 * Math.sin(q.ph); }
}

/* ======================================================================
   EVENTOS OCASIONALES DE CADA MUNDO (se AÑADEN a los peligros de siempre; no tocan el mapa ni sus elementos)
   · hurricane  «Rayo perseguidor»      · fire     «Llamas volcánicas»      · flood  «Pequeñas olas»
   · sandstorm  «Plantas rodadoras»     · campfire «Caída de troncos»       · ice    «Bola de nieve gigante»
   · quake      «Grieta sísmica»
   Reglas comunes: aparecen de vez en cuando (con calma entre eventos), avisan antes (señal visual y sonido), el escudo
   protege siempre, saltar o apartarse también, la dificultad sube poco a poco y NUNCA bloquean caminos, portales ni
   a las personas que se rescatan (nada de esto es sólido ni alcanza a los rescatados).
   ====================================================================== */
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// anillo luminoso plano (aviso en el suelo)
function mkRing(col, r) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 36), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 44), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  g.add(disc, ring); g.scale.set(r, 1, r); g.renderOrder = 4;
  g.userData.setOp = (k) => { disc.material.opacity = 0.22 * k; ring.material.opacity = 0.95 * k; };
  g.userData.setCol = (c) => { disc.material.color.setHex(c); ring.material.color.setHex(c); };
  return g;
}
// destello de pantalla (relámpago): capa blanca-azulada sin interacción que se apaga con curva; no toca controles ni cámara
let _flashEl = null;
function screenFlash(color = '#dff4ff', peak = 0.55, ms = 380) {
  if (typeof document === 'undefined') return;
  if (!_flashEl) { _flashEl = document.createElement('div'); _flashEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;mix-blend-mode:screen'; document.body.appendChild(_flashEl); }
  const el = _flashEl; el.style.background = `radial-gradient(ellipse at 50% 40%, ${color} 0%, ${color}99 45%, transparent 100%)`;
  const t0 = performance.now();
  const step = () => { const k = (performance.now() - t0) / ms; if (k >= 1) { el.style.opacity = 0; return; } const f = k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 2.2); el.style.opacity = (peak * f * (0.8 + 0.2 * Math.sin(k * 60))).toFixed(3); requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// onda de choque: anillo que se abre y se desvanece sobre el suelo
function mkShock(col) {
  const m = mkRing(col, 1); m.userData.t = 0; return m;
}
function freeObj(o) {
  o.traverse((m) => { if (m.geometry && !m.userData.shared && !m.geometry.userData.shared) m.geometry.dispose(); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => { if (!x.userData.shared) x.dispose(); }); });
  if (o.parent) o.parent.remove(o);
}

class Base {
  constructor(ctx, cfg) {
    this.ctx = ctx; this.cfg = cfg;
    this.group = new THREE.Group(); ctx.scene.add(this.group);
    this.hdg = { x: 0, z: 1 }; this.prev = null;
    this.reset();
  }
  reset() {
    for (const e of this.evs || []) this.kill(e);
    this.evs = []; this.t = 0; this.said = new Set();
    this.next = rnd(this.cfg.first[0], this.cfg.first[1]);
  }
  get prog() { return clamp(this.t / 300, 0, 1) * clamp(((this.ctx.hz || 1) - 0.6) / 0.8 + 0.5, 0.5, 1.3); }
  say(id, title, sub, always) {
    if (!always && this.said.has(id)) return;
    this.said.add(id);
    if (this.ctx.ui && this.ctx.ui.banner) this.ctx.ui.banner('find', title, sub);
  }
  snd(name) { const a = this.ctx.audio; if (a && a[name]) { try { a[name](); } catch (e) { /* sin audio */ } } }
  ground(x, z) { return terrainH(x, z); }
  get P() { return this.ctx.player.pos; }
  air() { return this.P.y - this.ground(this.P.x, this.P.z); } // altura sobre el suelo (para saltar los obstáculos)
  inSafe(x, z, m = 4) { const S = CFG.SAFE; return !!S && Math.hypot(x - S.x, z - S.z) < S.r + m; }
  nearVictim(x, z, r) {
    for (const v of this.ctx.game.victims || []) { const p = v.root && v.root.position; if (p && Math.hypot(p.x - x, p.z - z) < r) return true; }
    return false;
  }
  okSpot(x, z, victimR = 4) { return !this.inSafe(x, z) && !this.nearVictim(x, z, victimR) && Math.abs(this.ground(x, z) - this.P.y) < 5; }
  // el héroe: ¿le alcanza algo en (x,z) con radio r? Devuelve 'shield' | 'hit' | null (una sola vez por quien lo llame)
  strikeAt(x, z, r, dmg, label, sub) {
    const g = this.ctx.game, P = this.P;
    if (this.inSafe(P.x, P.z, 0)) return null; // dentro del refugio nunca hay peligro
    if (Math.hypot(P.x - x, P.z - z) > r + this.ctx.player.R * 0.6) return null;
    if (g.shielded) { g.shieldBlock({ x, z }); return 'shield'; }
    return g.hurtHero(dmg, { from: { x, z }, label, sub }) ? 'hit' : null;
  }
  // golpe que quita un porcentaje de la vida máxima y NUNCA deja al héroe a cero
  golpePct(x, z, pct, label, sub) {
    const g = this.ctx.game;
    if (g.shielded) { g.shieldBlock({ x, z }); return 'shield'; }
    const L = g.hpRef; if (!L) return null;
    const dmg = Math.min(L.max * pct, L.hp - 1);
    if (dmg <= 0) return null;
    return g.hurtHero(dmg, { from: { x, z }, label, sub }) ? 'hit' : null;
  }
  push(dx, dz, k = 7) { const l = Math.hypot(dx, dz) || 1; this.ctx.player.vx = (dx / l) * k; this.ctx.player.vz = (dz / l) * k; }
  update(dt) {
    const { ctx } = this, g = ctx.game;
    if (!g || g.state !== 'playing' || g.boss || g.ended) return;
    this.t += dt;
    // rumbo del héroe (hacia dónde corre; si está quieto, hacia donde mira)
    const P = this.P;
    if (this.prev) {
      const dx = P.x - this.prev.x, dz = P.z - this.prev.z, l = Math.hypot(dx, dz);
      if (l > 0.02 && l < 3) { this.hdg.x += (dx / l - this.hdg.x) * Math.min(1, dt * 3); this.hdg.z += (dz / l - this.hdg.z) * Math.min(1, dt * 3); const n = Math.hypot(this.hdg.x, this.hdg.z) || 1; this.hdg.x /= n; this.hdg.z /= n; }
    } else if (ctx.player.facing !== undefined) { this.hdg.x = Math.sin(ctx.player.facing); this.hdg.z = Math.cos(ctx.player.facing); }
    this.prev = { x: P.x, z: P.z };
    for (let i = this.evs.length - 1; i >= 0; i--) if (this.tick(this.evs[i], dt)) { this.kill(this.evs[i]); this.evs.splice(i, 1); }
    if (!this.evs.length && !this.inSafe(P.x, P.z, 0)) { // nunca se prepara un evento con el héroe dentro del refugio
      this.next -= dt;
      if (this.next <= 0) {
        const e = this.launch();
        this.next = rnd(this.cfg.gap[0], this.cfg.gap[1]) / (1 + 0.45 * this.prog);
        if (e) this.evs.push(e);
      }
    }
  }
  dispose() { for (const e of this.evs || []) this.kill(e); this.evs = []; this.ctx.scene.remove(this.group); freeObj(this.group); }
}

/* ---------------------------------------------------------------------- */
/*  HURACÁN · RAYO PERSEGUIDOR                                            */
/* ---------------------------------------------------------------------- */
/*  HURACÁN · TORMENTA: nubes (NUBE_TORMENTA y NUBE_OSCURA), lluvia (LLUVIA) y relámpagos lejanos (RAYO),  */
/*  con la intensidad subiendo y bajando; el rayo perseguidor ilumina el escenario a través de ella        */
/* ---------------------------------------------------------------------- */
// NUBE_TORMENTA y NUBE_OSCURA con su textura original, en material mate (sin brillos ni reflejos) y un degradado
// que oscurece la panza para que conserven el volumen
const NUBE_MAT = {};
function mkNube(name) {
  const m = propModel(name);
  if (!m) return null;
  m.traverse((o) => {
    if (!o.isMesh) return;
    if (!NUBE_MAT[name]) {
      const geo = o.geometry.clone(), P = geo.attributes.position;
      geo.computeBoundingBox();
      const y0 = geo.boundingBox.min.y, h = geo.boundingBox.max.y - y0 || 1, col = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) { const k = 0.5 + 0.55 * ((P.getY(i) - y0) / h); col[i * 3] = k * 0.97; col[i * 3 + 1] = k * 0.98; col[i * 3 + 2] = k * 1.02; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.MeshBasicMaterial({ map: o.material.map, vertexColors: true, fog: false });
      geo.userData.shared = true; mat.userData.shared = true;
      NUBE_MAT[name] = { geo, mat };
    }
    o.geometry = NUBE_MAT[name].geo; o.material = NUBE_MAT[name].mat; o.userData.shared = true; o.castShadow = o.receiveShadow = false;
  });
  return m;
}
let FAR_BOLT = null;
function farBoltMat() { if (!FAR_BOLT) { FAR_BOLT = new THREE.MeshBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); FAR_BOLT.userData.shared = true; } return FAR_BOLT; }
const CLOUD_FLASH = new THREE.Color(0xdcebff);
const CLOUD_DIM = new THREE.Color(0.82, 0.84, 0.9);
class Tormenta {
  constructor(ctx) {
    this.ctx = ctx; this.group = new THREE.Group(); ctx.scene.add(this.group);
    this.light = new THREE.PointLight(0xcfe4ff, 0, 60, 1.4); this.group.add(this.light);   // siempre presente: no recompila sombreadores
    this.small = !!(ctx.world && ctx.world.mobile);
    this.clouds = []; this.rains = []; this.sky = []; this.t = 0; this.k = 0.5; this.peak = 0; this.nextSky = 3; this.L = 0; this.rainA = null;
  }
  reset() { this.t = 0; this.peak = 0; this.nextSky = 3; this.L = 0; for (const b of this.sky) drop(b.m); this.sky = []; }
  build() {
    if (this.clouds.length) return true;
    const P = this.ctx.player.pos, nc = this.small ? 10 : 16, nr = this.small ? 9 : 18;
    for (let i = 0; i < nc; i++) {
      const m = mkNube(i % 2 === 0 ? 'ev_nube' : 'ev_nube_oscura');
      if (!m) return false;
      const a = (i / nc) * 6.283 + rnd(-0.2, 0.2), r = i < 3 ? rnd(7, 14) : rnd(20, 46), sc = rnd(7, 12);
      m.scale.setScalar(0.01); this.group.add(m);
      this.clouds.push({ m, ox: Math.cos(a) * r, oz: Math.sin(a) * r, y: rnd(19, 27), sc, ph: rnd(0, 6.28), v: rnd(0.8, 2), born: i * 0.35, age: 0 });
    }
    for (let i = 0; i < nr; i++) {
      const m = evModel('ev_lluvia', lluviaTune);
      if (!m) break;
      const sc = rnd(2.6, 3.8); m.scale.setScalar(sc); this.group.add(m);
      this.rains.push({ m, x: P.x + rnd(-18, 18), z: P.z + rnd(-18, 18), y: rnd(0, 16), v: rnd(15, 21), sc });
    }
    return true;
  }
  flash(x, y, z, k = 1) { this.light.position.set(x, y + 4, z); this.L = k; }
  update(dt) {
    const ctx = this.ctx, g = ctx.game;
    if (!g || g.state !== 'playing') return;
    this.t += dt;
    // intensidad: oleadas lentas + rachas fuertes
    this.peak = Math.max(0, this.peak - dt / 9);
    if (Math.random() < dt / 28) this.peak = 1;
    this.k = clamp(0.5 + 0.28 * Math.sin(this.t * 0.11) + 0.12 * Math.sin(this.t * 0.37) + 0.45 * this.peak, 0.15, 1);
    const rain = ctx.world && ctx.world.rain;
    if (rain && rain.uniforms) { if (this.rainA === null) this.rainA = rain.uniforms.uAlpha.value; rain.uniforms.uAlpha.value = this.rainA * (0.55 + 0.9 * this.k); }
    this.light.intensity = this.L * 120; this.L = Math.max(0, this.L - dt * 5);
    if (!this.build()) return;
    const P = ctx.player.pos, cam = ctx.camera.position;
    for (const c of this.clouds) {
      c.ox += c.v * dt * (0.6 + this.k); if (c.ox > 48) c.ox -= 96;
      c.m.position.set(P.x + c.ox, P.y + c.y + Math.sin(this.t * 0.6 + c.ph) * 0.6, P.z + c.oz);
      c.age += dt;                                         // van apareciendo una tras otra al empezar la tormenta
      c.m.rotation.y = Math.atan2(cam.x - c.m.position.x, cam.z - c.m.position.z) + Math.sin(this.t * 0.25 + c.ph) * 0.35;
      c.m.scale.setScalar(Math.max(0.01, clamp((c.age - c.born) / 2.5, 0, 1)) * c.sc * (0.9 + 0.2 * this.k + 0.04 * Math.sin(this.t * 1.3 + c.ph)));
    }
    // las nubes se encienden por dentro con cada relámpago
    const fl = Math.min(1, this.L);
    for (const n of Object.values(NUBE_MAT)) n.mat.color.copy(CLOUD_DIM).multiplyScalar(1.05 - 0.2 * this.k).lerp(CLOUD_FLASH, fl * 0.7);
    const on = Math.round(this.rains.length * (0.35 + 0.65 * this.k));
    this.rains.forEach((r, i) => {
      r.m.visible = i < on;
      r.y -= r.v * dt * (0.8 + 0.4 * this.k); r.x += dt * 2.5 * this.k;
      if (r.y < -1 || Math.hypot(r.x - P.x, r.z - P.z) > 26) {
        if (r.y < -1 && i < on) ctx.fx.splash(r.x, terrainH(r.x, r.z), r.z, 3, 0.4);
        r.x = P.x + rnd(-20, 20); r.z = P.z + rnd(-20, 20); r.y = rnd(12, 17);
      }
      r.m.position.set(r.x, terrainH(r.x, r.z) + r.y, r.z); r.m.rotation.y = Math.atan2(cam.x - r.x, cam.z - r.z); r.m.rotation.z = 0.12 * this.k;
    });
    // relámpagos lejanos entre las nubes (sin daño)
    this.nextSky -= dt;
    if (this.nextSky <= 0 && this.clouds.length) {
      this.nextSky = rnd(2, 7) * (1.35 - this.k);
      const c = this.clouds[Math.floor(Math.random() * this.clouds.length)], m = evModel('ev_rayo', rayoTune);
      if (m) {
        const h = rnd(7, 12); m.scale.set(h * 0.45, h, h * 0.45); m.traverse((o) => { if (o.isMesh) o.material = farBoltMat(); }); m.position.set(c.m.position.x + rnd(-3, 3), c.m.position.y - h * 0.9, c.m.position.z);
        m.rotation.y = Math.atan2(cam.x - m.position.x, cam.z - m.position.z); this.group.add(m); this.sky.push({ m, t: 0 });
        this.flash(m.position.x, m.position.y, m.position.z, 0.6);
        if (this.k > 0.6) screenFlash('#cfe4ff', 0.18 * this.k, 260);
        if (ctx.audio && ctx.audio.noiseBurst && Math.random() < 0.7) ctx.audio.noiseBurst(1.1, 130, 0.14 * this.k, 'lowpass');
      }
    }
    for (let i = this.sky.length - 1; i >= 0; i--) { const b = this.sky[i]; b.t += dt; b.m.visible = b.t < 0.07 || (b.t > 0.12 && b.t < 0.28); if (b.t > 0.3) { drop(b.m); this.sky.splice(i, 1); } }
  }
  dispose() {
    const rain = this.ctx.world && this.ctx.world.rain;
    if (rain && rain.uniforms && this.rainA !== null) rain.uniforms.uAlpha.value = this.rainA;
    this.ctx.scene.remove(this.group);
  }
}

/* ---------------------------------------------------------------------- */
const BOLT_GEO = new THREE.CylinderGeometry(1, 1, 1, 4); BOLT_GEO.userData.shared = true;
const boltMat = () => new THREE.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending });
// tres intensidades: cada una con su color, su grosor y el porcentaje de vida que quita
const NIVELES = {
  azul: { ancho: 1.5, tinte: 0x2a7cff, pct: 0.1, core: 0xbfe0ff, halo: 0x1f6cff, ring: 0x2a8cff, flash: '#7ab8ff', peak: 0.35, w: 0.1, ramas: 3, shake: 0.18, nombre: '🔵 Rayo azul', luz: 1 },
  amarillo: { ancho: 2.2, tinte: 0xffc010, pct: 0.2, core: 0xfff8c8, halo: 0xffa800, ring: 0xffd020, flash: '#ffe27a', peak: 0.5, w: 0.15, ramas: 5, shake: 0.28, nombre: '🟡 Rayo amarillo', luz: 1.4 },
  blanco: { ancho: 3.2, tinte: 0xffffff, pct: 0.3, core: 0xffffff, halo: 0xdfe8ff, ring: 0xffffff, flash: '#ffffff', peak: 0.85, w: 0.26, ramas: 10, shake: 0.5, nombre: '⚪ ¡RAYO BLANCO!', luz: 2.4 },
};
class RayoPerseguidor extends Base {
  constructor(ctx) { super(ctx, { first: [16, 24], gap: [24, 38] }); }
  launch() {
    const p = this.prog;
    const v = pick(p < 0.25 ? ['single', 'single', 'shield'] : p < 0.55 ? ['single', 'triple', 'shield', 'line'] : ['single', 'triple', 'shield', 'line', 'triple']);
    const fx = 1 - 0.28 * p, S = [];
    if (v === 'single') S.push({ d: 0, track: 2.0, fix: 1.1 * fx, r: 2.1 });
    if (v === 'triple') for (let i = 0; i < 3; i++) S.push({ d: i * 1.35, track: 1.0, fix: 0.95 * fx, r: 1.9 });
    if (v === 'shield') S.push({ d: 0, track: 1.4, fix: 1.7, r: 3.6, big: true });
    if (v === 'line') {
      const H = this.hdg, P = this.P, side = rnd(-1, 1);
      for (let i = 0; i < 5; i++) { const dist = 6 + i * 4.2; S.push({ d: i * 0.5, track: 0, fix: 1.1 * fx, r: 2.3, x: P.x + H.x * dist - H.z * side * 2, z: P.z + H.z * dist + H.x * side * 2, zone: 5.5 }); }
    }
    for (const s of S) { const q = Math.random(); s.lv = s.big || q > 0.82 - 0.1 * p ? 'blanco' : q > 0.48 - 0.1 * p ? 'amarillo' : 'azul'; }
    this.say('rayo', '⚡ ¡Rayo perseguidor!', v === 'shield' ? 'Activa el escudo justo cuando caiga' : 'Salta, esquiva o usa el escudo antes de que caiga', true);
    this.snd('wind');
    return { v, t: 0, S: S.map((s) => ({ ...s, ph: 'wait', t: 0 })), zones: [] };
  }
  mkBolt(x, z, lv) {
    const g = new THREE.Group(), gy = this.ground(x, z), N = NIVELES[lv], cam = this.ctx.camera.position;
    const core = new THREE.MeshBasicMaterial({ color: N.tinte, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const halo = new THREE.MeshBasicMaterial({ color: N.halo, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const pieza = (px, py, pz, h, w, tilt, espejo) => {
      for (const [mat, k] of [[core, 1], [halo, 1.7]]) {
        const m = evModel('ev_rayo', rayoTune); if (!m) return;
        m.traverse((o) => { if (o.isMesh) o.material = mat; });
        const piv = new THREE.Group(); piv.position.set(px, py, pz); piv.rotation.y = Math.atan2(cam.x - px, cam.z - pz); piv.rotateZ(tilt);
        m.scale.set((espejo ? -w : w) * k, h, w * k); piv.add(m); g.add(piv);
      }
    };
    const H = 22, n = 3;
    for (let i = 0; i < n; i++) pieza(x, gy + (H / n) * i - 0.2, z, H / n + 0.8, N.ancho, 0, i % 2 === 1);        // tronco: nube → suelo
    for (let b = 0; b < N.ramas; b++) { const l = b % 2 ? 1 : -1; pieza(x + l * rnd(0.4, 1.6), gy + rnd(5, 17), z + rnd(-1, 1), rnd(3, 6), N.ancho * 0.55, l * rnd(0.6, 1.2), l < 0); }
    g.userData.mats = [core, halo];
    return g;
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx;
    let live = false;
    for (const s of e.S) {
      if (s.shock) { s.shockT += dt; const k = s.shockT / 0.7; if (k >= 1) { freeObj(s.shock); s.shock = null; } else { const e2 = 1 - Math.pow(1 - k, 3); s.shock.scale.set(s.r * (0.6 + 2.6 * e2), 1, s.r * (0.6 + 2.6 * e2)); s.shock.userData.setOp(1 - k); } }
      if (s.shock) live = true;
      if (s.ph === 'done') continue;
      live = true;
      if (s.ph === 'wait') {
        if (e.t < s.d) continue;
        if (s.x === undefined) { s.x = P.x; s.z = P.z; }
        s.ring = mkRing(NIVELES[s.lv].ring, s.r); this.group.add(s.ring); s.ph = 'track'; s.t = 0; this.snd('shimmer');
      }
      s.t += dt;
      const gy = this.ground(s.x, s.z);
      if (s.ph === 'track') {
        if (s.t < s.track) { s.x += (P.x - s.x) * Math.min(1, dt * 3.2); s.z += (P.z - s.z) * Math.min(1, dt * 3.2); } else { s.ph = 'fixed'; s.t = 0; s.ring.userData.setCol(NIVELES[s.lv].ring); this.snd('crack'); }
      }
      if (s.ph === 'fixed') {
        const k = s.t / s.fix;
        s.ring.userData.setOp(0.55 + 0.45 * Math.sin(s.t * (14 + 22 * k)));
        if (Math.random() < 0.35) ctx.fx.sparkle(s.x + rnd(-s.r, s.r) * 0.8, this.ground(s.x, s.z) + 0.2, s.z + rnd(-s.r, s.r) * 0.8, 0x9fe8ff, 1.5);
        if (s.t >= s.fix) this.strike(e, s);
      } else if (s.ph === 'bolt') {
        const fl = 0.65 + 0.35 * Math.sin(s.t * 110); s.bolt.userData.mats[0].opacity = Math.min(1, Math.max(0, (0.55 - s.t) * 4)) * (0.8 + 0.2 * fl); s.bolt.userData.mats[1].opacity = Math.max(0, 0.45 - s.t * 0.8) * fl; if (!s.re && s.t > 0.11) { s.re = true; screenFlash('#e8f8ff', 0.3, 220); ctx.fx.sparkle(s.x, this.ground(s.x, s.z) + 0.4, s.z, 0xbff4ff, 5); }
        if (s.t > 0.55) { freeObj(s.bolt); s.bolt = null; s.ph = s.zone ? 'zone' : 'done'; s.t = 0; if (!s.zone) freeObj(s.ring); }
      } else if (s.ph === 'zone') {
        // zona electrificada: cosquilleo de chispas y daño continuo (el escudo la anula)
        s.ring.userData.setOp(0.5 + 0.4 * Math.sin(s.t * 20)); s.ring.userData.setCol(0xb48cff);
        if (Math.random() < 0.5) ctx.fx.sparkle(s.x + rnd(-s.r, s.r) * 0.8, this.ground(s.x, s.z) + 0.3, s.z + rnd(-s.r, s.r) * 0.8, 0xb9a0ff, 2);
        if (s.t > s.zone) { freeObj(s.ring); s.ph = 'done'; }
      }
      if (s.ring && s.ph !== 'done') s.ring.position.set(s.x, gy + 0.12, s.z);
    }
    return !live;
  }
  strike(e, s) {
    const ctx = this.ctx, g = ctx.game, P = this.P, N = NIVELES[s.lv];
    // ¿alcanza al héroe? Entonces el rayo cae SOBRE él, para que el golpe se vea
    const alcanza = !this.inSafe(P.x, P.z, 0) && this.air() < 1.1 && Math.hypot(P.x - s.x, P.z - s.z) < s.r + ctx.player.R * 0.6 && !(this.protegido > 0);
    if (alcanza) { s.x = P.x; s.z = P.z; }
    const gy = this.ground(s.x, s.z);
    s.ph = 'bolt'; s.t = 0;
    s.bolt = this.mkBolt(s.x, s.z, s.lv); this.group.add(s.bolt);
    if (ctx.storm) ctx.storm.flash(s.x, gy, s.z, N.luz);
    ctx.chase.shake(N.shake); this.snd('boom'); this.snd('blast');
    screenFlash(N.flash, N.peak, s.lv === 'blanco' ? 620 : 340);
    s.shock = mkShock(N.core); s.shock.position.set(s.x, gy + 0.15, s.z); this.group.add(s.shock); s.shockT = 0;
    const big = s.lv === 'blanco' ? 2 : 1;
    for (let i = 0; i < 6 * big; i++) ctx.fx.smokePuff(s.x + rnd(-1, 1), gy + rnd(0.2, 3), s.z + rnd(-1, 1), 0.9, 0x6a7080);
    for (let i = 0; i < 16 * big; i++) ctx.fx.sparkle(s.x + rnd(-1, 1), gy + 0.3, s.z + rnd(-1, 1), N.ring, 4 * big);
    for (let i = 0; i < 5; i++) ctx.fx.dustPuff(s.x + rnd(-s.r, s.r) * 0.6, gy + 0.2, s.z + rnd(-s.r, s.r) * 0.6, 1.1);
    if (alcanza) {
      // un solo golpe por rayo y un respiro antes de que otro pueda volver a quitar vida
      const r = this.golpePct(s.x, s.z, N.pct, `${N.nombre}: −${Math.round(N.pct * 100)} % de vida`, 'Sal del círculo, salta o usa el escudo');
      if (r) this.protegido = 2.5;
      if (r === 'hit') {
        const a = rnd(0, 6.28);
        this.push(Math.cos(a), Math.sin(a), 4 + N.pct * 20);        // retroceso breve; el control sigue siendo del jugador
        ctx.player.hurtAnim = 0.75;
        this.calambre(N);
      }
    }
    s.ring.userData.setCol(0xffffff); s.ring.userData.setOp(1);
  }
  // electricidad recorriendo el cuerpo y sacudida del modelo durante un instante
  calambre(N) {
    this.quitarCalambre();
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: N.core, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(BOLT_GEO, mat); m.userData.shared = true; g.add(m); }
    this.group.add(g);
    this.zap = { g, mat, t: 0, col: N.ring, root: this.ctx.player.model && this.ctx.player.model.root };
    this.zap.rz = this.zap.root ? this.zap.root.rotation.z : 0;
  }
  quitarCalambre() {
    const z = this.zap; if (!z) return;
    if (z.root) z.root.rotation.z = z.rz;
    this.group.remove(z.g); z.mat.dispose(); this.zap = null;
  }
  update(dt) {
    super.update(dt);
    this.protegido = Math.max(0, (this.protegido || 0) - dt);
    const z = this.zap; if (!z) return;
    z.t += dt;
    if (z.t > 1.1) { this.quitarCalambre(); return; }
    const P = this.P, H = this.ctx.player.H || 2, A = new THREE.Vector3(), B = new THREE.Vector3(), U = new THREE.Vector3(0, 1, 0);
    const punto = (v) => v.set(P.x + rnd(-0.6, 0.6), P.y + rnd(0.1, H), P.z + rnd(-0.6, 0.6));
    for (const m of z.g.children) {
      punto(A); punto(B).lerpVectors(A, B, 0.6);
      const len = A.distanceTo(B);
      m.position.copy(A).lerp(B, 0.5); m.scale.set(0.028, len, 0.028); m.quaternion.setFromUnitVectors(U, B.sub(A).normalize()); m.visible = Math.random() < 0.8;
    }
    z.mat.opacity = 1 - z.t / 1.1;
    if (Math.random() < 0.6) this.ctx.fx.sparkle(P.x + rnd(-0.5, 0.5), P.y + rnd(0.2, H), P.z + rnd(-0.5, 0.5), z.col, 2.5);
    if (z.root && z.t < 0.55) { const k = 1 - z.t / 0.55; z.root.position.x += Math.sin(z.t * 90) * 0.09 * k; z.root.position.z += Math.cos(z.t * 77) * 0.09 * k; z.root.rotation.z = z.rz + Math.sin(z.t * 60) * 0.16 * k; }
    else if (z.root) z.root.rotation.z = z.rz;
  }
  reset() { this.quitarCalambre(); this.protegido = 0; super.reset(); }
  dispose() { this.quitarCalambre(); super.dispose(); }
  kill(e) { for (const s of e.S) { if (s.ring) freeObj(s.ring); if (s.bolt) freeObj(s.bolt); if (s.shock) freeObj(s.shock); s.ring = s.bolt = s.shock = null; s.ph = 'done'; } }
}

/* ---------------------------------------------------------------------- */
/*  LAVA · LLAMAS VOLCÁNICAS (llamas con formas definidas, estilo plataformas) */
/* ---------------------------------------------------------------------- */
// llama en forma de gota (3 capas: roja, naranja, amarilla); es un único objeto ligero sin luces
const FLAME_PROFILE = [[0, 0], [0.55, 0.05], [0.8, 0.28], [0.78, 0.55], [0.55, 0.95], [0.3, 1.35], [0.1, 1.75], [0, 2.0]].map(([r, y]) => new THREE.Vector2(r, y));
const FLAME_GEO = new THREE.LatheGeometry(FLAME_PROFILE, 10); FLAME_GEO.userData.shared = true;
function mkFlame(h, r) {
  // LLAMA_FUEGO.glb (modelo oficial): la envoltura mide 2 de alto como la llama de antes, así que la lógica de escala del evento no cambia
  const mdl = propModel('llama_fuego');
  if (mdl) {
    const g = new THREE.Group();
    mdl.scale.setScalar(2);
    mdl.traverse((o) => { if (o.isMesh && o.material && !o.material.userData.llama) { o.material.userData.llama = true; o.material.emissive = new THREE.Color(0xff7a20); o.material.emissiveMap = o.material.map || null; o.material.emissiveIntensity = 0.85; o.castShadow = false; } });
    g.add(mdl); g.userData.h = h; g.userData.r = r; g.scale.set(r, h / 2, r); g.userData.model = true;
    return g;
  }
  const g = new THREE.Group();
  [[0xe8321a, 1, 1], [0xff8f1a, 0.72, 0.8], [0xffe14a, 0.42, 0.55]].forEach(([c, s, hh], i) => {
    const m = new THREE.Mesh(FLAME_GEO, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.96 - i * 0.04 }));
    m.userData.shared = true; m.scale.set(s, hh, s); m.position.y = i * 0.02; g.add(m);
  });
  g.userData.h = h; g.userData.r = r; g.scale.set(r, h / 2, r);
  return g;
}
class LlamasVolcanicas extends Base {
  constructor(ctx) { super(ctx, { first: [14, 22], gap: [20, 32] }); }
  spot(dist, side = 0) { const H = this.hdg, P = this.P; return [P.x + H.x * dist - H.z * side, P.z + H.z * dist + H.x * side]; }
  launch() {
    const p = this.prog, H = this.hdg, P = this.P;
    const v = pick(p < 0.25 ? ['single', 'single', 'column'] : p < 0.55 ? ['single', 'sequence', 'column', 'wave'] : ['sequence', 'column', 'wave', 'sequence']);
    const F = [];
    const add = (x, z, o) => { if (this.okSpot(x, z, 3)) F.push({ x, z, ph: 'wait', t: 0, warn: 1.5, live: 1.7, h: 3.4, r: 0.85, hr: 1.1, ...o }); };
    if (v === 'single') { const [x, z] = this.spot(rnd(5, 8), rnd(-3, 3)); add(x, z, {}); }
    if (v === 'sequence') for (let i = 0; i < 5; i++) { const [x, z] = this.spot(5 + i * 3.1, Math.sin(i * 1.3) * 3); add(x, z, { d: i * 0.4, warn: 1.25, live: 1.4 }); }
    if (v === 'column') { const [x, z] = this.spot(rnd(7, 10), rnd(-2, 2)); add(x, z, { warn: 2.0, live: 2.4, h: 6.2, r: 1.7, hr: 2.0 }); }
    if (v === 'wave') {
      // una fila de llamas pequeñas que cruza el recorrido de lado a lado (hay que saltarla o protegerse)
      const sx = Math.random() < 0.5 ? 1 : -1, px = -H.z * sx, pz = H.x * sx, cx = P.x + H.x * 11, cz = P.z + H.z * 11;
      for (let i = 0; i < 5; i++) { const lane = (i - 2) * 1.5; add(cx - px * 9 + H.x * lane, cz - pz * 9 + H.z * lane, { dirx: px, dirz: pz, warn: 1.6, live: 3.2, h: 2.2, r: 0.7, hr: 0.9 }); }
    }
    if (!F.length) return null;
    this.say('llamas', '🔥 ¡Llamas volcánicas!', 'Las grietas brillan: salta, aléjate o usa el escudo', true);
    this.snd('rumble');
    return { v, t: 0, F };
  }
  tick(e, dt) {
    e.t += dt; const ctx = this.ctx, P = this.P; let live = false;
    for (const f of e.F) {
      if (f.ph === 'done') continue;
      live = true;
      if (f.ph === 'wait') {
        if (e.t < (f.d || 0)) continue;
        f.crack = new THREE.Group();
        for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.16), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.95 })); const a = (i / 4) * Math.PI + rnd(-0.2, 0.2); b.rotation.y = a; b.position.set(Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2); f.crack.add(b); }
        f.ringM = mkRing(0xff5a1a, f.hr); f.crack.add(f.ringM);
        this.group.add(f.crack); f.ph = 'warn'; f.t = 0; this.snd('hiss');
      }
      f.t += dt;
      const gy = this.ground(f.x, f.z);
      if (f.crack) f.crack.position.set(f.x, gy + 0.1, f.z);
      if (f.ph === 'warn') {
        const k = f.t / f.warn, pulse = 0.6 + 0.4 * Math.sin(f.t * (10 + 20 * k));
        f.crack.children.forEach((c) => { if (c.material && c.material.color) c.material.color.setHex(pulse > 0.8 ? 0xffd23a : 0xff5a1a); });
        f.ringM.userData.setOp(pulse);
        if (Math.random() < 0.4) ctx.fx.ember(f.x + rnd(-0.6, 0.6), gy + 0.1, f.z + rnd(-0.6, 0.6), 0.8);
        if (f.t >= f.warn) {
          f.fl = mkFlame(f.h, f.r); f.fl.position.set(f.x, gy - 0.1, f.z); this.group.add(f.fl); f.ph = 'live'; f.t = 0; f.hit = false;
          f.glow = mkRing(0xff7a1a, 1); this.group.add(f.glow);
          for (let q = 0; q < 12; q++) ctx.fx.ember(f.x + rnd(-1, 1), gy + 0.2, f.z + rnd(-1, 1), 1.3);
          for (let q = 0; q < 4; q++) ctx.fx.dustPuff(f.x + rnd(-1, 1), gy + 0.2, f.z + rnd(-1, 1), 1.1);
          this.snd('eruption'); ctx.chase.shake(0.12);
        }
      } else if (f.ph === 'live') {
        if (f.dirx !== undefined) { f.x += f.dirx * 5.2 * dt; f.z += f.dirz * 5.2 * dt; }
        const gy2 = this.ground(f.x, f.z);
        const grow = Math.min(1, f.t / 0.22), fade = f.t > f.live - 0.35 ? Math.max(0, (f.live - f.t) / 0.35) : 1, fl = 1 + 0.12 * Math.sin(f.t * 22 + f.x);
        f.fl.scale.set(f.r * (1 + 0.08 * Math.sin(f.t * 17)) * fade, f.h / 2 * grow * fl * fade + 0.01, f.r * (1 + 0.08 * Math.cos(f.t * 19)) * fade);
        f.fl.position.set(f.x, gy2 - 0.1, f.z); f.fl.rotation.y += dt * 2;
        f.crack.position.set(f.x, gy2 + 0.1, f.z);
        // volumen: la malla da la forma definida y las partículas en capas dan profundidad (base densa, punta suelta, humo, brasas)
        const live2 = fade > 0.3 ? Math.min(1, f.t / 0.3) : 0;
        for (let q = 0; q < 2; q++) if (Math.random() < 0.8 * live2) ctx.fx.flame(f.x + rnd(-f.r, f.r) * 0.5, gy2 + rnd(0, f.h * 0.75), f.z + rnd(-f.r, f.r) * 0.5, 0.8 * (f.h / 3.4 + 0.5) * fade, f.r * 0.5);
        if (Math.random() < 0.5) ctx.fx.ember(f.x, gy2 + rnd(0.5, f.h * 0.8), f.z, 0.9);
        if (Math.random() < 0.22) ctx.fx.smokePuff(f.x, gy2 + f.h * 0.9, f.z, 0.9, 0x3a2a22);
        if (f.glow) { f.glow.position.set(f.x, gy2 + 0.15, f.z); const gk = (0.8 + 0.2 * Math.sin(f.t * 17 + f.x)) * fade; f.glow.userData.setOp(gk); f.glow.scale.set(f.hr * 1.5, 1, f.hr * 1.5); }
        f.ringM.userData.setOp(0.5);
        // ¿toca el fuego? (hay que estar en la zona y por debajo de la altura de la llama: saltar la llama pequeña lo evita)
        if (!f.hit && f.t > 0.15 && this.air() < f.h * 0.5 && Math.hypot(P.x - f.x, P.z - f.z) < f.hr) {
          f.hit = true;
          const r = this.strikeAt(f.x, f.z, f.hr, 9, '🔥 ¡Te quemas!', 'Salta, aléjate o usa el escudo cuando brillen las grietas');
          if (r === 'hit') e.burn = 2.2;
        }
        if (f.t >= f.live) { freeObj(f.fl); freeObj(f.crack); if (f.glow) freeObj(f.glow); f.glow = null; f.ph = 'done'; for (let q = 0; q < 3; q++) ctx.fx.smokePuff(f.x, this.ground(f.x, f.z) + 1 + q * 0.8, f.z, 1.2, 0x2a2420); }
      }
    }
    // animación de quemadura: el héroe humea y prende unos segundos (el escudo la apaga)
    if (e.burn > 0) {
      e.burn -= dt;
      if (ctx.game.shielded) e.burn = 0;
      else { ctx.fx.flame(P.x, P.y + 0.6, P.z, 0.6, 0.3); if (Math.random() < 0.4) ctx.fx.ember(P.x, P.y + 0.8, P.z, 0.8); ctx.game.hurtHero(2.2 * dt, { dot: true }); }
    }
    return !live && !(e.burn > 0);
  }
  kill(e) { for (const f of e.F) { if (f.fl) freeObj(f.fl); if (f.crack) freeObj(f.crack); if (f.glow) freeObj(f.glow); f.fl = f.crack = f.glow = null; f.ph = 'done'; } }
}

/* ---------------------------------------------------------------------- */
/*  VOLCÁN · FLUJO DE LAVA (modelo FLUJO_DE_LAVA): segundo evento, independiente de las llamas            */
/* ---------------------------------------------------------------------- */
const LAVA_VERT = `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const LAVA_FRAG = `uniform float uT; uniform float uCool; uniform vec2 uDir; varying vec3 vW;
  float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
  void main() {
    vec2 p = vW.xz * 0.9 - uDir * uT * 1.7;
    float a = n(p) * 0.6 + n(p * 2.3 - uDir * uT * 0.8) * 0.3 + n(p * 5.0) * 0.1;
    vec3 c = mix(vec3(1.0, 0.82, 0.18), vec3(1.0, 0.28, 0.02), smoothstep(0.28, 0.5, a));
    c = mix(c, vec3(0.16, 0.04, 0.02), smoothstep(0.55, 0.7, a));           // costra que flota
    c = mix(c, vec3(0.09, 0.06, 0.05), uCool);                              // al enfriarse se apaga
    gl_FragColor = vec4(c * 1.15, 1.0);
  }`;
// geometría del modelo FLUJO_DE_LAVA sin sus vértices sueltos laterales, centrada y de 1×1×1 (para escalarla por tramos)
let LAVA_GEO = null;
function geoLava() {
  if (LAVA_GEO) return LAVA_GEO;
  const m = propModel('ev_lava');
  if (!m) return null;
  let mesh = null; m.updateMatrixWorld(true); m.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const src = mesh.geometry, at = src.attributes.position, pts = [], v = new THREE.Vector3(), bb = new THREE.Box3();
  for (let i = 0; i < at.count; i++) { pts.push(v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).clone()); bb.expandByPoint(pts[i]); }
  const idx = src.index ? src.index.array : [...pts.keys()], lim = bb.min.x + (bb.max.x - bb.min.x) * 0.74, out = [];
  for (let t = 0; t < idx.length; t += 3) if ((pts[idx[t]].x + pts[idx[t + 1]].x + pts[idx[t + 2]].x) / 3 < lim) out.push(pts[idx[t]], pts[idx[t + 1]], pts[idx[t + 2]]);
  const geo = new THREE.BufferGeometry().setFromPoints(out);
  geo.computeBoundingBox();
  const c = geo.boundingBox.getCenter(new THREE.Vector3()), size = geo.boundingBox.getSize(new THREE.Vector3());
  geo.translate(-c.x, -geo.boundingBox.min.y, -c.z); geo.scale(1 / size.x, 1 / size.y, 1 / size.z);
  geo.computeVertexNormals(); geo.userData.shared = true;
  return (LAVA_GEO = geo);
}
class FlujoLava extends Base {
  constructor(ctx) {
    super(ctx, { first: [30, 42], gap: [34, 50] });
    this.light = new THREE.PointLight(0xff6a1a, 0, 22, 1.5); this.group.add(this.light);
  }
  // cuántos tramos seguidos caben desde (x, z) en esa dirección (sin paredes, refugio ni víctimas)
  recorre(x, z, dx, dz) {
    let gy = this.ground(x, z), n = 0;
    for (; n < 17; n++) {
      const px = x + dx * 1.5 * n, pz = z + dz * 1.5 * n, y = this.ground(px, pz);
      if (this.inSafe(px, pz, 2) || this.nearVictim(px, pz, 3) || Math.abs(y - gy) > 1.5) break;
      gy = y;
    }
    return n;
  }
  launch() {
    const P = this.P, H = this.hdg;
    let best = null;
    // se busca el mejor cauce que cruce por delante del héroe (ambos lados, varias distancias)
    for (const ahead of [8, 5, 11]) for (const side of Math.random() < 0.5 ? [1, -1] : [-1, 1]) {
      const dx = -H.z * side, dz = H.x * side, x = P.x + H.x * ahead - dx * 12, z = P.z + H.z * ahead - dz * 12;
      if (!this.okSpot(x, z, 3)) continue;
      const n = this.recorre(x, z, dx, dz);
      if (n >= 8 && (!best || n > best.n)) best = { x, z, dx, dz, n };
    }
    if (!best) return null;
    const { x, z, dx, dz } = best;
    const mat = new THREE.ShaderMaterial({ vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG, uniforms: { uT: { value: 0 }, uCool: { value: 0 }, uDir: { value: new THREE.Vector2(dx, dz) } } });
    this.say('flujo', '🌋 ¡Río de lava!', 'Sáltalo, rodéalo o usa el escudo', true);
    this.snd('rumble');
    return { t: 0, ph: 'warn', x, z, dx, dz, px: x, pz: z, gy: this.ground(x, z), segs: [], acc: 1.5, len: 0, mat, hit: 0 };
  }
  addPatch(e, x, z) {
    const geo = geoLava();
    if (!geo) return false;
    const m = new THREE.Mesh(geo, e.mat);
    // se adapta al terreno: orientada según la pendiente del punto
    const n = new THREE.Vector3(this.ground(x - 0.8, z) - this.ground(x + 0.8, z), 1.6, this.ground(x, z - 0.8) - this.ground(x, z + 0.8)).normalize();
    const g = new THREE.Group(); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); g.position.set(x, this.ground(x, z) + 0.02, z);
    m.scale.set(rnd(2.3, 2.9), 0.32, 3.6); m.rotation.y = Math.atan2(e.dx, e.dz) + (Math.random() < 0.5 ? Math.PI : 0) + rnd(-0.2, 0.2); g.add(m);
    g.scale.setScalar(0.2); this.group.add(g); e.segs.push({ g, x, z });
    return true;
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx; e.mat.uniforms.uT.value += dt;
    if (e.ph === 'warn') {
      for (let q = 0; q < 2; q++) if (Math.random() < 0.7) ctx.fx.ember(e.x + rnd(-1.5, 1.5), e.gy + 0.2, e.z + rnd(-1.5, 1.5), 1.2);
      if (Math.random() < 0.3) ctx.fx.smokePuff(e.x, e.gy + 0.6, e.z, 1.2, 0x3a2a22);
      this.light.position.set(e.x, e.gy + 1.5, e.z); this.light.intensity = 14 * (e.t / 2);
      if (e.t > 2) { e.ph = 'flow'; e.t = 0; this.snd('eruption'); ctx.chase.shake(0.14); }
      return false;
    }
    if (e.ph === 'flow') {
      const step = 4.2 * dt; e.acc += step; e.len += step;
      while (e.acc >= 1.5 && e.ph === 'flow') {
        e.acc -= 1.5;
        const w = Math.sin(e.segs.length * 0.8) * 0.55, x = e.px - e.dz * w, z = e.pz + e.dx * w;
        // la lava no sube paredes ni entra en el refugio o sobre las víctimas
        if (this.inSafe(x, z, 2) || this.nearVictim(x, z, 3) || Math.abs(this.ground(x, z) - e.gy) > 1.5 || !this.addPatch(e, x, z)) { e.ph = 'hold'; e.t = 0; break; }
        e.gy = this.ground(x, z); e.hx = x; e.hz = z; e.px += e.dx * 1.5; e.pz += e.dz * 1.5;
        for (let q = 0; q < 5; q++) ctx.fx.ember(x + rnd(-1, 1), e.gy + 0.3, z + rnd(-1, 1), 1.2);
      }
      if (e.len > 26) { e.ph = 'hold'; e.t = 0; }
    } else if (e.ph === 'hold' && e.t > 4.5) { e.ph = 'cool'; e.t = 0; this.snd('hiss'); }
    const cool = e.ph === 'cool' ? Math.min(1, e.t / 2) : 0;
    e.mat.uniforms.uCool.value = cool;
    for (const s of e.segs) {
      if (e.ph !== 'cool' && s.g.scale.x < 1) s.g.scale.setScalar(Math.min(1, s.g.scale.x + dt * 2.6));
      if (e.ph === 'cool' && e.t > 2) s.g.position.y -= dt * 0.25;
    }
    // salpicaduras, humo y brasas a lo largo del río
    if (e.segs.length) for (let q = 0; q < 3; q++) {
      const s = e.segs[Math.floor(Math.random() * e.segs.length)], gy = this.ground(s.x, s.z);
      if (cool < 0.5 && Math.random() < 0.5) ctx.fx.ember(s.x + rnd(-1.2, 1.2), gy + 0.3, s.z + rnd(-1.2, 1.2), 1);
      if (cool < 0.3 && Math.random() < 0.12) ctx.fx.flame(s.x + rnd(-1, 1), gy + 0.3, s.z + rnd(-1, 1), 0.7, 0.3);
      if (Math.random() < 0.09) ctx.fx.smokePuff(s.x, gy + 0.8, s.z, 1, 0x3a2a22);
    }
    if (e.hx !== undefined) this.light.position.set(e.hx, e.gy + 1.6, e.hz);
    this.light.intensity = 22 * (1 - cool) * (0.85 + 0.15 * Math.sin(e.mat.uniforms.uT.value * 9));
    // peligro: pisar la lava quema (saltando se pasa por encima; el escudo protege)
    e.hit -= dt;
    if (cool < 0.4 && e.hit <= 0 && this.air() < 0.7) {
      const s = e.segs.find((q) => q.g.scale.x > 0.6 && Math.hypot(P.x - q.x, P.z - q.z) < 1.3);
      if (s && this.strikeAt(s.x, s.z, 1.3, 7, '🌋 ¡Pisas la lava!', 'Salta el río, rodéalo o usa el escudo')) { e.hit = 1.1; for (let q = 0; q < 6; q++) ctx.fx.flame(P.x, P.y + 0.4, P.z, 0.7, 0.35); }
    }
    return e.ph === 'cool' && e.t > 3.6;
  }
  kill(e) { for (const s of e.segs) drop(s.g); e.segs = []; e.mat.dispose(); this.light.intensity = 0; }
}

/* ---------------------------------------------------------------------- */
/*  INUNDACIÓN · PEQUEÑAS OLAS                                            */
/* ---------------------------------------------------------------------- */
const WAVE_GEO = (() => { const g = new THREE.CylinderGeometry(0.62, 0.62, 1, 14, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); g.userData.shared = true; return g; })();
const FOAM_GEO = (() => { const g = new THREE.SphereGeometry(0.28, 7, 5); g.userData.shared = true; return g; })();
function mkWave(width) {
  const g = new THREE.Group(); g.userData.w = width;
  const body = new THREE.Mesh(WAVE_GEO, new THREE.MeshStandardMaterial({ color: 0x1fc8e6, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.88, emissive: 0x0a5a78, emissiveIntensity: 0.4 }));
  body.userData.shared = true; body.scale.set(1.2, 1.1, width); g.add(body);
  const foam = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, width * 0.98), new THREE.MeshBasicMaterial({ color: 0xf4ffff })); foam.position.set(0.1, 0.62, 0); g.add(foam);
  for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(FOAM_GEO, foam.material); b.userData.shared = true; b.position.set(rnd(-0.1, 0.4), rnd(0.45, 0.75), (i / 8 - 0.5) * width * 0.92); b.scale.setScalar(rnd(0.6, 1.2)); g.add(b); }
  g.userData.foam = foam;
  return g;
}
class PequenasOlas extends Base {
  constructor(ctx) { super(ctx, { first: [14, 22], gap: [18, 30] }); }
  launch() {
    const p = this.prog, H = this.hdg, P = this.P;
    const v = pick(p < 0.3 ? ['single', 'single', 'lateral'] : ['single', 'double', 'push', 'lateral', 'double']);
    const W = [];
    const mk = (d, dirx, dirz, cx, cz, o) => W.push({ d, dirx, dirz, cx, cz, w: 7.5 + rnd(0, 2.5), speed: 5.8 + 1.2 * p, ph: 'wait', t: 0, dist: 0, len: 30, ...o });
    const side = Math.random() < 0.5 ? 1 : -1;
    if (v === 'single' || v === 'double') for (let i = 0; i < (v === 'double' ? 2 : 1); i++) mk(i * 2.6, -H.x, -H.z, P.x + H.x * 18, P.z + H.z * 18, {});
    if (v === 'push') mk(0, -H.x, -H.z, P.x + H.x * 17, P.z + H.z * 17, { helpful: true });
    if (v === 'lateral') mk(0, -H.z * side, H.x * side, P.x + H.x * 6 + H.z * side * 15, P.z + H.z * 6 - H.x * side * 15, { len: 30 });
    this.say('olas', '🌊 ¡Pequeña ola!', 'Salta la ola, esquívala o usa el escudo', false);
    this.snd('wave');
    return { v, t: 0, W };
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx; let live = false;
    for (const w of e.W) {
      if (w.ph === 'done') continue;
      live = true;
      if (w.ph === 'wait') {
        if (e.t < w.d) continue;
        w.m = mkSplashFront(w.w, 2.4, 5) || mkWave(w.w); w.m.visible = false; this.group.add(w.m);
        w.rip = mkRing(0x9ff4ff, 1.6); this.group.add(w.rip); w.rip.position.set(w.cx, this.ground(w.cx, w.cz) + 0.12, w.cz);
        w.ph = 'warn'; w.t = 0; w.x = w.cx; w.z = w.cz; this.snd('hiss');
      }
      w.t += dt;
      if (w.ph === 'warn') {
        w.rip.userData.setOp(0.5 + 0.5 * Math.sin(w.t * 12)); w.rip.scale.set(w.w * 0.5 * (0.6 + 0.4 * (w.t / 1.1)), 1, w.w * 0.5 * (0.6 + 0.4 * (w.t / 1.1)));
        if (Math.random() < 0.5) ctx.fx.dustPuff(w.x + rnd(-w.w / 2, w.w / 2) * w.dirz, this.ground(w.x, w.z) + 0.2, w.z + rnd(-w.w / 2, w.w / 2) * w.dirx, 0.6);
        if (w.t > 1.1) { w.ph = 'go'; w.t = 0; w.m.visible = true; freeObj(w.rip); w.rip = null; }
        continue;
      }
      w.dist += w.speed * dt; w.x += w.dirx * w.speed * dt; w.z += w.dirz * w.speed * dt;
      const gy = this.ground(w.x, w.z), rise = Math.min(1, w.dist / 2.5) * (w.dist > w.len - 3 ? Math.max(0, (w.len - w.dist) / 3) : 1);
      w.m.position.set(w.x, gy + 0.05, w.z); w.m.rotation.y = Math.atan2(w.dirx, w.dirz) - Math.PI / 2; w.m.scale.set(1, Math.max(0.02, rise), 1);
      if (w.m.userData.foam) w.m.userData.foam.position.y = 0.62 + 0.04 * Math.sin(w.dist * 4); else churn(w.m, w.dist / w.speed);
      if (Math.random() < 0.5) { const o = rnd(-w.w / 2, w.w / 2); ctx.fx.splash(w.x - w.dirz * o, gy + 0.2, w.z + w.dirx * o, 4, 0.7); }
      // cresta viva: rocío y espuma a lo ancho de la ola, burbujas que se quedan atrás y estela de agua
      for (let q = 0; q < 3; q++) { const o = rnd(-w.w / 2, w.w / 2); ctx.fx.spray(w.x - w.dirz * o, gy + 0.9 * rise, w.z + w.dirx * o, w.dirx * 1.5, rnd(1.5, 3.2) * rise, w.dirz * 1.5, 0.8); }
      if (Math.random() < 0.5) { const o = rnd(-w.w / 2, w.w / 2); ctx.fx.mist(w.x - w.dirz * o - w.dirx * 1.2, gy + 0.3, w.z + w.dirx * o - w.dirz * 1.2, 0xe8f8ff, 0.7); }
      w.m.scale.y = Math.max(0.02, rise) * (1 + 0.06 * Math.sin(w.dist * 3.1));
      // alcance: distancia a la línea de la ola y dentro de su anchura; saltar la ola la salva; el escudo la desvía
      const rx = P.x - w.x, rz = P.z - w.z, along = rx * w.dirx + rz * w.dirz, lat = Math.abs(-rx * w.dirz + rz * w.dirx);
      if (!w.hit && Math.abs(along) < 0.9 && lat < w.w / 2 && this.air() < 0.95) {
        w.hit = true;
        if (ctx.game.shielded) ctx.game.shieldBlock({ x: w.x, z: w.z });
        else { this.push(w.dirx, w.dirz, w.helpful ? 9 : 6.5); if (!w.helpful) ctx.game.hurtHero(3, { from: { x: w.x, z: w.z }, label: '🌊 ¡Te empuja una ola!', sub: 'Salta la ola o usa el escudo' }); ctx.fx.dustPuff(P.x, P.y + 0.4, P.z, 1.2); }
      }
      if (w.dist >= w.len) { freeObj(w.m); w.m = null; w.ph = 'done'; }
    }
    return !live;
  }
  kill(e) { for (const w of e.W) { if (w.m) freeObj(w.m); if (w.rip) freeObj(w.rip); w.m = w.rip = null; w.ph = 'done'; } }
}

/* ---------------------------------------------------------------------- */
/*  DESIERTO · PLANTAS RODADORAS                                          */
/* ---------------------------------------------------------------------- */
const TW_GEO = (() => { const g = new THREE.TorusGeometry(1, 0.05, 5, 18); g.userData.shared = true; return g; })();
function mkTumble(size) {
  // PLANTA_RODANTE.glb (modelo oficial): esfera de ramas secas; el centro del modelo coincide con el de la bola de antes
  const mdl = propModel('planta_rodante');
  if (mdl) {
    const g = new THREE.Group(), k = size * 1.9;
    mdl.scale.setScalar(k); mdl.position.y = -k * 0.5;
    mdl.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(mdl); g.userData.size = size;
    return g;
  }
  const g = new THREE.Group(), cols = [0x8a6a3a, 0xb89a62, 0x6e5230];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(TW_GEO, new THREE.MeshStandardMaterial({ color: cols[i % 3], roughness: 1, flatShading: true }));
    m.userData.shared = true; m.rotation.set(rnd(0, 3.14), rnd(0, 3.14), rnd(0, 3.14)); const s = rnd(0.7, 1); m.scale.setScalar(s); g.add(m);
  }
  g.scale.setScalar(size); g.userData.size = size;
  return g;
}
class PlantasRodadoras extends Base {
  constructor(ctx) { super(ctx, { first: [10, 16], gap: [14, 24] }); }
  launch() {
    const p = this.prog, H = this.hdg, P = this.P, side = Math.random() < 0.5 ? 1 : -1;
    const pairs = Math.random() < 0.3 + 0.3 * p ? 2 : 1, items = [];
    for (let i = 0; i < pairs; i++) {
      const size = pick([0.45, 0.8, 1.25]) * (i ? 0.85 : 1), ahead = rnd(2, 12) + i * 4;
      const sx = P.x + H.x * ahead - H.z * side * 24, sz = P.z + H.z * ahead + H.x * side * 24;
      items.push({ size, x: sx, z: sz, vx: H.z * side * rnd(6, 8.5), vz: -H.x * side * rnd(6, 8.5), ph: 'wait', t: 0, d: i * 0.8, life: 0 });
    }
    this.snd('wind');
    return { items, t: 0 };
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx; let live = false;
    for (const w of e.items) {
      if (w.ph === 'done') continue;
      live = true;
      if (w.ph === 'wait') {
        if (e.t < w.d) continue;
        // aviso: ráfaga de viento y polvo en el lado por el que entra
        w.t += dt;
        if (Math.random() < 0.6) ctx.fx.dustPuff(w.x + rnd(-2, 2), this.ground(w.x, w.z) + 0.4, w.z + rnd(-2, 2), 1.1);
        if (w.t > 1.3 && !w.m) { w.m = mkTumble(w.size); this.group.add(w.m); w.ph = 'roll'; w.t = 0; }
        continue;
      }
      w.life += dt; w.t += dt;
      w.x += w.vx * dt; w.z += w.vz * dt;
      const gy = this.ground(w.x, w.z), hop = Math.abs(Math.sin(w.life * 3.4 + w.size * 5)) * 0.28 * (1 + w.size);
      w.m.position.set(w.x, gy + w.size * 0.95 + hop, w.z);
      const sp = Math.hypot(w.vx, w.vz) / (w.size * 1.2);
      w.m.rotation.x += (w.vz / (Math.hypot(w.vx, w.vz) || 1)) * sp * dt; w.m.rotation.z -= (w.vx / (Math.hypot(w.vx, w.vz) || 1)) * sp * dt; w.m.rotation.y += dt * 0.7;
      if (Math.random() < 0.35) ctx.fx.dustPuff(w.x - w.vx * 0.05, gy + 0.2, w.z - w.vz * 0.05, 0.4 + w.size * 0.5);
      // golpe: empuja un poco (el escudo lo desvía; saltándola se pasa por encima)
      const d = Math.hypot(P.x - w.x, P.z - w.z);
      if (!w.hit && d < w.size * 1.05 + ctx.player.R * 0.7 && this.air() < w.size * 1.5) {
        w.hit = true;
        if (ctx.game.shielded) { ctx.game.shieldBlock({ x: w.x, z: w.z }); w.vx *= -0.5; w.vz *= -0.5; }
        else { this.push(w.vx, w.vz, 6 + w.size * 2); ctx.game.hurtHero(2 + w.size * 1.5, { from: { x: w.x, z: w.z }, label: '🌿 ¡Una planta rodadora te empuja!', sub: 'Sáltala, esquívala o usa el escudo' }); }
      }
      if (w.life > 14 || Math.hypot(P.x - w.x, P.z - w.z) > 48) { freeObj(w.m); w.m = null; w.ph = 'done'; }
    }
    return !live;
  }
  kill(e) { for (const w of e.items) { if (w.m) freeObj(w.m); w.m = null; w.ph = 'done'; } }
}

/* ---------------------------------------------------------------------- */
/*  CAMP FIRE · CAÍDA DE TRONCOS QUEMADOS                                 */
/* ---------------------------------------------------------------------- */
const LOG_GEO = (() => { const g = new THREE.CylinderGeometry(0.34, 0.4, 3, 9); g.rotateZ(Math.PI / 2); g.userData.shared = true; return g; })();
function mkLog() {
  const g = new THREE.Group();
  const tr = evModel('ev_tronco', troncoTune);
  if (tr) {   // el tocón del modelo mide 1 de alto y 1,3 de ancho: se tumba y se centra para que ruede sobre su eje
    const k = 1.55, lay = new THREE.Group(); tr.scale.setScalar(k); tr.position.y = -k / 2; lay.add(tr); lay.rotation.z = Math.PI / 2; g.add(lay);
    g.userData.rest = 0.65 * k - 0.05; g.userData.k = rnd(0.85, 1.2); g.scale.setScalar(g.userData.k); g.userData.rest *= g.userData.k;
    return g;
  }
  g.userData.rest = 0.4;
  const m = new THREE.Mesh(LOG_GEO, new THREE.MeshStandardMaterial({ color: 0x2b1b12, roughness: 1, flatShading: true, emissive: 0x401006, emissiveIntensity: 0.6 })); m.userData.shared = true; g.add(m);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.16), new THREE.MeshBasicMaterial({ color: 0xff6a1a })); b.position.set(rnd(-1.1, 1.1), 0.36, rnd(-0.12, 0.12)); b.rotation.y = rnd(-0.5, 0.5); g.add(b); }
  return g;
}
class CaidaTroncos extends Base {
  constructor(ctx) { super(ctx, { first: [12, 18], gap: [16, 26] }); }
  launch() {
    const p = this.prog, P = this.P, H = this.hdg;
    const v = pick(p < 0.25 ? ['single', 'single', 'double'] : ['single', 'double', 'spread']);
    const n = v === 'single' ? 1 : v === 'double' ? 2 : 3, L = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 12; k++) {
        const a = rnd(0, 6.28), r = k === 0 && i === 0 ? rnd(0.5, 2) : rnd(3, 9), x = P.x + H.x * (i * 2.5 + 2) + Math.cos(a) * r, z = P.z + H.z * (i * 2.5 + 2) + Math.sin(a) * r;
        // nunca encima de las personas a rescatar, del refugio ni de otro tronco
        if (!this.okSpot(x, z, 4.5) || L.some((o) => Math.hypot(o.x - x, o.z - z) < 3)) continue;
        L.push({ x, z, d: i * 1.1, ph: 'wait', t: 0, rot: rnd(0, 3.14) }); break;
      }
    }
    if (!L.length) return null;
    this.say('troncos', '🪵 ¡Caen troncos!', 'Mira las sombras del suelo: apártate, salta o usa el escudo', false);
    this.snd('crack');
    return { v, L, t: 0 };
  }
  tick(e, dt) {
    e.t += dt; const ctx = this.ctx; let live = false;
    for (const l of e.L) {
      if (l.ph === 'done') continue;
      live = true;
      if (l.ph === 'wait') {
        if (e.t < l.d) continue;
        l.gy = this.ground(l.x, l.z);
        l.ring = mkRing(0xff4a2a, 1.7); this.group.add(l.ring); l.ring.position.set(l.x, l.gy + 0.12, l.z);
        l.mesh = mkLog(); l.mesh.visible = false; l.mesh.position.set(l.x, l.gy + 16, l.z); l.mesh.rotation.y = l.rot; this.group.add(l.mesh);
        l.ph = 'warn'; l.t = 0; l.vy = 0; this.snd('snap');
      }
      l.t += dt;
      if (l.ph === 'warn') {
        const k = Math.min(1, l.t / 1.5);
        l.ring.userData.setOp(0.55 + 0.45 * Math.sin(l.t * (8 + 18 * k))); l.ring.scale.set(1.7 * (1.25 - 0.3 * k), 1, 1.7 * (1.25 - 0.3 * k));
        if (l.t > 1.0 && !l.mesh.visible) { l.mesh.visible = true; this.snd('wind'); }
        if (l.mesh.visible) {
          l.vy -= 32 * dt; l.mesh.position.y += l.vy * dt; l.mesh.rotation.z += dt * 1.3; l.mesh.rotation.x += dt * 4.2;
          if (Math.random() < 0.7) { ctx.fx.flame(l.mesh.position.x, l.mesh.position.y, l.mesh.position.z, 0.5, 0.3); ctx.fx.smokePuff(l.mesh.position.x, l.mesh.position.y + 0.4, l.mesh.position.z, 0.6, 0x2a2420); }
          if (l.mesh.position.y <= l.gy + l.mesh.userData.rest) this.land(l);
        }
      } else if (l.ph === 'ground') {
        l.ring.userData.setOp(Math.max(0, 0.5 - l.t));
        if (l.bv) {   // rebote y rodada corta tras el golpe
          l.bv -= 22 * dt; l.mesh.position.y += l.bv * dt; l.mesh.rotation.x += dt * 5;
          const floor = this.ground(l.x, l.z) + l.mesh.userData.rest;
          if (l.mesh.position.y <= floor) { l.mesh.position.y = floor; l.bv = l.bv < -3 ? -l.bv * 0.35 : 0; if (!l.bv) l.mesh.rotation.x = 0; }
        }
        if (l.t > 3.2) l.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 1.6));
        if (l.t > 2.6) l.mesh.position.y -= dt * 0.7; // se hunde y desaparece (no es sólido: nunca estorba)
        if (Math.random() < 0.15) ctx.fx.ember(l.x, l.gy + 0.4, l.z, 0.8);
        if (l.t > 4.2) { freeObj(l.mesh); freeObj(l.ring); l.ph = 'done'; }
      }
    }
    return !live;
  }
  land(l) {
    const ctx = this.ctx; l.ph = 'ground'; l.t = 0; l.mesh.position.y = l.gy + l.mesh.userData.rest; l.mesh.rotation.z = 0; l.mesh.rotation.x = 0; l.bv = 5.5;
    for (let i = 0; i < 12; i++) ctx.fx.rock(l.x + rnd(-1.2, 1.2), l.gy + rnd(0.3, 1.2), l.z + rnd(-1.2, 1.2));   // astillas y piedras
    ctx.chase.shake(0.2); this.snd('boom');
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; ctx.fx.dustPuff(l.x + Math.cos(a) * 1.4, l.gy + 0.2, l.z + Math.sin(a) * 1.4, 1.3); ctx.fx.rock(l.x + Math.cos(a) * 0.8, l.gy + 0.3, l.z + Math.sin(a) * 0.8); }
    for (let i = 0; i < 8; i++) ctx.fx.dustPuff(l.x + rnd(-1.5, 1.5), l.gy + 0.2, l.z + rnd(-1.5, 1.5), 1.2);
    for (let i = 0; i < 9; i++) ctx.fx.ember(l.x + rnd(-1, 1), l.gy + 0.3, l.z + rnd(-1, 1), 1.2);
    if (this.air() < 1.6) this.strikeAt(l.x, l.z, 1.9, 10, '🪵 ¡Te cae un tronco!', 'Mira la sombra: apártate o usa el escudo');
  }
  kill(e) { for (const l of e.L) { if (l.mesh) freeObj(l.mesh); if (l.ring) freeObj(l.ring); l.mesh = l.ring = null; l.ph = 'done'; } }
}

/* ---------------------------------------------------------------------- */
/*  NIEVE · BOLA DE NIEVE GIGANTE (una sola, siempre desde atrás)          */
/* ---------------------------------------------------------------------- */
const SNOWBALL_GEO = (() => { const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.06 * Math.sin(v.x * 5 + v.y * 4) * Math.cos(v.z * 6); p.setXYZ(i, v.x * k, v.y * k, v.z * k); } g.computeVertexNormals(); g.userData.shared = true; return g; })();
// BOMBA_MALVADA.glb (cuerpo repintado de blanco): centrada y con radio 1, como la bola de antes
function mkBomba() {
  const mdl = evModel('ev_bomba', (m) => { m.metalness = 0; m.roughness = 0.75; if (m.map) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.12; } });
  if (!mdl) { const b = new THREE.Mesh(SNOWBALL_GEO, new THREE.MeshStandardMaterial({ color: 0xf2f9ff, roughness: 0.85 })); b.userData.shared = true; return b; }
  const g = new THREE.Group(); mdl.scale.setScalar(2); mdl.position.y = -1; g.add(mdl);
  return g;
}
class BolaNieve extends Base {
  constructor(ctx) { super(ctx, { first: [30, 45], gap: [55, 80] }); }
  launch() {
    const P = this.P, ball = mkBomba();
    ball.visible = false; this.group.add(ball);
    this.say('bola', '❄️ ¡Algo enorme se acerca por detrás!', 'Corre hacia delante o protégete con el escudo', true);
    this.snd('wind'); this.snd('avalanche');
    return { ball, t: 0, ph: 'warn', R: 3.1, x: 0, z: 0, hit: false, dirx: 0, dirz: 1 };
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx;
    if (e.ph === 'warn') {
      if (Math.random() < 0.5) ctx.fx.dustPuff(P.x - this.hdg.x * 20 + rnd(-4, 4), this.ground(P.x, P.z) + 1, P.z - this.hdg.z * 20 + rnd(-4, 4), 1.4);
      if (e.t > 2.6) { // aparece muy atrás
        e.ph = 'chase'; e.t = 0; e.ball.visible = true; e.x = P.x - this.hdg.x * 42; e.z = P.z - this.hdg.z * 42; e.ball.scale.setScalar(e.R); this.snd('roll');
      }
      return false;
    }
    const gy = this.ground(e.x, e.z);
    if (e.ph === 'chase') {
      const dx = P.x - e.x, dz = P.z - e.z, l = Math.hypot(dx, dz) || 1;
      e.dirx += (dx / l - e.dirx) * Math.min(1, dt * 2.4); e.dirz += (dz / l - e.dirz) * Math.min(1, dt * 2.4);
      const n = Math.hypot(e.dirx, e.dirz) || 1; e.dirx /= n; e.dirz /= n;
      if (e.t > 16) { e.ph = 'pass'; e.t = 0; }
    } else if (e.ph === 'pass') { // el evento termina: la bola sigue rodando y desaparece
      e.ball.scale.setScalar(Math.max(0.01, e.R * (1 - e.t / 3)));
      if (e.t > 3) return true;
    }
    const spd = e.ph === 'pass' ? 8 : 8.2;
    e.x += e.dirx * spd * dt; e.z += e.dirz * spd * dt;
    const sc = e.ball.scale.x;
    e.ball.position.set(e.x, this.ground(e.x, e.z) + sc * 0.95, e.z);
    e.ball.rotation.x += e.dirz * spd / sc * dt; e.ball.rotation.z -= e.dirx * spd / sc * dt;
    // nieve que levanta al rodar, a los dos lados
    for (const l of [-1, 1]) if (Math.random() < 0.7) ctx.fx.dustPuff(e.x - e.dirz * l * sc * 0.8, gy + 0.3, e.z + e.dirx * l * sc * 0.8, 1.6);
    for (let q = 0; q < 2; q++) { const o = rnd(-sc, sc); ctx.fx.mist(e.x - e.dirx * sc * 0.9 - e.dirz * o, gy + rnd(0.3, sc * 0.7), e.z - e.dirz * sc * 0.9 + e.dirx * o, 0xeef8ff, 1.6); }
    if (Math.random() < 0.6) ctx.fx.iceShard(e.x + e.dirz * rnd(-sc, sc), gy + 0.5, e.z - e.dirx * rnd(-sc, sc), 1.2);
    if (Math.random() < 0.35) ctx.fx.dustPuff(e.x - e.dirx * sc, gy + 0.4, e.z - e.dirz * sc, 1.8);
    ctx.chase.shake(Math.min(0.06, 0.5 / (1 + Math.hypot(P.x - e.x, P.z - e.z))));
    if (!e.hit && e.ph === 'chase' && Math.hypot(P.x - e.x, P.z - e.z) < e.R + 0.6 && this.air() < e.R * 1.2) {
      e.hit = true; e.ph = 'pass'; e.t = 0;
      if (ctx.game.shielded) ctx.game.shieldBlock({ x: e.x, z: e.z });
      else { this.push(e.dirx, e.dirz, 11); ctx.player.hurtAnim = 0.8; this.golpePct(e.x, e.z, 0.2, '❄️ ¡La bola de nieve te arrolla!', 'Corre hacia delante o usa el escudo'); }
      // impacto: estallido de nieve y hielo
      for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283; ctx.fx.mist(P.x + Math.cos(a) * rnd(0.5, 2.4), P.y + rnd(0.2, 2), P.z + Math.sin(a) * rnd(0.5, 2.4), 0xffffff, 2.2); ctx.fx.iceShard(P.x + Math.cos(a) * 1.2, P.y + rnd(0.3, 1.6), P.z + Math.sin(a) * 1.2, 1.6); }
      ctx.chase.shake(0.4); this.snd('boom'); screenFlash('#eaf6ff', 0.4, 300);
    }
    return false;
  }
  kill(e) { if (e.ball) freeObj(e.ball); e.ball = null; }
}

/* ---------------------------------------------------------------------- */
/*  TIERRA · GRIETA SÍSMICA QUE PERSIGUE (el temblor es solo ambiental)    */
/* ---------------------------------------------------------------------- */
const CRACK_GEO = (() => { const g = new THREE.BoxGeometry(1, 0.06, 1); g.userData.shared = true; return g; })();
class GrietaSismica extends Base {
  constructor(ctx) { super(ctx, { first: [18, 28], gap: [32, 48] }); }
  launch() {
    const P = this.P, H = this.hdg, sx = P.x - H.x * 17, sz = P.z - H.z * 17;
    if (this.inSafe(sx, sz, 2)) return null;
    this.say('grieta', '🌋 ¡Se abre una grieta detrás de ti!', 'Sigue corriendo o protégete con el escudo', true);
    this.snd('rumble');
    return { ph: 'warn', t: 0, segs: [], hx: sx, hz: sz, dx: H.x, dz: H.z, hit: 0, dust: false, small: [] };
  }
  tick(e, dt) {
    e.t += dt; const P = this.P, ctx = this.ctx;
    if (e.ph === 'warn') {
      // pequeñas grietas detrás del héroe avisan (temblor MUY leve, solo ambiental: nunca bloquea los controles)
      if (e.small.length < 7 && Math.random() < dt * 5) {
        const a = rnd(0, 6.28), r = rnd(5, 12), x = P.x - this.hdg.x * 10 + Math.cos(a) * r, z = P.z - this.hdg.z * 10 + Math.sin(a) * r;
        let m = evModel('ev_falla', rockTune);
        if (m) { const k = rnd(1, 1.8) * FALLA_W; m.scale.set(k, 0.12, k); }
        else { m = new THREE.Mesh(CRACK_GEO, new THREE.MeshBasicMaterial({ color: 0x1a0f08 })); m.userData.shared = true; m.scale.set(rnd(1.4, 3), 1, rnd(0.12, 0.25)); }
        m.rotation.y = rnd(0, 3.14); m.position.set(x, this.ground(x, z) + 0.06, z);
        this.group.add(m); e.small.push(m);
      }
      ctx.chase.shake(0.03 + 0.02 * Math.sin(e.t * 25));
      if (e.t > 2.4) { e.ph = 'run'; e.t = 0; this.snd('crack'); }
      return false;
    }
    if (e.ph === 'run') {
      // la cabeza de la grieta avanza hacia el héroe girando poco a poco; deja la grieta abierta tras de sí
      const tx = P.x - e.hx, tz = P.z - e.hz, l = Math.hypot(tx, tz) || 1, turn = Math.min(1, dt * 0.9);
      e.dx += (tx / l - e.dx) * turn; e.dz += (tz / l - e.dz) * turn; const n = Math.hypot(e.dx, e.dz) || 1; e.dx /= n; e.dz /= n;
      const spd = 6.2 + 0.8 * this.prog;
      e.acc = (e.acc || 0) + spd * dt;
      while (e.acc >= 1.5) {
        e.acc -= 1.5;
        e.hx += e.dx * 1.5 + (-e.dz) * Math.sin(e.segs.length * 0.9) * 0.35; e.hz += e.dz * 1.5 + e.dx * Math.sin(e.segs.length * 0.9) * 0.35;
        const w = rnd(1.4, 2.1), gy = this.ground(e.hx, e.hz), g = new THREE.Group();
        const patch = (side, len) => {                       // un parche de la falla: se abre creciendo desde el anterior
          const m = evModel('ev_falla', rockTune);
          if (!m) return false;
          m.scale.set(len * FALLA_W * 0.72, 0.24, len * FALLA_W * 1.25); m.rotation.y = (side ? Math.sign(side) * rnd(0.7, 1.1) : rnd(-0.18, 0.18)) + (Math.random() < 0.5 ? Math.PI : 0); m.position.x = side; g.add(m); return true;
        };
        if (patch(0, w + 1.1)) {
          if (e.segs.length % 4 === 3) patch((Math.random() < 0.5 ? -1 : 1) * (w * 0.5 + 0.8), rnd(1.1, 1.6));   // ramificaciones
          g.scale.setScalar(0.05);
        } else {
          const dark = new THREE.Mesh(CRACK_GEO, new THREE.MeshBasicMaterial({ color: 0x120a06 })); dark.userData.shared = true; dark.scale.set(w, 1, 1.7); g.add(dark);
        }
        g.position.set(e.hx, gy + 0.03, e.hz); g.rotation.y = Math.atan2(e.dx, e.dz); g.userData.w = w;
        this.group.add(g); e.segs.push({ g, x: e.hx, z: e.hz, w });
        ctx.fx.dustPuff(e.hx, gy + 0.3, e.hz, 1.6); ctx.fx.dustPuff(e.hx + rnd(-1, 1), gy + 0.9, e.hz + rnd(-1, 1), 1.9);
        for (let q = 0; q < 3; q++) ctx.fx.rock(e.hx + rnd(-0.8, 0.8), gy + 0.2, e.hz + rnd(-0.8, 0.8));
      }
      ctx.chase.shake(0.05);
      for (const s of e.segs) if (s.g.scale.x < 1) s.g.scale.setScalar(Math.min(1, s.g.scale.x + dt * 3.2));
      // ¿pisa la grieta? (por el aire se salta; el escudo protege del todo)
      if (e.t > 0.3 && this.air() < 0.8) {
        for (const s of e.segs) {
          if (Math.hypot(P.x - s.x, P.z - s.z) < s.w * 0.5 + ctx.player.R * 0.5) {
            if (ctx.game.shielded) ctx.game.shieldBlock({ x: s.x, z: s.z });
            else if (e.hit <= 0) { e.hit = 1.2; ctx.game.hurtHero(9, { from: { x: s.x, z: s.z }, label: '🌋 ¡La grieta te alcanza!', sub: 'Corre sin parar o usa el escudo' }); }
            break;
          }
        }
      }
      e.hit -= dt;
      if (e.t > 9) { e.ph = 'end'; e.t = 0; for (const s of e.segs.filter((_, i) => i % 3 === 0)) for (let k = 0; k < 2; k++) ctx.fx.dustPuff(s.x, this.ground(s.x, s.z) + 0.5, s.z, 2); this.snd('land'); }
      return false;
    }
    // final: nube de polvo y la grieta se cierra poco a poco
    const k = Math.max(0, 1 - e.t / 2.5);
    for (const s of e.segs) { s.g.scale.set(Math.max(0.02, k), Math.max(0.02, k), 1); s.g.position.y = this.ground(s.x, s.z) + 0.03 - (1 - k) * 0.3; }
    for (const m of e.small) m.scale.x *= 0.98;
    if (e.t < 1 && Math.random() < 0.6 && e.segs.length) { const s = e.segs[Math.floor(Math.random() * e.segs.length)]; ctx.fx.dustPuff(s.x, this.ground(s.x, s.z) + 0.6, s.z, 2); }
    return e.t > 2.5;
  }
  kill(e) { for (const s of e.segs) { drop(s.g); } for (const m of e.small) drop(m); e.segs = []; e.small = []; }
}

/* ---------------------------------------------------------------------- */
/*  NIEVE · CAÍDA DE CARÁMBANOS                                           */
/* ---------------------------------------------------------------------- */
const ICICLE_GEO = (() => { const g = new THREE.ConeGeometry(0.16, 1, 8); g.rotateX(Math.PI); g.translate(0, 0.5, 0); g.userData.shared = true; return g; })();
const ICICLE_MAT = new THREE.MeshStandardMaterial({ color: 0xcfeeff, roughness: 0.1, emissive: 0x3a6a90, emissiveIntensity: 0.4 }); ICICLE_MAT.userData.shared = true;
class Carambanos extends Base {
  constructor(ctx) { super(ctx, { first: [10, 16], gap: [13, 22] }); }
  launch() {
    const p = this.prog, P = this.P, H = this.hdg, v = pick(['lluvia', 'linea', 'cerco']);
    const n = Math.round(rnd(4, 6) + 3 * p), L = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 10; k++) {
        let x, z;
        if (v === 'linea') { const d = 3 + i * 2.3; x = P.x + H.x * d + rnd(-1, 1); z = P.z + H.z * d + rnd(-1, 1); }
        else if (v === 'cerco') { const a = (i / n) * 6.283 + rnd(-0.3, 0.3), r = rnd(3.5, 6); x = P.x + Math.cos(a) * r; z = P.z + Math.sin(a) * r; }
        else { const a = rnd(0, 6.283), r = i === 0 ? rnd(0, 1.5) : rnd(2, 9); x = P.x + H.x * 3 + Math.cos(a) * r; z = P.z + H.z * 3 + Math.sin(a) * r; }
        if (!this.okSpot(x, z, 4) || L.some((o) => Math.hypot(o.x - x, o.z - z) < 1.8)) continue;
        L.push({ x, z, d: i * rnd(0.18, 0.4), h: rnd(1.4, 2.6), top: rnd(14, 21), ph: 'wait', t: 0 }); break;
      }
    }
    if (!L.length) return null;
    this.say('carambanos', '🧊 ¡Caen carámbanos!', 'Sal de los círculos azules o usa el escudo', false);
    this.snd('crack');
    return { v, L, t: 0 };
  }
  tick(e, dt) {
    e.t += dt; const ctx = this.ctx; let live = false;
    for (const l of e.L) {
      if (l.ph === 'done') continue;
      live = true;
      if (l.ph === 'wait') {
        if (e.t < l.d) continue;
        l.gy = this.ground(l.x, l.z);
        l.ring = mkRing(0x8fe0ff, 1.3); this.group.add(l.ring); l.ring.position.set(l.x, l.gy + 0.12, l.z);
        l.mesh = evModel('ev_carambano', iceTune);
        if (l.mesh) { l.mesh.scale.setScalar(l.h); l.mesh.rotation.x = Math.PI; l.mesh.userData.flip = true; }
        else { l.mesh = new THREE.Mesh(ICICLE_GEO, ICICLE_MAT); l.mesh.userData.shared = true; l.mesh.scale.set(l.h, l.h, l.h); }
        l.mesh.position.set(l.x, l.gy + l.top, l.z); this.group.add(l.mesh);
        if (l.mesh.userData.flip) { l.mesh.rotation.x = 0; }
        l.ph = 'warn'; l.t = 0; l.vy = 0;
      }
      l.t += dt;
      if (l.ph === 'warn') {                                   // tiembla arriba y suelta escarcha antes de desprenderse
        const k = Math.min(1, l.t / 1.3);
        l.ring.userData.setOp(0.45 + 0.55 * Math.abs(Math.sin(l.t * (6 + 12 * k)))); l.ring.scale.set(1.3 * (1.3 - 0.35 * k), 1, 1.3 * (1.3 - 0.35 * k));
        l.mesh.position.x = l.x + Math.sin(l.t * 40) * 0.06 * k;
        if (Math.random() < 0.25) ctx.fx.mist(l.x, l.gy + l.top + 0.5, l.z, 0xeef8ff, 0.8);
        if (l.t > 1.3) { l.ph = 'fall'; this.snd('wind'); }
      } else if (l.ph === 'fall') {
        l.vy -= 28 * dt; l.mesh.position.y += l.vy * dt; l.mesh.position.x = l.x;
        if (Math.random() < 0.5) ctx.fx.iceShard(l.x, l.mesh.position.y + l.h, l.z, 0.4);
        if (l.mesh.position.y <= l.gy + 0.05) this.land(l);
      } else {
        const k = Math.max(0, 1 - l.t / 1.4);
        l.ring.userData.setOp(0.4 * k); l.mesh.scale.setScalar(Math.max(0.01, l.h * k)); l.mesh.position.y = l.gy - (1 - k) * 0.4;
        if (l.t > 1.4) { drop(l.mesh); freeObj(l.ring); l.mesh = l.ring = null; l.ph = 'done'; }
      }
    }
    return !live;
  }
  land(l) {
    const ctx = this.ctx; l.ph = 'broken'; l.t = 0; l.mesh.position.y = l.gy;
    ctx.chase.shake(0.1); this.snd('crack');
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; ctx.fx.iceShard(l.x + Math.cos(a) * rnd(0.1, 0.9), l.gy + rnd(0.2, 0.9), l.z + Math.sin(a) * rnd(0.1, 0.9), rnd(0.8, 1.6)); }
    for (let i = 0; i < 7; i++) ctx.fx.mist(l.x + rnd(-1, 1), l.gy + 0.3, l.z + rnd(-1, 1), 0xf2faff, 1.4);
    if (this.air() < 1.8) this.strikeAt(l.x, l.z, 1.2, 8, '🧊 ¡Te cae un carámbano!', 'Sal del círculo azul o usa el escudo');
  }
  kill(e) { for (const l of e.L) { drop(l.mesh); if (l.ring) freeObj(l.ring); l.mesh = l.ring = null; l.ph = 'done'; } }
}
// varios eventos a la vez en un mundo (Nieve: bola de nieve y carámbanos)
function juntos(list) {
  return { list, reset: () => list.forEach((e) => e.reset()), update: (dt) => list.forEach((e) => e.update(dt)), dispose: () => list.forEach((e) => e.dispose()) };
}

/* ---------------------------------------------------------------------- */
/*  DESIERTO · LA FLOR DEPREDADORA (FLOR_NEGRA.glb): persigue, se agazapa y embiste                       */
/* ---------------------------------------------------------------------- */
const florTune = (m) => { m.roughness = 0.85; if (m.map) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.3; } };
class FlorDepredadora extends Base {
  constructor(ctx) { super(ctx, { first: [20, 30], gap: [28, 40] }); }
  launch() {
    const P = this.P, H = this.hdg;
    let x, z, ok = false;
    for (let k = 0; k < 12 && !ok; k++) { const a = Math.atan2(-H.z, -H.x) + rnd(-1.4, 1.4); x = P.x + Math.cos(a) * 17; z = P.z + Math.sin(a) * 17; ok = this.okSpot(x, z, 3); }
    const mdl = ok && evModel('ev_flor', florTune);
    if (!mdl) return null;
    const g = new THREE.Group(), spin = new THREE.Group(); mdl.scale.setScalar(2.4); spin.add(mdl); g.add(spin); g.visible = false; this.group.add(g);
    const ring = mkRing(0x9a2cff, 1.6); ring.visible = false; this.group.add(ring);
    this.say('flor', '🥀 ¡La flor depredadora!', 'Te persigue: aléjate, salta cuando embista o usa el escudo', true);
    this.snd('rumble');
    return { g, spin, mdl, ring, x, z, dx: 0, dz: 1, t: 0, age: 0, ph: 'brota', strikes: 0, hit: false, seed: rnd(0, 6.28) };
  }
  sand(x, z, n, k) { for (let i = 0; i < n; i++) this.ctx.fx.dustPuff(x + rnd(-1.2, 1.2), this.ground(x, z) + rnd(0.1, 0.5), z + rnd(-1.2, 1.2), k); }
  tick(e, dt) {
    e.t += dt; e.age += dt; const P = this.P, ctx = this.ctx, d = Math.hypot(P.x - e.x, P.z - e.z) || 1e-3;
    let y = 0, sq = 1, tilt = 0;
    const irse = () => { e.ph = 'huye'; e.t = 0; e.ring.visible = false; this.snd('hiss'); };
    if (e.ph === 'brota') {                               // sale de la arena (aviso)
      if (Math.random() < 0.7) this.sand(e.x, e.z, 2, 1.4);
      const k = Math.min(1, e.t / 1.4);
      e.g.visible = true; y = -2.4 * (1 - k); e.spin.rotation.y += dt * 9 * (1 - k);
      if (k >= 1) { e.ph = 'caza'; e.t = 0; this.snd('crack'); }
    } else if (e.ph === 'caza') {                         // persecución con bandazos
      const w = Math.sin(e.age * 2.3 + e.seed) * 0.65 * Math.min(1, d / 8);
      const tx = (P.x - e.x) / d, tz = (P.z - e.z) / d, a = Math.min(1, dt * 2.6);
      e.dx += (tx - tz * w - e.dx) * a; e.dz += (tz + tx * w - e.dz) * a;
      const n = Math.hypot(e.dx, e.dz) || 1; e.dx /= n; e.dz /= n;
      const spd = 5.4 + 1.4 * this.prog + (d > 14 ? 1.6 : 0);
      e.x += e.dx * spd * dt; e.z += e.dz * spd * dt;
      y = Math.abs(Math.sin(e.age * 7)) * 0.45; tilt = 0.28; sq = 1 + 0.1 * Math.sin(e.age * 14);
      e.spin.rotation.y += dt * 4.5;
      if (Math.random() < 0.8) this.sand(e.x - e.dx, e.z - e.dz, 1, 1.2);
      if (d < 4.6 && e.t > 0.6) { e.ph = 'amaga'; e.t = 0; e.hit = false; this.snd('snap'); }
      if (e.age > 16 || d > 46) irse();
    } else if (e.ph === 'amaga') {                        // se encoge y tiembla antes de saltar: se puede esquivar
      const k = e.t / 0.55;
      sq = 1 - 0.35 * Math.min(1, k); tilt = -0.25 * Math.min(1, k); y = 0;
      e.spin.rotation.y += dt * 18;
      e.ring.visible = true; e.ring.userData.setOp(0.5 + 0.5 * Math.sin(e.t * 30));
      if (k < 0.7) { e.dx = (P.x - e.x) / d; e.dz = (P.z - e.z) / d; }
      this.sand(e.x, e.z, 1, 1);
      if (k >= 1) { e.ph = 'embiste'; e.t = 0; e.strikes++; this.snd('wind'); }
    } else if (e.ph === 'embiste') {
      const k = e.t / 0.42;
      e.x += e.dx * 14 * dt; e.z += e.dz * 14 * dt;
      y = Math.sin(Math.min(1, k) * Math.PI) * 1.3; tilt = 0.6; sq = 1.25;
      e.spin.rotation.y += dt * 22;
      if (!e.hit && Math.hypot(P.x - e.x, P.z - e.z) < 1.5 && this.air() < 1.9) {
        e.hit = true;
        const r = this.golpePct(e.x, e.z, 0.15, '🥀 ¡La flor te muerde!', 'Muévete de lado cuando se encoja');
        if (r === 'hit') { this.push(e.dx, e.dz, 10); ctx.player.hurtAnim = 0.7; }
        ctx.chase.shake(0.3); this.snd('boom');
        for (let i = 0; i < 20; i++) ctx.fx.sparkle(P.x + rnd(-0.8, 0.8), P.y + rnd(0.3, 1.8), P.z + rnd(-0.8, 0.8), 0xb050ff, 3.5);
        this.sand(P.x, P.z, 10, 1.8);
      }
      if (k >= 1) { e.ph = 'cansa'; e.t = 0; e.ring.visible = false; this.sand(e.x, e.z, 8, 1.6); }
    } else if (e.ph === 'cansa') {                        // recupera aliento (ventana para escapar)
      sq = 1 + 0.05 * Math.sin(e.t * 8); e.spin.rotation.y += dt * 1.5;
      if (e.t > 1.6) { if (e.strikes >= 3 || e.age > 16) irse(); else { e.ph = 'caza'; e.t = 0; } }
    } else {                                              // se entierra y desaparece
      y = -e.t * 2.6; e.spin.rotation.y += dt * 12; this.sand(e.x, e.z, 2, 1.5);
      if (e.t > 1.1) return true;
    }
    if (e.ph !== 'huye' && this.inSafe(e.x, e.z, 1)) irse();
    const gy = this.ground(e.x, e.z);
    e.g.position.set(e.x, gy + y, e.z); e.g.rotation.set(0, Math.atan2(e.dx, e.dz), 0); e.g.rotateX(tilt);
    e.g.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    e.ring.position.set(e.x, gy + 0.12, e.z); e.ring.scale.set(2, 1, 2);
    return false;
  }
  kill(e) { if (e.g) { drop(e.g); freeObj(e.ring); } e.g = null; }
}

/* ---------------------------------------------------------------------- */
/*  APOCALIA · COMETA DE FUEGO (COMETA.glb) y LLAMAS DEL APOCALIPSIS (LLAMA.glb)                          */
/* ---------------------------------------------------------------------- */
// suelo pisable de la ciudad flotante, fuera del refugio y a una altura parecida a la del suelo bajo el héroe
function sueloApocalia(b, x, z) {
  const v = b.ctx.sc && b.ctx.sc.void;
  return !(v && v(x, z)) && !b.inSafe(x, z) && Math.abs(b.ground(x, z) - b.ground(b.P.x, b.P.z)) < 7;
}
class CometaFuego extends Base {
  constructor(ctx) {
    super(ctx, { first: [28, 42], gap: [60, 95] });
    this.light = new THREE.PointLight(0xff7a20, 0, 80, 1.3); this.group.add(this.light);   // siempre presente: no recompila sombreadores
  }
  launch() {
    const P = this.P, H = this.hdg;
    let x, z, ok = false;
    for (let k = 0; k < 16 && !ok; k++) { x = P.x + H.x * rnd(0, 6) + rnd(-3, 3); z = P.z + H.z * rnd(0, 6) + rnd(-3, 3); ok = sueloApocalia(this, x, z); }
    const mdl = ok && fuegoModel('ev_cometa', 0.0, 0.02);
    if (!mdl) return null;
    const gy = this.ground(x, z), a = rnd(0, 6.283);
    const from = new THREE.Vector3(x + Math.cos(a) * 42, gy + 62, z + Math.sin(a) * 42), to = new THREE.Vector3(x, gy + 1, z);
    const dir = to.clone().sub(from).normalize();
    const g = new THREE.Group(); mdl.scale.setScalar(6); mdl.position.y = -3; g.add(mdl);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);      // la cabeza del cometa es su +x
    g.position.copy(from); this.group.add(g);
    const ring = mkRing(0xff3a10, 6); ring.position.set(x, gy + 0.2, z); this.group.add(ring);
    this.say('cometa', '☄️ ¡Cometa de fuego!', 'Sal del círculo rojo antes de que caiga', true);
    this.snd('wind'); this.snd('rumble');
    return { g, ring, from, to, dir, x, z, gy, t: 0, T: 3.8, ph: 'cae', restos: [] };
  }
  tick(e, dt) {
    const ctx = this.ctx, fx = ctx.fx, P = this.P;
    e.t += dt;
    if (e.ph === 'cae') {
      const k = Math.min(1, e.t / e.T), u = Math.pow(k, 1.5);
      e.g.position.lerpVectors(e.from, e.to, u);
      e.g.rotateX(dt * 5);                                                 // gira sobre su trayectoria
      const c = e.g.position;
      this.light.position.copy(c); this.light.intensity = 250 + 500 * k;
      for (let i = 0; i < 9; i++) {
        const d = rnd(1.5, 11), px = c.x - e.dir.x * d + rnd(-1, 1), py = c.y - e.dir.y * d + rnd(-1, 1), pz = c.z - e.dir.z * d + rnd(-1, 1);
        fx.flame(px, py, pz, rnd(2, 3.6) * (1 - d / 16), 0.8);
        if (i < 3) fx.sparkle(px, py, pz, i ? 0xffa020 : 0xffe060, 5);
        if (i === 3) fx.smokePuff(px - e.dir.x * 4, py - e.dir.y * 4, pz - e.dir.z * 4, 3.2, 0x3a2a2a);
        if (i === 4) fx.ember(px, py, pz, 2);
      }
      e.ring.userData.setOp(0.55 + 0.45 * Math.sin(e.t * (8 + 22 * k)));
      e.ring.scale.set(6, 1, 6);
      if (k >= 1) this.impacto(e);
    } else {
      // explosión: llamaradas que saltan hacia fuera, onda expansiva y suelo quemado que se apaga
      const k = e.t / 0.9;
      for (const r of e.restos) {
        const q = Math.min(1, e.t / r.T), d = r.d * (1 - (1 - q) * (1 - q));
        r.m.position.set(e.x + Math.cos(r.a) * d, e.gy + Math.sin(q * Math.PI) * r.up, e.z + Math.sin(r.a) * d);
        r.m.scale.setScalar(Math.max(0.01, r.s * (q < 0.2 ? q / 0.2 : 1 - (q - 0.2) / 0.8)));
      }
      if (e.shock) { const s = 1 + Math.min(1, k) * 13; e.shock.scale.set(s, 1, s); e.shock.userData.setOp(Math.max(0, 1 - k)); }
      this.light.intensity = 900 * Math.max(0, 1 - e.t / 1.6);
      e.ring.userData.setOp(Math.max(0, 0.8 - e.t / 4)); e.ring.userData.setCol(0x1a0e08);
      if (e.t < 3 && Math.random() < dt * 14) { fx.smokePuff(e.x + rnd(-3, 3), e.gy + 0.5, e.z + rnd(-3, 3), 2.4, 0x2c2426); fx.ember(e.x + rnd(-4, 4), e.gy + 0.4, e.z + rnd(-4, 4), 1.6); }
      if (e.t > 3.4) { this.light.intensity = 0; return true; }
    }
    return false;
  }
  impacto(e) {
    const ctx = this.ctx, fx = ctx.fx, P = this.P;
    e.ph = 'boom'; e.t = 0;
    this.group.remove(e.g);
    this.light.position.set(e.x, e.gy + 3, e.z);
    screenFlash('#ffb060', 0.8, 700); ctx.chase.shake(0.7); this.snd('boom'); this.snd('blast');
    for (let i = 0; i < 60; i++) { const a = rnd(0, 6.283), d = rnd(0, 5); fx.flame(e.x + Math.cos(a) * d, e.gy + rnd(0, 3.5), e.z + Math.sin(a) * d, rnd(1.5, 3.2), 1); if (i % 2) fx.sparkle(e.x, e.gy + 1, e.z, i % 4 === 1 ? 0xffe060 : 0xff6a10, 9); if (i % 4 === 0) fx.smokePuff(e.x + Math.cos(a) * d, e.gy + rnd(0.5, 4), e.z + Math.sin(a) * d, 2.8, 0x33282a); }
    for (let i = 0; i < 12; i++) { const m = fuegoModel('ev_llama', 0.1, 0.09); if (!m) break; this.group.add(m); e.restos.push({ m, a: (i / 12) * 6.283 + rnd(-0.2, 0.2), d: rnd(3.5, 8), up: rnd(0.3, 2.6), s: rnd(1.6, 3.2), T: rnd(0.7, 1.2) }); }
    e.shock = mkShock(0xffb040); e.shock.position.set(e.x, e.gy + 0.25, e.z); this.group.add(e.shock);
    const dist = Math.hypot(P.x - e.x, P.y - e.gy, P.z - e.z);            // en 3D: volando alto no alcanza
    if (dist < 6 + ctx.player.R * 0.6 && !this.inSafe(P.x, P.z, 0)) {
      const r = this.golpePct(e.x, e.z, 0.3, '☄️ ¡El cometa te alcanza!', 'Sal del círculo rojo o usa el escudo');
      if (r === 'hit') { this.push(P.x - e.x, P.z - e.z, 13); ctx.player.hurtAnim = 0.8; }
    }
  }
  reset() { super.reset(); if (this.light) this.light.intensity = 0; }
  kill(e) { if (e.g) this.group.remove(e.g); if (e.ring) freeObj(e.ring); if (e.shock) freeObj(e.shock); for (const r of e.restos || []) this.group.remove(r.m); e.g = e.ring = e.shock = null; e.restos = []; }
}

class LlamasApocalipsis extends Base {
  constructor(ctx) {
    super(ctx, { first: [12, 18], gap: [26, 42] });
    this.lights = [0, 1].map(() => { const l = new THREE.PointLight(0xff5a18, 0, 26, 1.4); this.group.add(l); return l; });
  }
  launch() {
    const P = this.P, H = this.hdg, spots = [], n = 5 + Math.floor(rnd(0, 3 + 2 * this.prog));
    for (let k = 0; k < 90 && spots.length < n; k++) {
      const a = Math.atan2(H.z, H.x) + rnd(-2.2, 2.2), d = rnd(5, 19), x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
      if (!sueloApocalia(this, x, z) || this.nearVictim(x, z, 3) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 5)) continue;
      const gy = this.ground(x, z), g = new THREE.Group(), parts = [];
      for (const [ox, oz, h] of [[0, 0, rnd(2.8, 3.8)], [1.05, 0.5, rnd(1.4, 2.1)], [-0.9, -0.7, rnd(1.3, 2)], [-0.4, 1, rnd(0.9, 1.5)]]) {
        const m = fuegoModel('ev_llama', 0.1, 0.09); if (!m) return null;
        m.position.set(ox, this.ground(x + ox, z + oz) - gy - 0.05, oz); m.rotation.y = rnd(0, 6.283); m.scale.setScalar(0.01); g.add(m); parts.push({ m, h, ph: rnd(0, 6.28) });
      }
      g.position.set(x, gy, z); this.group.add(g);
      const ring = mkRing(0xff6a10, 2.2); ring.position.set(x, gy + 0.15, z); this.group.add(ring);
      spots.push({ x, z, gy, g, ring, parts, d: spots.length * 0.35 });       // prenden uno tras otro
    }
    if (!spots.length) return null;
    this.say('llamas', '🔥 ¡La ciudad arde!', 'No pises las llamas: rodéalas, sáltalas o usa el escudo', true);
    this.snd('wind');
    return { spots, t: 0, hurt: 0 };
  }
  tick(e, dt) {
    const ctx = this.ctx, fx = ctx.fx, P = this.P, AVISO = 1.8, ARDE = 10, APAGA = 2.5;
    e.t += dt; e.hurt = Math.max(0, e.hurt - dt);
    for (const s of e.spots) {
      const t = e.t - s.d;
      const k = t < AVISO ? 0 : t < AVISO + ARDE ? Math.min(1, (t - AVISO) / 0.7) : Math.max(0, 1 - (t - AVISO - ARDE) / APAGA);
      s.k = k;
      const surge = 1 + 0.22 * Math.sin(t * 2.4 + s.d * 5) * Math.sin(t * 0.9 + s.d);
      for (const p of s.parts) {
        const f = 1 + 0.12 * Math.sin(t * 11 + p.ph) + 0.07 * Math.sin(t * 23 + p.ph * 2), h = Math.max(0.01, p.h * k * surge);
        p.m.visible = k > 0.02; p.m.scale.set(h * (2 - f), h * f, h * (2 - f)); p.m.rotation.y += dt * 0.6;
      }
      s.ring.userData.setOp(t < 0 ? 0 : t < AVISO ? 0.5 + 0.5 * Math.sin(t * 16) : 0.75 * k);
      if (t > 0 && t < AVISO && Math.random() < dt * 14) fx.ember(s.x + rnd(-1.4, 1.4), s.gy + 0.2, s.z + rnd(-1.4, 1.4), 1.2);
      if (k > 0.1) {
        if (Math.random() < dt * 14 * k) fx.flame(s.x + rnd(-1.3, 1.3), s.gy + rnd(0.3, 2.4), s.z + rnd(-1.3, 1.3), 1.1 * k, 0.4);
        if (Math.random() < dt * 7) fx.ember(s.x + rnd(-1, 1), s.gy + 2, s.z + rnd(-1, 1), 1.4);
        if (Math.random() < dt * 2.5) fx.smokePuff(s.x, s.gy + 3.4, s.z, 1.8, 0x33282c);
      }
      // contacto: quema cada 0,8 s mientras se está dentro
      if (k > 0.6 && e.hurt <= 0 && !this.inSafe(P.x, P.z, 0) && this.air() < 2.6 && Math.hypot(P.x - s.x, P.z - s.z) < 1.8 + ctx.player.R * 0.4) {
        const r = this.golpePct(s.x, s.z, 0.07, '🔥 ¡Te quemas!', 'Sal de las llamas');
        if (r) e.hurt = 0.8;
        if (r === 'hit') { ctx.player.hurtAnim = 0.4; for (let q = 0; q < 6; q++) fx.flame(P.x, P.y + 0.5, P.z, 0.8, 0.4); }
      }
    }
    const near = e.spots.filter((s) => s.k > 0).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
    this.lights.forEach((l, i) => { const s = near[i]; if (!s) { l.intensity = 0; return; } l.position.set(s.x, s.gy + 2.4, s.z); l.intensity = s.k * (55 + 18 * Math.sin(e.t * 13 + i * 2)); });
    const fin = e.t > AVISO + ARDE + APAGA + e.spots.length * 0.35;
    if (fin) this.lights.forEach((l) => { l.intensity = 0; });
    return fin;
  }
  reset() { super.reset(); for (const l of this.lights || []) l.intensity = 0; }
  kill(e) { for (const s of e.spots) { this.group.remove(s.g); freeObj(s.ring); } e.spots = []; }
}

export function createEventos(scenario, ctx) {
  switch (scenario) {
    case 'hurricane': { ctx.storm = new Tormenta(ctx); return juntos([ctx.storm, new RayoPerseguidor(ctx)]); }
    case 'fire': return juntos([new LlamasVolcanicas(ctx), new FlujoLava(ctx)]);
    case 'flood': return new PequenasOlas(ctx);
    case 'sandstorm': return juntos([new PlantasRodadoras(ctx), new FlorDepredadora(ctx)]);
    case 'campfire': return new CaidaTroncos(ctx);
    case 'ice': return juntos([new BolaNieve(ctx), new Carambanos(ctx)]);
    case 'quake': return new GrietaSismica(ctx);
    case 'extreme': return juntos([new CometaFuego(ctx), new LlamasApocalipsis(ctx)]);
    default: return null;
  }
}
// peso para pruebas: acceso a las clases por nombre
export const EVENTOS_DEBUG = { RayoPerseguidor, LlamasVolcanicas, PequenasOlas, PlantasRodadoras, CaidaTroncos, BolaNieve, Carambanos, GrietaSismica, Tormenta, FlujoLava, FlorDepredadora, CometaFuego, LlamasApocalipsis };
void HEALTH;
