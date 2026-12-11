import { heroTheme } from './herothemes.js';
import { initTitleVideo } from './titlevideo.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { HEROES, ELEMENTS, getHeroModel, preloadGLBHeroes, hasGLB } from './heroes.js';
import { preloadVictimModels } from './npcs.js';
import { preloadProps, preloadWorldProps, isOtherWorldModel } from './props.js';
import { purgeGPU } from './memory.js';
import { BOSS_SCALE, modelUrl } from './scale.js';
import { createWorld } from './world.js';
import { CFG, terrainH } from './city.js';
import { Player, ChaseCam } from './player.js';
import { Input } from './input.js';
import { FX } from './fx.js';
import { Game } from './game.js';
import { ui, selectOrder } from './ui.js';
import { Audio3D as audio } from './audio.js';
import { clamp, damp } from './utils.js';
import { LEVELS } from './levels.js';
import { WorldSelect } from './worldselect.js';
import { CinematicIntro } from './intro/intro.js';
import { VideoIntro } from './intro/video_intro.js'; // intro nueva (9 vídeos + música); la 3D anterior sigue en intro.js (?intro=3d)
import { Save } from './save.js';
import { ITEMS } from './items.js';
import { IS_TOUCH } from './platform.js';
import { reloadTextures, evictGLB } from './glb.js';
import { Formation } from './formation.js';
import { HeroStage } from './herostage.js';
import { TEAM } from './skills/config.js';
import { TOON } from './toon.js';

const $ = (id) => document.getElementById(id);
const BOSS_ICON = { minotauro: '👹', kerberos: '🐕‍🦺', medusa: '🐍', basilisco: '🐉', kraken: '🐙', fenrir: '🐺', long: '🐲', fenix: '🔥', cataclismo: '☄️', leviatan: '🐉' };
const stage = $('stage');
let quality = 'high';
try { quality = localStorage.getItem('gs_quality') || 'high'; } catch (e) { /* sin almacenamiento */ }
if (IS_TOUCH) quality = 'low';

/* ---------- renderer y composer ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = !IS_TOUCH;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // sombras suaves
// Gráficas integradas de escritorio (Intel UHD / Iris / Arc integrada): arrancan en calidad media si el jugador no eligió otra
let pixelScale = 1; // escala extra de resolución (la baja la calidad automática si aun en media va lento)
if (!IS_TOUCH && quality === 'high') {
  try {
    let saved = null; try { saved = localStorage.getItem('gs_quality'); } catch (e) { /* ok */ }
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (!saved && /Intel/i.test(gpu) && !/Arc\(TM\) A\d/i.test(gpu)) { quality = 'low'; pixelScale = 0.85; }
  } catch (e) { /* sin información de la gráfica */ }
}
stage.appendChild(renderer.domElement);
// El móvil puede quitarle los gráficos a la página (poca memoria, cambiar de app) y devolvérselos después: hay que
// reponer texturas, reflejos y minimapa, porque si no los personajes quedan negros. Si no se pueden recuperar, se recarga.
let ctxTimer = 0;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  clearTimeout(ctxTimer);
  ctxTimer = setTimeout(() => location.reload(), 12000);
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  clearTimeout(ctxTimer);
  setTimeout(() => restoreGraphics().catch((err) => { console.error('No se pudieron recuperar los gráficos', err); location.reload(); }), 50);
});
let scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1600);
camera.position.set(0, 40, 100);

