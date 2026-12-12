/*
  Créditos (Requirement 13.1).

  El <dialog id="creditos"> vive en BaseLayout (CreditsPanel.astro), fuera de la isla React. Se abre:
  - con window CustomEvent('rastragua:credits'), que emite Configuración tras cerrarse (src/scripts/settings.ts);
  - con cualquier elemento [data-open-credits] (delegación en document, vale también para lo que pinte React después).

  Se cierra con Escape (cancel nativo), con el botón de cerrar o al pulsar el fondo. El foco vuelve a quien lo abrió;
  si ya no está visible, al primer engranaje de Configuración visible.
*/
import { CREDITS_EVENT } from './settings';

const dialog = document.getElementById('creditos') as HTMLDialogElement | null;

/** Un elemento al que tiene sentido devolver el foco: sigue en la página, se ve y no está inerte. */
const focusable = (el: HTMLElement | null): el is HTMLElement =>
  !!el && el.isConnected && el.offsetParent !== null && !el.closest('[inert]');

if (dialog && !dialog.dataset.ready) {
  dialog.dataset.ready = '1';
  let opener: HTMLElement | null = null;
  const sheet = dialog.querySelector<HTMLElement>('.credits__sheet');

  const prepare = () => {
    for (const img of dialog.querySelectorAll('img')) {
      img.loading = 'eager';
      void img.decode().catch(() => undefined);
    }
  };
  for (const trigger of document.querySelectorAll('[data-open-credits], [data-settings-credits]')) {
    trigger.addEventListener('pointerenter', prepare, { once: true });
    trigger.addEventListener('focus', prepare, { once: true });
  }

  const open = (trigger: HTMLElement | null) => {
    if (dialog.open) return;
    opener = trigger;
    dialog.showModal();
    // Siempre empieza por arriba, con el saludo a la vista.
    if (sheet && sheet.scrollTop) sheet.scrollTop = 0;
    if (trigger?.hasAttribute('data-open-credits')) trigger.setAttribute('aria-expanded', 'true');
  };

  // Desde Configuración: el diálogo de ajustes ya cerró y devolvió el foco a su engranaje, que pasa a ser el «opener».
  window.addEventListener(CREDITS_EVENT, () => {
    const active = document.activeElement;
    open(active instanceof HTMLElement && active !== document.body ? active : null);
  });

  document.addEventListener('click', (e) => {
    const trigger = (e.target as Element | null)?.closest<HTMLElement>('[data-open-credits]');
    if (!trigger) return;
    e.preventDefault();
    open(trigger);
  });

  dialog.addEventListener('close', () => {
    // aria-expanded solo lo llevan los disparadores propios; el engranaje de ajustes gestiona el suyo.
    if (opener?.hasAttribute('data-open-credits')) opener.setAttribute('aria-expanded', 'false');
    const target = focusable(opener)
      ? opener
      : Array.from(document.querySelectorAll<HTMLElement>('[data-open-settings]')).find(focusable);
    opener = null;
    target?.focus({ preventScroll: true });
  });

  // Clic en el fondo: el ::backdrop cuenta como clic sobre el propio <dialog>, fuera de su caja.
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    // Las activaciones por teclado llegan con coordenadas 0,0: no deben cerrar.
    if (!inside && (e.clientX !== 0 || e.clientY !== 0)) dialog.close();
  });

  dialog.querySelector('[data-credits-close]')?.addEventListener('click', () => dialog.close());
}
