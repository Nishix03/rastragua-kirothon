import { expect as baseExpect, test, type Page } from '@playwright/test';

// La guía de bienvenida se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } }); });

// Margen para máquinas cargadas: el arranque del navegador y la hidratación pueden tardar.
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

/** En pantalla pequeña el plano vive tras la pestaña «Plano» del selector (la vista inicial es la cola). */
async function showMap(page: Page) {
  const tab = page.getByRole('tablist', { name: 'Vista de la consola' }).getByRole('tab', { name: 'Plano' });
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  if (await tab.isVisible()) await tab.click();
}

test('fixture: abrir, seleccionar, programar, recargar y aislar una sesión nueva', async ({ page, browser, baseURL, isMobile }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Recorrido de persistencia local exclusivo del build fixture (PLAYWRIGHT_FIXTURE=1 lo activa contra un preview fixture externo).');
  await page.goto('/');
  // En pantalla pequeña no hay portada: la página ya abre en la consola, sin pasar por «Abrir escenario».
  if (!isMobile) {
    await page.getByRole('link', { name: 'Abrir escenario' }).click();
    await expect(page).toHaveURL(/#consola$/);
  }
  await expect(page.getByText('Escenario simulado · datos locales')).toBeVisible();
  const queue = page.getByRole('region', { name: 'Cola de parcelas' });
  const parcel = queue.getByRole('button', { name: /^Parcela 01/ });
  await parcel.click();
  await expect(parcel).toHaveAttribute('aria-pressed', 'true');
  const detail = page.getByRole('region', { name: 'Parcela 01', exact: true });
  await expect(detail.getByText('Agua acumulada en la parcela')).toBeVisible();
  await page.getByRole('button', { name: 'Programar inspección' }).click();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 01');
  await expect(parcel).toContainText('Programada');
  const session = await page.evaluate(() => localStorage.getItem('rastragua.sessionId'));
  expect(session).toMatch(/^[0-9a-f-]{36}$/);
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 01');
  await expect(parcel).toContainText('Programada');
  await expect(page.getByRole('button', { name: 'Programar inspección' })).toHaveCount(0);
  await expect(queue).toContainText('1 inspección programada');
  expect(await page.evaluate(() => localStorage.getItem('rastragua.sessionId'))).toBe(session);

  // Otra sesión en el mismo almacenamiento tampoco hereda la cola anterior.
  await page.evaluate(() => localStorage.removeItem('rastragua.sessionId'));
  await page.reload();
  await expect(queue).toContainText('0 inspecciones programadas');
  await expect(parcel).not.toContainText('Programada');
  expect(await page.evaluate(() => localStorage.getItem('rastragua.sessionId'))).not.toBe(session);

  const isolated = await browser.newContext({ baseURL });
  try {
    const fresh = await isolated.newPage();
    await fresh.goto('/#consola');
    await expect(fresh.getByRole('region', { name: 'Cola de parcelas' })).toContainText('0 inspecciones programadas');
    await expect(fresh.getByRole('button', { name: 'Programar inspección' })).toBeEnabled();
  } finally { await isolated.close(); }
});

test('el plano permite selección por teclado y no desborda la pantalla', async ({ page }) => {
  await page.goto('/#consola');
  await showMap(page);
  const plot = page.getByRole('group', { name: 'Plano de parcelas' }).getByRole('button', { name: /^Parcela 03/ });
  await plot.focus();
  await plot.press('Enter');
  await expect(page.getByRole('region', { name: 'Parcela 03', exact: true }).getByText('Sin señales de riesgo')).toBeVisible();
  // La cola (oculta tras su pestaña en móvil) refleja la misma selección.
  await expect(page.locator('[data-queue-id="p03"] .pc-item')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('el plano se recorre con flechas y la selección se confirma con Intro', async ({ page }) => {
  await page.goto('/#consola');
  await showMap(page);
  const map = page.getByRole('group', { name: 'Plano de parcelas' });
  const first = map.getByRole('button', { name: /^Parcela 01/ });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  const second = map.getByRole('button', { name: /^Parcela 02/ });
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('End');
  await expect(map.getByRole('button', { name: /^Parcela 03/ })).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Parcela 02', exact: true })).toBeVisible();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
});

test('en móvil la acción principal queda a mano tras elegir una parcela', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Barra de acción fija solo en anchos estrechos.');
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
  await page.goto('/#consola');
  await page.getByRole('region', { name: 'Cola de parcelas' }).getByRole('button', { name: /^Parcela 02/ }).click();
  const cta = page.getByRole('button', { name: 'Programar inspección' });
  await expect(cta).toHaveCount(1);
  await expect(cta).toBeInViewport();
  const box = await cta.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.y + box!.height).toBeGreaterThan(viewport.height - 120);
  await cta.click();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 02');
  await expect(page.getByRole('status')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('con movimiento reducido la confirmación aparece sin animación', async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#consola');
  await page.getByRole('button', { name: 'Programar inspección' }).click();
  // En móvil la ficha vive en la hoja inferior: se abre para ver el sello.
  const peek = page.getByRole('button', { name: /^Ficha:/ });
  if (await peek.isVisible()) await peek.click();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 01');
  const stamp = page.locator('.pc-stamp');
  await expect(stamp).toBeVisible();
  expect(await stamp.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await stamp.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
});

test('las capas de señales se apagan y encienden sobre el plano', async ({ page }) => {
  await page.goto('/#consola');
  await showMap(page);
  const layers = page.getByRole('group', { name: 'Capas de señales del plano' });
  const water = layers.getByRole('button', { name: /^Agua acumulada/ });
  await expect(water).toHaveAttribute('aria-pressed', 'true');
  const pool = page.locator('[data-plot-id="p01"] .pc-sig-water');
  await expect(pool).toHaveCSS('opacity', '1');
  await water.click();
  await expect(water).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => pool.evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(0.2);
  await water.click();
  await expect(water).toHaveAttribute('aria-pressed', 'true');
});

test('en escritorio la acción y la confirmación no tapan la ficha', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Comprobación de solape del panel lateral.');
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
  await page.goto('/#consola');
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const sheet = page.getByRole('region', { name: 'Parcela 01', exact: true });
  const overlap = async (selector: string) => {
    const a = await sheet.boundingBox();
    const b = await page.locator(selector).first().boundingBox();
    return Boolean(a && b && b.y < a.y + a.height && b.y + b.height > a.y && b.x < a.x + a.width && b.x + b.width > a.x);
  };
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await expect.poll(() => overlap('.pc-cta')).toBe(false);
  await page.getByRole('button', { name: 'Programar inspección' }).click();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 01');
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await expect.poll(() => overlap('.pc-status')).toBe(false);
});

test('en móvil la ficha se abre como hoja inferior sin salir del plano', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Hoja inferior solo en anchos estrechos.');
  await page.goto('/#consola');
  await showMap(page);
  // La barra de acción va pegada al borde inferior: el botón «Ficha» está a la vista sin desplazarse.
  const peek = page.getByRole('button', { name: /^Ficha:/ });
  await expect(peek).toHaveAttribute('aria-expanded', 'false');
  await expect(peek).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Parcela 01', exact: true })).toBeHidden();
  const plot = page.getByRole('group', { name: 'Plano de parcelas' }).getByRole('button', { name: /^Parcela 02/ });
  await plot.click();
  const detail = page.getByRole('region', { name: 'Parcela 02', exact: true });
  await expect(detail).toBeVisible();
  await expect(detail).toBeInViewport();
  await expect(peek).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Programar inspección' })).toHaveCount(1);
  await peek.focus();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(peek).toBeFocused();
  await peek.click();
  await expect(detail).toBeVisible();
  await expect(detail).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('con el dock de Surco abierto (≥ 1280 px) la consola cede sitio sin solaparse', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El dock que empuja solo existe en escritorio ancho.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#consola');
  const consoleBox = page.locator('.parcel-console');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  // El dock se monta en diferido y publica su modo al montarse: se espera a que esté listo antes de forzarlo.
  await expect(page.locator('[data-ready="true"]').first()).toBeAttached();
  await page.evaluate(() => { document.documentElement.dataset.surco = 'dock'; });
  await expect(consoleBox).toHaveClass(/is-docked/);
  const reserve = 28 * 16;
  await expect.poll(() => consoleBox.evaluate(el => Math.round(el.getBoundingClientRect().right))).toBeLessThanOrEqual(1440 - reserve);
  // El plano y la ficha siguen lado a lado.
  const map = await page.getByRole('region', { name: 'Plano de parcelas' }).boundingBox();
  const sheet = await page.getByRole('region', { name: 'Parcela 01', exact: true }).boundingBox();
  expect(sheet!.x).toBeGreaterThan(map!.x + map!.width - 1);
  await page.evaluate(() => { document.documentElement.dataset.surco = 'immersive'; });
  await expect(consoleBox).not.toHaveClass(/is-docked/);
});

test('las texturas esperan al reposo en móvil y a la vista del plano en escritorio', async ({ page, isMobile }) => {
  const requested: string[] = [];
  page.on('request', request => { if (request.url().includes('/field/')) requested.push(request.url()); });
  await page.goto('/');
  // En pantalla pequeña no hay portada: la consola abre en la vista «Cola» y el plano no está a la vista
  // hasta elegir «Plano». En escritorio el plano entra en vista al desplazarse desde la portada.
  if (isMobile) await expect(page.getByRole('tab', { name: 'Cola' })).toHaveAttribute('aria-selected', 'true');
  else await expect(page.getByRole('link', { name: /Abrir escenario/ }).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(400);
  expect(requested).toEqual([]);
  if (isMobile) {
    const panel = page.locator('.pc-panel--map');
    await expect(panel.locator('[data-plot-id="p01"] image')).toHaveAttribute('href', /parcela-maiz-anegada/);
    await expect(panel).toBeHidden();
    await expect(panel).toHaveAttribute('inert', '');
    await expect(panel.locator('.pc-field svg').first()).toHaveCSS('animation-play-state', 'paused');
    await showMap(page);
    await expect(panel).not.toHaveAttribute('inert', '');
  } else {
    await page.locator('#consola').scrollIntoViewIfNeeded();
    await page.locator('.pc-map').scrollIntoViewIfNeeded();
  }
  await expect.poll(() => requested.length).toBeGreaterThan(0);
  const size = isMobile ? '-256.webp' : '-512.webp';
  expect(requested.filter(url => url.includes('parcela-')).every(url => url.endsWith(size))).toBe(true);
  await expect(page.locator('[data-plot-id="p01"] image')).toHaveAttribute('href', /parcela-maiz-anegada/);
  await page.getByRole('group', { name: 'Capas de señales del plano' }).getByRole('button', { name: /^Agua/ }).click();
  await expect(page.locator('[data-plot-id="p01"] image')).toHaveAttribute('href', /parcela-maiz-\d+\.webp/);
  await expect(page.getByText('Esquema ilustrativo, sin escala geográfica', { exact: false })).toBeVisible();
});
