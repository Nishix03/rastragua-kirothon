import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Recorre Surco sobre la página de harness. Se ejecuta solo con ASSISTANT_HARNESS=1 (la página es temporal).
const HARNESS = process.env.ASSISTANT_HARNESS === '1';
test.skip(!HARNESS, 'Requiere la página temporal del harness del asistente');
test.setTimeout(90_000);

test.beforeEach(async ({ page }, info) => {
  await page.goto(info.title.startsWith('error') ? '/zz-asistente/?fallo=1' : '/zz-asistente/', { waitUntil: 'domcontentloaded' });
  await page.locator('#consola').scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: /Abrir Surco/ })).toBeVisible();
});

test('abre, propone, pide confirmación y programa', async ({ page }) => {
  await page.getByRole('button', { name: /Abrir Surco/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Asistente simulado').first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Escribe a Surco/ })).toBeFocused();
  await dialog.getByRole('button', { name: /Programa la inspección de la parcela más urgente/ }).click();
  const confirm = dialog.getByRole('button', { name: 'Confirmar y programar' });
  await expect(confirm).toBeVisible();
  await expect(page.getByTestId('hx-count')).toHaveText('0 programadas');
  await expect(page.getByRole('button', { name: 'Programar inspección', exact: true })).toHaveCount(1);
  await confirm.click();
  await expect(dialog.getByText('Programada · Parcela 01')).toBeVisible();
  await expect(page.getByTestId('hx-count')).toHaveText('1 programadas');
});

test('error con identificador y reintento', async ({ page }) => {
  await page.keyboard.press('/');
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await page.getByRole('textbox', { name: /Escribe a Surco/ }).fill('Programa P01');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Confirmar y programar' }).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('req-demo-01-7f3a2c');
  await alert.getByRole('button', { name: 'Reintentar' }).click();
  await expect(dialog.getByText('Programada · Parcela 01')).toBeVisible();
});

test('capas y Escape devuelve el foco al lanzador', async ({ page }) => {
  const launcher = page.getByRole('button', { name: /Abrir Surco/ });
  await launcher.click();
  await page.getByRole('textbox', { name: /Escribe a Surco/ }).fill('Muestra solo el agua');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('hx-layers')).toHaveText('Capas: water');
  await page.getByRole('textbox', { name: /Escribe a Surco/ }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Surco' })).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test('sin infracciones de accesibilidad en el panel abierto', async ({ page }) => {
  await page.getByRole('button', { name: /Abrir Surco/ }).click();
  await page.getByRole('textbox', { name: /Escribe a Surco/ }).fill('¿Por qué P01 es alta?');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Según las observaciones de P01/)).toBeVisible();
  const results = await new AxeBuilder({ page }).include('.sv-root').analyze();
  expect(results.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});
