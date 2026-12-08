// ESCALA MAESTRA DE CATAC 7 — única fuente de verdad para el tamaño de los personajes.
//
// Unidad del juego: 1 unidad = 1 metro. Referencia humana: 1,80 m.
// Cada modelo se normaliza (pies en y=0, centrado, altura 1) y se escala SOLO desde aquí:
// altura final = `height`. La longitud y la anchura salen de las proporciones reales del
// modelo (no se deforman). `radius` es el radio de colisión/impacto sobre el suelo.
//
// Nada de esto toca velocidad, daño, vida ni dificultad: eso vive en heroes.js / bosses.js / levels.js.

import { IS_TOUCH } from './platform.js';
import { MOBILE_MODELS } from './mobile_models.js';

export const MODEL_DIR = '/models/';
export const MANNEQUIN_H = 1.8;

// Héroes (jugables). ALTURAS OFICIALES (parte del diseño de los personajes; NO se tocan para componer escenas):
// Feneco 1,00 → Nutria 1,50 → Águila 1,60 → Lince 1,65 → Zorra Ártica 1,75 → Jaglion 1,80 → Komodo 1,90.
// Si una escena no cuadra, se cambia la cámara o la composición, nunca la estatura.
// `radius` (colisión) ≈ 0,22 × altura, con tope 0,42 (el valor máximo anterior) para no cerrar pasos ya generados.
export const HERO_SCALE = {
  halley: { nombre: 'Feneco', tipo: 'Héroe · bípedo pequeño', height: 1.00, radius: 0.28, glb: 'halley.glb', yaw: 0, notas: 'El más pequeño del grupo.' },
  nilo:   { nombre: 'Nutria', tipo: 'Héroe · bípedo pequeño', height: 1.50, radius: 0.33, glb: 'nilo.glb', yaw: 0, notas: 'La cola larga añade longitud.' },
  ambar:  { nombre: 'Águila', tipo: 'Héroe · ave', height: 1.60, radius: 0.34, glb: 'ambar.glb', yaw: 0, notas: 'Altura corporal 1,60 m; las alas del modelo dan la envergadura y la presencia.' },
  lira:   { nombre: 'Lince', tipo: 'Héroe · bípedo', height: 1.65, radius: 0.35, glb: 'lira.glb', yaw: 0, notas: 'Ágil y estilizado.' },
  kyra:   { nombre: 'Zorra Ártica', tipo: 'Héroe · bípedo', height: 1.75, radius: 0.38, glb: 'kyra.glb', yaw: 0, ignoreMat: 'kyra_colas', notas: 'Cuatro colas en abanico; se centra por el cuerpo (sin contar las colas).' },
  jago:   { nombre: 'Jaglion', tipo: 'Héroe · felino', height: 1.80, radius: 0.40, glb: 'jago.glb', yaw: 0, notas: 'El héroe más imponente por constitución y postura, aunque no sea el más alto.' },
  kairo:  { nombre: 'Dragón de Komodo', tipo: 'Héroe · reptil', height: 1.90, radius: 0.42, glb: 'kairo.glb', yaw: 0, notas: 'El más alto, robusto y muy largo. El modelo entregado es erguido: su longitud es corta (ver tabla).' },
  // VOYA (león blanco del Éter): majestuoso, entre Jaglion y el Komodo. Modelo propio voya_leon.glb (la aliada de
  // Apocalia sigue usando voya.glb).
  voya:   { nombre: 'León blanco', tipo: 'Héroe · felino', height: 1.85, radius: 0.41, glb: 'voya_leon.glb', yaw: 0, notas: 'Melena enorme: el volumen de la cabeza es mayor que el de los demás felinos.' },
};

