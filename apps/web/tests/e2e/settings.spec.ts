import { expect as baseExpect, test, type Page } from '@playwright/test';

// Configuración (Requirement 11 y 12.1): diálogo nativo, tema persistente, cierre con foco devuelto y evento de la guía.
const expect = baseExpect.configure({ timeout: 15_000 });

test.beforeEach(async ({ page }) => {
  // Sin guía de bienvenida ni intro: la prueba se centra en la Configuración.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('rastragua.surco.tour', 'done');
      sessionStorage.setItem('rastragua.intro', '1');
    } catch {
      /* sin almacenamiento */
    }
  });
});

async function toConsole(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
}

// Engranaje: en escritorio, el de la cabecera de la consola; en pantalla pequeña, el de la barra de marca (el único visible).
const consoleGear = (page: Page) =>
  page.locator((page.viewportSize()?.width ?? 1280) < 768 ? '[data-brandbar], header.brandbar' : '.parcel-console').getByRole('button', { name: 'Configuración' });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Configuración' });

test('se abre desde el engranaje; Oscuro aplica data-theme y persiste al recargar', async ({ page }) => {
  await toConsole(page);
  const gear = consoleGear(page);
  const box = await gear.boundingBox();
  expect(box && box.width >= 44 && box.height >= 44).toBe(true);
  await gear.click();

  const dialog = settings(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /Según el sistema/ })).toBeChecked();
  await dialog.getByRole('radio', { name: /Oscuro/ }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme-pref', 'dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await consoleGear(page).click();
  await expect(settings(page).getByRole('radio', { name: /Oscuro/ })).toBeChecked();
});

test('Escape cierra y devuelve el foco al engranaje que lo abrió', async ({ page }) => {
  await toConsole(page);
  const gear = consoleGear(page);
  await gear.click();
  await expect(settings(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings(page)).toBeHidden();
  await expect(gear).toBeFocused();
});

test('«Ver la guía otra vez» cierra el diálogo y emite rastragua:tour', async ({ page }) => {
  await toConsole(page);
  await page.evaluate(() => {
    const w = window as unknown as { __tours: number };
    w.__tours = 0;
    window.addEventListener('rastragua:tour', () => { w.__tours += 1; });
  });
  await consoleGear(page).click();
  await settings(page).getByRole('button', { name: /Ver la guía otra vez/ }).click();
  await expect(settings(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __tours: number }).__tours)).toBe(1);
});
