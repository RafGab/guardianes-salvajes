import * as THREE from 'three';
import { terrainH, CFG } from './terrain.js';
import { portalFront } from './kit.js';
import { propModel } from './props.js';
import { makeRng } from './utils.js';

/* ======================================================================
   CRISTALES MÁGICOS Y TORRE DE FANTASÍA EN TODOS LOS MUNDOS (modelos cristal_mundos.glb y torre.glb, carpeta MUNDOS)
   Cada mundo los tiñe con su propia paleta sin tocar la geometría:
   · cristal: las facetas de cristal (los píxeles de color de su textura) toman el tono del mundo, con un brillo suave;
     la roca de la base conserva su gris (solo se matiza un poco hacia el suelo del mundo).
   · torre: la energía (cúpula, ventanas y runas azules) cambia al color del mundo y la piedra se matiza con su tono.
   Se colocan en el anillo exterior de cada mapa, lejos del inicio, del refugio y su portal, de los puntos de rescate,
   de la arena del jefe y de cualquier edificio o sólido: dan profundidad sin tapar caminos ni la vista del jugador.
   ====================================================================== */
const THEMES = {
  // glow: color de la energía / cristal; glow2: segundo tono (variación entre cristales); stone: matiz de la piedra
  campfire:  { glow: 0xff5a14, glow2: 0xff9a26, stone: 0x8a7a68, k: 0.55 }, // campamento: naranja fuego
  sandstorm: { glow: 0xffb030, glow2: 0xffd878, stone: 0xc8a878, k: 0.5 },  // desierto: ámbar y oro
  quake:     { glow: 0x6ac41a, glow2: 0xa4e034, stone: 0x9a8270, k: 0.5 },  // Tierra: verde naturaleza
  rockslide: { glow: 0x08b86a, glow2: 0x2ee49a, stone: 0x8a949e, k: 0.5 },  // valle minero: verde esmeralda sobre pizarra
  hurricane: { glow: 0x3a8cff, glow2: 0x9ac8ff, stone: 0x7c8ca4, k: 0.55 }, // tormenta costera: azul eléctrico
  flood:     { glow: 0x20d8e8, glow2: 0x8af4ff, stone: 0x7a96a0, k: 0.55 }, // ciudad del agua: turquesa
  fire:      { glow: 0xff4a1a, glow2: 0xffa030, stone: 0x5a4642, k: 0.65 }, // volcán: rojo, naranja y ámbar; roca de basalto
  ice:       { glow: 0xbfe8ff, glow2: 0x7fc8ff, stone: 0xd8e6f4, k: 0.5, ice: true }, // glaciar: blanco translúcido y reflejos azules
  extreme:   { glow: 0xa040ff, glow2: 0xff8a2a, stone: 0x5a4a6a, k: 0.65 }, // Apocalia: violeta cósmico y naranja incandescente
};

