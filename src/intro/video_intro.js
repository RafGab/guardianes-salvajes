// INTRO CINEMATOGRÁFICA EN VÍDEO (nueva): monta los 9 vídeos originales de los héroes y el logo CATAC 7 en una sola
// secuencia con música (public/video/intro_catac7.mp4, generada con tools/intro/build.mjs).
// Mantiene la misma interfaz que la intro 3D anterior (CinematicIntro, en intro.js, que se conserva intacta):
// showGate(), play(), finish(skipped), active, playing y onDone. Para volver a la anterior: abrir el juego con ?intro=3d
const SRC = '/video/intro_catac7.mp4';
const END_HOLD_MS = 1300; // tiempo que se queda el logo final antes de pasar al juego

export class VideoIntro {
  constructor({ onDone } = {}) {
    this.onDone = onDone;
    this.active = false; this.playing = false;
    this.buildDom();
  }

  buildDom() {
    const el = document.createElement('div');
    el.id = 'intro';
    el.innerHTML = `<video id="intro-vid" playsinline webkit-playsinline preload="auto" disablepictureinpicture style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;display:block"></video>
      <div id="intro-gate" class="intro-gate"><div class="ig-dot"></div><div class="ig-txt">PULSA PARA COMENZAR</div><div class="ig-sub">🔊 con sonido</div></div>
      <button id="intro-skip" class="intro-skip" type="button">SALTAR ›</button>`;
    document.body.appendChild(el);
    this.el = el; this.vid = el.querySelector('#intro-vid');
    this.gate = el.querySelector('#intro-gate'); this.skipBtn = el.querySelector('#intro-skip');
    this.skipBtn.onclick = (e) => { e.stopPropagation(); this.finish(true); };
    this.onKey = (e) => { if (!this.playing) return; if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.finish(true); } };
    window.addEventListener('keydown', this.onKey);
    this.vid.addEventListener('ended', () => { if (this.playing) this.endT = setTimeout(() => this.finish(false), END_HOLD_MS); });
    this.vid.addEventListener('error', () => { if (this.playing) this.finish(true); }); // si el vídeo no carga, el juego sigue
  }

  load() { if (!this.vid.src) { this.vid.src = SRC; this.vid.load(); } }

  // Capa negra con «Pulsa para comenzar»; el primer gesto arranca la intro con sonido (requisito de los navegadores)
  showGate() {
    this.active = true;
    this.el.classList.add('show');
    this.gate.classList.add('show');
    this.load(); // el vídeo se va descargando mientras el jugador pulsa
    const go = (e) => {
      if (e && e.target === this.skipBtn) return;
      ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.removeEventListener(n, go, true));
      if (e && e.type === 'keydown' && e.code === 'Escape') { this.finish(true); return; }
      this.play();
    };
    ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.addEventListener(n, go, true));
  }

  async play() {
    this.active = true; this.playing = true;
    clearTimeout(this.endT);
    this.el.classList.remove('out');
    this.el.classList.add('show', 'playing');
    this.gate.classList.remove('show');
    let seen = false; try { seen = localStorage.getItem('catac7_intro_seen') === '1'; } catch (e) { /* */ }
    this.skipBtn.classList.add('show');
    this.skipBtn.classList.toggle('late', !seen);
    this.load();
    const v = this.vid;
    v.muted = false; v.volume = 1; v.currentTime = 0;
    try { await v.play(); } catch (e) {
      // sin permiso para el sonido: se reproduce en silencio antes que perder la intro
      try { v.muted = true; await v.play(); } catch (e2) { this.finish(true); }
    }
  }

  finish(skipped) {
    if (!this.active) return;
    this.playing = false; this.active = false;
    clearTimeout(this.endT);
    // el sonido se apaga con un fundido corto
    const v = this.vid, v0 = v.volume; let k = 0;
    const fade = setInterval(() => { k++; try { v.volume = Math.max(0, v0 * (1 - k / 8)); } catch (e) { /* */ } if (k >= 8) { clearInterval(fade); v.pause(); v.volume = 1; } }, 40);
    try { localStorage.setItem('catac7_intro_seen', '1'); } catch (e) { /* */ }
    this.el.classList.add('out');
    setTimeout(() => { if (this.active) return; this.el.classList.remove('show', 'playing', 'out'); this.skipBtn.classList.remove('show'); }, 900);
    if (this.onDone) this.onDone(skipped);
  }
}
