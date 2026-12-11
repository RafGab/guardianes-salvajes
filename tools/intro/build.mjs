// Monta la INTRO CINEMATOGRÁFICA a partir de los 9 vídeos originales (que no se tocan) y sintetiza su banda sonora.
// Uso: node tools/intro/build.mjs "<carpeta de vídeos>" <salida.mp4>
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
const [dir, out] = [process.argv[2], process.argv[3]];
const V = (n) => path.join(dir, n);
// Guion de planos: [archivo, inicio, duración, transición de ENTRADA, duración de la transición]
const SHOTS = [
  ['WhatsApp Video 2026-11-29 at 12.52.42.mp4', 0.0, 3.0, null, 0],       // apertura: ciudad en ruinas, lluvia y rayos (sin logo aún)
  ['BOBCAT_VIDEO.mp4', 1.0, 5.5, 'fadeblack', 0.7],                        // eclipse y mirada: misterio
  ['OTTER_VIDEO.mp4', 2.0, 6.0, 'dissolve', 0.6],                          // portal submarino
  ['FENNEC_VIDEO.mp4', 1.5, 6.4, 'dissolve', 0.5],                         // dunas: primera acción
  ['FOX_WHITE_VIDEO.mp4', 1.5, 6.5, 'dissolve', 0.6],                      // aurora y colas elementales
  ['EAGLE_VIDEO.mp4', 0.5, 5.0, 'fadeblack', 0.4],                         // tormenta: alas abiertas
  ['JAGLION_VIDEO.mp4', 2.0, 6.0, 'dissolve', 0.4],                        // cueva: bola de fuego
  ['KOMODO_VIDEO.mp4', 1.0, 5.5, 'dissolve', 0.4],                         // volcán en erupción
  ['LION_WHITE_VIDEO.mp4', 1.5, 6.43, 'dissolve', 0.45],                   // cósmico: estallido de energía (termina en blanco)
  ['WhatsApp Video 2026-11-29 at 12.52.42.mp4', 3.3, 4.63, 'fadewhite', 0.5], // el logo CATAC 7 emerge entre explosiones
];
const HOLD = 1.6; // el último fotograma (logo) se mantiene antes de entregar al juego
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intro-'));
const args = ['-y', '-v', 'error'];
SHOTS.forEach(([f, ss, d]) => args.push('-ss', String(ss), '-t', String(d), '-i', V(f)));
// línea de tiempo (instantes de cada plano en el montaje final)
const starts = []; let acc = 0;
SHOTS.forEach(([, , d, , tr], i) => { const s = i === 0 ? 0 : acc - tr; starts.push(s); acc = s + d; });
const total = acc + HOLD;
const cuts = starts.slice(1), tLogo = starts[starts.length - 1], tBurst = tLogo - 0.5;
const wav = path.join(tmp, 'score.wav');
execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'score.mjs'), wav, JSON.stringify({ total, cuts, logo: tLogo, burst: tBurst })], { stdio: 'inherit' });
args.push('-i', wav);
let fc = '';
SHOTS.forEach((_, i) => {
  fc += `[${i}:v]fps=24,scale=1280:720:flags=lanczos,setsar=1,format=yuv420p,setpts=PTS-STARTPTS[v${i}];`;
  fc += `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,volume=0.55[a${i}];`;
});
let vl = 'v0', al = 'a0', len = SHOTS[0][2];
for (let i = 1; i < SHOTS.length; i++) {
  const [, , d, tr, td] = SHOTS[i], off = (len - td).toFixed(3);
  fc += `[${vl}][v${i}]xfade=transition=${tr}:duration=${td}:offset=${off}[x${i}];`;
  fc += `[${al}][a${i}]acrossfade=d=${td}:c1=tri:c2=tri[y${i}];`;
  vl = `x${i}`; al = `y${i}`; len = len + d - td;
}
// acabado común: viñeta y grano muy suaves (no tocan los colores de los personajes), fundido inicial y mantenimiento del logo
fc += `[${vl}]vignette=PI/7,noise=alls=3:allf=t,fade=t=in:st=0:d=0.8,tpad=stop_mode=clone:stop_duration=${HOLD}[vout];`;
const mus = SHOTS.length;
fc += `[${al}]apad=pad_dur=${HOLD + 1}[ao];[ao][${mus}:a]amix=inputs=2:normalize=0:weights=1 1.0,alimiter=limit=0.95,afade=t=in:st=0:d=0.6[aout]`;
args.push('-filter_complex', fc, '-map', '[vout]', '-map', '[aout]', '-t', total.toFixed(3),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-maxrate', '3200k', '-bufsize', '6400k', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '48',
  '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('intro', out, total.toFixed(2) + 's', 'cortes', cuts.map((c) => c.toFixed(1)).join(' '));
