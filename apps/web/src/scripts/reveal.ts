// Los gestos terminan a su propio ritmo, aunque la persona deje de desplazarse.
const root = document.documentElement;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  const intro = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-in');
      intro.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -4% 0px' });
  root.classList.add('can-reveal');
  document.querySelectorAll('[data-reveal], [data-reveal-group], #consola').forEach(el => intro.observe(el));

  const ambient = new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle('motion-off', !entry.isIntersecting);
  });
  document.querySelectorAll('.tide, .rain, .hero').forEach(el => ambient.observe(el));
  const sync = () => root.classList.toggle('motion-off', document.hidden);
  document.addEventListener('visibilitychange', sync);
  sync();
}
export {};
