import { expect as baseExpect, test, type Page } from '@playwright/test';

// Consola en pantalla pequeña (Requirement 16): selector Cola | Plano, ficha como hoja inferior,
// barra de acción fija, objetivos de 44 px y sin scroll horizontal a 320, 375 y 412 px.
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Disposición exclusiva de pantalla pequeña.');
  // La guía se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
  await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } });
});

const fixtureOnly = () => test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Controles visibles de la consola con un lado menor de 44 px (texto en línea y la regla del plano aparte). */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('.parcel-console');
    if (!root) return ['sin consola'];
    const controls = root.querySelectorAll<HTMLElement>('button, [role="tab"], a[href], .pc-plot__hit');
    const small: string[] = [];
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (Math.round(r.width) < 44 || Math.round(r.height) < 44) small.push(`${el.className || el.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return small;
  });
}

for (const width of [320, 375, 412]) {
  test(`a ${width} px: selector Cola | Plano, ficha como hoja, barra fija, 44 px y sin scroll horizontal`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const tabs = page.getByRole('tablist', { name: 'Vista de la consola' });
    await expect(tabs).toBeVisible();
    const cola = tabs.getByRole('tab', { name: 'Cola' });
    const plano = tabs.getByRole('tab', { name: 'Plano' });
    await expect(cola).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Cola' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Plano de parcelas' })).toBeHidden();
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await smallTargets(page)).toEqual([]);

    // «Escenario simulado» se lee entero en la cabecera compacta.
    const scope = page.locator('.pc-eyebrow__scope');
    expect(await scope.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    // Ninguna tarjeta de la cola deja salir su prioridad por el borde.
    expect(await page.locator('.pc-item').evaluateAll(els => els.every(el => {
      const card = el.getBoundingClientRect(), prio = el.querySelector('.pc-item__prio')!.getBoundingClientRect();
      return prio.right <= card.right + .5;
    }))).toBe(true);

    await plano.click();
    await expect(plano).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: 'Plano de parcelas' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Cola de parcelas' })).toBeHidden();
    // Las capas no se solapan ni recortan su nombre.
    const layers = await page.locator('.pc-layer').evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect(), label = el.querySelector<HTMLElement>('.pc-layer__label')!;
      return { left: r.left, right: r.right, clipped: label.scrollWidth > label.clientWidth + 1 };
    }));
    for (let k = 1; k < layers.length; k++) expect(layers[k].left).toBeGreaterThanOrEqual(layers[k - 1].right);
    expect(layers.every(l => !l.clipped)).toBe(true);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await smallTargets(page)).toEqual([]);

    // La barra inferior: nombre entero, «Programar inspección» a la vista y el hueco de Surco que no la tapa.
    const cta = page.getByRole('button', { name: 'Programar inspección' });
    await expect(cta).toHaveCount(1);
    await expect(cta).toBeInViewport();
    const name = page.locator('.pc-peek__name');
    expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const slot = page.locator('[data-assistant-slot="actionbar"]');
    const [ctaBox, slotBox] = [await cta.boundingBox(), await slot.boundingBox()];
    expect(Math.round(slotBox!.width)).toBe(48);
    expect(Math.round(slotBox!.height)).toBe(48);
    expect(slotBox!.x).toBeGreaterThanOrEqual(ctaBox!.x + ctaBox!.width);
    expect(ctaBox!.y + ctaBox!.height).toBeGreaterThan(800 - 120);
    const barH = await page.locator('.parcel-console').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--pc-actionbar-h')));
    const sideH = await page.locator('.pc-side').evaluate(el => el.getBoundingClientRect().height);
    expect(Math.abs(barH - sideH)).toBeLessThanOrEqual(1);

    // La ficha se abre como hoja inferior con las razones a la vista, sin pliegue.
    const peek = page.getByRole('button', { name: /^Ficha:/ });
    await peek.click();
    const sheet = page.getByRole('region', { name: 'Parcela 01', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Agua acumulada en la parcela')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /razones|Ocultar/ })).toBeHidden();
    await expect(cta).toBeInViewport();
    // La hoja no tapa la cabecera fija con el selector.
    // Si la cabecera aún no iba pegada (alerta de lluvia encima), la página la lleva a su sitio al abrir la hoja.
    await expect.poll(async () => {
      const tabsBox = await tabs.boundingBox(), sheetBox = await page.locator('.pc-side').boundingBox();
      return sheetBox!.y - (tabsBox!.y + tabsBox!.height);
    }).toBeGreaterThanOrEqual(-1);
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

test('flujo completo: elegir en Cola, ver en Plano, abrir la ficha, programar y recuperarlo al recargar', async ({ page }) => {
  fixtureOnly();
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: 'Vista de la consola' });
  const queue = page.getByRole('region', { name: 'Cola de parcelas' });
  const choice = queue.getByRole('button', { name: /^Parcela 02/ });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  // Elegir en la cola abre la hoja; se recoge para cambiar de vista.
  const peek = page.getByRole('button', { name: /^Ficha:/ });
  await expect(peek).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(peek).toHaveAttribute('aria-expanded', 'false');

  // La vista Plano conserva la parcela elegida.
  await tabs.getByRole('tab', { name: 'Plano' }).click();
  const plot = page.getByRole('group', { name: 'Plano de parcelas' }).getByRole('button', { name: /^Parcela 02/ });
  await expect(plot).toHaveAttribute('aria-pressed', 'true');
  await expect(tabs.getByRole('tab', { name: 'Plano' })).toContainText('P02');

  await peek.click();
  const sheet = page.getByRole('region', { name: 'Parcela 02', exact: true });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Por qué esta prioridad' })).toBeVisible();

  const cta = page.getByRole('button', { name: 'Programar inspección' });
  await expect(cta).toHaveCount(1);
  await cta.click();
  await expect(page.getByRole('status').filter({ hasText: 'Programada' })).toContainText('Programada · Parcela 02');
  await expect(page.getByRole('button', { name: 'Programar inspección' })).toHaveCount(0);
  await expect(page.locator('.pc-head__count')).toContainText('1/3');

  await page.reload();
  await expect(tabs.getByRole('tab', { name: 'Cola' })).toHaveAttribute('aria-selected', 'true');
  await expect(queue.getByRole('button', { name: /^Parcela 02/ })).toContainText('Programada');
  await queue.getByRole('button', { name: /^Parcela 02/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Programada' })).toContainText('Programada · Parcela 02');
  await expect(page.getByRole('button', { name: 'Programar inspección' })).toHaveCount(0);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('el selector se maneja con flechas, Inicio y Fin y lleva el foco a la pestaña activa', async ({ page }) => {
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: 'Vista de la consola' });
  const cola = tabs.getByRole('tab', { name: 'Cola' });
  const plano = tabs.getByRole('tab', { name: 'Plano' });
  await expect(cola).toHaveAttribute('tabindex', '0');
  await expect(plano).toHaveAttribute('tabindex', '-1');
  await cola.focus();
  await page.keyboard.press('ArrowRight');
  await expect(plano).toBeFocused();
  await expect(plano).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Plano' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(cola).toBeFocused();
  await page.keyboard.press('End');
  await expect(plano).toBeFocused();
  await page.keyboard.press('Home');
  await expect(cola).toBeFocused();
  await expect(cola).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(plano).toHaveAttribute('aria-selected', 'true');
});

test('la ficha permite ubicar la parcela y regresar a la cola sin perderla', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.goto('/#consola');
  await page.getByRole('button', { name: /^Parcela 02/ }).first().click();
  await page.getByRole('button', { name: 'Ubicar en el plano' }).click();
  const map = page.getByRole('tab', { name: 'Plano' });
  await expect(map).toHaveAttribute('aria-selected', 'true');
  await expect(map).toContainText('P02');
  await page.getByRole('group', { name: 'Plano de parcelas' }).getByRole('button', { name: /^Parcela 02/ }).click();
  await page.getByRole('button', { name: 'Volver a la cola' }).click();
  await expect(page.getByRole('tab', { name: 'Cola' })).toHaveAttribute('aria-selected', 'true');
});

test('las pestañas recogen la ficha sin perder la parcela ni bloquear el plano', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 780 });
  await page.goto('/#consola');
  const tabs = page.getByRole('tablist', { name: 'Vista de la consola' });
  await page.locator('.pc-item').filter({ hasText: 'Parcela 02' }).first().tap();
  const peek = page.locator('.pc-peek');
  await expect(peek).toContainText('Cerrar ficha');
  await page.locator('.pc-side .pc-sheet').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await tabs.getByRole('tab', { name: 'Plano' }).tap();
  await expect(peek).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.pc-panel--map')).toBeInViewport();
  await expect(peek).toContainText('Parcela 02');
  await peek.tap();
  await expect(page.locator('.pc-sheet__title')).toBeInViewport();
  await tabs.getByRole('tab', { name: 'Cola' }).tap();
  await expect(peek).toHaveAttribute('aria-expanded', 'false');
  await peek.tap();
  await page.getByText('Cerrar ficha', { exact: true }).tap();
  await expect(peek).toHaveAttribute('aria-expanded', 'false');
});
