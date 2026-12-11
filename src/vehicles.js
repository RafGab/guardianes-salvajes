import * as THREE from 'three';
import { terrainH } from './terrain.js';
import { propModel } from './props.js';
import { clamp, damp, dampAngle } from './utils.js';
import { IS_TOUCH } from './platform.js';

/* ======================================================================
   VEHÍCULOS CONDUCIBLES (mecánica adicional: no sustituye a nada del juego)
   · COCHE DAKAR (COCHE_DAKAR.glb) en Dust Storm (Haboob) y LANCHA ACUÁTICA (LANCHA_ACUATICA.glb) en Tsunami.
   · Interacción común: al acercarse aparece «E · Conducir»; E sube al héroe al asiento del conductor (sentado, sin
     deformar su modelo: solo se doblan sus huesos de caderas, rodillas y brazos) y E otra vez lo baja junto al vehículo,
     en un sitio libre y seguro. Mientras conduce, sus habilidades y su arma no se activan (player.scripted).
   · Los vehículos se quedan donde los deja el jugador durante toda la partida; cualquier héroe del equipo puede
     usarlos (al cambiar de héroe conduciendo, el nuevo ocupa el asiento) y solo hay un conductor a la vez.
   · Controles: W acelera · S frena / marcha atrás · A / D giran · Espacio freno de mano (coche) · R recupera el vehículo
     si ha volcado o se ha atascado. En el aire: Espacio sube · Mayús o V baja · Q / F desplazan la nave de lado.
   · ESCUDO DE APARCAMIENTO: sin piloto, cada vehículo queda anclado donde está dentro de un campo de fuerza translúcido
     que hace rebotar rocas y escombros (hazards*.js preguntan con shieldHit). Se apaga al subir y vuelve al bajar.
   · COCHE: cuatro puntos de apoyo (ruedas) siguen el terreno; la carrocería tiene suspensión (muelle amortiguado),
     cabeceo al acelerar y frenar, balanceo en las curvas, saltos en las crestas de las dunas, tracción con deriva en la
     arena y polvo en las ruedas traseras. Choca con casas, rocas, palmeras y muros (sólidos del mundo) sin atravesarlos.
   · LANCHA: flota sobre la MISMA superficie que dibuja el agua del juego (env.js: mismas ondas, misma hora del agua,
     mismo nivel de crecida) y la corriente del escenario (flowAt) la arrastra; se inclina con las olas, se levanta la
     proa al planear y se ladea en los giros, con estela y salpicaduras. Solo navega donde el agua tiene fondo
     suficiente: no sube a la orilla ni atraviesa islas, rocas, corales, el faro o las cabañas.
   ====================================================================== */

const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3(), tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
const MAP = 118;

// campo de fuerza de los vehículos aparcados: borde brillante (fresnel), bandas que suben y destello al recibir un golpe
const SHIELD_GEO = new THREE.SphereGeometry(1, 28, 18);
const shieldMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uTime: { value: 0 }, uA: { value: 0 }, uHit: { value: 0 } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vN = normalize(normalMatrix * (normal / vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)))); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float uTime; uniform float uA; uniform float uHit; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); float band = smoothstep(0.93, 1.0, sin(vP.y * 14.0 - uTime * 2.2)); float hex = smoothstep(0.9, 1.0, max(sin(atan(vP.z, vP.x) * 16.0), sin(vP.y * 18.0))); float a = uA * (0.05 + 0.5 * f + 0.14 * band + 0.05 * hex + 0.35 * uHit); vec3 col = mix(vec3(0.25, 0.75, 1.0), vec3(0.85, 0.97, 1.0), f + uHit); gl_FragColor = vec4(col, a); }',
});

// misma ondulación que el sombreador del agua (env.js, vertexShader): la lancha acompaña lo que se ve
export function waveAt(x, z, t, amp = 1) {
  const d = Math.sin(x * 0.21 + t * 1.2) * 0.5 + Math.sin(z * 0.27 - t * 1.0) * 0.5 + Math.sin((x + z) * 0.11 + t * 0.7) * 0.6;
  return d * 0.055 * amp;
}

/* ---------------- TIPOS ---------------- */
// RUEDAS INDEPENDIENTES (RUEDA.glb): cada rueda es un grupo propio con dos pivotes (dirección en y y giro sobre su eje) y
// cuelga de la carrocería (el modelo de cada vehículo se entregó con las ruedas cocidas: se recortaron y quedó solo la
// carrocería, *_cuerpo.glb). Coordenadas en el marco normalizado del modelo (altura de la carrocería = 1, centrado, pies en y=0):
// p = centro de la rueda, d = diámetro, w = anchura relativa, front = gira con la dirección, mirror = se repite en el otro lado.
const WHEELSETS = {
  dakar: { axis: 'x', list: [
    { p: [0.547, 0.1317, 0.7224], d: 0.585, w: 1, front: true, mirror: true },
    { p: [0.654, 0.2436, -0.6796], d: 0.824, w: 1, mirror: true } ] },
  cyber: { axis: 'x', list: [
    { p: [0.79, 0.3963, 0.8255], d: 0.835, w: 1, front: true, mirror: true },
    { p: [0.79, 0.3963, -0.775], d: 0.835, w: 1, mirror: true } ] },
  moto: { axis: 'z', list: [
    { p: [0.5594, 0.2365, 0], d: 0.5, w: 1.1, front: true },
    { p: [-0.5601, 0.2365, 0], d: 0.5, w: 1.35 } ] },
};

const TYPES = {
  car: {
    kind: 'car', wheelset: 'dakar',
    label: 'coche Dakar', icon: '🚙', model: 'coche_dakar_cuerpo', len: 4.4,
    maxF: 23, maxR: 8, accel: 10.5, brake: 17, roll: 1.6, grip: 7.5, gripHB: 1.6, steer: 0.62,
    seat: [0, 0.4, -0.04],    // asiento: fracciones de (ancho, alto, largo) del modelo desde su centro en planta y sus pies
    // asiento baquet reclinado de coche de rally: el héroe va dentro de la cabina (cristales tintados), con las piernas
    // estiradas hacia los pedales y las manos al volante
    recline: -0.5, pose: { thigh: -1.05, shin: 0.85, spread: 0.1, arm: -1.0, fore: -0.4 },
    cam: { dist: 10.5, pitch: 0.3, aim: 1.2 },
  },
  cyber: {
    kind: 'car', wheelset: 'cyber',
    label: 'coche futurista', icon: '🚘', model: 'coche_futurista_cuerpo', len: 4.6,
    maxF: 28, maxR: 9, accel: 12.5, brake: 19, roll: 1.4, grip: 9.5, gripHB: 2.2, steer: 0.66,
    seat: [0, 0.5, -0.03],
    recline: -0.5, pose: { thigh: -1.05, shin: 0.85, spread: 0.1, arm: -1.0, fore: -0.4 },
    cam: { dist: 10.5, pitch: 0.3, aim: 1.2 },
  },
  moto: {
    kind: 'car', wheelset: 'moto', aligned: true, flip: true,
    label: 'moto', icon: '🏍️', model: 'moto_cuerpo', len: 2.3,
    maxF: 32, maxR: 6, accel: 15, brake: 22, roll: 1.2, grip: 12, gripHB: 3, steer: 0.8, lean: 1.0,
    seat: [0, 0.72, -0.1],
    recline: 0.32, pose: { thigh: -1.0, shin: 1.45, spread: 0.3, arm: -1.15, fore: -0.25 },
    cam: { dist: 8, pitch: 0.28, aim: 1.15 },
  },
  plane: {
    kind: 'plane',
    label: 'avioneta', icon: '✈️', model: 'avioneta', len: 6.2,
    maxF: 34, maxR: 0, accel: 7.5, brake: 12, roll: 2.4, steer: 0.55, takeoff: 14, ceil: 62, climb: 10,
    seat: [0, 0.5, 0.06],
    recline: -0.15, pose: { thigh: -1.35, shin: 1.3, spread: 0.15, arm: -0.9, fore: -0.5 },
    cam: { dist: 15, pitch: 0.22, aim: 1.6 },
  },
  ship: {
    kind: 'ship', aligned: true, rollFix: Math.PI / 2, yawFix: Math.PI / 2,   // yawFix: la proa del modelo mira hacia +z (el eje de avance del vehículo)
    label: 'nave espacial', icon: '🛸', model: 'nave_space', len: 7, hideRider: true,
    maxF: 34, maxR: 12, accel: 14, brake: 20, steer: 1.15, climb: 12, ceil: 80, strafe: 11,
    seat: [0, 0.5, 0],
    recline: 0, pose: { thigh: -1.35, shin: 1.3, spread: 0.15, arm: -0.9, fore: -0.5 },
    cam: { dist: 16, pitch: 0.3, aim: 1.8 },
  },
  boat: {
    kind: 'boat',
    label: 'lancha', icon: '🚤', model: 'lancha', len: 3.4, aligned: true, flip: true,   // flip: la proa en punta mira hacia donde avanza
    maxF: 18, maxR: 4.5, accel: 6.5, brake: 7, roll: 0.9, grip: 2.4, gripHB: 2.4, steer: 1.0,
    seat: [0, 0.6, -0.05], draft: 0.32, minDepth: 0.55,
    recline: 0.12, pose: { thigh: -1.05, shin: 1.35, spread: 0.32, arm: -1.05, fore: -0.35 },
    cam: { dist: 9, pitch: 0.27, aim: 1.1 },
  },
};

