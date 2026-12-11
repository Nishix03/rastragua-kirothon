import AxeBuilder from '@axe-core/playwright';
import { expect as baseExpect, test } from '@playwright/test';

// Margen para máquinas cargadas: el arranque del navegador y la hidratación pueden tardar.
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

test('la portada lleva a la consola del escenario simulado', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Abrir escenario' }).click();
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await expect(page.getByText(/Escenario simulado/)).toBeVisible();
});

test('la portada no tiene infracciones graves de accesibilidad', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
});
