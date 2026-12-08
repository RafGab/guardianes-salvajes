import * as THREE from 'three';

/* ======================================================================
   MEMORIA GRÁFICA ENTRE MUNDOS
   Three.js se apunta al aviso 'dispose' de cada textura, geometría y malla instanciada en cuanto la sube a la tarjeta
   gráfica. Aquí se anotan todos esos objetos, de modo que al cambiar de mundo se puede liberar TODO lo subido, también
   lo que ya no está en ninguna escena (vehículos, efectos, pantallas de selección...), que antes se quedaba para siempre
   y en el iPhone terminaba cerrando la página.
   Liberar no destruye el objeto: si algo lo vuelve a dibujar, se sube de nuevo solo.
   ====================================================================== */
const live = new Set();
const add0 = THREE.EventDispatcher.prototype.addEventListener;
const rem0 = THREE.EventDispatcher.prototype.removeEventListener;
THREE.EventDispatcher.prototype.addEventListener = function (type, fn) {
  if (type === 'dispose' && (this.isTexture || this.isBufferGeometry || this.isInstancedMesh)) live.add(this);
  return add0.call(this, type, fn);
};
THREE.EventDispatcher.prototype.removeEventListener = function (type, fn) {
  rem0.call(this, type, fn);
  if (type === 'dispose' && live.has(this) && !(this._listeners && this._listeners.dispose && this._listeners.dispose.length)) live.delete(this);
};

// no se puede volver a subir: destinos de dibujo (reflejos, postproceso) y texturas cuya imagen ya se soltó (héroes en móvil)
const keeps = (o) => {
  if (!o.isTexture) return false;
  if (o.isRenderTargetTexture || o.isDepthTexture || o.isFramebufferTexture || o.userData.freeable) return true;
  const im = o.image;
  return !!im && 'width' in im && !(im.width > 1);
};

// Libera de la tarjeta gráfica todo lo subido salvo `keep` (texturas que deben conservarse, p. ej. el mapa de entorno)
export function purgeGPU(keep = []) {
  const k = new Set(keep.filter(Boolean));
  let n = 0;
  for (const o of [...live]) {
    if (k.has(o) || keeps(o)) continue;
    live.delete(o);
    try { o.dispose(); n++; } catch (e) { /* ya liberado */ }
  }
  return n;
}
export const liveGPUObjects = () => live.size;