let composer, bloomPass, gradePass, renderPass;
let baseExposure = 0.95; // exposición del escenario (world.look); la zona de entrega la baja un poco al acercarse
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: TOON.gradeVig }, uSat: { value: TOON.gradeSat }, uCon: { value: TOON.gradeCon }, uLift: { value: new THREE.Vector3(...TOON.gradeLift) }, uWarm: { value: new THREE.Vector3(...TOON.gradeWarm) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uSat, uCon; uniform vec3 uLift, uWarm; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299,0.587,0.114)); c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb = (c.rgb - 0.5) * uCon + 0.5;
      c.rgb += (1.0 - l) * uLift; c.rgb *= mix(vec3(1.0), uWarm, l);
      vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(d) * (1.0 + uVig)); c.rgb *= mix(1.0 - uVig, 1.0, v);
      gl_FragColor = c; }`,
};

function pixelRatio() {
  return (quality === 'high' ? Math.min(window.devicePixelRatio || 1, 1.75) : IS_TOUCH ? Math.min(window.devicePixelRatio || 1, 1.25) : 1) * pixelScale;
}
const URLQ = new URLSearchParams(location.search);
function buildComposer(w, h) {
  const pr = pixelRatio();
  const msaa = quality === 'high' && URLQ.get('msaa') === '1';
  const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), TOON.bloom.strength, TOON.bloom.radius, TOON.bloom.threshold);
  bloomPass.enabled = quality === 'high' && URLQ.get('bloom') !== '0';
  bloomPass.threshold = world && world.look.bloom ? Math.min(world.look.bloom, TOON.bloom.threshold + 0.04) : TOON.bloom.threshold;
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);
  if (quality === 'high' && !msaa) composer.addPass(new SMAAPass(w * pr, h * pr));
}

let curW = 0, curH = 0;
function resizeIfNeeded() {
  const w = stage.clientWidth || window.innerWidth;
  const h = stage.clientHeight || window.innerHeight;
  if (w < 2 || h < 2) return false;
  if (w === curW && h === curH) return true;
  curW = w;
  curH = h;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (composer) {
    // cada pasada tiene sus propios destinos de dibujo: sin liberarlas, cada giro de pantalla o cambio de tamaño
    // (en el iPhone, cada vez que aparece o se esconde la barra del navegador) dejaba memoria ocupada
    for (const pass of composer.passes) pass.dispose?.();
    composer.dispose?.();
  }
  buildComposer(w, h);
  return true;
}

/* ---------- estado ---------- */
let world, player, chase, fx, game, input;
let currentLevel = LEVELS[0];
let envTex = null;
let mode = 'boot';
let selected = 0;
let curHero = null;
let titleAngle = 0.6;
let clockT = 0;
let showcase = null;

/* ---------- presentación del héroe en la selección (escenario propio: src/herostage.js) ---------- */
const SHOW = { x: 0, z: 56.5 }; // punto de referencia de la pantalla de equipo (formación) dentro del mundo
let heroStage = null;
function stage3D() { if (!heroStage) heroStage = new HeroStage(renderer); return heroStage; }
function leaveStage() { if (heroStage) heroStage.release(); showcase = null; }

function showHero(i, burst = true) {
  selected = (i + HEROES.length) % HEROES.length;
  const def = HEROES[selected];
  showcase = getHeroModel(def.id);
  stage3D().setHero(showcase, ELEMENTS[def.element].color, { entrance: burst, theme: heroTheme(def.id) });
  ui.fillSelect(selected);
  if (burst) {
    const fl = document.getElementById('hs-flash');
    if (fl) { fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on'); }
    audio.click();
  }
}

/* ---------- modos ---------- */
function enterTitle() {
  mode = 'title';
  worldSel.close();
  document.body.style.cursor = '';
  input.enabled = false;
  leaveStage();
  if (player && player.model) player.model.setVisible(false);
  game.clearVictims();
  game.state = 'idle';
  ui.hud(false);
  ui.clearEdges();
  ui.showScreen('title');
  ui.clickHint(false);
  world.reset();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Muestra la introducción cinemática del nivel mientras se construye su escenario 3D
let loading = null; // una sola carga de mundo a la vez (un doble toque no construye dos escenarios)
function loadLevel(level, minMs = 2600) {
  if (!loading) loading = doLoadLevel(level, minMs).finally(() => { loading = null; });
  return loading;
}
async function doLoadLevel(level, minMs) {
  const t0 = performance.now();
  input.enabled = false;
  input.releaseLock();
  mode = 'loading';
  ui.hud(false);
  ui.showLevelIntro(level);
  ui.levelIntroProgress(0.12, 'Preparando el escenario 3D…');
  await nextFrame();
  const rebuild = !world || world.scenario !== level.scenario || world.needsRebuild;
  if (rebuild) releaseWorld(level.scenario); // ANTES de cargar el mundo nuevo: nunca los dos a la vez en memoria
  await preloadWorldProps(level.scenario); // enemigos y árboles propios de este mundo
  if (rebuild) {
    ui.levelIntroProgress(0.3, `Construyendo: ${level.place}…`);
    await nextFrame();
    await buildGame(level.scenario);
  }
  if (world.ensureDecor) world.ensureDecor(); // (mundo del título, construido antes de la precarga de modelos)
  ui.levelIntroProgress(0.85, 'Colocando a las personas y animales…');
  await nextFrame();
  const el = performance.now() - t0;
  if (el < minMs) {
    ui.levelIntroProgress(0.95, '¡Todo listo!');
    await wait(minMs - el);
  }
  ui.levelIntroProgress(1, '');
}
const worldSel = new WorldSelect();
// Intro cinematográfica: se muestra al abrir el juego (mientras el juego carga detrás) y se puede repetir desde el título
const USE_3D_INTRO = URLQ.get('intro') === '3d';
const intro = USE_3D_INTRO ? new CinematicIntro({
  onDone: () => { try { audio.startMusic(); } catch (e) { /* sin audio */ } },
  // Bada, Kairo y Jaglion aparecen en la intro con SU MODELO 3D del juego (el mismo que controla el jugador)
  getModel: (id) => (hasGLB(id) ? getHeroModel(id) : null),
}) : new VideoIntro({ onDone: () => { try { audio.startMusic(); } catch (e) { /* sin audio */ } } });
window.__intro = intro; // acceso para pruebas
if (URLQ.get('intro') !== '0') intro.showGate(); // ?intro=0 la omite
window.__ws = worldSel; // acceso para pruebas
function enterMissions() {
  mode = 'worlds';
  input.enabled = false;
  ui.hud(false);
  ui.showOverlay('inventory', false);
  leaveStage();
  if (player && player.model) player.model.setVisible(false);
  game.clearVictims();
  game.state = 'idle';
  world.reset();
  ui.buildMissions(pickMission); // línea de progreso (y tarjetas de respaldo, ocultas)
  ui.showScreen('missions');
  document.getElementById('missions').classList.remove('entering', 'has-sel');
  worldSel.setSize(curW || window.innerWidth, curH || window.innerHeight);
  worldSel.open({
    levels: LEVELS,
    isUnlocked: (n) => Save.isUnlocked(n),
    stars: (id) => Save.stars(id),
    rewardOf: (l) => ITEMS[l.reward] || null,
    bestOf: (l) => l.best.map((e) => ELEMENTS[e].icon).join(' '),
    startIndex: Math.min(Save.completed, LEVELS.length - 1),
    // el portal abre el mundo real con el sistema de carga de siempre
    onEnter: (i) => { worldSel.close(); document.body.style.cursor = ''; pickMission(i); },
  });
}
async function pickMission(i) {
  if (loading) return;
  audio.init();
  audio.click();
  currentLevel = LEVELS[i];
  if (!Save.isUnlocked(currentLevel.n)) return;
  await loadLevel(currentLevel, 2400);
  enterSelect();
}
async function startNextLevel() {
  if (loading) return;
  const idx = LEVELS.findIndex((l) => l.id === currentLevel.id);
  if (idx < 0 || idx >= LEVELS.length - 1) return;
  currentLevel = LEVELS[idx + 1];
  if (!Save.isUnlocked(currentLevel.n)) return;
  ui.showOverlay('inventory', false);
  await loadLevel(currentLevel, 3200);
  ui.showScreen(null);
  mode = 'playing';
  game.start(curHero || HEROES[selected], currentLevel);
  input.requestLock();
}
function enterSelect() {
  mode = 'select';
  input.enabled = false;
  ui.hud(false);
  if (player && player.model) player.model.setVisible(false);
  game.clearVictims();
  game.state = 'idle';
  world.reset();
  ui.showScreen('select');
  ui.markRecommended(currentLevel);
  const saved = Math.max(0, HEROES.findIndex((h) => h.id === (curHero ? curHero.id : Save.hero)));
  showHero(saved, true);
}
/* ---------- jefe de zona: selección de héroes y formación del equipo ---------- */
const formation = new Formation();
let teamIds = [];
let teamBusy = false;
function enterTeam() {
  mode = 'team';
  input.enabled = false;
  input.releaseLock();
  ui.hud(false);
  ui.clickHint(false);
  teamBusy = false;
  if (player && player.model) player.model.setVisible(false);
  const lv = currentLevel;
  ui.buildTeamScreen({ name: lv.bossName, icon: BOSS_ICON[lv.boss], sub: lv.bossTitle }, toggleTeamHero);
  formation.attach(scene, SHOW.x, SHOW.z);
  // equipo inicial: el héroe con el que exploraste + los últimos elegidos
  teamIds = [game.hero.id, ...Save.team.filter((id) => id !== game.hero.id)].slice(0, TEAM.size);
  ui.showScreen('team');
  ui.fade(false);
  refreshTeam();
}
function refreshTeam() {
  ui.renderTeamScreen(teamIds);
  formation.set(teamIds, fx);
}
function toggleTeamHero(id) {
  if (mode !== 'team' || teamBusy) return;
  const i = teamIds.indexOf(id);
  if (i >= 0) teamIds.splice(i, 1);
  else if (teamIds.length < TEAM.size) teamIds.push(id);
  else teamIds[TEAM.size - 1] = id; // equipo completo: sustituye al último
  audio.click();
  refreshTeam();
}
// Equipo recomendado: primero los héroes cuyo elemento es el ideal para el nivel, luego el resto
function recommendTeam() {
  if (mode !== 'team' || teamBusy) return;
  const best = HEROES.filter((h) => currentLevel.best.includes(h.element)).map((h) => h.id);
  const rest = HEROES.map((h) => h.id).filter((id) => !best.includes(id));
  teamIds = [...best, ...rest].slice(0, TEAM.size);
  audio.click();
  refreshTeam();
}
async function confirmTeam() {
  if (mode !== 'team' || teamBusy || !teamIds.length) return;
  teamBusy = true;
  audio.click();
  Save.setTeam(teamIds);
  ui.fade(true); // transición fluida: selección → formación → batalla
  await wait(550);
  formation.detach();
  ui.showScreen(null);
  mode = 'playing';
  game.startBoss(teamIds);
  input.requestLock();
}

function beginMission() {
  curHero = HEROES[selected];
  Save.setHero(curHero.id);
  leaveStage();
  audio.init();
  goFullscreen();
  mode = 'playing';
  game.start(curHero, currentLevel);
  input.requestLock();
}
function goFullscreen() {
  if (!IS_TOUCH) return;
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
    }
  } catch (e) { /* no disponible (p. ej. iOS) */ }
}
function pauseGame() {
  if (mode !== 'playing' || game.state === 'ending' || game.state === 'done') return;
  mode = 'paused';
  input.releaseLock();
  ui.showScreen('pause');
  ui.clickHint(false);
}
function resumeGame() {
  if (mode !== 'paused') return;
  mode = 'playing';
  ui.showScreen(null);
  input.requestLock();
}

/* ---------- bucle principal ---------- */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  clockT += dt;
  if (!resizeIfNeeded() || !world) return;
  input.poll();
  if (intro.playing) return; // la intro cinematográfica ocupa la pantalla: el juego no se dibuja debajo
  if (mode === 'loading') return; // la pantalla de carga lo tapa todo: dibujar volvería a subir el mundo que se está soltando
  // la pantalla de título (vídeo a pantalla completa) tapa la escena: no se dibuja la ciudad 3D debajo, así el vídeo va fluido
  if (mode === 'title' && $('title').classList.contains('show')) return;
  if (mode === 'worlds') {
    // universo de selección de mundos: misma tubería de render (resplandor, color) con su propia escena y cámara
    try {
      worldSel.setSize(curW, curH);
      worldSel.update(dt);
      renderer.toneMappingExposure = 1.05;
      const sc0 = renderPass.scene, cam0 = renderPass.camera;
      renderPass.scene = worldSel.scene; renderPass.camera = worldSel.camera;
      if (bloomPass) bloomPass.strength = TOON.bloom.strength * 0.9;
      composer.render();
      renderPass.scene = sc0; renderPass.camera = cam0;
    } catch (e) { console.error(e); }
    return;
  }
  if (mode === 'select' && heroStage) {
    // selección de héroe: escenario propio con la misma tubería de render (resplandor y color)
    try {
      heroStage.setSize(curW, curH);
      heroStage.setView(selectView());
      heroStage.update(dt);
      renderer.toneMappingExposure = 1.0;
      const sc0 = renderPass.scene, cam0 = renderPass.camera;
      renderPass.scene = heroStage.scene; renderPass.camera = heroStage.camera;
      if (bloomPass) bloomPass.strength = TOON.bloom.strength * 0.55;
      composer.render();
      renderPass.scene = sc0; renderPass.camera = cam0;
    } catch (e) { console.error(e); }
    return;
  }
  try {
    if (mode === 'title') updateMenu(dt);
    else if (mode === 'team') {
      formation.update(dt, camera);
      world.update(dt, clockT, camera.position, new THREE.Vector3(SHOW.x, terrainH(SHOW.x, SHOW.z), SHOW.z), 30, true);
      fx.update(dt, camera, renderer.domElement.height);
    } else if (mode === 'playing') {
      autoQuality(dt);
      game.update(dt);
      ui.clickHint(!input.locked && input.canLock && game.state === 'playing' && clockT - lastMouseT > 4 && !hintDismissed);
      if (game.state === 'done') mode = 'end';
    } else if (mode === 'paused') {
      world.update(0, clockT, camera.position, player.pos, game.t, false);
    } else if (mode === 'end') {
      world.update(dt * 0.4, clockT, camera.position, player.pos, game.t, false);
      fx.update(dt, camera, renderer.domElement.height);
    }
  } catch (e) {
    console.error(e);
    if (!frame.errShown) {
      frame.errShown = true;
      ui.banner('find', '⚠️ Error', String(e.message || e));
    }
  }
  // zona de entrega: exposición y resplandor bajan un poco y de forma gradual al acercarse (game.glare, 0-1)
  const glare = (mode === 'playing' || mode === 'paused') && game ? game.glare || 0 : 0;
  const ambExp = (mode === 'playing' || mode === 'paused') && game && game.vfx2 ? game.vfx2.expMul ?? 1 : 1; // tintes de las habilidades (eclipse, aurora, visión)
  renderer.toneMappingExposure = baseExposure * (1 - 0.14 * glare) * ambExp;
  if (bloomPass) bloomPass.strength = TOON.bloom.strength * (1 - 0.4 * glare) * (world && world.look.bloomMul !== undefined ? world.look.bloomMul : 1); // bloomMul: resplandor propio del escenario (nieve: menos)
  composer.render();
}
let lastMouseT = 0;
let hintDismissed = false;

function updateMenu(dt) {
  const menuT = 20 + 26 * (0.5 - 0.5 * Math.cos(clockT * 0.06));
  if (mode === 'title') {
    titleAngle += dt * 0.045;
    const r = 108;
    camera.position.set(Math.cos(titleAngle) * r * 0.9, 34 + Math.sin(clockT * 0.2) * 3, Math.sin(titleAngle) * r * 0.75 + 4);
    camera.lookAt(0, 5, -8);
    world.update(dt, clockT, camera.position, new THREE.Vector3(0, 0, 0), menuT, true);
  }
  fx.update(dt, camera, renderer.domElement.height);
}

const dragSel = { active: false, x: 0 };
// hueco libre de la pantalla de selección (fracciones): entre la galería y la ficha, o entre la ficha (arriba) y la
// galería (abajo) en el móvil en vertical. Ahí se encuadra al héroe entero.
const _band = { left: 0.3, right: 0.7, top: 0.04, bottom: 0.95, t: -1 };
function selectView() {
  if (clockT - _band.t < 0.25) return _band;
  _band.t = clockT;
  const W = window.innerWidth || 1, H = window.innerHeight || 1;
  const g = document.querySelector('#select .hs-gallery'), inf = document.querySelector('#select .hs-info'), act = document.querySelector('#select .hs-actions');
  if (!g || !inf) return _band;
  const rg = g.getBoundingClientRect(), ri = inf.getBoundingClientRect();
  const ra = act ? act.getBoundingClientRect() : rg;
  if (ri.width > W * 0.8) { // vertical: ficha arriba, roster y botones abajo
    _band.left = 0.02; _band.right = 0.98; _band.top = Math.min(0.6, ri.bottom / H) + 0.005; _band.bottom = Math.max(_band.top + 0.2, Math.min(rg.top, ra.top) / H - 0.005);
  } else { // presentación: el héroe en grande a la izquierda de la ficha y encima del roster
    _band.left = 0.02; _band.right = Math.max(0.3, ri.left / W); _band.top = 0.03; _band.bottom = Math.max(0.4, (rg.top + rg.height * 0.42) / H); // los pies quedan justo encima de las tarjetas
  }
  return _band;
}

/* ---------- arranque ---------- */
const nextFrame = () => new Promise((r) => setTimeout(r, 16));

function disposeScene(sc) {
  sc.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const m = o.material;
    if (m) {
      for (const mm of Array.isArray(m) ? m : [m]) {
        for (const k in mm) {
          const v = mm[k];
          if (v && v.isTexture) v.dispose();
        }
        mm.dispose();
      }
    }
  });
}

// Suelta el mundo anterior: su escena, TODO lo que estuviera subido a la tarjeta gráfica y los modelos que el mundo
// siguiente no usa.
function releaseWorld(next) {
  if (!world) return;
  if (game) game.clearVictims();
  if (game && game.weapons) game.weapons.detach();
  for (const h of HEROES) {
    const m = getHeroModel(h.id);
    if (m.root.parent) m.root.parent.remove(m.root);
  }
  leaveStage();
  if (world.sun && world.sun.shadow.map) { world.sun.shadow.map.dispose(); world.sun.shadow.map = null; }
  disposeScene(scene);
  scene = new THREE.Scene();
  if (renderPass) renderPass.scene = scene;
  world.needsRebuild = true;
  // los jefes de otros mundos también se sueltan (los héroes, personas y objetos comunes se quedan)
  const bosses = new Set(Object.values(BOSS_SCALE).filter((s) => s.glb && !HEROES.some((h) => s.glb === h.id + '.glb')).map((s) => modelUrl(s.glb)));
  evictGLB((url) => !bosses.has(url) && !isOtherWorldModel(url, next));
  purgeGPU([envTex]);
  renderer.renderLists.dispose();
}

async function buildGame(scenario) {
  releaseWorld(scenario);
  scene = new THREE.Scene();
  if (renderPass) renderPass.scene = scene;
  buildEnvironment();
  await nextFrame();
  world = createWorld(scene, renderer, { quality, scenario });
  SHOW.x = CFG.START.x;
  SHOW.z = CFG.START.z - 5.5;
  renderer.toneMappingExposure = baseExposure = world.look.exposure;
  if (bloomPass) bloomPass.threshold = world.look.bloom ? Math.min(world.look.bloom, TOON.bloom.threshold + 0.04) : TOON.bloom.threshold;
  await nextFrame();
  const preSys = new Set(scene.children); // lo que hay hasta aquí es el escenario de exploración
  world.ownKids = preSys;
  fx = new FX(scene);
  player = new Player(world);
  chase = new ChaseCam(camera, world);
  game = new Game({ scene, camera, renderer, world, player, chase, fx, input });
  for (const o of scene.children) if (!preSys.has(o)) o.userData.arenaKeep = true; // efectos y sistemas del juego: siguen visibles en la arena del jefe
  game.getMainRT = () => (composer ? composer.renderTarget1 : null); // destino real del dibujo (para precompilar sombreadores con las mismas opciones)
  game.onBossPrep = enterTeam;
  window.__g = { game, world, player, chase, input, camera, scene, renderer, get mode() { return mode; }, setMode: (m) => (mode = m), enterSelect, beginMission, showHero, HEROES, fx, LEVELS, Save, ITEMS, pickMission, enterMissions, buildGame, loadLevel, startNextLevel, get level() { return currentLevel; }, get stage() { return heroStage; } };
}

async function boot() {
  ui.init();
  ui.showScreen('loading');
  input = new Input(renderer.domElement);
  await nextFrame();
  resizeIfNeeded();
  ui.loadingMsg('Construyendo la ciudad en 3D…');
  await nextFrame();
  await buildGame('flood');
  ui.loadingMsg('Buscando modelos 3D realistas…');
  await Promise.all([preloadGLBHeroes(), preloadVictimModels(), preloadProps()]);
  for (const h of HEROES) {
    ui.loadingMsg(`Creando a ${h.name}…`);
    await nextFrame();
    const m = getHeroModel(h.id);
    m.setVisible(false);
  }
  bindUi();
  ui.buildSelect((i) => showHero(i));
  enterTitle();
  requestAnimationFrame(frame);
}

async function restoreGraphics() {
  const inGame = !!envTex && scene.environment === envTex;
  if (envTex) { envTex = null; if (inGame) buildEnvironment(); }
  if (heroStage) heroStage.restoreEnv();
  const gc = world && world.groundCanvas;
  if (gc && gc.getContext('2d').getImageData(gc.width >> 1, gc.height >> 1, 1, 1).data[3] === 0) throw new Error('el móvil borró también el dibujo del suelo y del minimapa'); // solo se arregla recargando
  if (gc && ui.minimap && ui.minimap.world === world) ui.minimap.init(world);
  await reloadTextures();
}

// Mapa de entorno (reflejos realistas en armaduras, ojos y metales)
function buildEnvironment() {
  if (envTex) {
    scene.environment = envTex;
    scene.environmentIntensity = 0.75;
    return;
  }
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h=normalize(vP).y; vec3 top=vec3(0.30,0.36,0.46); vec3 hor=vec3(0.55,0.60,0.66); vec3 gr=vec3(0.10,0.11,0.12); vec3 c = h>0.0 ? mix(hor,top,pow(h,0.6)) : mix(hor,gr,clamp(-h*3.0,0.0,1.0)); gl_FragColor=vec4(c,1.); }',
    }),
  );
  env.add(sky);
  const light = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.96, 0.9).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  light(18, 10, 20, 26, 14, 9);
  light(10, 10, -26, 12, -10, 4);
  light(24, 6, 0, 8, -34, 3);
  const pm = new THREE.PMREMGenerator(renderer);
  envTex = pm.fromScene(env, 0.02).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.75;
  pm.dispose();
}

// mide el tiempo medio por fotograma mientras se juega; una sola vez por sesión
let aqT = 0, aqSum = 0, aqN = 0, aqDone = false, aq2Done = IS_TOUCH;
function autoQuality(dt) {
  if ((aqDone && aq2Done) || (!aqDone && quality !== 'high' && (aqDone = true)) || game.state !== 'playing' || document.hidden) { aqT = aqSum = aqN = 0; return; }
  aqT += dt; aqSum += dt; aqN++;
  if (aqT < 4) return;
  const avg = aqSum / aqN;
  aqT = aqSum = aqN = 0;
  if (aqDone && !aq2Done) {
    // segunda red: aun en calidad media va por debajo de ~32 fps → menos resolución y sin sombras del sol
    if (avg > 1 / 32) {
      aq2Done = true; pixelScale = 0.7; world.sun.castShadow = false; curW = 0;
      ui.banner('find', '⚙️ Modo ligero', 'Tu equipo iba justo: se bajó la resolución y se quitaron las sombras para ganar fluidez');
    }
    return;
  }
  if (avg > 1 / 40) {
    aqDone = true;
    setQuality('low');
    if (!IS_TOUCH) aqT = aqSum = aqN = 0;
    ui.banner('find', '⚙️ Calidad Media', 'El juego iba lento: se ha bajado la calidad para que vaya fluido (puedes cambiarla en el menú)');
  }
}

function setQuality(q) {
  quality = q;
  try { localStorage.setItem('gs_quality', q); } catch (e) { /* ok */ }
  const ss = q === 'high' ? 2048 : 1024;
  world.sun.shadow.mapSize.set(ss, ss);
  if (world.sun.shadow.map) {
    world.sun.shadow.map.dispose();
    world.sun.shadow.map = null;
  }
  curW = 0;
  const label = `⚙ Calidad: ${q === 'high' ? 'Alta' : 'Media'}`;
  $('btn-quality').textContent = label;
  $('btn-quality2').textContent = label;
}
function toggleSound() {
  audio.setMuted(!audio.muted);
  const label = `🔊 Sonido: ${audio.muted ? 'No' : 'Sí'}`;
  $('btn-sound').textContent = label;
  $('btn-sound2').textContent = label;
}

// La música del juego (intro y todos los niveles) arranca con el primer gesto del usuario,
// porque el navegador no permite audio automático antes de una interacción.
function armMusic() {
  const events = ['pointerdown', 'keydown', 'touchend', 'click'];
  const go = () => {
    if (intro.active) return; // durante la intro suena su propia banda sonora
    audio.startMusic(); // idempotente; reintenta reanudar el audio en cada gesto hasta que suene
    if (audio.musicPlaying) events.forEach((e) => window.removeEventListener(e, go, true));
  };
  events.forEach((e) => window.addEventListener(e, go, true));
}

function bindUi() {
  armMusic();
  setQuality(quality);
  initTitleVideo(); // vídeo de fondo del título (se reproduce solo mientras el título está a la vista)
  $('btn-intro').onclick = () => { audio.stopMusic?.(); intro.play(); };
  $('btn-play').onclick = () => { audio.init(); audio.click(); goFullscreen(); enterMissions(); };
  $('btn-back-m').onclick = () => { audio.click(); enterTitle(); };
  $('btn-missions').onclick = () => enterMissions();
  $('btn-missions2').onclick = () => enterMissions();
  $('btn-next').onclick = () => startNextLevel();
  $('btn-inv-m').onclick = () => ui.showInventory(curHero || HEROES[selected]);
  $('btn-inv-end').onclick = () => ui.showInventory(curHero || HEROES[selected]);
  $('btn-inv-close').onclick = () => ui.showOverlay('inventory', false);
  $('btn-how').onclick = () => { audio.init(); audio.click(); ui.showOverlay('how', true); };
  $('btn-how-close').onclick = () => ui.showOverlay('how', false);
  $('btn-quality').onclick = () => setQuality(quality === 'high' ? 'low' : 'high');
  $('btn-quality2').onclick = () => setQuality(quality === 'high' ? 'low' : 'high');
  if (IS_TOUCH) { $('btn-quality').style.display = 'none'; $('btn-quality2').style.display = 'none'; }
  $('btn-sound').onclick = toggleSound;
  $('btn-sound2').onclick = toggleSound;
  $('btn-back').onclick = () => { audio.click(); enterMissions(); };
  $('btn-start').onclick = () => beginMission();
  $('btn-resume').onclick = resumeGame;
  $('btn-restart').onclick = () => { ui.showScreen(null); mode = 'playing'; game.start(curHero, currentLevel); input.requestLock(); };
  $('btn-change').onclick = () => enterSelect();
  $('btn-menu').onclick = () => enterTitle();
  $('btn-again').onclick = () => { ui.showScreen(null); mode = 'playing'; game.start(curHero, currentLevel); input.requestLock(); };
  $('btn-change2').onclick = () => enterSelect();
  $('btn-menu2').onclick = () => enterTitle();

  // ← → recorren a los héroes en el orden de la galería
  const stepHero = (d) => { const o = selectOrder(), k = o.indexOf(selected); showHero(o[(k + d + o.length) % o.length]); };
  input.on('selectPrev', () => mode === 'select' && stepHero(-1));
  input.on('selectNext', () => mode === 'select' && stepHero(1));
  input.on('confirm', () => mode === 'select' && beginMission());
  input.on('back', () => { if (mode === 'select') { audio.click(); enterMissions(); } }); // Esc / botón B del mando
  input.on('mute', toggleSound);
  input.on('power', () => mode === 'playing' && game.state === 'playing' && game.primaryAttack()); // Q / clic: atacar (en el jefe, golpe con el arma)
  input.on('ability', (i) => mode === 'playing' && game.state === 'playing' && game.triggerAbility(i)); // cada poder, su tecla
  input.on('weapon', () => mode === 'playing' && game.state === 'playing' && !game.vehicles.driving && game.toggleWeapon()); // G: sacar / guardar el arma
  input.on('abilityNext', () => mode === 'playing' && game.cycleAbility(1));
  input.on('teamPrev', () => mode === 'playing' && game.cycleTeam(-1));
  input.on('teamNext', () => mode === 'playing' && game.cycleTeam(1));
  $('btn-team-ok').onclick = confirmTeam;
  $('btn-team-rec').onclick = recommendTeam;
  input.on('rescue', () => mode === 'playing' && game.tryRescue());
  input.on('interact', () => mode === 'playing' && game.interact());
  input.on('recenter', () => mode === 'playing' && (chase.yaw = player.facing + Math.PI));
  input.on('respawn', () => {
    if (mode !== 'playing' || game.state !== 'playing') return;
    if (game.vehicles.recoverDriving()) { ui.banner('find', '🔧', 'Vehículo recuperado'); return; } // conduciendo: R endereza o saca el vehículo atascado
    const sp = game.spawn || CFG.START; // el punto de aparición es el portal de rescate
    player.pos.set(sp.x, terrainH(sp.x, sp.z) + 0.2, sp.z);
    player.vy = 0;
    ui.banner('find', '↩️', 'De vuelta al portal de rescate');
  });
  // MOCHILA: se abre con B o con su botón; mientras está abierta el ratón queda libre (el juego sigue)
  const bagToggle = (force) => {
    const can = mode === 'playing' && game.state === 'playing';
    const open = can && (force ?? !ui.bagIsOpen);
    if (open) { const r = game.hpRef; ui.bagOpen(true, r.hp, r.max); input.releaseLock(); }
    else if (ui.bagIsOpen) { ui.bagOpen(false); if (can) input.requestLock(); }
  };
  ui.buildBag(null, (type) => game.useItem(type), () => bagToggle(false)); // el inventario real lo conecta game.start
  ui.onBagToggle = () => bagToggle();
  input.on('aim', () => mode === 'playing' && game.state === 'playing' && !game.vehicles.driving && game.toggleAim()); // T: mira de Halley
  ui.onWeaponToggle = () => mode === 'playing' && game.state === 'playing' && game.toggleWeapon(); // botón / mochila: equipar o guardar el arma
  input.on('bag', () => bagToggle());
  input.on('pause', () => { if (ui.bagIsOpen) { bagToggle(false); return; } pauseGame(); });
  input.on('unlocked', () => { if (!ui.bagIsOpen) pauseGame(); });
  input.on('lockchange', (l) => { if (l) { hintDismissed = true; if (ui.bagIsOpen) ui.bagOpen(false); } });
  window.addEventListener('mousemove', () => (lastMouseT = clockT));
  // arrastrar para girar al héroe en la selección
  const cvs = renderer.domElement;
  cvs.addEventListener('pointerdown', (e) => { if (mode === 'select') { dragSel.active = true; dragSel.x = e.clientX; } });
  window.addEventListener('pointerup', () => { dragSel.active = false; if (heroStage) heroStage.endDrag(); });
  window.addEventListener('pointercancel', () => { dragSel.active = false; if (heroStage) heroStage.endDrag(); });
  window.addEventListener('pointermove', (e) => {
    if (mode === 'select' && dragSel.active && heroStage) {
      heroStage.drag(e.clientX - dragSel.x);
      dragSel.x = e.clientX;
    }
  });
  window.addEventListener('resize', () => (curW = 0));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
}

boot().catch((e) => {
  console.error(e);
  $('loading-msg').textContent = 'Error al cargar: ' + (e && e.message ? e.message : e);
});
