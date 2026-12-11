// Sintetiza la banda sonora épica de la intro (WAV estéreo 48 kHz) sincronizada con el montaje de build.mjs.
// Uso: node tools/intro/score.mjs <salida.wav> '<json con la línea de tiempo>'
import fs from 'node:fs';
const [out, tl] = [process.argv[2], JSON.parse(process.argv[3])];
const SR = 48000, T = tl.total, N = Math.ceil(T * SR);
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const add = (i, l, r = l) => { if (i >= 0 && i < N) { L[i] += l; R[i] += r; } };
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
const cuts = tl.cuts;            // instantes de cada corte (s)
const tLogo = tl.logo, tBurst = tl.burst; // inicio del logo y del estallido de Lion
// intensidad global 0..1 que crece a lo largo de la intro
const inten = (t) => 0.12 + 0.88 * Math.pow(clamp((t - 2) / (tBurst - 2), 0, 1), 1.35);

// 1) Drones y pad armónico (Dm – Bb – F – C – Dm … ) con lento barrido de brillo
const chords = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 60, 65, 69], [48, 55, 60, 64]];
const seg = 6.4;
{
  let lp = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const t = i / SR, ci = Math.floor(t / seg) % 4, cn = chords[ci], ph = (t % seg) / seg;
    const env = sm(0, 1.2, t % seg) * (1 - 0.35 * sm(0.8, 1, ph)); // respira en cada acorde
    const g = inten(t) * (t >= tLogo + 0.05 ? 1.2 : 1) * (t > tBurst - 0.15 && t < tLogo ? 0.15 : 1);
    let sl = 0, sr = 0;
    for (let k = 0; k < 4; k++) {
      const f = hz(cn[k]);
      for (const d of [-0.004, 0.004]) { // dos voces ligeramente desafinadas (ancho)
        const p = (t * f * (1 + d)) % 1, saw = p * 2 - 1;
        const cut = 0.02 + 0.10 * inten(t) + 0.03 * Math.sin(t * 0.4 + k); // filtro paso bajo de un polo
        const idx = k * 2 + (d > 0 ? 1 : 0); lp[idx] += (saw - lp[idx]) * cut;
        const v = lp[idx] * env * g * 0.075;
        if (d > 0) sr += v; else sl += v;
      }
    }
    const sub = Math.sin(2 * Math.PI * hz(cn[0] - 12) * t) * 0.16 * g * env; // sub-grave
    add(i, sl + sub, sr + sub);
  }
}

// 2) Truenos y lluvia en la apertura (0 – primer corte)
{
  const end = Math.ceil((cuts[0] + 1.2) * SR); let b = 0, r = 0;
  for (let i = 0; i < Math.min(end, N); i++) {
    const t = i / SR, fade = 1 - sm(cuts[0] - 0.2, cuts[0] + 1.2, t);
    b += (rnd() - b) * 0.012; r += (rnd() - r) * 0.5;
    const rumble = b * 4 * (0.5 + 0.5 * Math.sin(t * 3.1)) * fade * 0.5;
    add(i, rumble + r * 0.025 * fade, rumble - r * 0.025 * fade);
  }
}

// 3) Golpes: bombo/taiko grave, caja y platillo
const boom = (t0, amp = 1, len = 1.6, pitch = 52) => {
  const s = Math.floor(t0 * SR);
  for (let i = 0; i < len * SR; i++) {
    const t = i / SR, f = pitch * (1 + 2.2 * Math.exp(-t * 14));
    const v = (Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 2.6) + rnd() * 0.25 * Math.exp(-t * 30)) * amp * 0.55;
    add(s + i, v);
  }
};
const snare = (t0, amp = 1) => { const s = Math.floor(t0 * SR); let h = 0; for (let i = 0; i < 0.22 * SR; i++) { const t = i / SR, n = rnd(); h += (n - h) * 0.6; add(s + i, (n - h) * Math.exp(-t * 18) * amp * 0.18 + Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 22) * amp * 0.12); } };
const crash = (t0, amp = 1, len = 3.2) => { const s = Math.floor(t0 * SR); let h = 0; for (let i = 0; i < len * SR; i++) { const t = i / SR, n = rnd(); h += (n - h) * 0.85; add(s + i, (n - h) * Math.exp(-t * 1.5) * amp * 0.30, (rnd() - h) * Math.exp(-t * 1.5) * amp * 0.30); } };
const riser = (t0, t1, amp = 1) => { // barrido de ruido que sube hasta t1
  const s = Math.floor(t0 * SR), n = Math.floor((t1 - t0) * SR); let lp = 0;
  for (let i = 0; i < n; i++) { const k = i / n, c = 0.02 + 0.8 * k * k; lp += (rnd() - lp) * c; const v = lp * k * k * amp * 0.5 * (0.5 + 0.5 * Math.sin(i / SR * (6 + 40 * k))); add(s + i, v, -v * 0.6 + lp * k * 0.1); }
};
const swellRev = (t1, len = 1.1, amp = 0.6) => { const n = Math.floor(len * SR), s = Math.floor((t1 - len) * SR); let lp = 0; for (let i = 0; i < n; i++) { const k = i / n; lp += (rnd() - lp) * (0.05 + 0.5 * k); add(s + i, lp * k * k * amp * 0.4); } };

// pulso rítmico (corazón) desde el 2.º plano y aceleración hacia el clímax
let bt = cuts[1], beat = 0.75;
while (bt < tBurst - 0.2) {
  const k = inten(bt);
  boom(bt, 0.18 + 0.5 * k, 0.7, 48);
  if (k > 0.35 && beat > 0.4) boom(bt + beat * 0.5, 0.10 + 0.25 * k, 0.4, 56);
  if (k > 0.55) { snare(bt + beat * 0.5 + (k > 0.8 ? 0 : 0), 0.35 + 0.5 * k); }
  bt += beat; beat = Math.max(0.36, beat - 0.008);
}
// cortes: golpe sordo + swell inverso
cuts.forEach((c, idx) => { swellRev(c, 0.9, 0.35 + 0.1 * idx); boom(c, 0.35 + 0.05 * idx, 1.1, 46); });
// clímax: elevador, silencio breve, estallido blanco y logo
riser(tBurst - 5.2, tBurst, 1.0);
boom(tBurst, 1.35, 3.0, 40); crash(tBurst, 1.2, 4);
boom(tLogo + 0.0, 1.5, 3.2, 38); crash(tLogo, 1.0, 4.5);
// acorde final grandioso (Re mayor abierto con octavas) que se sostiene hasta el final
{
  const s = Math.floor(tLogo * SR), n = N - s, notes = [38, 50, 57, 62, 66, 69, 74, 78];
  for (let i = 0; i < n; i++) {
    const t = i / SR, env = sm(0, 0.12, t) * Math.exp(-t * 0.12) * (1 - sm(tl.total - tLogo - 2.0, tl.total - tLogo, t));
    let v = 0;
    for (const nn of notes) { const f = hz(nn); const p = (t * f) % 1, p2 = (t * f * 1.003) % 1; v += ((p * 2 - 1) + (p2 * 2 - 1)) * 0.5 * (nn > 60 ? 0.05 : 0.09) + Math.sin(2 * Math.PI * f * t) * 0.05; }
    add(s + i, v * env * 0.55, v * env * 0.55);
  }
}
// 4) normalización suave y escritura WAV 16 bit
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.89 / peak, buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * g * 1.15) * 32000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g * 1.15) * 32000), 46 + i * 4); }
fs.writeFileSync(out, buf);
console.log('wav', out, T.toFixed(2) + 's', 'pico', peak.toFixed(2));
