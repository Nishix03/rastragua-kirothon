import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ensureBarSlot } from './surco-slot';

// La guía de bienvenida se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } }); });

// Surco sobre la consola real. Los recorridos que programan usan el build fixture (PLAYWRIGHT_FIXTURE=1 contra un preview externo).
const programs = () => test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
const LAUNCHER = 'Abrir Surco, asistente simulado';

/** Surco se carga en diferido: el lanzador real lleva data-ready="true"; el estático, no. */
function realLauncher(page: Page) {
  return page.getByRole('button', { name: LAUNCHER }).and(page.locator('[data-ready="true"]'));
}

async function openSurco(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await expect(realLauncher(page)).toBeVisible();
  await realLauncher(page).click();
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await expect(dialog).toBeVisible();
  return dialog;
}
async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Escribe a Surco' }).fill(text);
  await page.keyboard.press('Enter');
}

/** En pantalla pequeña la hoja baja a la franja tras programar: el resultado se lee ahí y en la cola. */
async function expectScheduled(page: Page, isMobile: boolean) {
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  if (isMobile) await expect(dialog.locator('.sv-peekbar')).toContainText('Programada · P01');
  else {
    await expect(dialog.getByText('Programada · Parcela 01')).toBeVisible();
    await expect(dialog.getByText(/Registrada a las \d{2}:\d{2}/)).toBeVisible();
  }
}

test('propone, pide confirmación y programa en la consola real', async ({ page, isMobile }) => {
  programs();
  const dialog = await openSurco(page);
  await expect(dialog.getByText('Asistente simulado').first()).toBeVisible();
  // En móvil el foco va a la hoja (no al campo) para que el teclado no tape la consola al abrir.
  if (isMobile) await expect(dialog).toBeFocused();
  else await expect(page.getByRole('textbox', { name: 'Escribe a Surco' })).toBeFocused();
  const queue = page.getByRole('region', { name: 'Cola de parcelas' });
  await expect(queue).toContainText('0 inspecciones programadas');

  await dialog.getByRole('button', { name: 'Programa la inspección de la parcela más urgente' }).click();
  await expect(dialog.getByText('Procedimiento')).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Confirmar y programar' });
  // La tarjeta que pide acción queda a la vista sin desplazar a mano.
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Programar inspección', exact: true })).toHaveCount(1);
  await expect(queue).toContainText('0 inspecciones programadas');

  await confirm.click();
  await expectScheduled(page, isMobile);
  await expect(queue).toContainText('1 inspección programada');
  await expect(queue.getByRole('button', { name: /^Parcela 01/ })).toContainText('Programada');
});

test('la confirmación sigue a la conversación aunque el historial sea largo', async ({ page }) => {
  programs();
  const dialog = await openSurco(page);
  await ask(page, '¿Por qué P01 es alta?');
  await expect(dialog.getByText(/Según las observaciones de P01/)).toBeVisible();
  await ask(page, 'Compara P01 y P02');
  await expect(dialog.getByText(/P01 va antes en la cola/).first()).toBeVisible();
  await ask(page, 'Programa la inspección de la parcela más urgente');
  await expect(dialog.getByRole('button', { name: 'Confirmar y programar' })).toBeInViewport({ ratio: 1 });
});

test('error de registro con «Reintentar»', async ({ page, isMobile }) => {
  programs();
  // El primer intento de guardar la inspección falla, como un fallo de almacenamiento del fixture.
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    let failed = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!failed && String(key).startsWith('rastragua.inspections.')) { failed = true; throw new Error('cuota'); }
      return original.call(this, key, value);
    };
  });
  const dialog = await openSurco(page);
  await ask(page, 'Programa P01');
  await dialog.getByRole('button', { name: 'Confirmar y programar' }).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('No se confirmó la inspección de Parcela 01.');
  await alert.getByRole('button', { name: 'Reintentar' }).click();
  await expectScheduled(page, isMobile);
  await expect(page.getByRole('region', { name: 'Cola de parcelas' })).toContainText('1 inspección programada');
});

