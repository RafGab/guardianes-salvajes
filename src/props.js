import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
import { loadGLB, cachedGLB, normalizeModel, prepareMeshes } from './glb.js';
import { modelUrl } from './scale.js';
import { FRUIT_BY_LEVEL } from './fruits.js';

/* ======================================================================
   OBJETOS 3D DEL ESCENARIO (public/models/props)
   · porsche: deportivo para los coches de Camp Fire. Se pinta de varios colores: el sombreador cambia
     solo el tono de la carrocería (el rojo original), sin tocar cristales, ruedas ni detalles oscuros.
   · casa: casa de entramado de madera integrada en el pueblo de Camp Fire.
   Se cargan al arrancar (como los héroes) para que el escenario los tenga listos al construirse.
   ====================================================================== */
const FILES = {
  porsche: 'props/porsche.glb', casa: 'props/casa.glb',
  // Cenizara (modelos de Tripo): templo de lava, puente de lava, camión de bomberos, deportivo volcado,
  // árbol de lava, cristal de magma y el soldado que acompaña a Kerberos (Cervero)
  templo: 'props/templo.glb', puente: 'props/puente.glb', camion: 'props/camion.glb', autofuego: 'props/autofuego.glb',
  arbolava: 'props/arbolava.glb', cristal: 'props/cristal.glb', soldado: 'props/soldado.glb',
  // más objetos de Cenizara: hospital abandonado, ambulancia, helicóptero de rescate, árbol seco, árbol de fuego,
  // troncos, rocas de lava con llamas y montaña de lava
  hospital: 'props/hospital.glb', helicoptero: 'props/helicoptero.glb', arbolseco: 'props/arbolseco.glb',
  arbolfuego: 'props/arbolfuego.glb', troncos: 'props/troncos.glb', rocas: 'props/rocas.glb', montana: 'props/montana.glb',
  // versiones ligeras (menos polígonos) para repartir muchas copias instanciadas por Cenizara
  // roca de la Transformación en Roca de Jaglion (modelo de Tripo aligerado, con sus texturas PBR)
  roca: 'props/roca.glb',
  // hacha de Kyra (modelo 3D hacha.glb = HACHA_WHITEFOX de la carpeta ARMAS, se monta en su mano: weapons/models.js)
  hacha: 'props/hacha.glb',
  // helicóptero de rescate del refugio, en todos los mundos (carpeta MUNDOS: HELICOPTERO_RESCATE)
  helicoptero_rescate: 'props/mundos/helicoptero_rescate.glb',
  // martillo de Kairo (modelo 3D martillo.glb, carpeta ARMAS: MARTILLO_KOMODO; se monta en su mano: weapons/models.js)
  martillo: 'props/martillo.glb',
  // guadaña de Dona (lince) y báculo de Voya (carpeta ARMAS: DALLE_BOBCAT y BACULO_VOYA; se montan en su mano: weapons/models.js)
  guadana: 'props/guadana.glb', baculo: 'props/baculo.glb',
  // objetos de recuperación del mapa (carpeta MUNDOS: BOTIQUIN y MAGIC_POTION_BOTTLE): botiquines y poción (+20)
  botiquin: 'props/mundos/botiquin2.glb', pocion_fire: 'props/pocion_fire.glb', pocion_hurricane: 'props/pocion_hurricane.glb', pocion_plant: 'props/pocion_plant.glb',
  // trono de roca: pedestal de las medallas (y punto de interés del valle en Rockslide)
  trono_roca: 'props/mundos/trono_roca.glb',
  // anillo de fantasía bajo cada medalla (FANTASY_RING, teñido con el color de cada mundo) y las dos ambulancias nuevas
  // (AMBULANCE y AMBULANCIA, carpeta MUNDOS): el refugio de cada mundo usa una u otra
  arbusto_nieve: 'props/mundos/arbusto_nieve.glb', arbol_de_fuego: 'props/mundos/arbol_de_fuego.glb', cerezo: 'props/mundos/cerezo.glb', planta_tropical: 'props/mundos/planta_tropical.glb', llama_fuego: 'props/mundos/llama_fuego.glb', planta_rodante: 'props/mundos/planta_rodante.glb',
  fantasy_ring: 'props/mundos/fantasy_ring.glb', ambulance_a: 'props/mundos/ambulance.glb', ambulance_b: 'props/mundos/ambulancia.glb',
  // en todos los mundos (carpeta MUNDOS): torre de fantasía y cristales mágicos, teñidos con la paleta de cada mundo
  torre: 'props/torre.glb', cristal_mundos: 'props/cristal_mundos.glb',
  arbolseco_lo: 'props/arbolseco_lo.glb', arbolfuego_lo: 'props/arbolfuego_lo.glb', cristal_lo: 'props/cristal_lo.glb', rocas_lo: 'props/rocas_lo.glb',
};