// Material teñido: mezcla, según la saturación de cada píxel de la textura, entre la piedra (gris matizado) y la energía
// del mundo (luminancia × color) y la hace brillar un poco. La geometría y las UV no cambian.
function tintMaterial(src, glow, stone, k, { iceMode = false } = {}) {
  const m = src.clone();
  m.userData.tint = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = { value: new THREE.Color(glow) };
    sh.uniforms.uStone = { value: new THREE.Color(stone) };
    sh.uniforms.uK = { value: k };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow; uniform vec3 uStone; uniform float uK;\nfloat gMask;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
          float sat = (mx - mn) / max(mx, 1e-3);
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          gMask = smoothstep(0.25, 0.55, sat) * smoothstep(0.04, 0.2, mx);
          vec3 stoneC = mix(vec3(lum), vec3(lum) * uStone * 1.6, 0.45);
          vec3 glowC = uGlow * (0.3 + 0.95 * lum); // sin quemar las facetas claras: el color del mundo no se lava a blanco
          ${iceMode ? 'glowC = mix(glowC, vec3(0.92, 0.97, 1.0) * (0.55 + lum), 0.45);' : ''}
          diffuseColor.rgb = mix(stoneC, glowC, gMask);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uGlow * gMask * uK;`);
  };
  m.customProgramCacheKey = () => `tint${glow}_${stone}_${k}_${iceMode ? 1 : 0}`;
  if (iceMode) { m.roughness = 0.18; m.metalness = 0.05; }
  return m;
}

function themed(name, glow, stone, k, opts) {
  const m = propModel(name);
  if (!m) return null;
  m.traverse((o) => {
    if (!o.isMesh) return;
    o.material = tintMaterial(o.material, glow, stone, k, opts);
    o.castShadow = true; o.receiveShadow = true;
  });
  return m;
}

// Devuelve true si se colocaron (false si los modelos aún no estaban cargados: el mundo del título se construye antes
// de la precarga; main.js vuelve a llamar a esta función al empezar la misión en ese mismo mundo).
export function placeFantasyDecor(K, sc, scenario, scene) {
  const th = THEMES[scenario];
  if (!th) return true;
  if (!propModel('cristal_mundos')) return false;
  const R = makeRng(7733 + scenario.length * 131), rr = (a, b) => a + R.next() * (b - a);
  const S = CFG.SAFE, T = CFG.START;
  const arena = sc.bossArena;
  const wbase = sc.water && sc.water.mode !== 'none' ? (sc.water.base ?? 0) : -1e9;
  const solids = sc.solids || K.solids;
  const cands = [...(sc.cands || K.cands || []), ...(K.sites || [])];
  const placed = [];
  const group = new THREE.Group(); group.name = 'cristales_y_torre'; scene.add(group);
  // ¿cabe aquí algo de radio r? (fuera de juego, sin sólidos, terreno casi llano y por encima del agua)
  const fits = (x, z, r, minC, slope = 0.35) => {
    if (Math.abs(x) > 108 || Math.abs(z) > 108) return false;
    if (S && Math.hypot(x - S.x, z - S.z) < (S.r || 8) + 18 + r) return false;
    if (T && Math.hypot(x - T.x, z - T.z) < 20 + r) return false;
    if (portalFront(x, z)) return false;
    if (sc.noDecor && (sc.noDecor(x, z) || sc.noDecor(x + r, z) || sc.noDecor(x - r, z) || sc.noDecor(x, z + r) || sc.noDecor(x, z - r))) return false;
    // zonas donde el propio mundo no deja aparecer nada (ríos y charcas de lava de Cenizara…)
    if (sc.noSpawn && (sc.noSpawn(x, z) || sc.noSpawn(x + r + 1, z) || sc.noSpawn(x - r - 1, z) || sc.noSpawn(x, z + r + 1) || sc.noSpawn(x, z - r - 1))) return false;
    if (arena && Math.hypot(x - arena.x, z - arena.z) < (arena.r || 14) + 8 + r) return false;
    if (cands.some((c) => Math.hypot(c.x - x, c.z - z) < minC + r)) return false;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 3)) return false;
    const g = terrainH(x, z);
    if (g < wbase + 1) return false;
    let lo = g, hi = g;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, h = terrainH(x + Math.cos(a) * r, z + Math.sin(a) * r); lo = Math.min(lo, h); hi = Math.max(hi, h); if (h < wbase + 0.5) return false; }
    if (hi - lo > Math.max(1.6, r * slope)) return false;
    const m = r + 2.5;
    return !solids.some((s) => s.x0 < x + m && s.x1 > x - m && s.z0 < z + m && s.z1 > z - m && s.y1 > lo + 0.2);
  };
  const spot = (rMin, rMax, r, minC, tries = 400, slope) => {
    for (let i = 0; i < tries; i++) {
      // anillo cuadrado (el mapa es cuadrado: también las esquinas, donde suele haber sitio en las laderas del borde)
      const x = rr(-rMax, rMax), z = rr(-rMax, rMax);
      if (Math.max(Math.abs(x), Math.abs(z)) < rMin) continue;
      if (fits(x, z, r, minC, slope)) return [x, z];
    }
    return null;
  };

  // TORRE DE FANTASÍA: una por mundo, como monumento en el borde del mapa (la piedra y la energía con el tono del mundo)
  if (propModel('torre')) {
    // (Apocalia: sitio fijo y monumental, elegido sobre el suelo de la isla en tools/apocalia)
    const DS = sc.decorSpots;
    const TS = sc.towerSpot; // mundos que dicen dónde va (Rockslide: abajo, en el fondo del valle)
    const H = TS ? TS.h : DS ? DS.towerH || 15 : 15, r = 0.42 * H;
    const p = TS ? [TS.x, TS.z] : DS ? (DS.tower ? [DS.tower.x, DS.tower.z] : null) : spot(70, 104, r, 12) || spot(50, 108, r * 0.8, 10, 900, 0.7); // en laderas, la base se hunde un poco
    if (p) {
      const [x, z] = p; let g = terrainH(x, z);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g = Math.min(g, terrainH(x + Math.cos(a) * r * 0.6, z + Math.sin(a) * r * 0.6)); }
      const t = themed('torre', th.glow, th.stone, th.k * 0.9);
      t.scale.setScalar(H); t.position.set(x, g - 0.3, z); t.rotation.y = Math.atan2(-x, -z) + Math.PI; // mira hacia el centro del mapa
      group.add(t);
      K.solid(x - r * 0.75, x + r * 0.75, g - 1, g + H, z - r * 0.75, z + r * 0.75, 'building');
      if (solids !== K.solids) solids.push(K.solids[K.solids.length - 1]); // (algunos mundos copian la lista de sólidos)
      placed.push({ x, z, r });
      // luz de la torre: un punto de color del mundo en su cúpula (una sola luz por mundo)
      const L = new THREE.PointLight(th.glow, DS ? 14 : 6, DS ? 40 : 26, 2); L.position.set(x, g + H * 0.78, z); group.add(L);
    }
  }

  // CRISTALES MÁGICOS: grupos de 2-3 cristales de tamaños y giros distintos, hundidos en el terreno
  const fixedC = sc.decorSpots && sc.decorSpots.crystals; // Apocalia: fuentes de energía en sitios fijos
  const clusters = fixedC ? fixedC.length : 9;
  for (let c = 0; c < clusters; c++) {
    const big = fixedC ? rr(2.2, 3.8) : rr(1.6, 3.4);
    const p = fixedC ? [fixedC[c].x, fixedC[c].z] : spot(46, 106, big * 0.6 + 0.6, 8);
    if (!p) continue;
    const [cx, cz] = p;
    placed.push({ x: cx, z: cz, r: big * 0.6 + 0.6 });
    const n = 1 + Math.floor(rr(1, 3.99));
    for (let k = 0; k < n; k++) {
      const h = k === 0 ? big : big * rr(0.35, 0.65);
      const a = rr(0, Math.PI * 2), d = k === 0 ? 0 : big * rr(0.45, 0.75);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, g = terrainH(x, z);
      const col = R.next() < 0.6 ? th.glow : th.glow2;
      const m = themed('cristal_mundos', col, th.stone, th.k, { iceMode: !!th.ice });
      m.scale.setScalar(h);
      m.position.set(x, g - h * 0.08, z);
      m.rotation.set(rr(-0.12, 0.12), rr(0, Math.PI * 2), rr(-0.12, 0.12));
      group.add(m);
    }
    K.solid(cx - big * 0.42, cx + big * 0.42, terrainH(cx, cz) - 1, terrainH(cx, cz) + big * 0.8, cz - big * 0.42, cz + big * 0.42, 'static');
    if (solids !== K.solids) solids.push(K.solids[K.solids.length - 1]);
  }
  return true;
}
