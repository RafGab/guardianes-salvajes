import * as THREE from 'three';
import { setTerrain, getTerrain } from './terrain.js';
import { abyssMaterial } from './scenarios/apocalia_fx.js';

/* ======================================================================
   ARENAS DE COMBATE DE LOS JEFES (escenario propio, separado del de rescate)
   Al terminar el rescate, el combate ya no ocurre DENTRO del escenario de exploración (donde el héroe y el jefe
   podían quedar atrapados entre edificios, agua, desniveles u obstáculos). Se pasa a una arena exclusiva:
   · suelo llano, amplio y despejado, a gran altura (sin agua ni lava del escenario debajo);
   · el escenario de exploración se oculta y sus colisiones, peligros, orcos y personas quedan en pausa;
   · la arena conserva la identidad del mundo: colores del suelo, cielo, niebla, clima y decoración de su mundo,
     siempre FUERA del círculo de combate (nada estorba a la cámara, al movimiento ni a los ataques).
   Al salir (victoria, derrota o reintento) todo vuelve exactamente a como estaba.
   ====================================================================== */
export const ARENA = { x: 0, z: 0, y: 60, r: 18, floorR: 46, wallR: 24 };

// paleta y decoración de cada mundo (reutiliza la estética del escenario: tonos del suelo y elementos típicos)
const THEME = {
  campfire: { base: '#5f7a3a', mid: '#7a8a46', line: '#ffb060', glow: 0xff6a1a, deco: 'pines', rock: 0x6a5a48 },
  sandstorm: { base: '#c89a58', mid: '#e0b878', line: '#ffe0a0', glow: 0xffc040, deco: 'cactus', rock: 0xb08050 },
  quake: { base: '#7a6a58', mid: '#8a7a64', line: '#ffb070', glow: 0xff8a3a, deco: 'columns', rock: 0x6e5e4c },
  rockslide: { base: '#6a7078', mid: '#80868e', line: '#b0ffb8', glow: 0x6aff8a, deco: 'boulders', rock: 0x60666e },
  hurricane: { base: '#5a7a8a', mid: '#6a8a9a', line: '#a8e0ff', glow: 0x6ac8ff, deco: 'palms', rock: 0x707a80 },
  flood: { base: '#3a5a6a', mid: '#4a7080', line: '#7ae0ff', glow: 0x3ab8ff, deco: 'pools', rock: 0x4a5a64 },
  fire: { base: '#2a2220', mid: '#3a2c28', line: '#ff7a2a', glow: 0xff4a10, deco: 'lava', rock: 0x2a2424 },
  ice: { base: '#d8e8f4', mid: '#c0d6ea', line: '#c8a8ff', glow: 0xa080ff, deco: 'crystals', rock: 0xb8c8d8 },
  extreme: { base: '#2a2630', mid: '#3a3442', line: '#d080ff', glow: 0xa04aff, deco: 'shards', rock: 0x3a3440 },
};

