import type { Page } from '@playwright/test';

/**
 * PROVISIONAL hasta integrar la barra de la consola móvil (19.x): si la consola aún no reserva el hueco
 * `[data-assistant-slot="actionbar"]`, se añade uno de 48×48 a la derecha de su barra con la misma rejilla.
 * Con la consola nueva el hueco ya existe y esto no hace nada. Requiere la barra de acción en el DOM.
 */
export async function ensureBarSlot(page: Page) {
  await page.locator('.pc-action__row').first().waitFor({ state: 'attached' });
  await page.evaluate(() => {
    if (document.querySelector('[data-assistant-slot="actionbar"]')) return;
    const row = document.querySelector('.pc-action__row');
    if (!row) throw new Error('sin barra de acción');
    const style = document.createElement('style');
    style.textContent = `@media (max-width: 47.99rem) {
      .pc-side { grid-template-columns: minmax(0, 1fr) auto 48px !important;
        grid-template-areas: 'handle handle handle' 'sheet sheet sheet' 'error error error' 'status status status' 'peek cta slot' !important; }
      [data-assistant-slot="actionbar"] { grid-area: slot; width: 48px; height: 48px; align-self: center; } }`;
    document.head.append(style);
    const slot = document.createElement('div');
    slot.dataset.assistantSlot = 'actionbar';
    row.append(slot);
  });
}
