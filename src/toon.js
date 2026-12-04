import * as THREE from 'three';

// ESTILO VISUAL "DIBUJO ANIMADO" — una sola fuente para la dirección artística de los mapas:
// sombreado por bandas (toon), colores vivos y armoniosos, luz suave. Se aplica igual a todos los escenarios,
// de modo que cada región cambia de tema (bosque, desierto, nieve, volcán...) sin perder la identidad común.

export const TOON = {
  bands: [0.56, 0.78, 0.92, 1.0], // niveles de luz del sombreado por bandas (sombras suaves, nunca negras)
  skySat: 1.28, skyLift: 0.07,    // viveza del cielo y la niebla
  lightSat: 1.12,                 // viveza de las luces
  fogMul: 0.68,                   // la niebla se aclara un poco: escenarios más legibles
  hemiMul: 1.1,                   // luz ambiental algo mayor = sombras más suaves
  gradeSat: 1.22, gradeCon: 1.06, gradeVig: 0.2, // corrección de color final (main.js)
  gradeLift: [0.02, 0.015, 0.045], // tinte frío en las sombras (aspecto pintado)
  gradeWarm: [1.05, 1.0, 0.93],   // tinte cálido en las luces
  bloom: { strength: 0.46, radius: 0.6, threshold: 0.92 }, // resplandor suave y contenido: las luces y los efectos brillan sin deslumbrar ni tapar personajes (antes 0.78 · 0.95 · 0.88)
};

let _grad = null;
export function toonGradient() {
  if (_grad) return _grad;
  const data = new Uint8Array(TOON.bands.length * 4);
  TOON.bands.forEach((b, i) => { const v = Math.round(b * 255); data.set([v, v, v, 255], i * 4); });
  _grad = new THREE.DataTexture(data, TOON.bands.length, 1, THREE.RGBAFormat);
  _grad.minFilter = _grad.magFilter = THREE.NearestFilter;
  _grad.generateMipmaps = false;
  _grad.needsUpdate = true;
  return _grad;
}

// Material con sombreado por bandas (acepta color, vertexColors, map, emissive...)
export function toonMat(params = {}) {
  return new THREE.MeshToonMaterial({ gradientMap: toonGradient(), ...params });
}

// Cielo de cada región: [cénit, horizonte]. Se mezcla con el cielo propio del escenario (SKY_MIX) para conservar su ambiente.
const SKY = {
  campfire: [0x4a78c8, 0xffb27a], flood: [0x4a7fc8, 0xbcd8e8], fire: [0x7a3a6a, 0xff9a5a], quake: [0x4f9be0, 0xf7dcb0], rockslide: [0x55667e, 0xc8ccd6],
  hurricane: [0x3a6fb0, 0xa8d4e4], sandstorm: [0x6aa8d8, 0xf6d89a], ice: [0x2a3c78, 0x8aa0cc], extreme: [0x1c1230, 0x7a4a6a], // Apocalia: cielo cósmico violeta con horizonte rojizo apagado
};
const SKY_MIX = 0.6;

const _hsl = {};
function vivid(hex, sat, lift) {
  const c = new THREE.Color(hex);
  c.getHSL(_hsl);
  return c.setHSL(_hsl.h, Math.min(1, _hsl.s * sat), Math.min(0.94, _hsl.l + lift)).getHex();
}

// Devuelve una copia del `look` de un escenario con la paleta "dibujo animado" (más viva y luminosa)
export function cartoonLook(look, scenario) {
  const k = TOON;
  const sky = SKY[scenario];
  const mixTo = (hex, to) => (to === undefined ? hex : new THREE.Color(hex).lerp(new THREE.Color(to), SKY_MIX).getHex());
  const horizon = mixTo(look.horizon, sky && sky[1]);
  const zenith = mixTo(look.zenith, sky && sky[0]);
  return {
    ...look,
    horizon: vivid(horizon, k.skySat, k.skyLift),
    zenith: vivid(zenith, k.skySat * 1.05, k.skyLift * 1.5),
    fog: vivid(mixTo(look.fog, sky && sky[1]), k.skySat, k.skyLift),
    fogD: look.fogD * k.fogMul,
    hemi: [vivid(look.hemi[0], k.lightSat, 0.03), vivid(look.hemi[1], k.lightSat * 1.1, 0.07), look.hemi[2] * k.hemiMul],
    sun: [vivid(look.sun[0], k.lightSat, 0), look.sun[1]],
  };
}