// modelos que NO son objetos del escenario (piezas de personajes, armas y efectos): la Aurora no los congela aparte
const NOT_FROSTABLE = new Set(['soldado', 'hacha', 'martillo', 'guadana', 'baculo', 'botiquin', 'pocion_fire', 'pocion_hurricane', 'pocion_plant', 'ev_salpicadura', 'ev_carambano', 'ev_falla', 'ev_fogata', 'ev_cometa', 'ev_llama', 'ev_bomba', 'ev_flor', 'ev_rayo', 'ev_nube', 'ev_nube_oscura', 'ev_roca', 'ev_tronco', 'ev_lava', 'ev_lluvia', 'roca', 'trono_roca', 'fantasy_ring']);

// MODELOS POR MUNDO (enemigos y árboles nuevos): solo se descargan al entrar en su mundo, no en el arranque
const LAZY = { ev_fogata: 'props/eventos/ev_fogata.glb', ev_cometa: 'props/eventos/ev_cometa.glb', ev_llama: 'props/eventos/ev_llama.glb', ev_bomba: 'props/eventos/ev_bomba.glb', ev_flor: 'props/eventos/ev_flor.glb', ev_rayo: 'props/eventos/ev_rayo.glb', ev_nube: 'props/eventos/ev_nube.glb', ev_nube_oscura: 'props/eventos/ev_nube_oscura.glb', ev_roca: 'props/eventos/ev_roca.glb', ev_tronco: 'props/eventos/ev_tronco.glb', ev_lava: 'props/eventos/ev_lava.glb', ev_lluvia: 'props/eventos/ev_lluvia.glb', ev_salpicadura: 'props/eventos/ev_salpicadura.glb', ev_carambano: 'props/eventos/ev_carambano.glb', ev_falla: 'props/eventos/ev_falla.glb', portal_egipcio: 'props/mundos/portal_egipcio.glb', fantasy_staff: 'props/mundos/fantasy_staff.glb', jeti: 'props/jeti_rig.glb', jefe_jeti: 'props/jefe_jeti.glb', jefe_lava: 'props/jefe_lava.glb', jefe_orco: 'props/jefe_orco.glb', arbol_otono: 'props/arbol_otono.glb',
  // Glacier (Nivoria): casa de nieve (CASA DE NIEVE, sus 256 piezas unidas en una), puente de piedra helada e isla de hielo
  casa_nieve: 'props/casa_nieve.glb', puente_hielo: 'props/puente_hielo.glb', isla_hielo: 'props/isla_hielo.glb',
  // Apocalia (carpeta SOLDADOS): ALIEN (ALLIEN.glb) y MONSTRUO con esqueleto propio, JEFE APOCALIA (esqueleto de Tripo)
  // y el OJO MÁGICO (carpeta MUNDOS)
  alien: 'props/alien.glb', monstruo: 'props/monstruo.glb', jefe_apocalia: 'props/jefe_apocalia.glb', ojo: 'props/ojo.glb',
  // PIEZAS DE LAS MAQUETAS DE MUNDO (carpeta MUNDOS: MUNDO AGUA, MUNDO ARENA, MUNDO LAVA, MUNDO CAMP FIRE y CORAL_AGUA):
  // cada maqueta se separó en piezas con nombre dentro de un solo GLB (texturas compartidas); se usan con propPiece()
  mundo_agua: 'props/mundos/mundo_agua.glb', coral_agua: 'props/mundos/coral_agua.glb', mundo_arena: 'props/mundos/mundo_arena.glb',
  mundo_lava: 'props/mundos/mundo_lava.glb', mundo_campfire: 'props/mundos/mundo_campfire.glb',
  casa_roca: 'props/mundos/casa_roca.glb', casa_desierto: 'props/mundos/casa_desierto.glb',
  casa_tierra: 'props/mundos/casa_tierra.glb',
  // ESCORPIÓN (SCORPION.glb de MUNDOS con esqueleto propio): soldado enemigo de Dust Storm
  escorpion: 'props/escorpion.glb',
  // VEHÍCULOS CONDUCIBLES (carpeta MUNDOS): COCHE_DAKAR (Dust Storm) y LANCHA_ACUATICA (Tsunami): vehicles.js
  coche_dakar_cuerpo: 'props/mundos/coche_dakar_cuerpo.glb', coche_futurista_cuerpo: 'props/mundos/coche_futurista_cuerpo.glb', moto_cuerpo: 'props/mundos/moto_cuerpo.glb', rueda: 'props/mundos/rueda.glb', avioneta: 'props/mundos/avioneta.glb', pez_bailarina: 'props/mundos/pez_bailarina.glb', pez_angel: 'props/mundos/pez_angel.glb', tortuga: 'props/mundos/tortuga.glb', hidrante: 'props/mundos/hidrante.glb', nave_space: 'props/mundos/nave_space.glb', noria: 'props/mundos/noria.glb', bus: 'props/mundos/bus.glb', casa_gotica: 'props/mundos/casa_gotica.glb', edificio2: 'props/mundos/edificio2.glb', arbol_blanco: 'props/mundos/arbol_blanco.glb', arbol_blue: 'props/mundos/arbol_blue.glb', catedral: 'props/mundos/catedral.glb', rock_tower: 'props/mundos/rock_tower.glb', casa_calavera: 'props/mundos/casa_calavera.glb', casa_ruinas: 'props/mundos/casa_ruinas.glb', arbol_magico: 'props/mundos/arbol_magico.glb', esfinge: 'props/mundos/esfinge.glb', cactus: 'props/mundos/cactus.glb', lancha: 'props/mundos/lancha.glb',
  // REDISEÑO DE LOS SIETE MUNDOS (carpeta MUNDOS, aligerados): cada uno en su mundo (ver WORLD_PROPS)
  oasis: 'props/mundos/oasis.glb', roca_desierto: 'props/mundos/roca_desierto.glb', castillo_fantasia: 'props/mundos/castillo_fantasia.glb',
  coral_blue: 'props/mundos/coral_blue.glb', faro: 'props/mundos/faro.glb', rocas_agua: 'props/mundos/rocas_agua.glb', tiki: 'props/mundos/tiki.glb',
  castillo_islas: 'props/mundos/castillo2.glb', casa_pantano: 'props/mundos/casa_pantano.glb', rock: 'props/mundos/rock.glb',
  arbol: 'props/mundos/arbol.glb', arbol_caido: 'props/mundos/arbol_caido.glb', arbol_encantado: 'props/mundos/arbol_encantado.glb', hongos: 'props/mundos/hongos.glb',
  casas_campfire: 'props/mundos/casas_campfire.glb', puente_campfire: 'props/mundos/puente_campfire.glb',
  castillo_nieve: 'props/mundos/castillo_nieve.glb', faroles_nieve: 'props/mundos/faroles_nieve.glb',
  stone_ruins: 'props/mundos/stone_ruins.glb', cueva_roca: 'props/mundos/cueva_roca.glb', torre_roca: 'props/mundos/torre_roca.glb',
  casas: 'props/mundos/casas.glb', edificios: 'props/mundos/edificios.glb',
  // MODELOS NUEVOS DE MUNDOS (carpeta MUNDOS, 6-12-2026): Lava (casas, cartel, roble seco), Hurricane (casas de palmeras),
  // Agua (casa), Roca (casas azul, roca y medieval, trono y montículos), Arena y Lava (ARBOL_SECO_ROBLE) y el portal de rescate
  casas_mundo_lava: 'props/mundos/casas_mundo_lava.glb', casa_mundo_lava: 'props/mundos/casa_mundo_lava.glb', letrero_leer_cartel: 'props/mundos/letrero_leer_cartel.glb',
  arbol_seco_roble: 'props/mundos/arbol_seco_roble.glb', casas_palmeras: 'props/mundos/casas_palmeras.glb', casa_agua: 'props/mundos/casa_agua.glb', portal_agua: 'props/mundos/portal_agua.glb',
  casa_roca_azul: 'props/mundos/casa_roca_azul.glb', casa_roca_nueva: 'props/mundos/casa_roca_nueva.glb', casa_medieval: 'props/mundos/casa_medieval.glb',
  rock_pile: 'props/mundos/rock_pile.glb',
  troncos_caidos: 'props/mundos/troncos_caidos.glb', escaleras: 'props/mundos/escaleras.glb', puente_roca: 'props/mundos/puente_roca.glb',
  puente_madera: 'props/mundos/puente_madera.glb',
  pino_nieve1: 'props/mundos/pino_nieve1.glb', pino_nieve2: 'props/mundos/pino_nieve2.glb', ladera1: 'props/mundos/ladera1.glb', ladera2: 'props/mundos/ladera2.glb',
  helecho: 'props/mundos/helecho.glb', palmeras_fantasia: 'props/mundos/palmeras_fantasia.glb', volcan_fantasia: 'props/mundos/volcan_fantasia.glb',
  palmera_azul: 'props/mundos/palmera_azul.glb', palmera_azul2: 'props/mundos/palmera_azul2.glb', mechon_hierba: 'props/mundos/mechon_hierba.glb', arbol_seco_fantasia: 'props/mundos/arbol_seco_fantasia.glb' };