function floorTexture(t) {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const x = c.getContext('2d'), g = x.createRadialGradient(512, 512, 40, 512, 512, 512);
  g.addColorStop(0, t.mid); g.addColorStop(0.75, t.base); g.addColorStop(1, t.base);
  x.fillStyle = g; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 2600; i++) { // grano del suelo (arena, roca, nieve...)
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 500;
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + Math.random() * 0.07})`;
    x.fillRect(512 + Math.cos(a) * r, 512 + Math.sin(a) * r, 2 + Math.random() * 5, 2 + Math.random() * 5);
  }
  // círculo de combate y runas del borde (marca el espacio de lucha)
  const rr = (ARENA.r / ARENA.floorR) * 512;
  x.strokeStyle = t.line; x.globalAlpha = 0.55; x.lineWidth = 7;
  x.beginPath(); x.arc(512, 512, rr, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2; x.globalAlpha = 0.35;
  x.beginPath(); x.arc(512, 512, rr * 0.55, 0, Math.PI * 2); x.stroke();
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; x.beginPath(); x.moveTo(512 + Math.cos(a) * (rr - 14), 512 + Math.sin(a) * (rr - 14)); x.lineTo(512 + Math.cos(a) * (rr + 14), 512 + Math.sin(a) * (rr + 14)); x.stroke(); }
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// decoración del borde (siempre fuera del círculo de combate): misma silueta típica de cada mundo
function decorate(group, t, own) {
  const A = ARENA, std = (c, o = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true, ...o }); own.push(m); return m; };
  const geo = (g) => { own.push(g); return g; };
  const rock = std(t.rock), dark = std(0x3a2a1a), green = std(0x2f6a34), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.glow).multiplyScalar(1.6), toneMapped: false });
  own.push(glow);
  const ring = (n, r0, r1, make) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.random() * 0.2, r = r0 + Math.random() * (r1 - r0); const o = make(i); o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); o.rotation.y = Math.random() * 6; group.add(o); } };
  // anillo de rocas bajas que cierra la arena (entre el círculo y el horizonte)
  const rg = geo(new THREE.DodecahedronGeometry(1, 0));
  ring(34, A.wallR, A.wallR + 4, () => { const m = new THREE.Mesh(rg, rock); const s = 0.8 + Math.random() * 1.6; m.scale.set(s * 1.3, s, s); m.position.y = s * 0.3; m.castShadow = true; return m; });
  const cone = geo(new THREE.ConeGeometry(1, 1, 7)), cyl = geo(new THREE.CylinderGeometry(1, 1, 1, 8)), oct = geo(new THREE.OctahedronGeometry(1, 0));
  const make = {
    pines: () => { const g = new THREE.Group(); const h = 6 + Math.random() * 5; const tr = new THREE.Mesh(cyl, dark); tr.scale.set(0.25, 2, 0.25); tr.position.y = 1; g.add(tr); for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(cone, green); c.scale.set(2 - k * 0.5, h * 0.35, 2 - k * 0.5); c.position.y = 2 + k * h * 0.22; g.add(c); } return g; },
    cactus: () => { const g = new THREE.Group(); const c = new THREE.Mesh(cyl, std(0x4a8a3a)); c.scale.set(0.4, 3 + Math.random() * 2, 0.4); c.position.y = c.scale.y / 2; g.add(c); return g; },
    columns: () => { const g = new THREE.Group(); const c = new THREE.Mesh(cyl, rock); const h = 3 + Math.random() * 4; c.scale.set(0.8, h, 0.8); c.position.y = h / 2; c.rotation.z = (Math.random() - 0.5) * 0.3; g.add(c); return g; },
    boulders: () => { const g = new THREE.Group(); const m = new THREE.Mesh(rg, rock); const s = 1.8 + Math.random() * 2; m.scale.set(s, s * 0.8, s); m.position.y = s * 0.4; g.add(m); const e = new THREE.Mesh(oct, glow); e.scale.set(0.2, 0.6, 0.2); e.position.y = s * 0.9; g.add(e); return g; },
    palms: () => { const g = new THREE.Group(); const h = 6 + Math.random() * 3; const tr = new THREE.Mesh(cyl, std(0x8a6a44)); tr.scale.set(0.25, h, 0.25); tr.position.y = h / 2; tr.rotation.z = 0.15; g.add(tr); for (let k = 0; k < 6; k++) { const l = new THREE.Mesh(cone, green); l.scale.set(0.4, 3, 0.4); l.position.set(0, h, 0); l.rotation.set(1.3, (k / 6) * Math.PI * 2, 0); g.add(l); } return g; },
    pools: () => { const g = new THREE.Group(); const w = new THREE.Mesh(geo(new THREE.CircleGeometry(2.5, 24)), std(0x2a8ab8, { roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.8 })); w.rotation.x = -Math.PI / 2; w.position.y = 0.05; g.add(w); return g; },
    lava: () => { const g = new THREE.Group(); const l = new THREE.Mesh(geo(new THREE.CircleGeometry(2 + Math.random(), 20)), glow); l.rotation.x = -Math.PI / 2; l.position.y = 0.04; g.add(l); const r = new THREE.Mesh(rg, rock); r.scale.set(1.4, 2.2, 1.4); r.position.set(2.4, 1, 0); g.add(r); return g; },
    crystals: () => { const g = new THREE.Group(); const m = std(0xcfe8ff, { emissive: 0x6a5aff, emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.2 }); for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(oct, m); const h = 2 + Math.random() * 3; c.scale.set(0.6, h, 0.6); c.position.set((k - 1) * 0.8, h * 0.7, Math.random()); c.rotation.z = (k - 1) * 0.3; g.add(c); } return g; },
    shards: () => { const g = new THREE.Group(); const c = new THREE.Mesh(oct, glow); const h = 2 + Math.random() * 3; c.scale.set(0.5, h, 0.5); c.position.y = h + 1; g.add(c); return g; },
  }[t.deco];
  if (make) ring(16, A.wallR + 5, A.floorR - 6, make);
  // aro luminoso del borde del combate (del color del mundo)
  const edge = new THREE.Mesh(geo(new THREE.TorusGeometry(A.r, 0.06, 6, 128)), glow);
  edge.rotation.x = Math.PI / 2; edge.position.y = 0.06;
  group.add(edge);
}


/* ---------- ARENA DEL LEVIATÁN (Apocalia) ----------
   Una plataforma circular de metal suspendida sobre el abismo de energía, rodeada de restos de una civilización
   alienígena que flotan a su alrededor (columnas, arcos y anillos rotos sobre islotes de roca). El círculo de combate y
   el límite de movimiento son los de todas las arenas (r 18, borde a 22,5 m): la plataforma mide 30 m de radio, así que
   nadie llega nunca al borde. */
const PLAT_R = 30;
function techFloorTexture(t) {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(512, 512, 40, 512, 512, 512);
  g.addColorStop(0, '#4a4650'); g.addColorStop(0.8, '#34313a'); g.addColorStop(1, '#26232c');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 1024);
  const k = 512 / PLAT_R;
  // anillos de placas de metal y juntas radiales
  x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 3;
  for (let r = 4; r < PLAT_R; r += 4.5) { x.beginPath(); x.arc(512, 512, r * k, 0, Math.PI * 2); x.stroke(); }
  for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; x.beginPath(); x.moveTo(512 + Math.cos(a) * 4 * k, 512 + Math.sin(a) * 4 * k); x.lineTo(512 + Math.cos(a) * 512, 512 + Math.sin(a) * 512); x.stroke(); }
  for (let i = 0; i < 1800; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 500; x.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + Math.random() * 0.06})`; x.fillRect(512 + Math.cos(a) * r, 512 + Math.sin(a) * r, 2 + Math.random() * 6, 2 + Math.random() * 3); }
  // grietas incandescentes (rojo y naranja) y el círculo de combate con runas alienígenas
  x.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let a = Math.random() * Math.PI * 2, r = (6 + Math.random() * 20) * k, px = 512 + Math.cos(a) * r, py = 512 + Math.sin(a) * r;
    x.strokeStyle = Math.random() < 0.5 ? '#ff5a2a' : '#ff9a3a'; x.lineWidth = 2 + Math.random() * 2; x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 6; s++) { a += (Math.random() - 0.5) * 1.2; px += Math.cos(a) * 22; py += Math.sin(a) * 22; x.lineTo(px, py); }
    x.stroke();
  }
  const rr = ARENA.r * k;
  x.strokeStyle = t.line; x.globalAlpha = 0.7; x.lineWidth = 7; x.beginPath(); x.arc(512, 512, rr, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2; x.globalAlpha = 0.45; x.beginPath(); x.arc(512, 512, rr * 0.55, 0, Math.PI * 2); x.stroke();
  x.font = 'bold 22px monospace'; x.fillStyle = '#6ab8ff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const glyphs = '⟁⌬⏃⏚⍜⎎⟟⌇⋔⍙⊑⟒';
  for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; x.save(); x.translate(512 + Math.cos(a) * (rr + 22), 512 + Math.sin(a) * (rr + 22)); x.rotate(a + Math.PI / 2); x.fillText(glyphs[i % glyphs.length], 0, 0); x.restore(); }
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
function apocaliaArena(grp, t, own, anim) {
  const std = (c, o = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.55, flatShading: true, ...o }); own.push(m); return m; };
  const geo = (g) => { own.push(g); return g; };
  const glowM = (c, k = 1.6) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false }); own.push(m); return m; };
  const uT = { value: 0 };
  // suelo de la plataforma (metal con grietas de energía) y su borde luminoso
  const ftex = techFloorTexture(t); own.push(ftex);
  const floor = new THREE.Mesh(geo(new THREE.CircleGeometry(PLAT_R, 96).rotateX(-Math.PI / 2)), new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.7, metalness: 0.35, emissive: 0xffffff, emissiveMap: ftex, emissiveIntensity: 0.12 }));
  own.push(floor.material); floor.receiveShadow = true; grp.add(floor);
  const rim = new THREE.Mesh(geo(new THREE.CylinderGeometry(PLAT_R + 0.6, PLAT_R + 0.2, 1.6, 96, 1, true)), std(0x4a4e58, { side: THREE.DoubleSide }));
  rim.position.y = -0.7; grp.add(rim);
  const rimGlow = new THREE.Mesh(geo(new THREE.TorusGeometry(PLAT_R + 0.35, 0.12, 6, 160)), glowM(0x9a4cff)); rimGlow.rotation.x = Math.PI / 2; rimGlow.position.y = 0.05; grp.add(rimGlow);
  const rimGlow2 = new THREE.Mesh(geo(new THREE.TorusGeometry(PLAT_R + 0.45, 0.08, 6, 160)), glowM(0xff6a2a)); rimGlow2.rotation.x = Math.PI / 2; rimGlow2.position.y = -1.3; grp.add(rimGlow2);
  // panza de la plataforma: un cono invertido de metal con costuras de energía, y el haz que la sostiene desde el abismo
  const belly = new THREE.Mesh(geo(new THREE.CylinderGeometry(PLAT_R + 0.2, 3, 22, 48, 4, true)), std(0x2c2a32, { side: THREE.DoubleSide }));
  belly.position.y = -1.5 - 11; grp.add(belly);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, seam = new THREE.Mesh(geo(new THREE.BoxGeometry(0.25, 24.5, 0.25)), glowM(i % 2 ? 0x3aa8ff : 0x9a4cff, 1.2));
    const rM = (PLAT_R + 3) / 2;
    seam.position.set(Math.cos(a) * rM, -12.5, Math.sin(a) * rM); seam.lookAt(0, -12.5, 0); seam.rotateX(Math.atan2(PLAT_R - 3, 22)); grp.add(seam);
  }
  const beamM = new THREE.MeshBasicMaterial({ color: 0xb070ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); own.push(beamM);
  const beam = new THREE.Mesh(geo(new THREE.CylinderGeometry(2.2, 5, 80, 24, 1, true)), beamM); beam.position.y = -24 - 40; grp.add(beam);
  // el abismo de energía, muy abajo
  const abM = abyssMaterial(uT, 0, 0); own.push(abM);
  const abyss = new THREE.Mesh(geo(new THREE.CircleGeometry(700, 64).rotateX(-Math.PI / 2)), abM); abyss.position.y = -95; abyss.renderOrder = -1; grp.add(abyss);
  const under = new THREE.PointLight(0xb070ff, 400, 120, 1.6); under.position.set(0, -30, 0); grp.add(under);
  // RESTOS DE LA CIVILIZACIÓN ALIENÍGENA: islotes flotantes con columnas hexagonales, arcos y anillos rotos
  const rockM = std(0x24212a, { roughness: 0.95, metalness: 0.05 }), alienM = std(0x5a5866, { metalness: 0.7, roughness: 0.35 });
  const runeA = glowM(0x9a4cff), runeB = glowM(0x3aa8ff), runeC = glowM(0xff6a2a);
  const isl = geo(new THREE.DodecahedronGeometry(1, 0)), col = geo(new THREE.CylinderGeometry(1, 1, 1, 6)), arc = geo(new THREE.TorusGeometry(1, 0.12, 6, 24, Math.PI)), strip = geo(new THREE.BoxGeometry(1, 1, 1));
  const ringBig = geo(new THREE.TorusGeometry(1, 0.018, 6, 96, Math.PI * 1.35)), ringThin = geo(new THREE.TorusGeometry(1, 0.006, 4, 96, Math.PI * 1.35));
  const floaters = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.25, d = 40 + Math.random() * 38, y = -14 + Math.random() * 22;
    const g = new THREE.Group(); g.position.set(Math.cos(a) * d, y, Math.sin(a) * d); g.rotation.y = Math.random() * 6;
    const s = 3 + Math.random() * 4;
    const rock = new THREE.Mesh(isl, rockM); rock.scale.set(s * 1.4, s * 0.55, s * 1.2); rock.position.y = -s * 0.3; g.add(rock);
    const kind = i % 3;
    if (kind === 0) { // columnas rotas, inclinadas
      for (let k = 0; k < 3; k++) { const h = 3 + Math.random() * 9, c = new THREE.Mesh(col, alienM); c.scale.set(0.7, h, 0.7); c.position.set((k - 1) * s * 0.5, h / 2, (Math.random() - 0.5) * s * 0.6); c.rotation.z = (Math.random() - 0.5) * 0.5; g.add(c);
        const r = new THREE.Mesh(strip, k % 2 ? runeA : runeB); r.scale.set(0.12, h * 0.7, 0.75); r.position.copy(c.position); r.rotation.copy(c.rotation); g.add(r); }
    } else if (kind === 1) { // arco de portal alienígena
      const A = new THREE.Mesh(arc, alienM); A.scale.setScalar(s * 0.9); A.position.y = 0.2; g.add(A);
      const R2 = new THREE.Mesh(arc, runeA); R2.scale.set(s * 0.9, s * 0.9, 0.3); R2.position.y = 0.2; g.add(R2);
    } else { // monolito con runas naranjas
      const h = 7 + Math.random() * 6, m = new THREE.Mesh(strip, alienM); m.scale.set(1.6, h, 0.8); m.position.y = h / 2; m.rotation.z = (Math.random() - 0.5) * 0.35; g.add(m);
      const r = new THREE.Mesh(strip, runeC); r.scale.set(0.2, h * 0.8, 0.85); r.position.copy(m.position); r.rotation.copy(m.rotation); g.add(r);
    }
    grp.add(g); floaters.push({ g, y, ph: Math.random() * 6.28, sp: 0.2 + Math.random() * 0.3 });
  }
  // dos anillos rotos gigantes que giran despacio alrededor de la plataforma
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const r = new THREE.Mesh(i ? ringThin : ringBig, i ? runeB : alienM); r.scale.setScalar(i ? 62 : 52); r.position.y = i ? 6 : -4; r.rotation.x = Math.PI / 2 + (i ? 0.18 : -0.12); grp.add(r); rings.push(r);
  }
  anim.push((dt, t) => {
    uT.value = t;
    for (const f of floaters) { f.g.position.y = f.y + Math.sin(t * f.sp + f.ph) * 1.2; f.g.rotation.y += dt * 0.03; }
    rings[0].rotation.z += dt * 0.04; rings[1].rotation.z -= dt * 0.03;
    beamM.opacity = 0.28 + 0.1 * Math.sin(t * 2.3);
  });
}