export class Vehicle {
  constructor(sys, type, x, z, ry) {
    this.sys = sys; this.type = type; this.T = TYPES[type];
    const T = this.T;
    this.pos = new THREE.Vector3(x, 0, z);
    this.yaw = ry || 0; this.vx = 0; this.vz = 0; this.vf = 0; this.yawVel = 0; this.steerS = 0;
    this.pitch = 0; this.roll = 0; this.bodyY = 0; this.bodyV = 0; this.vy = 0; this.air = false; this.airT = 0;
    this.susp = 0; this.suspV = 0; this.lastAccel = 0; this.flipT = 0; this.stuckT = 0; this.fxAcc = 0;
    this.group = new THREE.Group(); this.group.name = 'vehiculo_' + type;
    this.group.rotation.order = 'YXZ';
    this.ready = false; this.guard = true; this.shieldK = 1; this.hitK = 0;
    this.tryModel();
    sys.scene.add(this.group);
    if (type === 'boat') this.makeWake();
    this.makeBeacon();
    this.shield = new THREE.Mesh(SHIELD_GEO, shieldMaterial());
    this.shield.renderOrder = 5; this.shield.visible = false; this.shield.name = 'escudo_vehiculo';
    sys.scene.add(this.shield);
  }
  // semiejes y centro del campo de fuerza
  shieldSize() { return { rx: this.W * 0.5 + 0.75, ry: this.H * 0.8 + 0.7, rz: this.L * 0.5 + 0.75, cy: this.pos.y + this.H * 0.45 }; }
  // ¿toca el punto (x, y, z), con radio r, el campo de fuerza?
  shieldContains(x, y, z, r = 0) {
    if (!this.ready || !this.guard) return false;
    const { rx, ry, rz, cy } = this.shieldSize(), dx = x - this.pos.x, dz = z - this.pos.z;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), lz = dx * s + dz * c, lx = dx * c - dz * s;
    return (lx / (rx + r)) ** 2 + ((y - cy) / (ry + r)) ** 2 + (lz / (rz + r)) ** 2 <= 1;
  }
  updateShield(dt, t) {
    this.shieldK = damp(this.shieldK, this.guard ? 1 : 0, 9, dt);
    this.hitK = Math.max(0, this.hitK - dt * 2.5);
    const m = this.shield;
    m.visible = this.ready && this.shieldK > 0.02;
    if (!m.visible) return;
    const { rx, ry, rz, cy } = this.shieldSize(), k = 0.7 + 0.3 * this.shieldK + this.hitK * 0.04;
    m.position.set(this.pos.x, cy, this.pos.z); m.rotation.y = this.yaw; m.scale.set(rx * k, ry * k, rz * k);
    const u = m.material.uniforms; u.uTime.value = t; u.uA.value = this.shieldK; u.uHit.value = this.hitK;
  }
  // aparcado y casi parado: se ancla (ni la pendiente, ni los choques ni la corriente lo mueven)
  canAnchor() {
    const slow = Math.hypot(this.vx, this.vz) < 1.2;
    if (this.T.kind === 'car') return slow && !this.air;
    if (this.T.kind === 'boat') return slow;
    return slow && this.pos.y - this.groundY(this.pos.x, this.pos.z, this.pos.y) < 0.2;
  }
  anchor(dt) {
    this.vx = this.vz = this.vf = this.vy = this.yawVel = this.steerS = this.thr = 0;
    this.susp = damp(this.susp, 0, 6, dt); this.suspV = 0;
    if (this.type !== 'boat') { this.air = false; this.onGround = true; return; }
    const W = this.sys.world, t = W.time || 0, amp = this.sys.amp();      // la lancha fondeada se mece sin desplazarse
    const surf = W.waterY + waveAt(this.pos.x, this.pos.z, t, amp);
    this.pos.y = damp(this.pos.y, surf - this.T.draft, 5, dt);
    this.pitch = damp(this.pitch, Math.sin(t * 1.3 + this.pos.x * 0.1) * 0.02, 3, dt);
    this.roll = damp(this.roll, Math.sin(t * 1.1 + this.pos.z * 0.1) * 0.025, 3, dt);
    this.updateWake(dt, surf, Math.sin(this.yaw), Math.cos(this.yaw));
  }
  // icono flotante sobre el vehículo aparcado: se ve de lejos y a través de muelles, casas o rocas
  makeBeacon() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(10,20,32,0.82)'; g.strokeStyle = '#ffd34a'; g.lineWidth = 8;
    g.beginPath(); g.arc(64, 60, 48, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(48, 104); g.lineTo(80, 104); g.lineTo(64, 124); g.closePath(); g.fillStyle = '#ffd34a'; g.fill();
    g.font = '58px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(this.T.icon, 64, 64);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
    this.beacon.renderOrder = 999; this.beacon.scale.set(1.6, 1.6, 1);
    this.sys.scene.add(this.beacon);
  }
  updateBeacon(driving, t, cam) {
    const b = this.beacon; if (!b) return;
    b.visible = this.ready && !driving;
    if (!b.visible) return;
    const d = cam ? cam.position.distanceTo(this.pos) : 20, k = clamp(d * 0.1, 1.8, 12);   // tamaño legible a cualquier distancia
    b.scale.set(k, k, 1);
    b.position.set(this.pos.x, this.pos.y + (this.H || 1.5) + 1.2 + k * 0.5 + Math.sin(t * 2.4) * 0.25, this.pos.z);
  }
  // el modelo se coloca en cuanto está cargado (se descarga con el mundo)
  tryModel() {
    if (this.ready) return;
    const T = this.T, m = propModel(T.model);
    if (!m) return;
    m.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(m);
    let inner = m;
    if (T.aligned) { // pieza en diagonal en el modelo: se gira para que su eje largo quede a lo largo de z
      if (T.rollFix) { m.rotation.order = 'YXZ'; m.rotation.x = T.rollFix; }   // el modelo viene con las alas en vertical: se gira sobre su eje largo
      const yaw = T.yawFix === undefined ? longYaw(m) : 0, wrap = new THREE.Group();
      m.rotation.y = T.yawFix === undefined ? yaw + Math.PI / 2 : T.yawFix; wrap.add(m); wrap.updateMatrixWorld(true);
      // caja precisa (por vértices): la caja girada de la caja del modelo saldría cuadrada
      const b = vertBox(wrap), c = b.getCenter(new THREE.Vector3());
      m.position.x -= c.x; m.position.z -= c.z; m.position.y -= b.min.y;
      wrap.updateMatrixWorld(true); box = vertBox(wrap); inner = wrap;
      if (T.flip) inner.rotation.y = Math.PI;
    }
    const size = box.getSize(new THREE.Vector3());
    const k = T.len / size.z;            // escala uniforme: el largo real del vehículo
    inner.scale.multiplyScalar(k);
    this.L = size.z * k; this.W = size.x * k; this.H = size.y * k;
    if (T.wheelset) { this.buildWheels(m, T.wheelset, k); if (this.lift) { inner.position.y += this.lift * k; this.H += this.lift * k; } }
    inner.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.body = new THREE.Group(); this.body.add(inner);
    this.group.add(this.body);
    this.seatLocal = new THREE.Vector3(T.seat[0] * this.W, T.seat[1] * this.H, T.seat[2] * this.L);
    // en los aparatos que vuelan el radio de choque es el del fuselaje, no el de las alas: no se enganchan con todo
    this.R = T.kind === 'plane' || T.kind === 'ship' ? Math.min(this.W * 0.5, this.L * 0.24) : this.W * 0.5;
    this.ready = true;
    this.settle(true);
  }

  // cuatro (o dos) ruedas independientes de RUEDA.glb: cada una con pivote de dirección + pivote de giro propios
  buildWheels(m, name, k) {
    const proto = propModel('rueda'), set = WHEELSETS[name];
    if (!proto || !set) return;
    this.wheels = []; this.lift = 0; this.spinA = 0;
    for (const def of set.list) for (const side of def.mirror ? [1, -1] : [1]) {
      const steer = new THREE.Group(), spin = new THREE.Group(), fit = new THREE.Group(), wm = proto.clone(true);
      steer.name = 'rueda_dir'; spin.name = 'rueda_giro';
      steer.position.set(def.p[0] * side, def.p[1], def.p[2]);
      wm.position.y = -0.5;                              // la rueda mide 1 de diámetro con los pies en y=0: centro en el eje
      fit.add(wm); fit.scale.set(def.d, def.d, def.d * def.w);
      if (set.axis === 'x') fit.rotation.y = Math.PI / 2;    // el eje de RUEDA.glb es z: se gira al eje x de los coches
      spin.add(fit); steer.add(spin); m.add(steer);
      this.lift = Math.max(this.lift, -(def.p[1] - def.d / 2));
      this.wheels.push({ steer, spin, front: !!def.front, side, r: def.d / 2, lx: set.axis === 'x' ? def.p[0] * side : 0, lz: set.axis === 'x' ? def.p[2] : def.p[0], axis: set.axis, dy: 0, k });
    }
  }
  // ruedas: giran con la velocidad real (v / radio), las delanteras giran con el volante y todas siguen el suelo
  updateWheels(dt, driving, inp) {
    const T = this.T, hb = driving && inp && inp.jump, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = Math.sin(this.pitch), sr = Math.sin(this.roll), base = this.pos.y + 0.02 + this.susp;
    for (const w of this.wheels) {
      const kk = w.k, rw = w.r * kk;
      if (!(hb && !w.front && Math.abs(this.vf) > 0.5)) w.ang = (w.ang || 0) + (this.vf * dt) / rw;   // freno de mano: ruedas traseras bloqueadas
      if (w.axis === 'x') w.spin.rotation.set(w.ang, 0, 0); else w.spin.rotation.set(0, 0, -w.ang);
      w.steer.rotation.y = w.front ? -this.steerS * 0.52 : 0;
      // suspensión: el suelo bajo cada rueda frente al plano de la carrocería (cuelgan en el aire, se encogen en los baches)
      let target = 0;
      if (this.air) target = -0.16;
      else {
        const wx = this.pos.x + (cy * w.lx + sy * w.lz) * kk, wz = this.pos.z + (-sy * w.lx + cy * w.lz) * kk;
        const planeY = base - w.lz * kk * sp + w.lx * kk * sr;
        target = clamp(this.groundY(wx, wz, this.pos.y) - planeY, -0.22, 0.14);
      }
      w.dy = damp(w.dy, target, 18, dt);
      w.steer.position.y = w.steer.userData.y0 ?? (w.steer.userData.y0 = w.steer.position.y);
      w.steer.position.y += w.dy / kk;
    }
  }

  forward(out = tmpV) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  depthAt(x, z) { const W = this.sys.world; return W.waterY - terrainH(x, z); }

  // coloca el vehículo en reposo sobre el suelo o el agua (al aparecer y al recuperarlo)
  settle(snap) {
    const W = this.sys.world;
    if (this.type === 'boat') this.bodyY = W.waterY + waveAt(this.pos.x, this.pos.z, W.time || 0, this.sys.amp()) - this.T.draft;
    else { this.bodyY = this.groundY(this.pos.x, this.pos.z); }
    if (snap) { this.vy = 0; this.air = false; this.pitch = 0; this.roll = 0; this.pos.y = this.bodyY; }
    this.applyTransform(0);
  }

  // suelo bajo un punto: terreno o la cara de arriba de un sólido bajo (rampas, muelles, puentes)
  groundY(x, z, refY = null) {
    let g = terrainH(x, z);
    if (refY !== null) {
      const near = this.sys.world.solidsNear(x - 0.1, x + 0.1, z - 0.1, z + 0.1, this.sys.tmp);
      for (const s of near) if (s.y1 > g && s.y1 <= refY + 0.55 && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) g = s.y1;
    }
    return g;
  }

  update(dt, inp, driving) {
    if (!this.ready) { this.tryModel(); if (!this.ready) return; }
    this.guard = !driving;
    if (!driving && this.canAnchor()) this.anchor(dt);
    else if (this.T.kind === 'car') this.updateCar(dt, inp, driving); else if (this.T.kind === 'plane') this.updatePlane(dt, inp, driving); else if (this.T.kind === 'ship') this.updateShip(dt, inp, driving); else this.updateBoat(dt, inp, driving);
    if (this.wheels) this.updateWheels(dt, driving, inp);
    this.applyTransform(dt);
  }

  /* ---------------- COCHE ---------------- */
  updateCar(dt, inp, driving) {
    const T = this.T, W = this.sys.world;
    const thr = driving ? inp.y : 0, st = driving ? inp.x : 0, hb = driving && inp.jump;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let vf = this.vx * sy + this.vz * cy, vl = this.vx * cy - this.vz * sy;   // adelante / izquierda
    // apoyos (ruedas)
    const hl = this.L * 0.36, hw = this.W * 0.4, ref = this.pos.y;
    const wheel = (a, b) => this.groundY(this.pos.x + sy * a + cy * b, this.pos.z + cy * a - sy * b, ref);
    const fl = wheel(hl, hw), fr = wheel(hl, -hw), rl = wheel(-hl, hw), rr = wheel(-hl, -hw);
    const gY = (fl + fr + rl + rr) / 4;
    const slopeF = ((fl + fr) - (rl + rr)) / 2 / (hl * 2), slopeL = ((fl + rl) - (fr + rr)) / 2 / (hw * 2);
    // en el aire si el suelo se aleja por debajo (cresta de una duna)
    if (!this.air && this.pos.y > gY + 0.35 && vf * vf > 30) { this.air = true; this.vy = Math.max(this.vy, 0); }
    let accel = 0;
    if (!this.air) {
      if (thr > 0.1) accel = vf < -0.6 ? T.brake : T.accel * Math.pow(Math.max(0, 1 - vf / T.maxF), 0.55) * thr;
      else if (thr < -0.1) accel = vf > 0.6 ? -T.brake : -T.accel * 0.6 * Math.max(0, 1 + vf / T.maxR) * -thr;
      vf += accel * dt;
      if (Math.abs(thr) < 0.1) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (T.roll + 0.012 * vf * vf) * dt); // rodadura y aire
      if (hb) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
      vf -= 9.8 * slopeF * 0.75 * dt;                                       // las dunas frenan al subir y empujan al bajar
      vl *= Math.exp(-(hb ? T.gripHB : T.grip) * dt);                       // agarre lateral (la arena deja derrapar)
      vl -= 9.8 * slopeL * 0.4 * dt;
      if (!driving && Math.abs(vf) < 1.2 && Math.abs(vl) < 1.2) { vf = 0; vl = 0; }      // aparcado: freno de estacionamiento
      // dirección: el giro se reduce con la velocidad; marcha atrás invierte el sentido
      this.steerS = damp(this.steerS, st, 7, dt);
      const maxS = T.steer / (1 + Math.abs(vf) / 16);
      const yawRate = -this.steerS * maxS * vf / (this.L * 0.62) * (hb ? 1.35 : 1);
      this.yaw += yawRate * dt;
      this.yawRateV = yawRate;
    } else { this.steerS = damp(this.steerS, st, 4, dt); this.yawRateV = 0; }
    this.lastAccel = damp(this.lastAccel, accel, 6, dt);
    const sy2 = Math.sin(this.yaw), cy2 = Math.cos(this.yaw);
    this.vx = sy2 * vf + cy2 * vl; this.vz = cy2 * vf - sy2 * vl; this.vf = vf;
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.collide(ox, oz, this.pos.y, 2.2);
    // altura: suspensión (muelle) en el suelo y caída libre en el aire
    const g2 = this.carGround();
    if (this.air) {
      this.vy -= 22 * dt; this.pos.y += this.vy * dt; this.airT += dt;
      if (this.pos.y <= g2) {
        const impact = -this.vy; this.pos.y = g2; this.air = false; this.vy = 0;
        this.suspV -= Math.min(6, impact * 0.55);
        if (impact > 4) { this.sys.landFx(this, impact); }
        this.airT = 0;
      }
    } else {
      // sigue el suelo; si el suelo cae muy deprisa (cresta), despega
      const dy = g2 - this.pos.y;
      if (dy < -0.5 && Math.abs(vf) > 7) { this.air = true; this.vy = Math.max(0, this.bodyV); }
      else { this.bodyV = dy / Math.max(dt, 1e-3); this.pos.y = g2; }
    }
    // suspensión visual: muelle amortiguado + cabeceo y balanceo por inercia
    this.suspV += (-this.susp * 90 - this.suspV * 10) * dt;
    this.susp += this.suspV * dt;
    if (!this.air && Math.abs(vf) > 3) this.susp += (Math.random() - 0.5) * 0.004 * Math.min(1, Math.abs(vf) / 15); // baches de la arena
    const tp = this.air ? this.pitch * 0.98 + 0.004 : -Math.atan(slopeF) - this.lastAccel * 0.006;
    const tr = this.air ? this.roll * 0.98 : Math.atan(slopeL) * 1 + (this.yawRateV || 0) * vf * 0.012 * (T.lean || 1);
    this.pitch = damp(this.pitch, tp, this.air ? 2 : 9, dt);
    this.roll = damp(this.roll, clamp(tr, -0.6, 0.6), 7, dt);
    // polvo y arena: ruedas traseras al rodar, más al acelerar y al derrapar
    if (!this.air) {
      const spd = Math.abs(vf), slide = Math.abs(vl);
      this.fxAcc += dt * (spd * 1.1 + slide * 3 + (thr > 0.1 && spd < 8 ? 10 : 0));
      const fx = this.sys.game.fx;
      while (this.fxAcc > 1 && fx) {
        this.fxAcc -= 1;
        const side = Math.random() < 0.5 ? 1 : -1;
        const px = this.pos.x - sy2 * hl * 1.05 + cy2 * hw * side, pz = this.pos.z - cy2 * hl * 1.05 - sy2 * hw * side;
        fx.dustPuff(px, terrainH(px, pz) + 0.2, pz, 0.9 + Math.min(1.2, spd / 14));
      }
    }
    this.checkStuck(dt, driving);
  }
  carGround() {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), hl = this.L * 0.36, hw = this.W * 0.4, ref = this.pos.y;
    let s = 0;
    for (const [a, b] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) s += this.groundY(this.pos.x + sy * a + cy * b, this.pos.z + cy * a - sy * b, ref);
    return s / 4;
  }

  /* ---------------- AVIONETA ----------------
     W / S: más / menos gas · A / D: giran (alabeo) · Espacio: sube · Mayús: baja. En tierra rueda y despega al superar la
     velocidad de despegue; sin velocidad no se sostiene (pierde altura) y al descender toca el suelo y rueda. */
  updatePlane(dt, inp, driving) {
    const T = this.T;
    const gas = driving ? inp.y : 0, st = driving ? inp.x : 0, up = driving && inp.jump, down = driving && inp.down;
    this.thr = clamp((this.thr || 0) + gas * dt * 0.55, 0, 1);
    if (!driving) this.thr = Math.max(0, this.thr - dt * 0.5);
    const g = this.groundY(this.pos.x, this.pos.z, this.pos.y), alt = this.pos.y - g;
    this.onGround = alt < 0.12 && !(this.vy > 1);
    let s = this.vf || 0;
    const target = this.thr * T.maxF;
    s += (target > s ? T.accel : T.accel * 0.8) * Math.min(1, Math.abs(target - s) / 4 + 0.15) * Math.sign(target - s) * dt;
    if (this.onGround && gas < -0.1 && this.thr < 0.05) s -= Math.sign(s) * Math.min(Math.abs(s), T.brake * dt);   // freno en tierra
    if (this.onGround) s -= Math.sign(s) * Math.min(Math.abs(s), 1.4 * dt);
    // marcha atrás lenta para maniobrar: en tierra, parada y manteniendo S
    if (this.onGround && gas < -0.5 && this.thr < 0.05 && s < 0.4) s = Math.max(-4, Math.min(s, 0) - 4 * dt);
    else if (s < 0) s = Math.min(0, s + 6 * dt);
    // dirección: en tierra solo con velocidad; en el aire alabea y vira
    const auth = clamp(Math.abs(s) / (this.onGround ? 5 : 10), 0, 1);
    const yawRate = -st * T.steer * auth * (this.onGround ? 0.8 : 1.25);
    this.yaw += yawRate * dt; this.yawRateV = yawRate;
    // vertical: la sustentación depende de la velocidad
    const lift = clamp((s - 6) / (T.takeoff - 6), 0, 1);
    let vyT;
    if (this.onGround) vyT = up && lift > 0.99 ? T.climb * 0.6 : 0;
    else if (lift < 0.5) vyT = -5 * (1 - lift * 2) + (up ? 1 : 0);
    else vyT = ((up ? 1 : 0) - (down ? 1 : 0)) * T.climb * lift;
    if (!this.onGround && !up && !down && lift >= 0.5) vyT = -0.3;
    this.vy = damp(this.vy, vyT, this.onGround ? 8 : 2.4, dt);
    this.vf = s;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), ox = this.pos.x, oz = this.pos.z;
    this.vx = sy * s; this.vz = cy * s;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.collide(ox, oz, this.pos.y, 2.0);
    s = this.vf = s < 0 ? s : Math.max(0, Math.min(s, this.vx * sy + this.vz * cy));
    this.pos.y += this.vy * dt;
    const g2 = this.groundY(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y > g2 + T.ceil) { this.pos.y = g2 + T.ceil; this.vy = Math.min(this.vy, 0); }
    if (this.pos.y <= g2) {
      if (this.vy < -4 && !this.onGround) this.sys.landFx(this, -this.vy * 0.5);
      this.pos.y = g2; this.vy = Math.max(0, this.vy);
    }
    // actitud: morro hacia arriba al subir, alabeo en los giros, sigue el relieve en tierra
    const sl = this.onGround ? Math.atan((this.groundY(this.pos.x + sy * 2, this.pos.z + cy * 2, this.pos.y) - this.groundY(this.pos.x - sy * 2, this.pos.z - cy * 2, this.pos.y)) / 4) : 0;
    const tp = this.onGround ? -sl : -clamp(this.vy / T.climb, -1, 1) * 0.42;
    const tr = this.onGround ? 0 : clamp(-yawRate * 0.9, -0.7, 0.7);
    this.pitch = damp(this.pitch, tp, 3.5, dt); this.roll = damp(this.roll, tr, 3.5, dt);
    this.air = !this.onGround;
    // hélice
    this.prop = (this.prop || 0) + dt * (14 + this.thr * 90);
    if (this.propMesh) this.propMesh.rotation.z = this.prop;
    // polvo de la pista al rodar
    if (this.onGround && s > 4) { this.fxAcc += dt * s * 0.9; const fx = this.sys.game.fx; while (this.fxAcc > 1 && fx) { this.fxAcc -= 1; fx.dustPuff(this.pos.x - sy * 2, g2 + 0.2, this.pos.z - cy * 2, 0.8); } }
  }

  /* ---------------- NAVE ESPACIAL (NAVE_SPACE.glb, Apocalia) ----------------
     Vuela en cualquier momento (sin velocidad de despegue): W / S adelante y atrás · A / D giran · Espacio sube · Mayús baja.
     Choca con edificios, rocas y muros a su altura (collide) y no atraviesa el terreno ni los tejados: el suelo bajo la
     nave es el máximo de tres apoyos (proa, centro y popa). Sin piloto desciende y queda posada. */
  updateShip(dt, inp, driving) {
    const T = this.T;
    const gas = driving ? inp.y : 0, st = driving ? inp.x : 0, up = driving && inp.jump, down = driving && inp.down;
    let s = this.vf || 0;
    const tgt = gas > 0.1 ? gas * T.maxF : gas < -0.1 ? gas * T.maxR : 0;
    const a = (Math.abs(tgt) > Math.abs(s) && tgt * s >= 0) ? T.accel : T.brake * 0.6;
    s += clamp(tgt - s, -a * dt, a * dt);
    const sp = Math.min(1, Math.abs(s) / 6);
    const yawT = -st * T.steer * (0.5 + 0.5 * sp) * (s < -0.3 ? -1 : 1);
    this.yawVel = damp(this.yawVel || 0, yawT, 3, dt); this.yaw += this.yawVel * dt;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), ox = this.pos.x, oz = this.pos.z;
    // desplazamiento lateral (Q / F o los botones ◀ ▶): +1 = a la derecha de la nave
    this.slide = damp(this.slide || 0, (driving ? inp.strafe || 0 : 0) * T.strafe, 4, dt);
    this.vx = sy * s - cy * this.slide; this.vz = cy * s + sy * this.slide;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.collide(ox, oz, this.pos.y, this.H);
    s = this.vf = clamp(this.vx * sy + this.vz * cy, -T.maxR, T.maxF);
    // suelo bajo la nave: proa, centro y popa (tejados incluidos si va por encima)
    const hl = this.L * 0.4, ref = this.pos.y;
    const g = Math.max(-1, this.groundY(this.pos.x, this.pos.z, ref), this.groundY(this.pos.x + sy * hl, this.pos.z + cy * hl, ref), this.groundY(this.pos.x - sy * hl, this.pos.z - cy * hl, ref));
    const alt = this.pos.y - g;
    const vyT = driving ? ((up ? 1 : 0) - (down ? 1 : 0)) * T.climb : (alt > 0.15 ? -4 : 0);
    this.vy = damp(this.vy, vyT, 3, dt);
    this.pos.y += this.vy * dt;
    if (this.pos.y > g + T.ceil) { this.pos.y = g + T.ceil; this.vy = Math.min(this.vy, 0); }
    if (this.pos.y <= g) {
      if (this.vy < -5) this.sys.landFx(this, -this.vy * 0.4);
      this.pos.y = g; this.vy = Math.max(0, this.vy);
    }
    this.onGround = this.pos.y - g < 0.12;
    if (this.onGround && !driving) { this.vf = 0; }
    const tp = -clamp(this.vy / T.climb, -1, 1) * 0.22 + clamp(s / T.maxF, -0.3, 1) * 0.1;
    const tr = this.onGround ? 0 : clamp(-this.yawVel * 0.55, -0.6, 0.6);
    this.pitch = damp(this.pitch, this.onGround ? 0 : tp, 3.5, dt); this.roll = damp(this.roll, tr, 3.5, dt);
    this.air = !this.onGround;
    // polvo del propulsor al volar bajo
    if (this.pos.y - g < 4) { this.fxAcc += dt * (2 + Math.abs(s) * 0.4); const fx = this.sys.game.fx; while (this.fxAcc > 1 && fx) { this.fxAcc -= 1; fx.dustPuff(this.pos.x, g + 0.2, this.pos.z, 0.9); } }
  }

  /* ---------------- LANCHA ---------------- */
  updateBoat(dt, inp, driving) {
    const T = this.T, W = this.sys.world, t = W.time || 0, amp = this.sys.amp();
    const thr = driving ? inp.y : 0, st = driving ? inp.x : 0;
    let sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let vf = this.vx * sy + this.vz * cy, vl = this.vx * cy - this.vz * sy;
    let accel = 0;
    if (thr > 0.1) accel = vf < -0.4 ? T.brake : T.accel * Math.pow(Math.max(0, 1 - vf / T.maxF), 0.5) * thr;
    else if (thr < -0.1) accel = vf > 0.4 ? -T.brake : -T.accel * 0.55 * Math.max(0, 1 + vf / T.maxR) * -thr;
    vf += accel * dt;
    vf -= vf * (0.18 + 0.012 * Math.abs(vf)) * dt;                          // resistencia del agua: frenado suave
    vl *= Math.exp(-T.grip * dt);                                           // derrapa un poco en los giros
    // giro con inercia: la velocidad de giro busca su objetivo poco a poco (también gira despacio parada)
    this.steerS = damp(this.steerS, st, 5, dt);
    const sp = Math.min(1, Math.abs(vf) / 7);
    const targetYaw = -this.steerS * T.steer * (0.35 + 1.15 * sp) * (vf < -0.3 ? -1 : 1);
    this.yawVel = damp(this.yawVel, targetYaw, 2.6, dt);
    this.yaw += this.yawVel * dt;
    this.lastAccel = damp(this.lastAccel, accel, 4, dt);
    sy = Math.sin(this.yaw); cy = Math.cos(this.yaw);
    this.vx = sy * vf + cy * vl; this.vz = cy * vf - sy * vl; this.vf = vf;
    // CORRIENTE del escenario (la misma que arrastra los objetos flotantes) y deriva del oleaje
    // sin piloto la lancha queda FONDEADA donde se dejó (no se la lleva la corriente; solo se mece con las olas)
    if (!driving) { const k = Math.exp(-1.8 * dt); this.vx *= k; this.vz *= k; this.yawVel *= k; }
    const fl = this.sys.flow(this.pos.x, this.pos.z), fk = driving ? 0.7 : 0;
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += (this.vx + fl.x * fk) * dt; this.pos.z += (this.vz + fl.z * fk) * dt;
    // ORILLA: solo donde hay fondo; si la proa o la popa tocan, se queda en el agua y rebota suave
    const okAt = (x, z) => this.depthAt(x, z) >= T.minDepth;          // el borde del mapa lo marca collide (se desliza por él)
    const bowX = this.pos.x + sy * this.L * 0.45, bowZ = this.pos.z + cy * this.L * 0.45, stX = this.pos.x - sy * this.L * 0.45, stZ = this.pos.z - cy * this.L * 0.45;
    if (!okAt(bowX, bowZ) || !okAt(stX, stZ) || !okAt(this.pos.x, this.pos.z)) {
      // ¿se puede deslizar por la orilla en un solo eje?
      const tryX = okAt(this.pos.x, oz) && okAt(this.pos.x + sy * this.L * 0.45, oz + cy * this.L * 0.45);
      const tryZ = okAt(ox, this.pos.z) && okAt(ox + sy * this.L * 0.45, this.pos.z + cy * this.L * 0.45);
      if (tryX) { this.pos.z = oz; this.vz *= -0.2; }
      else if (tryZ) { this.pos.x = ox; this.vx *= -0.2; }
      else { this.pos.x = ox; this.pos.z = oz; this.vx *= -0.25; this.vz *= -0.25; }
      if (Math.abs(vf) > 5) this.sys.bump(this, Math.abs(vf));
      vf = this.vx * sy + this.vz * cy; this.vf = vf;
    }
    this.collide(ox, oz, W.waterY - 1.2, 3.2);
    // FLOTACIÓN sobre la superficie del agua que se ve (nivel de crecida + ondas)
    const surf = W.waterY + waveAt(this.pos.x, this.pos.z, t, amp);
    const target = surf - T.draft + Math.min(0.18, Math.abs(vf) * 0.012);   // al planear asoma un poco más
    this.bodyV += ((target - this.pos.y) * 26 - this.bodyV * 6) * dt;
    this.pos.y += this.bodyV * dt;
    if (Math.abs(this.pos.y - target) > 1.5) { this.pos.y = target; this.bodyV = 0; }    // crecida brusca: sin quedarse hundida
    // inclinación por las olas (pendiente de la superficie bajo proa/popa y babor/estribor), proa alta al planear y
    // balanceo hacia dentro de la curva
    const h = this.L * 0.45, ww = this.W * 0.5;
    const wb = waveAt(this.pos.x + sy * h, this.pos.z + cy * h, t, amp), ws = waveAt(this.pos.x - sy * h, this.pos.z - cy * h, t, amp);
    const wl = waveAt(this.pos.x + cy * ww, this.pos.z - sy * ww, t, amp), wr = waveAt(this.pos.x - cy * ww, this.pos.z + sy * ww, t, amp);
    const plane = -0.11 * Math.sin(Math.min(1, Math.abs(vf) / 11) * Math.PI * 0.85) * (vf > 0 ? 1 : 0.3);
    const tp = -Math.atan((wb - ws) / (2 * h)) * 4 + plane - this.lastAccel * 0.008 + Math.sin(t * 1.3 + this.pos.x * 0.1) * 0.012;
    const tr = Math.atan((wl - wr) / (2 * ww)) * 3 + this.yawVel * Math.min(1, Math.abs(vf) / 6) * 0.22 + Math.sin(t * 1.1 + this.pos.z * 0.1) * 0.015;
    this.pitch = damp(this.pitch, tp, 3.5, dt);
    this.roll = damp(this.roll, clamp(tr, -0.35, 0.35), 3, dt);
    // estela, espuma y salpicaduras
    this.updateWake(dt, surf, sy, cy);
    const fx = this.sys.game.fx, spd = Math.abs(vf);
    this.fxAcc += dt * (spd > 4 ? spd * 0.9 + Math.abs(this.yawVel) * spd * 1.6 + Math.max(0, this.lastAccel) * 1.5 : 0);
    while (this.fxAcc > 1 && fx) {
      this.fxAcc -= 1;
      const side = Math.random() < 0.5 ? 1 : -1;
      const bx = this.pos.x + sy * this.L * 0.3 + cy * ww * side, bz = this.pos.z + cy * this.L * 0.3 - sy * ww * side;
      fx.spray(bx, surf + 0.1, bz, cy * side * (1.5 + spd * 0.12) + this.vx * 0.3, 1.6 + spd * 0.12, -sy * side * (1.5 + spd * 0.12) + this.vz * 0.3, 0.8 + spd / 20);
    }
    this.rippleT = (this.rippleT || 0) - dt;
    if (this.rippleT <= 0 && spd > 1) { this.rippleT = 0.35; W.ripples && W.ripples.spawn(this.pos.x - sy * this.L * 0.5, surf + 0.04, this.pos.z - cy * this.L * 0.5, 1.2 + spd * 0.08, 1.2); }
    this.checkStuck(dt, driving);
  }

  makeWake() {
    const N = 48;
    this.wakeN = N; this.wakePts = []; this.wakeDist = 0;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 2 * 3), a = new Float32Array(N * 2), idx = [];
    for (let i = 0; i < N - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('alpha', new THREE.BufferAttribute(a, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'attribute float alpha; varying float vA; varying vec3 vW; void main(){ vA = alpha; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uTime; varying float vA; varying vec3 vW; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); } void main(){ float n = h(floor(vW.xz * 3.0 + uTime * 2.0)); float a = vA * (0.55 + 0.45 * n); gl_FragColor = vec4(vec3(0.93, 0.97, 1.0), a); }',
    });
    this.wake = new THREE.Mesh(geo, mat);
    this.wake.frustumCulled = false; this.wake.renderOrder = 2;
    this.sys.scene.add(this.wake);
  }
  updateWake(dt, surf, sy, cy) {
    const pts = this.wakePts, N = this.wakeN, spd = Math.abs(this.vf);
    const sx = this.pos.x - sy * this.L * 0.5, sz = this.pos.z - cy * this.L * 0.5;
    const last = pts[0];
    if (!last || Math.hypot(last.x - sx, last.z - sz) > 0.6) pts.unshift({ x: sx, z: sz, cx: cy, cz: -sy, a: Math.min(1, spd / 9), age: 0 });
    else { last.x = sx; last.z = sz; last.a = Math.max(last.a, Math.min(1, spd / 9)); }
    if (pts.length > N) pts.length = N;
    const P = this.wake.geometry.attributes.position, A = this.wake.geometry.attributes.alpha;
    const W = this.sys.world, t = W.time || 0, amp = this.sys.amp();
    for (let i = 0; i < N; i++) {
      const p = pts[Math.min(i, pts.length - 1)];
      if (!p) { A.setX(i * 2, 0); A.setX(i * 2 + 1, 0); continue; }
      p.age += dt / N;
      const fade = i < pts.length ? (1 - i / N) * p.a * Math.max(0, 1 - p.age * 1.4) : 0;
      const w = 0.45 + i * 0.09;                                            // la estela se abre hacia atrás
      const y = W.waterY + waveAt(p.x, p.z, t, amp) + 0.05;
      P.setXYZ(i * 2, p.x + p.cx * w, y, p.z + p.cz * w); P.setXYZ(i * 2 + 1, p.x - p.cx * w, y, p.z - p.cz * w);
      A.setX(i * 2, fade * 0.8); A.setX(i * 2 + 1, fade * 0.8);
    }
    P.needsUpdate = true; A.needsUpdate = true;
    this.wake.material.uniforms.uTime.value = t;
  }

  /* ---------------- COLISIONES con los sólidos del mundo (círculos en proa y popa contra cajas) ---------------- */
  collide(ox, oz, footY, top) {
    const W = this.sys.world, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), r = this.R * 0.95, off = this.L * 0.5 - r;
    let hit = 0;
    const air = this.T.kind === 'ship';
    for (let pass = 0; pass < 2; pass++) for (const s0 of [off, 0, -off]) {
      const cx = this.pos.x + sy * s0, cz = this.pos.z + cy * s0;
      const near = W.solidsNear(cx - r, cx + r, cz - r, cz + r, this.sys.tmp);
      for (const s of near) {
        if (s.y1 < footY + 0.55 || s.y0 > footY + top) continue;           // bordillos y tablones: se pasan por encima
        if (air && s.y1 - s.y0 > 200) continue;                           // la barrera de energía del borde de la isla (270 m de alto) solo frena a pie: la nave sobrevuela el abismo
        const px = clamp(cx, s.x0, s.x1), pz = clamp(cz, s.z0, s.z1);
        let dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-4) { // centro dentro de la caja: sale por el lado más cercano
          const e = [[cx - s.x0, -1, 0], [s.x1 - cx, 1, 0], [cz - s.z0, 0, -1], [s.z1 - cz, 0, 1]].sort((a, b) => a[0] - b[0])[0];
          dx = e[1]; dz = e[2]; d = 0;
          this.pos.x += dx * (e[0] + r); this.pos.z += dz * (e[0] + r);
        } else { dx /= d; dz /= d; this.pos.x += dx * (r - d); this.pos.z += dz * (r - d); }
        const vn = this.vx * dx + this.vz * dz;
        if (vn < 0) { this.vx -= dx * vn * 1.3; this.vz -= dz * vn * 1.3; hit = Math.max(hit, -vn); }
      }
    }
    // límites del mapa: se queda dentro del escenario
    const lim = MAP - this.L * 0.5;   // la proa tampoco sale del mapa
    if (Math.abs(this.pos.x) > lim) { this.pos.x = Math.sign(this.pos.x) * lim; if (this.vx * this.pos.x > 0) { this.vx *= -0.3; hit = Math.max(hit, 2); } }
    if (Math.abs(this.pos.z) > lim) { this.pos.z = Math.sign(this.pos.z) * lim; if (this.vz * this.pos.z > 0) { this.vz *= -0.3; hit = Math.max(hit, 2); } }
    if (hit > 0.5) {
      const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw);
      this.vf = this.vx * s2 + this.vz * c2;
      if (hit > 5) this.sys.bump(this, hit);
    }
  }

  // RECUPERACIÓN: volcado, atascado contra algo o varado; solo cuando hace falta
  checkStuck(dt, driving) {
    const upright = Math.abs(this.roll) < 1.0 && Math.abs(this.pitch) < 1.0;
    this.flipT = upright ? 0 : this.flipT + dt;
    if (this.flipT > 2) { this.recover(); return; }
    if (this.T.kind === 'plane' || this.T.kind === 'ship') { this.stuckT = 0; return; }
    if (this.type === 'boat' && this.depthAt(this.pos.x, this.pos.z) < this.T.minDepth * 0.6) { this.stuckT += dt; if (this.stuckT > 1.5) this.recover(); }
    else this.stuckT = 0;
  }
  recover() {
    const T = this.T, W = this.sys.world;
    this.vx = this.vz = this.vf = this.yawVel = 0; this.flipT = 0; this.stuckT = 0;
    if (this.T.kind === 'plane' || this.T.kind === 'ship') { this.thr = 0; this.vy = 0; this.pitch = 0; this.roll = 0; this.pos.y = this.groundY(this.pos.x, this.pos.z) + 0.1; return; }
    if (this.type === 'boat') {
      // al agua navegable más cercana
      let best = null;
      for (let r = 1; r <= 40 && !best; r += 1.5) for (let a = 0; a < 16; a++) {
        const x = this.pos.x + Math.cos(a / 16 * Math.PI * 2) * r, z = this.pos.z + Math.sin(a / 16 * Math.PI * 2) * r;
        if (this.depthAt(x, z) > T.minDepth + 0.3 && this.depthAt(x + 2, z) > T.minDepth && this.depthAt(x - 2, z) > T.minDepth && this.depthAt(x, z + 2) > T.minDepth && this.depthAt(x, z - 2) > T.minDepth) { best = [x, z]; break; }
      }
      if (best) { this.pos.x = best[0]; this.pos.z = best[1]; }
      else if (this.home) { this.pos.x = this.home.x; this.pos.z = this.home.z; }
    } else {
      // se endereza y, si está metido en algo, sale a un hueco libre cercano
      if (this.blockedAt(this.pos.x, this.pos.z)) {
        for (let r = 2; r <= 20; r += 2) { let ok = false; for (let a = 0; a < 12; a++) { const x = this.pos.x + Math.cos(a * 0.52) * r, z = this.pos.z + Math.sin(a * 0.52) * r; if (!this.blockedAt(x, z)) { this.pos.x = x; this.pos.z = z; ok = true; break; } } if (ok) break; }
      }
      this.pos.y = this.carGround() + 0.4; this.air = true; this.vy = 0;
    }
    this.pitch = 0; this.roll = 0;
    this.sys.game.fx && this.sys.game.fx.dustPuff(this.pos.x, this.pos.y + 0.5, this.pos.z, 1.5);
  }
  blockedAt(x, z, r = this.R || 1.4) {
    const W = this.sys.world, g = terrainH(x, z);
    return W.solidsNear(x - r, x + r, z - r, z + r, this.sys.tmp).some((s) => s.y1 > g + 0.55 && s.y0 < g + 2.2);
  }

  applyTransform() {
    const g = this.group;
    g.position.set(this.pos.x, this.pos.y + (this.T.kind === 'car' ? 0.02 : 0), this.pos.z);
    g.rotation.set(this.pitch, this.yaw, this.roll);
    if (this.body) this.body.position.y = this.T.kind === 'car' ? this.susp : 0;
  }
  // posición del asiento en el mundo
  seatWorld(out) {
    this.group.updateMatrixWorld(true);
    out.copy(this.seatLocal);
    if (this.body) out.y += this.body.position.y;
    return out.applyMatrix4(this.group.matrixWorld);
  }

  dispose() {
    this.sys.scene.remove(this.group);
    if (this.shield) { this.sys.scene.remove(this.shield); this.shield.material.dispose(); }
    if (this.beacon) { this.sys.scene.remove(this.beacon); this.beacon.material.map.dispose(); this.beacon.material.dispose(); }
    if (this.wake) { this.sys.scene.remove(this.wake); this.wake.geometry.dispose(); this.wake.material.dispose(); }
  }
}