// HUEVOS COLECCIONABLES (carpeta EGGS, aligerados): cada mundo descarga solo el suyo
for (const [lv, f] of Object.entries({ campfire: 'campfire', flood: 'agua', rockslide: 'roca', sandstorm: 'desierto', quake: 'quake', extreme: 'eter', fire: 'lava', ice: 'nieve', hurricane: 'trueno' })) LAZY['huevo_' + lv] = 'props/mundos/huevo_' + f + '.glb';
const WORLD_PROPS = { ice: ['ev_fogata', 'ev_bomba', 'ev_carambano', 'arbusto_nieve', 'pino_nieve1', 'pino_nieve2', 'jeti', 'jefe_jeti', 'casa_nieve', 'puente_hielo', 'isla_hielo', 'castillo_nieve', 'faroles_nieve'], fire: ['ev_lava', 'arbol_de_fuego', 'llama_fuego', 'arbol_seco_fantasia', 'volcan_fantasia', 'jefe_lava', 'arbol_otono', 'mundo_lava', 'hidrante', 'casa_pantano', 'casas_mundo_lava', 'casa_mundo_lava', 'letrero_leer_cartel', 'arbol_seco_roble'],
  flood: ['ev_fogata', 'ev_salpicadura', 'planta_tropical', 'fantasy_staff', 'casa_agua', 'portal_agua', 'mundo_agua', 'coral_agua', 'coral_blue', 'faro', 'rocas_agua', 'tiki', 'lancha', 'pez_bailarina', 'pez_angel', 'tortuga'],
  hurricane: ['ev_nube', 'ev_nube_oscura', 'ev_lluvia', 'ev_rayo', 'palmera_azul', 'palmera_azul2', 'palmeras_fantasia', 'puente_madera', 'casas_palmeras', 'casa_tierra', 'rock', 'arbol_caido', 'casa_pantano', 'avioneta'], sandstorm: ['planta_rodante', 'portal_egipcio', 'mechon_hierba', 'arbol_seco_roble', 'mundo_arena', 'casa_desierto', 'escorpion', 'coche_dakar_cuerpo', 'rueda', 'oasis', 'roca_desierto', 'castillo_fantasia', 'esfinge', 'cactus'], campfire: ['troncos_caidos', 'escaleras', 'mundo_campfire', 'puente_campfire', 'casas_campfire', 'arbol', 'arbol_encantado', 'hongos', 'arbol_caido', 'arbol_magico'],
  rockslide: ['ev_roca', 'jefe_orco', 'casa_roca_azul', 'casa_roca_nueva', 'casa_medieval', 'rock_pile', 'ladera1', 'ladera2', 'helecho', 'casa_roca', 'torre_roca', 'rock', 'rock_tower', 'casa_calavera', 'casa_ruinas'], quake: ['ev_falla', 'cerezo', 'puente_roca', 'jefe_orco', 'casa_tierra', 'casas', 'edificios', 'coche_futurista_cuerpo', 'moto_cuerpo', 'rueda', 'hidrante', 'bus', 'noria', 'catedral', 'casa_gotica', 'edificio2', 'arbol_blanco', 'arbol_blue'], extreme: ['ev_cometa', 'ev_llama', 'alien', 'monstruo', 'jefe_apocalia', 'ojo', 'nave_space'] };
