import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';
import { ensureBarSlot } from './surco-slot';

// Surco discreto en pantalla pequeña (Requirement 15, tareas 20.1 a 20.3): botón de 48 px en la barra de acción,
// hoja a media altura ampliable con el asa, franja tras una acción y nunca se abre solo fuera de la guía.
const expect = baseExpect.configure({ timeout: 10_000 });

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Comportamiento propio de pantalla pequeña (proyecto movil).');
  // La guía se prueba aparte (último test y surco-welcome.spec.ts).
  await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } });
});

const LAUNCHER = 'Abrir Surco, asistente simulado';
const bar = (page: Page) => page.getByRole('button', { name: LAUNCHER }).and(page.locator('.sv-launcher--bar[data-ready="true"]'));
const cta = (page: Page) => page.getByRole('button', { name: 'Programar inspección', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Surco' });

async function toConsole(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await expect(cta(page)).toBeVisible();
  await ensureBarSlot(page);
  await expect(bar(page)).toBeVisible();
}

const boxOf = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('sin caja');
  return b;
};
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const sheetState = (page: Page) => page.locator('.sv-panel').getAttribute('data-sheet');

/** Arrastra el asa con el puntero en pasos cortos, como un dedo. */
async function dragHandle(page: Page, dy: number) {
  const h = await boxOf(page.locator('.sv-handle'));
  const x = h.x + h.width / 2, y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(x, y + (dy * i) / 12);
  await page.mouse.up();
}

test('el botón de 48 px vive en la barra y no tapa «Programar inspección»', async ({ page }) => {
  await toConsole(page);
  const button = bar(page);
  const b = await boxOf(button);
  expect(Math.round(b.width)).toBe(48);
  expect(Math.round(b.height)).toBe(48);
  // Sin etiqueta visible: solo el nombre accesible.
  expect((await button.innerText()).trim()).toBe('');
  // Un único acceso: el lanzador flotante no se monta sobre el plano.
  await expect(page.locator('.sv-launcher')).toHaveCount(1);
  const c = await boxOf(cta(page));
  expect(overlaps(b, c)).toBe(false);
  // Lo que se ve en el centro de la CTA es la propia CTA.
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.pc-cta') !== null, { x: c.x + c.width / 2, y: c.y + c.height / 2 });
  expect(hit).toBe(true);
});

test('no se abre sola al cargar ni al desplazarse, y el botón se recoge al bajar', async ({ page }) => {
  await toConsole(page);
  await page.waitForTimeout(2500);
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  // Bajar: se recoge (y no se abre nada).
  for (let i = 0; i < 4; i++) { await page.evaluate(() => window.scrollBy(0, 120)); await page.waitForTimeout(40); }
  await expect(page.locator('.sv-launcher--bar')).toHaveClass(/is-tucked/);
  await expect(dialog(page)).toHaveCount(0);
  // Subir: vuelve.
  await page.evaluate(() => window.scrollBy(0, -200));
  await expect(page.locator('.sv-launcher--bar')).not.toHaveClass(/is-tucked/);
  await expect(dialog(page)).toHaveCount(0);
});

test('la hoja se abre a media altura con la consola a la vista y se amplía al arrastrar el asa', async ({ page }) => {
  await toConsole(page);
  const vh = page.viewportSize()!.height;
  await bar(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect.poll(() => sheetState(page)).toBe('half');
  // Sin animación pendiente: medir con la hoja quieta.
  await page.waitForTimeout(500);
  const half = await boxOf(dialog(page));
  expect(half.height).toBeLessThanOrEqual(vh * 0.6);
  expect(half.y).toBeGreaterThanOrEqual(vh * 0.4);
  // La consola sigue a la vista encima de la hoja.
  const head = await boxOf(page.locator('.pc-map, .pc-head').first());
  expect(head.y).toBeLessThan(half.y);

  await dragHandle(page, -320);
  await expect.poll(() => sheetState(page)).toBe('full');
  await page.waitForTimeout(450);
  const full = await boxOf(dialog(page));
  expect(full.height).toBeGreaterThan(half.height + 100);
  expect(Math.round(full.y + full.height)).toBe(vh);

  // El asa también funciona con el teclado: Intro vuelve a media altura.
  await page.locator('.sv-handle').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => sheetState(page)).toBe('half');
});

test('tras una acción en la consola baja a la franja y deja ver el resultado', async ({ page }) => {
  await toConsole(page);
  await bar(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.getByRole('textbox', { name: 'Escribe a Surco' }).fill('Llévame al plano');
  await page.keyboard.press('Enter');
  await expect.poll(() => sheetState(page)).toBe('peek');
  const strip = dialog(page).locator('.sv-peekbar');
  await expect(strip).toContainText('Te llevé al plano.');
  await page.waitForTimeout(450);
  // La franja queda sobre la barra: «Programar inspección» y el botón de Surco siguen libres.
  const s = await boxOf(dialog(page));
  expect(overlaps(s, await boxOf(cta(page)))).toBe(false);
  expect(overlaps(s, await boxOf(bar(page)))).toBe(false);
  expect(s.height).toBeLessThan(page.viewportSize()!.height * 0.25);
  // Volver a la conversación: de nuevo a media altura.
  await strip.getByRole('button', { name: 'Volver a la conversación' }).click();
  await expect.poll(() => sheetState(page)).toBe('half');
});

test('Escape y el asa la cierran y devuelven el foco al botón', async ({ page }) => {
  await toConsole(page);
  await bar(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(bar(page)).toBeFocused();

  await bar(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.waitForTimeout(450);
  await dragHandle(page, 360);
  await expect(dialog(page)).toHaveCount(0);
  await expect(bar(page)).toBeFocused();
});

test('la guía señala el botón de la barra en el paso del lanzador', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.removeItem('rastragua.surco.tour'); } catch { /* sin almacenamiento */ } });
  await toConsole(page);
  const next = page.getByRole('button', { name: /Siguiente/ });
  for (let i = 0; i < 5; i++) { await expect(next).toBeVisible({ timeout: 15_000 }); await next.click(); }
  await expect(page.getByText('Aquí me encuentras')).toBeVisible();
  // El hueco de la guía rodea el botón de 48 px de la barra.
  await expect.poll(async () => {
    const hole = page.locator('[data-testid="tour-hole"]');
    const [x, y, w, h] = await Promise.all(['x', 'y', 'width', 'height'].map(async k => Number(await hole.getAttribute(k))));
    const b = await boxOf(bar(page));
    return Math.abs(x + w / 2 - (b.x + b.width / 2)) < 3 && Math.abs(y + h / 2 - (b.y + b.height / 2)) < 3;
  }).toBe(true);
  await expect(dialog(page)).toHaveCount(0);
});
