// VOLCÁN DE CENIZARA (modelo «VOLCAN_FANTASIA»): se coloca en el sitio del cono anterior y de su propia superficie se
// saca un mapa de alturas, para que el suelo de la física siga las rocas del modelo (sendero y borde del cráter incluidos).
import * as THREE from 'three';
import { propModel } from '../props.js';

const CELL = 0.6;

export function createVolcano({ x, z, y, h }) {
  const root = propModel('volcan_fantasia');
  if (!root) return null;
  const model = new THREE.Group();
  model.add(root);
  model.scale.setScalar(h);
  model.position.set(x, y, z);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model, true);
  const x0 = box.min.x, z0 = box.min.z;
  const nx = Math.ceil((box.max.x - x0) / CELL) + 1, nz = Math.ceil((box.max.z - z0) / CELL) + 1;
  const raw = new Float32Array(nx * nz).fill(-1e9);

  // altura máxima del modelo en cada celda (se proyecta cada triángulo desde arriba)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const put = (i, j, v) => { const k = j * nx + i; if (i >= 0 && j >= 0 && i < nx && j < nz && v > raw[k]) raw[k] = v; };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const n = idx ? idx.count : pos.count;
    for (let t = 0; t < n; t += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(o.matrixWorld));
      for (const v of [a, b, c]) put(Math.round((v.x - x0) / CELL), Math.round((v.z - z0) / CELL), v.y);
      const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(den) < 1e-9) continue;
      const i0 = Math.ceil((Math.min(a.x, b.x, c.x) - x0) / CELL), i1 = Math.floor((Math.max(a.x, b.x, c.x) - x0) / CELL);
      const j0 = Math.ceil((Math.min(a.z, b.z, c.z) - z0) / CELL), j1 = Math.floor((Math.max(a.z, b.z, c.z) - z0) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = x0 + i * CELL, pz = z0 + j * CELL;
        const u = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / den, v = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / den;
        if (u >= 0 && v >= 0 && u + v <= 1) put(i, j, u * a.y + v * b.y + (1 - u - v) * c.y);
      }
    }
  });
  // suavizado de las rendijas entre rocas, para poder andar sin engancharse
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let sum = 0, cnt = 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const v = raw[(j + dj) * nx + i + di];
      if (i + di >= 0 && i + di < nx && j + dj >= 0 && j + dj < nz && v > -1e8) { sum += v; cnt++; }
    }
    H[j * nx + i] = cnt > 12 ? sum / cnt : -1e9;
  }

  // altura de la superficie en (px, pz); -1e9 fuera del modelo
  const heightAt = (px, pz) => {
    const fx = (px - x0) / CELL, fz = (pz - z0) / CELL, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return -1e9;
    const u = fx - i, v = fz - j, h00 = H[j * nx + i], h10 = H[j * nx + i + 1], h01 = H[(j + 1) * nx + i], h11 = H[(j + 1) * nx + i + 1];
    if (Math.min(h00, h10, h01, h11) < -1e8) return Math.max(h00, h10, h01, h11);
    return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
  };

  // borde del cráter: el punto más alto de cada dirección (media) y el fondo en el centro
  let rimR = 0, rimY = 0;
  const N = 24;
  for (let k = 0; k < N; k++) {
    const ang = k / N * Math.PI * 2;
    let best = -1e9, br = 0;
    for (let r = 1; r < h * 0.4; r += 0.5) { const v = heightAt(x + Math.cos(ang) * r, z + Math.sin(ang) * r); if (v > best) { best = v; br = r; } }
    rimR += br / N; rimY += best / N;
  }
  const floor = heightAt(x, z);

  return { model, heightAt, rimR, rimY, floor, top: box.max.y };
}