test('Escape devuelve el foco a quien abrió el panel', async ({ page, isMobile }) => {
  await page.goto('/#consola');
  // En móvil no hay píldora en la cabecera: Surco abre desde el botón de la barra de acción.
  if (isMobile) {
    await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
    await ensureBarSlot(page);
  }
  const launcher = isMobile ? realLauncher(page).and(page.locator('.sv-launcher--bar')) : realLauncher(page);
  await expect(launcher).toBeVisible();
  await launcher.click();
  await expect(page.getByRole('dialog', { name: 'Surco' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Surco' })).toHaveCount(0);
  await expect(launcher).toBeFocused();
  if (isMobile) return;

  const pill = page.getByRole('button', { name: /Pregúntale a Surco\s*, abrir desde la cabecera/ });
  await pill.scrollIntoViewIfNeeded();
  await pill.click();
  await expect(page.getByRole('dialog', { name: 'Surco' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Surco' })).toHaveCount(0);
  await expect(pill).toBeFocused();
});

test.describe('Primera carga sin caché', () => {
  // El service worker no debe resolver la descarga que simulamos como lenta.
  test.use({ serviceWorkers: 'block' });
  test('el lanzador estático abre el panel aunque su chunk aún no haya llegado', async ({ page, isMobile }) => {
    // Retrasa el chunk del asistente para tocar el lanzador estático antes de que el real esté listo.
    let release!: () => void;
    const untilClick = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/_astro\/AssistantDock[^/]*\.js$/, async route => { await untilClick; await route.continue(); });
    await page.goto('/#consola', { waitUntil: 'domcontentloaded' });
    const still = page.getByRole('button', { name: LAUNCHER }).and(page.locator(':not([data-ready])'));
    await expect(still).toBeVisible();
    try { await still.click(); } finally { release(); }
    await expect(page.getByRole('dialog', { name: 'Surco' })).toBeVisible();
    // En móvil el foco va a la hoja (no al campo) para que el teclado no tape la consola al abrir.
    if (isMobile) await expect(page.getByRole('dialog', { name: 'Surco' })).toBeFocused();
    else await expect(page.getByRole('textbox', { name: 'Escribe a Surco' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(realLauncher(page)).toBeFocused();
  });
});

test('html[data-surco] y --surco-dock-w reflejan el estado del panel', async ({ page, isMobile }) => {
  const dialog = await openSurco(page);
  const state = () => page.evaluate(() => [document.documentElement.dataset.surco, getComputedStyle(document.documentElement).getPropertyValue('--surco-dock-w').trim()]);
  if (isMobile) expect((await state())[0]).toBe('sheet');
  else {
    expect((await state())[0]).toBe('dock');
    expect((await state())[1]).not.toBe('');
    await dialog.getByRole('button', { name: 'Ampliar el asistente' }).click();
    expect((await state())[0]).toBe('immersive');
  }
  await page.keyboard.press('Escape');
  await expect.poll(state).toEqual(['closed', '']);
});

test('el parte de lluvia cede espacio al abrir el dock de Surco', async ({ page, isMobile }) => {
  test.skip(isMobile, 'En móvil Surco abre una hoja inferior.');
  await page.setViewportSize({ width: 1632, height: 960 });
  await page.goto('/#consola');

  const rain = page.getByRole('region', { name: 'Parte de lluvia' });
  const console = page.locator('.parcel-console');
  await expect(rain).toBeVisible();
  const initial = (await rain.boundingBox())!;
  await realLauncher(page).click();
  const surco = page.getByRole('dialog', { name: 'Surco' });
  await expect(surco).toBeVisible();

  await expect.poll(async () => {
    const [weatherBox, consoleBox, surcoBox] = await Promise.all([rain.boundingBox(), console.boundingBox(), surco.boundingBox()]);
    if (!weatherBox || !consoleBox || !surcoBox) return false;
    return Math.abs(weatherBox.x - consoleBox.x) < 1
      && Math.abs(weatherBox.width - consoleBox.width) < 1
      && weatherBox.x + weatherBox.width < surcoBox.x;
  }).toBe(true);

  await page.keyboard.press('Escape');
  await expect(surco).toHaveCount(0);
  await expect.poll(async () => {
    const weatherBox = await rain.boundingBox();
    return weatherBox && Math.abs(weatherBox.x - initial.x) < 1 && Math.abs(weatherBox.width - initial.width) < 1;
  }).toBe(true);
});

test('sin infracciones de accesibilidad con el panel abierto', async ({ page }) => {
  const dialog = await openSurco(page);
  await ask(page, '¿Por qué P01 es alta?');
  await expect(dialog.getByText(/Según las observaciones de P01/)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include('.sv-root').analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('el chat se arrastra por la cabecera, permanece visible y vuelve al lateral', async ({ page, isMobile }) => {
  test.skip(isMobile, 'En móvil se arrastra la hoja verticalmente.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openSurco(page);
  const name = dialog.locator('.sv-head__name');
  const original = (await dialog.boundingBox())!;
  const move = async (x: number, y: number) => {
    await name.hover();
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  };
  await move(2, 2);
  const moved = (await dialog.boundingBox())!;
  expect(moved.x).toBeLessThan(original.x - 150);
  expect(moved.x).toBeGreaterThanOrEqual(0);
  expect(moved.y).toBeGreaterThanOrEqual(0);
  await name.dblclick();
  await expect.poll(async () => (await dialog.boundingBox())?.x).toBe(original.x);
  await dialog.getByRole('textbox', { name: 'Escribe a Surco' }).fill('Hola');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
