// Huecos que la consola reserva para Surco y ocultación del botón al desplazarse (Requirement 15.1 y 15.4).
// Viaja en la carga inicial: lo usan el lanzador estático (LazyAssistantDock) y el real (AssistantDock).
import { useEffect, useLayoutEffect, useState } from 'react';

/** Píldora de la cabecera (escritorio y tableta). Excluye el hueco de la barra, que también lleva el atributo. */
export const HEADER_SLOT = '[data-assistant-slot]:not([data-assistant-slot="actionbar"])';
/** Hueco de 48×48 a la derecha de la barra de acción fija de la consola en pantalla pequeña. */
export const BAR_SLOT = '[data-assistant-slot="actionbar"]';
/** Pantalla pequeña, el mismo corte que la consola. */
export const COMPACT_QUERY = '(max-width: 47.99rem)';

export interface AssistantSlots { header: HTMLElement | null; bar: HTMLElement | null }

/** Un hueco solo cuenta si se pinta (la consola puede ocultarlo por CSS según su ancho). */
const shown = (el: HTMLElement | null) => el && el.getClientRects().length > 0 ? el : null;

/**
 * Huecos de la consola. La barra de acción aparece cuando carga el escenario y cambia con el ancho, así que
 * se vigila el DOM de la consola en lugar de leerlos una sola vez.
 */
export function useAssistantSlots(host: HTMLElement | null): AssistantSlots {
  const [slots, setSlots] = useState<AssistantSlots>({ header: null, bar: null });
  // Antes de pintar: así el lanzador flotante no asoma un fotograma en móvil antes de pasar a la barra.
  useLayoutEffect(() => {
    if (!host) { setSlots({ header: null, bar: null }); return; }
    let frame = 0;
    const read = () => {
      frame = 0;
      const header = host.querySelector<HTMLElement>(HEADER_SLOT);
      const bar = shown(host.querySelector<HTMLElement>(BAR_SLOT));
      setSlots(prev => prev.header === header && prev.bar === bar ? prev : { header, bar });
    };
    read();
    const schedule = () => { if (!frame) frame = requestAnimationFrame(read); };
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
    mo?.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-assistant-slot', 'class', 'hidden'] });
    window.addEventListener('resize', schedule);
    return () => { mo?.disconnect(); window.removeEventListener('resize', schedule); if (frame) cancelAnimationFrame(frame); };
  }, [host]);
  return slots;
}

/** Tras este tiempo quieto, el botón vuelve aunque no se suba (Requirement 15.4). */
export const SCROLL_REST_MS = 1100;
/** Desplazamiento mínimo para decidir el sentido y no reaccionar al temblor del dedo. */
const SCROLL_SLOP = 6;

/**
 * true mientras la persona se desplaza hacia abajo. Escucha en fase de captura para cubrir también los
 * contenedores con scroll propio (cola, ficha), salvo el panel de Surco y la guía.
 */
export function useTuckOnScroll(enabled: boolean): boolean {
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    if (!enabled) { setTucked(false); return; }
    const last = new WeakMap<object, number>();
    let rest = 0;
    const onScroll = (e: Event) => {
      const target = e.target;
      const el = target instanceof Element ? target : document.scrollingElement;
      if (!el || (target instanceof Element && target.closest('.sv-panel, .tour-guide, .tour-overlay'))) return;
      const y = el.scrollTop;
      const prev = last.get(el);
      if (prev === undefined || Math.abs(y - prev) >= SCROLL_SLOP) last.set(el, y);
      if (prev === undefined) return;
      if (y - prev >= SCROLL_SLOP) setTucked(true);
      else if (prev - y >= SCROLL_SLOP) setTucked(false);
      window.clearTimeout(rest);
      rest = window.setTimeout(() => setTucked(false), SCROLL_REST_MS);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { document.removeEventListener('scroll', onScroll, { capture: true }); window.clearTimeout(rest); };
  }, [enabled]);
  return tucked;
}
