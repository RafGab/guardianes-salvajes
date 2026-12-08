import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { IS_TOUCH } from './platform.js';

// Cargador único de modelos .glb (los de public/models están comprimidos con meshopt + texturas webp).
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const promises = new Map();
const loaded = new Map();
const sources = new Map(); // url -> texturas del modelo tal como se cargó (para recuperarlas si el móvil pierde la memoria gráfica)

// MÓVILES: pocos modelos a la vez. Cargar docenas en paralelo descomprime todas sus imágenes al mismo tiempo y ese
// pico de memoria basta para que el iPhone cierre la página.
const MAX_AT_ONCE = IS_TOUCH ? 3 : 64;
let running = 0;
const queue = [];
async function limited(job) {
  while (running >= MAX_AT_ONCE) await new Promise((r) => queue.push(r));
  running++;
  try { return await job(); } finally { running--; const next = queue.shift(); if (next) next(); }
}

export function loadGLB(url) {
  if (!promises.has(url)) {
    const p = limited(async () => {
      const g = await loader.loadAsync(url);
      g.parser = null; // el lector retiene el archivo entero y copias intermedias: no se vuelve a usar
      if (IS_TOUCH) await shrinkTextures(g.scene, isScenery(url) ? MOBILE_PROP_TEX : MOBILE_TEX);
      if (promises.get(url) === p) { sources.set(url, texturesOf(g.scene)); loaded.set(url, g); } // (si no se descartó mientras)
      return g;
    });
    promises.set(url, p);
    p.catch(() => { if (promises.get(url) === p) promises.delete(url); }); // un fallo de red se puede reintentar
  }
  return promises.get(url);
}

// DESCARTAR modelos que el mundo actual no usa: se sueltan su geometría y sus imágenes (si se vuelven a necesitar se
// leen de nuevo, normalmente de la caché del navegador). Las cachés que guardan copias se apuntan con onEvict.
const evictHooks = [];
export function onEvict(fn) { evictHooks.push(fn); }
export function evictGLB(keepUrl) {
  const gone = [];
  for (const [url, g] of [...loaded]) {
    if (keepUrl(url)) continue;
    g.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const t of texturesOf(g.scene)) { t.dispose(); if (t.image && t.image.close) t.image.close(); }
    loaded.delete(url); sources.delete(url); promises.delete(url);
    gone.push(url);
  }
  if (gone.length) for (const fn of evictHooks) fn(gone);
  return gone;
}

// MÓVILES: los 8 héroes, los jefes y los objetos llevan texturas de 2048 px (≈ 22 MB de memoria gráfica cada una).
// Todas juntas superan la memoria de muchos teléfonos y el navegador (sobre todo Safari en iPhone) cierra la
// página. En los dispositivos táctiles:
//  · se reducen a 1024 px al cargarlas (4 veces menos memoria; en pantalla de móvil no se nota), con
//    createImageBitmap (los lienzos <canvas> tienen en iPhone su propio límite de memoria, muy bajo);
//  · en los HÉROES (freeHeroTextures), en cuanto la textura se ha subido a la tarjeta gráfica se libera su copia
//    en la memoria normal (nada vuelve a leerlas y nunca se liberan al cambiar de mundo; los objetos y jefes sí
//    pueden volver a subirse, así que conservan su imagen).
const MOBILE_TEX = 1024;
// objetos y piezas de los mundos (casas, rocas, árboles, castillos...): muchos a la vez en cada mundo y vistos de lejos,
// así que en el móvil bajan a 512 px (los héroes y jefes siguen a 1024)
const MOBILE_PROP_TEX = 512;
// y sus mapas de relieve y brillo (no el color) a 256: a la distancia a la que se ven en un teléfono no se distinguen
const MOBILE_PROP_AUX = 256;
const AUX_MAPS = new Set(['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']);
const isScenery = (url) => /\/props\//.test(url) && !/(jefe_|jeti|alien|monstruo|escorpion|soldado|ojo\.glb)/.test(url);
async function resized(img, w, h) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); } catch (e) { /* sin redimensionado: lienzo */ }
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return c;
}
export function freeHeroTextures(root) {
  if (!IS_TOUCH) return;
  const done = new Set();
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k in m) { const t = m[k]; if (t && t.isTexture && !done.has(t)) { done.add(t); freeAfterUpload(t); } }
  });
}
const heroTextures = (root) => {
  const out = new Set();
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k in m) { const t = m[k]; if (t && t.isTexture) out.add(t); }
  });
  return out;
};
// La intro cinematográfica dibuja los MISMOS modelos con su propio renderizador: mientras los usa, sus texturas no
// se sueltan al subirlas (móvil) para que el juego pueda subirlas después a su GPU; al terminar se restaura.
export function holdHeroTextures(root, hold) {
  for (const t of heroTextures(root)) {
    // al devolverlas al juego, forzar que se vuelvan a subir con SU gráfica (la de la intro es otra)
    if (!hold && t.userData._freeHook && t.image && t.image.width) t.needsUpdate = true;
    if (hold) { if (t.onUpdate && !t.userData._freeHook) { t.userData._freeHook = t.onUpdate; t.onUpdate = null; } }
    else if (t.userData._freeHook) { if (!t.onUpdate) t.onUpdate = t.userData._freeHook; delete t.userData._freeHook; }
  }
}
// ¿Siguen las imágenes de sus texturas en memoria? (en el móvil se sueltan tras subirlas a la GPU del juego)
export function heroTexturesOk(root) {
  for (const t of heroTextures(root)) { const im = t.image; if (!im || (im.width || 0) <= 1) return false; }
  return true;
}
function freeAfterUpload(t) {
  t.userData.freeable = true;
  t.onUpdate = () => {
    const im = t.image;
    if (im && im.close) im.close();
    else if (im && im.getContext) { im.width = im.height = 1; } // lienzo: suelta su memoria
    t.onUpdate = null;
  };
}
async function shrinkTextures(root, max) {
  const done = new Set(), jobs = [];
  const aux = max === MOBILE_PROP_TEX ? MOBILE_PROP_AUX : max; // héroes y jefes: sin cambios
  const color = new Set(); // texturas usadas como color en algún material: conservan el tamaño grande
  root.traverse((o) => { for (const m of o.material ? [].concat(o.material) : []) for (const k in m) { const t = m[k]; if (t && t.isTexture && !AUX_MAPS.has(k)) color.add(t); } });
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k in m) {
      const t = m[k];
      if (!t || !t.isTexture || done.has(t)) continue;
      done.add(t);
      const img = t.image, w = img && img.width, h = img && img.height;
      if (!w || !h) continue;
      const lim = color.has(t) ? max : aux;
      if (Math.max(w, h) <= lim) continue;
      const s = lim / Math.max(w, h);
      jobs.push(resized(img, Math.round(w * s), Math.round(h * s)).then((r) => {
        if (img.close) img.close(); // libera la imagen original (ImageBitmap)
        t.image = r;
        t.needsUpdate = true;
      }).catch(() => { /* si no se puede reducir, se queda como estaba */ }));
    }
  });
  await Promise.all(jobs);
}

