/*
  Respaldo de las apariciones con el scroll para navegadores sin animation-timeline (p. ej. Firefox).
  Con soporte nativo, el CSS de motion.css y finale.css lo hace todo y este script no hace nada.
  Solo actúa si puede: pone html.can-reveal (sin esa clase, nada queda oculto) y un único IntersectionObserver
  añade .is-in a cada [data-reveal] o [data-reveal-group] al entrar en vista; después deja de observarlo.
*/
const root = document.documentElement;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const native = typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()');

if (!reduce && !native && 'IntersectionObserver' in window) {
  const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal], [data-reveal-group]'));
  // Lo que ya está en pantalla al cargar (p. ej. al recargar a media página) se queda quieto, sin parpadeo.
  const vh = window.innerHeight;
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (r.top < vh && r.bottom > 0) el.classList.add('is-in', 'is-static');
  }
  root.classList.add('can-reveal');

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        // Un grupo (despedida, pie, ruta) arranca cuando se ve una parte suficiente: la secuencia va por umbrales.
        if (el.hasAttribute('data-reveal-group')) {
          const need = Math.min(entry.boundingClientRect.height, window.innerHeight) * 0.35;
          if (entry.intersectionRect.height < need) continue;
        }
        el.classList.add('is-in');
        io.unobserve(el);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: [0, 0.15, 0.35, 0.5] },
  );
  for (const el of targets) if (!el.classList.contains('is-in')) io.observe(el);
}

export {};