// el portal de rescate (PORTAL_FANTASIA) se usa en todos los mundos
// FRUTAS (FRUITS.glb separado en una fruta por archivo): cada mundo descarga solo la suya (ver fruits.js)
// los obstáculos de rescate (ramas, troncos, tablones) usan ARBOL_CAIDO y ARBOLES_CAIDOS en todos los mundos
for (const [lv, list] of Object.entries(WORLD_PROPS)) { list.push('huevo_' + lv); NOT_FROSTABLE.add('huevo_' + lv); }
for (const list of Object.values(WORLD_PROPS)) for (const n of ['arbol_caido', 'troncos_caidos', 'rock_pile', 'rock']) if (!list.includes(n)) list.push(n);
for (const [lv, f] of Object.entries(FRUIT_BY_LEVEL)) {
  if (!WORLD_PROPS[lv]) continue;
  LAZY['fruta_' + f] = 'props/frutas/' + f + '.glb';
  WORLD_PROPS[lv].push('fruta_' + f);
}
// cargas propias de un mundo además de sus modelos (p. ej. el modelo y el relieve de la isla de Apocalia): las registra
// el propio escenario al importarse
const WORLD_LOADERS = {};
const SIEMPRE = ['ev_nube_oscura'];   // la nube del poder de Ámbar: se necesita en cualquier mundo
const EXTRA = { campfire: ['ev_tronco'], sandstorm: ['ev_flor'] };
const delMundo = (id) => [...(WORLD_PROPS[id] || []), ...(EXTRA[id] || []), ...SIEMPRE];
export function registerWorldLoader(id, fn) { WORLD_LOADERS[id] = fn; }
// ¿Es un modelo propio de OTRO mundo? (para soltarlo de la memoria al cambiar de mundo)
export function isOtherWorldModel(url, id) {
  const mine = new Set(delMundo(id).map((n) => modelUrl(LAZY[n])));
  if (mine.has(url)) return false;
  return Object.values(LAZY).some((f) => modelUrl(f) === url) || (url.includes('/apocalia/') && id !== 'extreme');
}
export function preloadWorldProps(id) {
  const extra = WORLD_LOADERS[id] ? [WORLD_LOADERS[id]().catch(() => null)] : [];
  return Promise.all([...delMundo(id).map((n) => loadGLB(modelUrl(LAZY[n])).catch(() => null)), ...extra]);
}
// Modelo CON ESQUELETO (jefes de Tripo): se clona con sus huesos para que cada copia se pueda animar por separado
export function propModelRig(name) {
  const g = cachedGLB(modelUrl(FILES[name] || LAZY[name]));
  if (!g) return null;
  const { root } = normalizeModel(SkeletonUtils.clone(g.scene));
  // la caja de una malla con esqueleto no sale de su geometría (unidades del FBX): se mide con los huesos aplicados
  // y se corrige la escala para que mida 1 de alto con los pies en y = 0, como el resto de modelos
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), b = new THREE.Box3();
  root.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); b.copy(o.boundingBox).applyMatrix4(o.matrixWorld); box.union(b); } });
  if (!box.isEmpty()) {
    const h = Math.max(1e-4, box.max.y - box.min.y), fix = new THREE.Group();
    while (root.children.length) fix.add(root.children[0]);
    const c = box.getCenter(new THREE.Vector3());
    fix.scale.setScalar(1 / h); fix.position.set(-c.x / h, -box.min.y / h, -c.z / h);
    root.add(fix);
  }
  prepareMeshes(root);
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = !o.isSkinnedMesh; });
  if (!NOT_FROSTABLE.has(name)) root.userData.frostable = name;
  return root;
}
export function preloadProps() {
  return Promise.all(Object.values(FILES).map((f) => loadGLB(modelUrl(f)).catch(() => null)));
}

