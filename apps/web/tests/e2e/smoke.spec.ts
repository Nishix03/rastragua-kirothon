import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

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