export class BossArena {
  constructor(game) { this.game = game; this.on = false; }
  get active() { return this.on; }
  // entra en la arena: guarda el estado del escenario de exploración y lo deja en pausa (oculto y sin colisiones)
  enter(mission) {
    if (this.on) return;
    const g = this.game, scene = g.scene, w = g.world;
    const keep = new Set([w.sky && (w.sky.mesh || w.sky.group || w.sky), w.backdrop && (w.backdrop.group || w.backdrop.root || w.backdrop), g.vfx && g.vfx.group, g.player.model && g.player.model.root].filter(Boolean));
    if (g.fxKids) for (const o of g.fxKids) keep.add(o);
    this.hidden = [];
    this.keep = keep;
    this.wasHidden = new Map(); // objetos que sus sistemas vuelven a mostrar (marcadores, objetos del mapa): se ocultan cada fotograma
    for (const o of scene.children) {
      if (keep.has(o) || o.isLight || o.isCamera || o.userData.arenaKeep) continue;
      if (w.sun && o === w.sun.target) continue;
      if (!o.visible) { this.wasHidden.set(o, false); continue; }
      o.visible = false; this.hidden.push(o);
    }
    // terreno y colisiones de la arena: suelo llano, sin sólidos del escenario
    this.savedSolids = w.solidsNear;
    this.savedWater = w.waterY;
    const Y = ARENA.y;
    this.prevFn = getTerrain();
    setTerrain(() => Y);
    w.solidsNear = (x0, x1, z0, z1, out) => { if (out) out.length = 0; return out || []; };
    // la arena con la estética de su mundo
    const t = THEME[mission.id] || THEME.extreme;
    this.own = [];
    const grp = new THREE.Group(); grp.position.set(ARENA.x, Y, ARENA.z);
    this.anim = []; this.t0 = performance.now(); this.cine = null;
    if (mission.id === 'extreme') {
      // Apocalia: plataforma suspendida sobre el abismo, ruinas alienígenas y la entrada del Leviatán desde la grieta
      apocaliaArena(grp, t, this.own, this.anim);
      this.cine = { t: 0, done: false };
    } else {
    const fg = new THREE.CircleGeometry(ARENA.floorR, 96); fg.rotateX(-Math.PI / 2); this.own.push(fg);
    const ftex = floorTexture(t);
    const fm = new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.92 }); this.own.push(fm, ftex);
    const floor = new THREE.Mesh(fg, fm); floor.receiveShadow = true; grp.add(floor);
    // falda de roca bajo el borde (la arena es una meseta: no se ve el vacío)
    const sg = new THREE.CylinderGeometry(ARENA.floorR, ARENA.floorR * 0.75, 30, 64, 1, true); sg.translate(0, -15.02, 0); this.own.push(sg);
    const sm = new THREE.MeshStandardMaterial({ color: t.rock, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }); this.own.push(sm);
    grp.add(new THREE.Mesh(sg, sm));
    decorate(grp, t, this.own);
    }
    grp.userData.arenaKeep = true;
    scene.add(grp);
    this.group = grp;
    this.on = true;
  }
  // cada fotograma en la arena: lo del escenario de exploración que otro sistema vuelva a mostrar (iconos «!», objetos
  // recogibles del mapa, marcadores) se mantiene oculto; lo que pertenece al combate (a la altura de la arena) se ve
  tick() {
    if (!this.on) return;
    const now = performance.now(), dt = Math.min(0.1, (now - (this.tPrev || now)) / 1000), t = (now - this.t0) / 1000;
    this.tPrev = now;
    for (const f of this.anim || []) f(dt, t);
    if (this.cine && !this.cine.done) this.leviatanEntrance(dt);
    const sc = this.game.scene, own = this.game.world.ownKids, lowY = ARENA.y - 12;
    for (const o of sc.children) {
      if (!o.visible || o === this.group || this.keep.has(o) || o.isLight || o.isCamera) continue;
      if (own && own.has(o) && !o.userData.arenaKeep) { if (!this.wasHidden.has(o) && !this.hidden.includes(o)) this.wasHidden.set(o, true); o.visible = false; continue; }
      // objetos del juego (jefe, compañeros, recogibles, marcadores): solo se oculta lo que esté abajo, en el mapa de exploración
      o.updateWorldMatrix(true, false);
      const atOrigin = (m) => m.elements[12] === 0 && m.elements[13] === 0 && m.elements[14] === 0; // geometría en coordenadas de mundo (partículas, estelas): no
      if (!o.children.length || o.isSprite || o.isMesh) { if ((o.isSprite || o.isMesh) && !atOrigin(o.matrixWorld) && o.matrixWorld.elements[13] < lowY) { o.visible = false; this.wasHidden.set(o, true); } continue; }
      for (const c of o.children) {
        if (!c.visible || c.isLight || c.isPoints || c.isLine) continue;
        c.updateWorldMatrix(true, false);
        if (!atOrigin(c.matrixWorld) && c.matrixWorld.elements[13] < lowY) { c.visible = false; this.wasHidden.set(c, true); }
      }
    }
  }
  // ENTRADA CINEMÁTICA DEL LEVIATÁN: se abre una grieta de energía en la plataforma, sube una columna de luz desde el
  // abismo y el Leviatán emerge por ella (la plataforma tiembla); al llegar arriba, una onda de choque. Dura lo que la
  // presentación del jefe (el jefe no ataca mientras tanto), así que no cambia el combate.
  leviatanEntrance(dt) {
    const g = this.game, b = g.boss, c = this.cine;
    if (!b || !b.model) return;
    c.t += dt;
    const H = (b.S && b.S.height) || 6, T_UP = 2.6, T0 = 0.35;
    if (!c.fx) {
      const own = this.own, p = b.pos;
      const riftM = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const rift = new THREE.Mesh(new THREE.RingGeometry(0.2, 1, 48).rotateX(-Math.PI / 2), riftM);
      const colM = new THREE.MeshBasicMaterial({ color: 0xb070ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 32, 1, true), colM);
      const waveM = new THREE.MeshBasicMaterial({ color: 0x6ab8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const wave = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2), waveM);
      const L = new THREE.PointLight(0xff6a3a, 0, 40, 1.5);
      own.push(riftM, rift.geometry, colM, col.geometry, waveM, wave.geometry);
      for (const o of [rift, col, wave, L]) { o.position.set(p.x - ARENA.x, 0.06, p.z - ARENA.z); this.group.add(o); }
      L.position.y = 2;
      c.fx = { rift, col, wave, L };
      b.riseY = H + 1.5;
    }
    const { rift, col, wave, L } = c.fx;
    const k = Math.min(1, Math.max(0, (c.t - T0) / T_UP)), e = 1 - Math.pow(1 - k, 3);
    const open = Math.min(1, c.t / 0.5), r = 1 + 5.5 * open;
    rift.scale.setScalar(r); rift.material.opacity = 0.9 * open * (c.t < T0 + T_UP + 0.6 ? 1 : Math.max(0, 1 - (c.t - T0 - T_UP - 0.6) * 1.5));
    col.scale.set(r * 0.7, 60, r * 0.7); col.position.y = 30 - 32; col.material.opacity = (c.t < T0 + T_UP ? 0.3 * open : Math.max(0, 0.3 - (c.t - T0 - T_UP) * 0.4));
    L.intensity = 260 * open * (c.t < T0 + T_UP + 0.4 ? 1 : Math.max(0, 1 - (c.t - T0 - T_UP - 0.4)));
    b.riseY = (H + 1.5) * (1 - e);
    if (k > 0 && k < 1 && g.chase && g.chase.shake) g.chase.shake(0.035);
    if (k >= 1 && !c.boom) { c.boom = c.t; if (g.chase && g.chase.shake) g.chase.shake(0.3); }
    if (c.boom) { const w = (c.t - c.boom) / 0.9; wave.scale.setScalar(2 + w * 26); wave.material.opacity = Math.max(0, 0.9 * (1 - w)); }
    if (c.t > T0 + T_UP + 2) { c.done = true; b.riseY = 0; for (const o of [rift, col, wave, L]) this.group.remove(o); }
  }
  // mantiene al héroe y a sus compañeros dentro del espacio de combate (sin muros invisibles visibles: un borde suave)
  clamp(pos) {
    if (!this.on) return;
    const dx = pos.x - ARENA.x, dz = pos.z - ARENA.z, d = Math.hypot(dx, dz), lim = ARENA.wallR - 1.5;
    if (d > lim) { pos.x = ARENA.x + (dx / d) * lim; pos.z = ARENA.z + (dz / d) * lim; }
  }
  // sale: todo vuelve a como estaba (escenario visible, terreno, colisiones)
  exit() {
    if (!this.on) return;
    const g = this.game, w = g.world;
    for (const o of this.hidden || []) o.visible = true;
    for (const [o, v] of this.wasHidden || []) if (v) o.visible = true;
    this.hidden = []; this.wasHidden = new Map();
    if (this.prevFn) setTerrain(this.prevFn);
    w.solidsNear = this.savedSolids;
    if (g.boss) g.boss.riseY = 0;
    this.anim = []; this.cine = null;
    if (this.group) { g.scene.remove(this.group); this.group = null; }
    for (const r of this.own || []) r.dispose && r.dispose();
    this.own = [];
    this.on = false;
  }
}