// modelo normalizado (pies en y=0, centrado, altura 1) o null si aún no está cargado
export function propModel(name) {
  const g = cachedGLB(modelUrl(FILES[name] || LAZY[name]));
  if (!g) return null;
  const { root } = normalizeModel(g.scene.clone(true));
  prepareMeshes(root);
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  if (!NOT_FROSTABLE.has(name)) root.userData.frostable = name; // la Aurora Polar puede congelarlo
  return root;
}

// Una PIEZA con nombre de un GLB de varias piezas (maquetas de MUNDOS): normalizada como propModel (altura 1, pies en
// y=0, centrada) o null si el modelo no se cargó o no tiene esa pieza. Son decorado: la Aurora no las congela.
export function propPiece(name, piece) {
  const g = cachedGLB(modelUrl(FILES[name] || LAZY[name]));
  const src = g && (piece === '*' ? g.scene : g.scene.getObjectByName(piece));
  if (!src) return null;
  const c = src.clone(true); // conserva la transformación del nodo (la descuantización de la malla)
  const { root } = normalizeModel(c);
  prepareMeshes(root);
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  return root;
}

// Modelo de `h` metros de alto con los pies en y=0 (o null si no está cargado)
export function propAt(name, h, x = 0, y = 0, z = 0, ry = 0) {
  const m = propModel(name);
  if (!m) return null;
  m.scale.setScalar(h);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  return m;
}

