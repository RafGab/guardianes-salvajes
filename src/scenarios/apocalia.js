import { CFG, setTerrain, terrainH, setStartSafe, makeDescriptor, placeSigns, paintRefugeAndStart } from './common.js';
import { loadGLB, onEvict } from '../glb.js';
import { modelUrl } from '../scale.js';
import { registerWorldLoader } from '../props.js';
import * as valley from './valley.js';
import { createApocaliaFX, AVION } from './apocalia_fx.js';

/* ======================================================================
   APOCALIA — LA CIUDAD FLOTANTE EN RUINAS SOBRE EL ABISMO DE ENERGÍA
   El mundo parte del modelo 3D «MUNDO APOCALIA» (carpeta MUNDOS), segmentado en tres piezas con su propio nivel de
   detalle (tools/apocalia: roca inferior, ciudad y anillo flotante). Su relieve, medido desde arriba, da el suelo
   jugable (public/models/apocalia/apocalia.bin):
   · el suelo de las plataformas y terrazas (los edificios se quitan del suelo y pasan a ser sólidos);
   · los edificios, cúpulas, la nave del helipuerto y los árboles: sólidos (se trepa a lo bajo, lo alto bloquea);
   · los bordes de terraza: muros de 1 m o más (se trepan hasta 2,8 m como el resto de muros del juego);
   · el anillo flotante y las barandillas no bloquean (se pasa por debajo);
   · el borde de la isla: barrera de energía (nadie cae al abismo).
   Encima, la catástrofe tecnológica (apocalia_fx.js): grietas de energía, humo, restos flotantes, el abismo de
   energía, el OJO VIGILANTE en el centro del anillo y dos escaleras tecnológicas que unen la terraza sur.
   Si los datos no se pudieran cargar, el mundo vuelve al Valle Titán anterior (valley.js) para no romper el juego.
   ====================================================================== */

export const seed = 9909;
const URL = { glb: modelUrl('apocalia/apocalia_mundo.glb'), bin: modelUrl('apocalia/apocalia.bin'), json: modelUrl('apocalia/apocalia.json'), fix: modelUrl('apocalia/apocalia_fix.json'), map: modelUrl('apocalia/apocalia_mapa.webp') };
const VOID_Y = -48; // suelo «físico» bajo el abismo (por encima del nivel sin agua del juego, -50)