function texturesOf(root) {
  const out = new Set();
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k in m) { const t = m[k]; if (t && t.isTexture) out.add(t); }
  });
  return [...out];
}
// RECUPERACIÓN: cuando el navegador del móvil se queda sin memoria gráfica (o al volver de otra app) borra las
// imágenes ya subidas y los modelos se ven NEGROS. Se vuelven a leer los .glb (desde la caché del navegador) y se
// reponen sus texturas en los mismos objetos que ya están en escena.
export async function reloadTextures() {
  for (const [url, list] of sources) {
    const g = await loader.loadAsync(url);
    if (IS_TOUCH) await shrinkTextures(g.scene, isScenery(url) ? MOBILE_PROP_TEX : MOBILE_TEX);
    const fresh = texturesOf(g.scene);
    if (fresh.length !== list.length) continue;
    list.forEach((t, i) => {
      t.dispose(); // descarta la textura gráfica vacía que se creó al volver: se reserva de nuevo con el tamaño bueno
      t.image = fresh[i].image;
      if (t.userData.freeable) freeAfterUpload(t);
      t.needsUpdate = true;
    });
  }
}

// Devuelve el GLB si ya está cargado (null si aún no): permite usar un modelo de reserva mientras tanto.
export function cachedGLB(url) {
  return loaded.get(url) || null;
}

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _ctr = new THREE.Vector3();

// Caja del objeto en el espacio de su padre actual (metros si la escala ya está aplicada).
export function measure(obj) {
  obj.updateWorldMatrix(true, true);
  _box.setFromObject(obj);
  _box.getSize(_size);
  _box.getCenter(_ctr);
  return { w: _size.x, h: _size.y, l: _size.z, min: _box.min.clone(), max: _box.max.clone(), center: _ctr.clone() };
}

/**
 * Normaliza un modelo: apoya los pies en y=0, lo centra en x/z y lo deja con altura 1.
 * Devuelve { root, naturalH } donde naturalH es la altura original (para informar de la escala aplicada).
 * Así la altura final en metros es, simplemente, root.scale = altura objetivo.
 */
export function normalizeModel(model, { ignoreMat = null } = {}) {
  const holder = new THREE.Group();
  holder.add(model);
  let m0 = measure(holder);
  // ignoreMat: las mallas con ese material no cuentan al centrar (p. ej. las colas de Kyra, que salen muy por detrás
  // del cuerpo y desplazarían al personaje hacia delante respecto a su posición real)
  if (ignoreMat) {
    holder.updateWorldMatrix(true, true);
    const b = new THREE.Box3();
    holder.traverse((o) => { if (o.isMesh && !(o.material && o.material.name === ignoreMat)) b.expandByObject(o); });
    if (!b.isEmpty()) { const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()); m0 = { w: sz.x, h: sz.y, l: sz.z, min: b.min.clone(), max: b.max.clone(), center: c }; }
  }
  const naturalH = Math.max(1e-4, m0.h);
  model.position.sub(new THREE.Vector3(m0.center.x, m0.min.y, m0.center.z));
  const root = new THREE.Group();
  const inner = new THREE.Group();
  inner.scale.setScalar(1 / naturalH);
  inner.add(holder);
  root.add(inner);
  return { root, naturalH };
}

// Prepara sombras y devuelve los materiales únicos del modelo (para el destello al recibir un golpe).
export function prepareMeshes(obj) {
  const mats = new Set();
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      if (o.material) mats.add(o.material);
    }
  });
  return [...mats];
}