// Muchas copias de un modelo en una sola llamada de dibujo (InstancedMesh).
// list: [{ x, y, z, h, ry, rx?, rz?, sx? }] (h = altura en metros, pies en y; sx = ancho relativo)
export function propInstances(name, list, { shadow = true } = {}) {
  const root = propModel(name);
  if (!root || !list.length) return null;
  root.updateMatrixWorld(true);
  const group = new THREE.Group();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const tinted = list.some((it) => it.c !== undefined), col = new THREE.Color();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    list.forEach((it, i) => {
      E.set(it.rx || 0, it.ry || 0, it.rz || 0, it.o || 'YXZ');   // it.o: orden de los giros (p. ej. 'XZY' = girar sobre sí y luego inclinar)
      Q.setFromEuler(E);
      S.set(it.h * (it.sx || 1), it.h, it.h * (it.sx || 1));
      P.set(it.x, it.y, it.z);
      M.compose(P, Q, S).multiply(o.matrixWorld);
      im.setMatrixAt(i, M);
      if (tinted) im.setColorAt(i, col.set(it.c ?? 0xffffff));      // it.c: tono que multiplica el color del modelo
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = shadow;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  });
  return group;
}

// colores de carrocería: [tono 0..1, saturación, brillo] (el original es rojo)
export const CAR_PAINTS = {
  rojo: null,
  azul: [0.6, 1.0, 0.95],
  amarillo: [0.14, 1.0, 1.35],
  verde: [0.37, 0.95, 0.75],
  blanco: [0.0, 0.04, 1.9],
  negro: [0.0, 0.15, 0.22],
  plata: [0.58, 0.06, 1.25],
  naranja: [0.07, 1.0, 1.2],
  morado: [0.78, 0.85, 0.8],
  turquesa: [0.48, 0.9, 1.0],
};

const paintCache = new Map();
function paintMaterial(src, paint) {
  const key = src.uuid + ':' + paint.join(',');
  if (paintCache.has(key)) return paintCache.get(key);
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPaint = { value: new THREE.Vector3(...paint) };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uPaint;
        vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); float e=1.0e-10; return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x); }
        vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 hsv = rgb2hsv(diffuseColor.rgb);
          float hd = min(hsv.x, 1.0 - hsv.x);                       // distancia al rojo
          float body = (1.0 - smoothstep(0.05, 0.1, hd)) * smoothstep(0.35, 0.55, hsv.y) * smoothstep(0.03, 0.08, hsv.z);
          vec3 painted = hsv2rgb(vec3(uPaint.x, hsv.y * uPaint.y, min(0.8, hsv.z * uPaint.z))); // sin pasarse de brillo (el blanco no deslumbra)
          diffuseColor.rgb = mix(diffuseColor.rgb, painted, body);
        }`);
  };
  m.customProgramCacheKey = () => 'car-paint';
  paintCache.set(key, m);
  return m;
}

// Coche deportivo de `len` metros de largo pintado del color indicado (mira a +Z)
export function paintedCar(paintName, len = 4.1) {
  const root = propModel('porsche');
  if (!root) return null;
  const paint = CAR_PAINTS[paintName];
  if (paint) root.traverse((o) => { if (o.isMesh) o.material = paintMaterial(o.material, paint); });
  const g = new THREE.Group();
  root.scale.setScalar(len * 0.285); // el modelo mide 1 de largo por 0,285 de alto: normalizado a altura 1, su largo es 1/0,285
  g.add(root);
  return g;
}
