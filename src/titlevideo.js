// Vídeo cinematográfico de la pantalla de título: se reproduce UNA sola vez y termina en el logo de CATAC 7 fijo
// (sin bucle). Al volver más tarde al título se muestra directamente el logo final. Solo avanza mientras el título
// está a la vista (se pausa en otras pantallas, durante la intro o con la pestaña oculta) y no arranca hasta que el
// navegador puede reproducirlo de corrido, para que no haya tirones al empezar.
export function initTitleVideo() {
  const scr = document.getElementById('title');
  const v = document.getElementById('title-video');
  if (!scr || !v) return;
  v.muted = true; v.defaultMuted = true; v.loop = false; // muted: requisito para la reproducción automática en móviles
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let done = false; // la secuencia ya terminó: se queda en el logo
  let ready = v.readyState >= 4;
  let shownAt = 0; // momento en que se mostró el título: se deja un respiro para que termine el trabajo de cambio de pantalla
  const settled = () => performance.now() - shownAt > 400;
  const toEnd = () => { done = true; if (v.duration) v.currentTime = Math.max(0, v.duration - 0.05); v.pause(); };
  const introOn = () => !!document.getElementById('intro')?.classList.contains('show');
  const visible = () => scr.classList.contains('show') && !document.hidden && !introOn();
  const sync = () => {
    if (done) return;
    if (visible() && reduce.matches) { if (v.readyState >= 1) toEnd(); return; } // menos movimiento: directamente el logo
    if (visible() && ready && settled()) { if (v.paused) v.play().catch(() => {}); } // si el navegador lo bloquea se reintenta con el primer toque
    else if (!v.paused) v.pause();
  };
  v.addEventListener('ended', () => { done = true; }); // el último fotograma (el logo) queda en pantalla
  v.addEventListener('canplaythrough', () => { ready = true; sync(); });
  v.addEventListener('loadedmetadata', sync);
  // por si la red es muy lenta: empieza igualmente a los 4 s de estar en el título
  let waitT = null;
  const armWait = () => { if (!ready && !waitT && visible()) waitT = setTimeout(() => { ready = true; sync(); }, 4000); };
  let wasShown = false;
  new MutationObserver(() => {
    const on = scr.classList.contains('show');
    if (on && !wasShown) { shownAt = performance.now(); setTimeout(sync, 420); }
    wasShown = on; armWait(); sync();
  }).observe(scr, { attributes: true, attributeFilter: ['class'] });
  // la intro crea su capa más tarde: se vigila en cuanto aparece
  let introObs = null;
  const watchIntro = () => {
    const el = document.getElementById('intro');
    if (el && !introObs) { introObs = new MutationObserver(sync); introObs.observe(el, { attributes: true, attributeFilter: ['class'] }); sync(); }
  };
  if (!document.getElementById('intro')) new MutationObserver((_, o) => { watchIntro(); if (introObs) o.disconnect(); }).observe(document.body, { childList: true });
  else watchIntro();
  document.addEventListener('visibilitychange', sync);
  reduce.addEventListener?.('change', sync);
  window.addEventListener('pointerdown', sync, { passive: true });
  window.addEventListener('keydown', sync);
  if (scr.classList.contains('show')) { wasShown = true; shownAt = performance.now(); setTimeout(sync, 420); }
  armWait(); sync();
}