let DATA = null;
export async function preloadApocalia() {
  if (DATA) return DATA;
  try {
    const img = new Image(); img.src = URL.map;
    const [glb, bin, json, , fix] = await Promise.all([
      loadGLB(URL.glb),
      fetch(URL.bin).then((r) => { if (!r.ok) throw new Error('apocalia.bin ' + r.status); return r.arrayBuffer(); }),
      fetch(URL.json).then((r) => { if (!r.ok) throw new Error('apocalia.json ' + r.status); return r.json(); }),
      img.decode(),
      fetch(URL.fix).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const n = json.n;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g2 = c.getContext('2d'); g2.drawImage(img, 0, 0);
    DATA = { ...json, fix, glb, G: new Int16Array(bin, 0, n * n), M: new Uint8Array(bin, n * n * 2, n * n), map: g2.getImageData(0, 0, c.width, c.height) };
  } catch (e) {
    console.warn('Apocalia: no se pudo cargar el modelo o el relieve del mundo; se usa el Valle Titán', e);
    DATA = null;
  }
  return DATA;
}
registerWorldLoader('extreme', preloadApocalia);
onEvict((urls) => { if (urls.includes(URL.glb)) DATA = null; });

// suelo: interpolación bilineal de las celdas de 0,5 m; en un desnivel (muro) se toma la celda más cercana
function makeTerrain(D) {
  const n = D.n, cs = D.cell, G = D.G;
  return (x, z) => {
    const fx = (x + 128) / cs - 0.5, fz = (z + 128) / cs - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return VOID_Y;
    const u = fx - i, v = fz - j, k = j * n + i;
    const a = Math.max(VOID_Y, G[k] * 0.1), b = Math.max(VOID_Y, G[k + 1] * 0.1), c = Math.max(VOID_Y, G[k + n] * 0.1), d = Math.max(VOID_Y, G[k + n + 1] * 0.1);
    if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > 1.0) return u < 0.5 ? (v < 0.5 ? a : c) : (v < 0.5 ? b : d);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}
// máscara de la celda: 0 abismo, 1 isla inaccesible, 2 suelo alcanzable a pie, 3 edificio
const maskAt = (D, x, z) => {
  const i = Math.floor((x + 128) / D.cell), j = Math.floor((z + 128) / D.cell);
  return i < 0 || j < 0 || i >= D.n || j >= D.n ? 0 : D.M[j * D.n + i];
};

// cielo cósmico rojizo y violeta (las imágenes de referencia de Apocalia), con luz suficiente para ver el tablero
const look = {
  horizon: 0x6a3a5e, zenith: 0x160e26, cloudLo: [0.16, 0.08, 0.16], cloudHi: [0.7, 0.4, 0.55], cover: 0.78, fog: 0x3e2a44, fogD: 0.0048,
  hemi: [0xc8b0d8, 0x2a2030, 0.85], sun: [0xffc8b0, 1.7], exposure: 1.0, lightning: true,
  precip: { color: [0.62, 0.5, 0.58], alpha: 0.16, speed: 3, len: 0.1, wind: [1.6, 0, 0.6] }, // ceniza y polvo de energía que cae despacio
};

export function build(K, ctx) {
  const D = DATA;
  if (!D) return valley.build(K, ctx);
  const { scene } = ctx;
  setStartSafe({ x: D.start.x, z: D.start.z }, { x: D.safe.x, z: D.safe.z, y: D.safe.y, r: D.safe.r });
  setTerrain(makeTerrain(D));
  const T = CFG.START, S = CFG.SAFE;
  const nearSafe = (x, z, r) => Math.hypot(x - S.x, z - S.z) < r;

  // sólidos del relieve (edificios, muros de terraza y barrera del borde); ninguno dentro del refugio
  for (const s of D.solids) {
    const cx = (s[0] + s[1]) / 2, cz = (s[4] + s[5]) / 2;
    if (s[6] !== 'tree' && nearSafe(cx, cz, S.r + 3)) continue;
    if (s[6] !== 'tree' && cx > AVION.x0 && cx < AVION.x1 && cz > AVION.z0 && cz < AVION.z1 && s[3] > AVION.y0) continue;   // el avión retirado ya no deja paredes invisibles
    K.solid(s[0], s[1], s[2], s[3], s[4], s[5], s[6]);
  }
  // CORRECCIÓN DE ACCESIBILIDAD (apocalia_fix.json, generado recorriendo el mapa con las colisiones reales del personaje):
  // paredes y troncos que dejaban al héroe encerrado a pie de calle. Los muros se bajan a una altura que se trepa (el modelo
  // visual no cambia); los troncos y objetos sueltos que encierran se quitan.
  if (D.fix) {
    const key = (a, b, c, d) => [a, b, c, d].map((v) => v.toFixed(2)).join(',');
    const fm = new Map(D.fix.fix.map((f) => [key(f[0], f[1], f[2], f[3]) + (f[7] === 'building' ? '' : f[7]), f]));
    for (let i = K.solids.length - 1; i >= 0; i--) {
      const s = K.solids[i], k = key(s.x0, s.x1, s.z0, s.z1);
      const f = fm.get(k + (s.tag === 'building' ? '' : s.tag));
      if (!f || Math.abs(s.y1 - f[5]) > 0.05) continue;
      if (s.tag === 'building') s.y1 = Math.min(s.y1, f[6]); else K.solids.splice(i, 1);
    }
  }
  const dropC = (D.fix && D.fix.dropCands) || [];
  // personas a rescatar: calles y plazas alcanzables, repisas bajas (cuerda o piolet)
  for (const c of D.cands.filter((c) => !dropC.some((d) => Math.hypot(d[0] - c.x, d[1] - c.z) < 3))) K.cand('street', c.x, terrainH(c.x, c.z), c.z, { zone: c.zone, type: 'ground' });
  for (const l of D.ledges) K.cand('ledge', l.x, l.y, l.z, { zone: 'azoteas en ruinas', needsTool: l.tool });
  D.cands.forEach((c, i) => { if (i % 3 === 0) K.site('road', c.x, c.z, (i * 1.7) % 3.14); });
  placeSigns(K, D.signs);

  // minimapa: la vista cenital del propio modelo del mundo; el abismo, violeta oscuro
  const map = D.map, mw = map.width;
  const paint = () => K.paintGround({
    colorAt: (x, z) => {
      const px = Math.min(mw - 1, Math.max(0, Math.floor((x + 128) / 256 * mw))), pz = Math.min(mw - 1, Math.max(0, Math.floor((z + 128) / 256 * mw)));
      const k = (pz * mw + px) * 4, a = map.data[k + 3] / 255;
      return [map.data[k] * a + 34 * (1 - a), map.data[k + 1] * a + 16 * (1 - a), map.data[k + 2] * a + 44 * (1 - a)];
    },
    draw: (g, px, sz) => paintRefugeAndStart(g, px, sz, '#8a7a9a'),
  });

  const fx = createApocaliaFX(scene, K, D, { safe: S, start: T, onIsland: (x, z) => maskAt(D, x, z) === 2 });

  return makeDescriptor(K, scene, {
    id: 'extreme', look, paint, refugeStyle: 'apocalia', mapView: { cx: -8, cz: 4, half: 108 }, windAmp: 1.4, windCover: false,
    water: { mode: 'none' },
    extra: {
      hideTerrain: true, // el suelo visible es el propio modelo del mundo (el terreno solo da la física)
      tick: fx.tick,
      rubbleSites: D.rubble, fireSeedPool: D.fire,
      // el abismo y lo que no se alcanza a pie: ahí no aparece nada (campamentos, cristales, torre)
      void: (x, z) => maskAt(D, x, z) !== 2,
      noSpawn: (x, z) => maskAt(D, x, z) !== 2,
      orcCamps: D.camps.map((c) => ({ x: c.x, z: c.z })),
      decorSpots: { tower: D.tower, crystals: D.crystals, towerH: 22 },
    },
  });
}
