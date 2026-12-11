// Coreografía opcional con Web Animations API. Todo es un realce: si no hay soporte,
// si el usuario pide menos movimiento o el destino no está en pantalla, no se anima nada
// y la interfaz ya muestra su estado final.

export function prefersReducedMotion(): boolean {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canAnimate(element: Element | null | undefined): element is HTMLElement | SVGElement {
  return Boolean(element) && typeof (element as HTMLElement).animate === 'function' && !prefersReducedMotion();
}

function onScreen(rect: DOMRect): boolean {
  return rect.width > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
}

/** Primer destino visible de la lista. */
export function firstOnScreen(candidates: (Element | null | undefined)[]): Element | null {
  for (const candidate of candidates) if (candidate && onScreen(candidate.getBoundingClientRect())) return candidate;
  return null;
}

/**
 * Hace viajar una ficha («sello») desde la confirmación hasta la cola o el plano, en arco.
 * Al llegar, el destino da un pequeño golpe de tinta.
 */
export function flyToken(from: Element | null, to: Element | null, host: HTMLElement | null): void {
  if (!from || !to || !host || !canAnimate(host)) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!onScreen(a) || !onScreen(b)) return;
  const token = document.createElement('span');
  token.className = 'pc-token';
  token.setAttribute('aria-hidden', 'true');
  // Check propio en SVG (las fuentes de la marca no traen «✓»).
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.6');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  token.append(svg);
  const startX = a.left + Math.min(a.width, 64) / 2 + 8;
  const startY = a.top + a.height / 2;
  token.style.left = `${startX}px`;
  token.style.top = `${startY}px`;
  host.append(token);
  const dx = b.left + b.width / 2 - startX;
  const dy = b.top + b.height / 2 - startY;
  const lift = Math.min(160, 60 + Math.abs(dy) * 0.25);
  const animation = token.animate([
    { transform: 'translate(-50%, -50%) scale(.4) rotate(-20deg)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(1.08) rotate(-8deg)', opacity: 1, offset: 0.18 },
    { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% + ${dy * 0.5 - lift}px)) scale(1) rotate(4deg)`, opacity: 1, offset: 0.58 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.42) rotate(0deg)`, opacity: 0.15 },
  ], { duration: 980, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' });
  const land = () => {
    token.remove();
    if (canAnimate(to)) to.animate([
      { transform: 'scale(1)' }, { transform: 'scale(1.32)', offset: 0.35 }, { transform: 'scale(.94)', offset: 0.7 }, { transform: 'scale(1)' },
    ], { duration: 520, easing: 'ease-out' });
  };
  animation.finished.then(land, () => token.remove());
}
