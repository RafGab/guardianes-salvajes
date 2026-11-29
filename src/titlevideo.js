// Vídeo de fondo de la pantalla de título: solo se reproduce mientras el título está a la vista
// (se pausa en el resto de pantallas, durante la intro, con la pestaña oculta o si el sistema pide menos movimiento).
export function initTitleVideo() {
  const scr = document.getElementById('title');
  const v = document.getElementById('title-video');
  if (!scr || !v) return;
  v.muted = true; v.defaultMuted = true; // requisito para la reproducción automática en móviles
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const introOn = () => !!document.getElementById('intro')?.classList.contains('show');
  const want = () => scr.classList.contains('show') && !document.hidden && !introOn() && !reduce.matches;
  const sync = () => {
    if (want()) { if (v.paused) v.play().catch(() => {}); } // si el navegador lo bloquea se reintenta con el primer toque
    else if (!v.paused) v.pause();
  };
  new MutationObserver(sync).observe(scr, { attributes: true, attributeFilter: ['class'] });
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
  sync();
}