// Jefes de zona. `radius` = media anchura del cuerpo sobre el suelo (para alcances, cargas y ondas).
// `fly` = altura del vuelo (m) si el jefe vuela.
export const BOSS_SCALE = {
  medusa:    { nombre: 'Medusa', tipo: 'Jefe · humanoide', height: 2.4, radius: 0.9, glb: 'medusa.glb', yaw: 0, notas: '' },
  cerbero:   { nombre: 'Cerbero', tipo: 'Jefe · cuadrúpedo', height: 3.0, radius: 2.0, glb: 'kerberos.glb', yaw: 0, notas: 'Modelo CERBERUS.glb de MUNDOS (6-12-2026): tres cabezas, dos colas y esqueleto propio; altura hasta el lomo y cuerpo ancho.' },
  basilisco: { nombre: 'Basilisco', tipo: 'Jefe · reptil largo', height: 3.0, radius: 2.2, glb: 'basilisco.glb', yaw: 0, notas: 'Bajo y muy largo.' },
  minotauro: { nombre: 'Minotauro', tipo: 'Jefe · bípedo', height: 3.2, radius: 1.1, glb: 'minotauro.glb', yaw: 0, notas: '' },
  fenrir:    { nombre: 'Fenrir', tipo: 'Jefe · cuadrúpedo', height: 3.4, radius: 2.2, glb: 'fenrir.glb', yaw: 0, notas: 'Modelo FENRIR.glb de MUNDOS (6-12-2026): lobo de cristal con esqueleto propio; alto 3,4 m y unos 4,5 m de largo.' },
  long:      { nombre: 'Dragón Long', tipo: 'Jefe · dragón volador', height: 4.0, radius: 1.4, glb: 'long.glb', yaw: 0, fly: 2.0, notas: 'Vuela; el modelo entregado es un dragón enroscado (poca longitud).' },
  kraken:    { nombre: 'Kraken', tipo: 'Jefe · cefalópodo', height: 5.5, radius: 1.9, glb: 'kraken.glb', yaw: 0, notas: 'Cuerpo visible 5–6 m; los tentáculos del modelo dan alcance.' },
  // FÉNIX (Ignivar, Camp Fire): modelo FENIX (JEFES DE ZONA/H3.5), ave de fuego roja y dorada, en lugar del DARK_FENIX.
  // Mismo esqueleto de 51 huesos (alas, cuello, cabeza, patas y 5 plumas de cola: tools/rigspecs/fenix_h35.json) y las
  // mismas 10 animaciones de vuelo y combate (tools/rig_geo.mjs + tools/make_fenix_anims.mjs).
  // metricDy: las subidas y bajadas de sus ataques (anim.dy) están en metros, como en su modelo procedural de reserva.
  fenix:     { nombre: 'Fénix Oscuro', tipo: 'Jefe · ave de fuego voladora', height: 3.6, radius: 1.5, glb: 'fenix.glb', yaw: 0, fly: 2.4, metricDy: true, notas: 'Alas abiertas: envergadura ≈ 4,4 m (cuerpo ≈ 1,5 m: presencia de jefe sin doblar a los héroes).' },
  // LEVIATÁN (Apocalia): dragón alado de cuatro patas (modelo LEBIATAN, jefes H3.5). Jefe de zona del último nivel.
  leviatan:  { nombre: 'Leviatán', tipo: 'Jefe final · dragón alado', height: 4.4, radius: 2.2, glb: 'leviatan.glb', yaw: 0, notas: 'Cuadrúpedo con alas; cabeza a unos 4 m.' },
  // Jefe final de Apocalia: sin modelo GLB (procedural). PROPUESTA NUEVA — no está en la tabla del prompt.
  cataclismo: { nombre: 'El Cataclismo', tipo: 'Jefe final · elemental', height: 4.6, radius: 1.7, glb: null, yaw: 0, notas: 'Propuesta: no figuraba en la tabla del prompt.' },
};

// Aliados no jugables. PROPUESTA NUEVA: Voya no figuraba en la tabla del prompt.
export const ALLY_SCALE = {
  voya: { nombre: 'Voya', tipo: 'Aliada · felino', height: 1.7, radius: 0.5, glb: 'voya.glb', yaw: 0, notas: 'Propuesta: algo mayor que los héroes medianos, menor que un jefe.' },
};

// Los ids de jefe del juego (levels.js) → clave de la tabla.
export const BOSS_KEY = { kerberos: 'cerbero' };
export const bossScale = (kind) => BOSS_SCALE[BOSS_KEY[kind] || kind];

// Cámara por héroe: más cerca con los pequeños y más lejos con los grandes (el jugador puede ajustar con el zoom).
export function cameraFor(height) {
  return { dist: 3.6 + 2.0 * height, aim: 0.85 * height + 0.05 };
}

// Cámara en un combate de jefe: aleja lo justo para ver al héroe y buena parte del jefe.
export function bossCameraFor(heroH, bossH) {
  const base = cameraFor(heroH);
  return { dist: Math.min(11.5, Math.max(base.dist, base.dist + (bossH - 1.6) * 1.15)), aim: base.aim + Math.min(1.2, bossH * 0.14) };
}

export const heroScale = (id) => HERO_SCALE[id];
// en táctiles, los modelos con texturas muy grandes tienen una copia ya reducida (tools/modelos_movil.mjs)
export const modelUrl = (file) => (file ? MODEL_DIR + (IS_TOUCH && MOBILE_MODELS.has(file) ? 'm/' : '') + file : null);