// giro (en planta) del eje largo de un modelo
// caja por vértices (exacta también con la pieza girada)
function vertBox(obj) {
  const b = new THREE.Box3(), v = new THREE.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) b.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld)); });
  return b;
}
function longYaw(obj) {
  const v = new THREE.Vector3(); let n = 0, mx = 0, mz = 0; const pts = [];
  obj.updateMatrixWorld(true);
  obj.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position, st = Math.max(1, Math.floor(P.count / 3000)); for (let i = 0; i < P.count; i += st) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pts.push([v.x, v.z]); mx += v.x; mz += v.z; n++; } });
  mx /= n; mz /= n;
  let sxx = 0, szz = 0, sxz = 0; for (const [a, b] of pts) { sxx += (a - mx) ** 2; szz += (b - mz) ** 2; sxz += (a - mx) * (b - mz); }
  return 0.5 * Math.atan2(2 * sxz, sxx - szz);
}

/* ======================================================================
   SISTEMA: aparición por mundo, interacción, conducción, cámara y persistencia
   ====================================================================== */
export class Vehicles {
  constructor(game) {
    this.game = game; this.list = []; this.driving = null; this.tmp = []; this.flowOut = { x: 0, z: 0 }; this.seatV = new THREE.Vector3();
  }
  get world() { return this.game.world; }
  get scene() { return this.game.world.scene || this.game.scene; }
  amp() { const w = this.world.water; return w ? w.uniforms.uAmp.value : 1; }
  flow(x, z) {
    const W = this.world, sc = W.sc, o = this.flowOut; o.x = 0; o.z = 0;
    if (sc && sc.flowAt) sc.flowAt(x, z, W, o);
    return o;
  }
  // vehículos del mundo actual (los define el escenario: sc.vehicles = [{ type, x, z, ry }])
  setup() {
    this.dispose();
    const sc = this.world.sc, defs = (sc && sc.vehicles) || [];
    this.nDefs = 0; this.sync();
  }
  // vehículos que el escenario añade después de montarse (los modelos 3D llegan por carga diferida: nuevos3d.js)
  sync() {
    const sc = this.world.sc, defs = (sc && sc.vehicles) || [];
    for (; this.nDefs < defs.length; this.nDefs++) { const d = defs[this.nDefs]; const v = new Vehicle(this, d.type, d.x, d.z, d.ry); v.home = { x: d.x, z: d.z, ry: d.ry }; this.list.push(v); }
  }
  dispose() {
    if (this.driving) this.exit(true);
    for (const v of this.list) v.dispose();
    this.list = [];
    this.touchKey = null; this.syncTouch();
  }
  // algo que cae o rueda (punto y radio): si choca con el campo de un vehículo aparcado, destello y true
  shieldHit(x, y, z, r = 0) {
    for (const v of this.list) if (v.shieldContains(x, y, z, r)) {
      if (v.hitK < 0.5) this.game.fx && this.game.fx.dustPuff(x, y, z, 1);
      v.hitK = 1; return true;
    }
    return false;
  }
  nearest() {
    const p = this.game.player.pos;
    let best = null, bd = 1e9;
    for (const v of this.list) {
      if (!v.ready) continue;
      const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z) - Math.max(v.L, v.W) * 0.5;
      if (d < bd && Math.abs(v.pos.y - p.y) < 3.5) { bd = d; best = v; }
    }
    return best && bd < 3 ? best : null;
  }
  // texto de ayuda (null si no hay vehículo cerca)
  prompt(KEY) {
    if (this.driving) {
      const v = this.driving;
      return IS_TOUCH ? null : `${KEY('E', v.T.icon)} Bajar · W/S acelerar y frenar · A/D girar${v.T.kind === 'car' ? ' · Espacio freno de mano' : v.T.kind === 'plane' ? ' · Espacio subir · Mayús bajar' : v.T.kind === 'ship' ? ' · Espacio subir · Mayús bajar · Q/F de lado' : ''}`;
    }
    const v = this.nearest();
    return v && !IS_TOUCH ? `${KEY('E', v.T.icon)} PULSA E PARA CONDUCIR · ${v.T.label}` : null; // en táctil: botón propio
  }
  // E: subir o bajar (true si la tecla era para un vehículo)
  interact() {
    const g = this.game, p = g.player;
    if (g.state !== 'playing') return false;
    if (this.driving) { this.exit(); return true; }
    if (p.locked || p.scripted || p.rescueT > 0 || p.fly || g.arena.active) return false;
    const v = this.nearest();
    if (!v) return false;
    this.enter(v);
    return true;
  }
  enter(v) {
    const g = this.game, p = g.player, ch = g.chase;
    this.driving = v;
    p.driving = v; p.scripted = true;
    p.vx = p.vz = p.vy = 0;
    if (g.skills && g.skills.cancelAll) g.skills.cancelAll();
    if (g.weapons && g.weapons.out && g.weapons.holster) g.weapons.holster();   // guarda el arma
    this.camWas = { dist: ch.distTarget, aim: ch.aim };
    ch.distTarget = v.T.cam.dist; ch.aim = v.T.cam.aim; ch.vehicle = v; ch.manualT = 2;
    ch.yaw = v.yaw + Math.PI;
    this.riderModel = null;
    if (v.T.hideRider && p.model && p.model.root) p.model.root.visible = false;   // piloto dentro de la cabina
    g.fx && g.fx.dustPuff(v.pos.x, v.pos.y + 0.6, v.pos.z, 1);
  }
  // baja junto al vehículo en un sitio libre y seguro (en el agua, a tierra o a un muelle cercano si lo hay)
  exit(force = false) {
    const g = this.game, p = g.player, ch = g.chase, v = this.driving;
    if (!v) return;
    const spot = this.exitSpot(v) || (force ? { x: v.pos.x, z: v.pos.z, y: terrainH(v.pos.x, v.pos.z) } : null);
    if (v.T.kind === 'plane' && !force && (v.pos.y - terrainH(v.pos.x, v.pos.z) > 1.5 || v.vf > 6)) { g.floatAt && g.floatAt(p.pos, 2.2, 'Aterriza y frena para bajar', 'small'); return; }
    if (v.T.kind === 'ship' && !force && v.pos.y - Math.max(terrainH(v.pos.x, v.pos.z), v.groundY(v.pos.x, v.pos.z, v.pos.y)) > 2.2) { g.floatAt && g.floatAt(p.pos, 2.2, 'Aterriza para bajar', 'small'); return; }
    if (!spot) { g.floatAt && g.floatAt(p.pos, 2.2, 'No hay sitio para bajar aquí', 'small'); return; }
    this.driving = null;
    p.driving = null; p.scripted = false;
    p.pos.set(spot.x, spot.y + 0.05, spot.z); p.vy = 0; p.grounded = false; p.support = null; p.vx = p.vz = 0;
    p.facing = v.yaw;
    if (p.model) { p.model.root.rotation.x = 0; p.model.root.rotation.z = 0; if (v.T.hideRider) p.model.root.visible = true; }
    ch.vehicle = null;
    if (this.camWas) { ch.distTarget = this.camWas.dist; ch.aim = this.camWas.aim; this.camWas = null; }
    v.vx *= 0.3; v.vz *= 0.3;
  }
  exitSpot(v) {
    const W = this.world, sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const free = (x, z, y) => !W.solidsNear(x - 0.45, x + 0.45, z - 0.45, z + 0.45, this.tmp).some((s) => s.y1 > y + 0.5 && s.y0 < y + 1.8) && Math.abs(x) < 119 && Math.abs(z) < 119;
    const cands = [];
    const side = v.W * 0.5 + 0.9, back = v.L * 0.5 + 0.9;
    for (const r of [0, 1.2, 2.6, 4.2]) {
      cands.push([cy * (side + r), -sy * (side + r)], [-cy * (side + r), sy * (side + r)], [-sy * (back + r), -cy * (back + r)], [sy * (back + r), cy * (back + r)]);
    }
    let water = null;
    for (const [ox, oz] of cands) {
      const x = v.pos.x + ox, z = v.pos.z + oz, y = v.groundY(x, z, v.pos.y + 1);
      if (!free(x, z, y)) continue;
      const dry = !W.hasWater || y > W.waterY - 0.2;
      if (dry && Math.abs(y - v.pos.y) < 3.5) return { x, z, y };
      if (!water && v.type === 'boat') water = { x, z, y: Math.max(y, W.waterY - 0.6) };   // a nado junto a la lancha
    }
    if (v.type === 'boat') { // muelle o tierra un poco más lejos
      for (let r = 5; r <= 9; r += 1) for (let a = 0; a < 16; a++) {
        const x = v.pos.x + Math.cos(a * 0.39) * r, z = v.pos.z + Math.sin(a * 0.39) * r, y = v.groundY(x, z, W.waterY + 1.5);
        if (y > W.waterY - 0.1 && free(x, z, y)) return { x, z, y };
      }
    }
    return water;
  }
  // R mientras conduce: recuperar el vehículo (volcado, atascado o varado)
  recoverDriving() { if (!this.driving) return false; this.driving.recover(); return true; }

  // BOTONES TÁCTILES: «subir» al acercarse, y mientras se conduce los controles propios de cada vehículo
  syncTouch() {
    if (!IS_TOUCH) return;
    const g = this.game, p = g.player, v = this.driving;
    const can = g.state === 'playing' && (v || !(p.locked || p.scripted || p.rescueT > 0 || p.fly || (g.arena && g.arena.active)));
    const near = !can ? null : v || this.nearest();
    const key = near ? (v ? 'd:' : 'n:') + near.type : '';
    if (key === this.touchKey) return;
    this.touchKey = key;
    const root = document.getElementById('touch'), btn = document.getElementById('veh-btn');
    if (!root || !btn) return;
    const kind = v ? v.T.kind : '';
    root.classList.toggle('driving', !!v);
    root.classList.toggle('car', kind === 'car');
    root.classList.toggle('fly', kind === 'plane' || kind === 'ship');
    root.classList.toggle('strafe', kind === 'ship');
    btn.classList.toggle('on-screen', !!near);
    btn.classList.remove('down');
    if (near) { btn.querySelector('.vi').textContent = near.T.icon; btn.querySelector('.vt').textContent = v ? 'BAJAR' : 'SUBIR · ' + near.T.label.toUpperCase(); }
    // al cambiar de modo no queda ningún botón «pulsado»
    const t = g.input && g.input.touch;
    if (t) { t.jumpHeld = t.downHeld = t.leftHeld = t.rightHeld = false; t.sprint = false; const s = root.querySelector('.t-sprint'); if (s) s.classList.remove('on'); }
  }

  update(dt, inp) {
    this.sync();
    this.syncTouch();
    if (!this.list.length) return;
    const g = this.game, p = g.player;
    // en la arena del jefe o fuera del juego: nadie conduce y los vehículos se ocultan
    const hide = g.arena && g.arena.active;
    if (this.driving && (hide || g.state !== 'playing' || p.locked || (g.life && g.life.ko))) this.exit(true);
    const t = performance.now() / 1000;
    for (const v of this.list) {
      v.group.visible = !hide; if (v.wake) v.wake.visible = !hide;
      if (hide) { if (v.beacon) v.beacon.visible = false; v.shield.visible = false; continue; }
      v.update(dt, inp, v === this.driving);
      v.updateShield(dt, t);
      v.updateBeacon(v === this.driving, t, g.camera);
    }
    if (this.driving) this.seatRider(dt);
  }
  // el héroe en el asiento, sentado y con las manos al manillar / volante
  seatRider(dt) {
    const v = this.driving, p = this.game.player, m = p.model;
    if (!m || !v.ready) return;
    if (this.riderModel !== m) { this.riderModel = m; this.hipH = measureHip(m, p.H); }
    v.seatWorld(this.seatV);
    tmpE.set(v.pitch + (v.T.recline || 0), v.yaw, v.roll, 'YXZ');
    const off = tmpV.set(0, -this.hipH, 0).applyEuler(tmpE);
    p.pos.copy(this.seatV).add(off);
    p.facing = v.yaw; p.vy = 0; p.grounded = true;
  }
  // después de la animación del héroe (player.update): postura sentada
  poseRider(p) {
    const v = this.driving, m = p.model;
    if (!v || !m) return;
    m.root.position.copy(p.pos);
    m.root.rotation.order = 'YXZ';
    m.root.rotation.set(v.pitch + (v.T.recline || 0), v.yaw, v.roll);
    const B = m.bones, bt = m.boneTools, P = v.T.pose;
    if (!B || !bt) return;
    m.root.updateMatrixWorld(true);
    bt.rot(B.thigh_L, 1, 0, 0, P.thigh); bt.rot(B.thigh_R, 1, 0, 0, P.thigh);
    bt.rot(B.thigh_L, 0, 0, 1, -P.spread); bt.rot(B.thigh_R, 0, 0, 1, P.spread);
    m.root.updateMatrixWorld(true);
    bt.rot(B.shin_L, 1, 0, 0, P.shin); bt.rot(B.shin_R, 1, 0, 0, P.shin);
    bt.rot(B.upper_arm_L, 1, 0, 0, P.arm); bt.rot(B.upper_arm_R, 1, 0, 0, P.arm);
    m.root.updateMatrixWorld(true);
    bt.rot(B.forearm_L, 1, 0, 0, P.fore); bt.rot(B.forearm_R, 1, 0, 0, P.fore);
    // la cola (si la tiene) se recoge hacia atrás sobre el asiento: no cuelga por debajo del vehículo
    if (B.tail_1) { bt.rot(B.tail_1, 1, 0, 0, P.tail ?? 1.1); m.root.updateMatrixWorld(true); if (B.tail_2) bt.rot(B.tail_2, 1, 0, 0, 0.35); }
  }
  bump(v, hit) {
    const g = this.game;
    g.chase && g.chase.shake(Math.min(0.35, hit * 0.03));
    if (v.type === 'boat') g.fx && g.fx.splash(v.pos.x, this.world.waterY + 0.2, v.pos.z, 12, 1 + hit / 10);
    else g.fx && g.fx.dustPuff(v.pos.x, v.pos.y + 0.6, v.pos.z, 1.4);
  }
  landFx(v, impact) {
    const g = this.game, fx = g.fx;
    g.chase && g.chase.shake(Math.min(0.4, impact * 0.04));
    if (fx) for (let i = 0; i < 6; i++) fx.dustPuff(v.pos.x + (Math.random() - 0.5) * v.W, v.pos.y + 0.2, v.pos.z + (Math.random() - 0.5) * v.L, 1.4);
  }
}

// altura de la cadera del héroe sobre sus pies (para sentarlo en el asiento)
function measureHip(m, H) {
  const B = m.bones || {}, th = B.thigh_L || B.thigh_R;
  if (!th) return H * 0.5;
  m.root.updateMatrixWorld(true);
  const w = th.getWorldPosition(new THREE.Vector3());
  const h = (w.y - m.root.position.y) / Math.max(1e-3, m.root.scale.y || 1);
  return h > 0.2 && h < H ? h : H * 0.5;
}
