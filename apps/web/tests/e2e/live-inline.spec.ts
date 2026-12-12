import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('la conversación continua comparte el panel con el chat y devuelve el foco', async ({ page }, info) => {
  test.skip(!!process.env.PLAYWRIGHT_FIXTURE, 'Requiere una compilación con voz continua.');
  const scenario = JSON.parse(readFileSync(new URL('../../../../contracts/scenario.example.json', import.meta.url), 'utf8'));
  await page.route(/\/v1\/(scenario|sessions\/)/, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: route.request().url().endsWith('scenario') ? scenario : { inspections: [] },
  }));
  await page.addInitScript(() => {
    localStorage.setItem('rastragua.surco.tour', 'done');
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: () => new Promise(() => {}) });
  });
  await page.goto('/#consola');
  await page.locator('.sv-launcher[data-ready=true]').click();
  const panel = page.locator('.sv-panel');
  const input = panel.locator('.sv-input');
  await expect(input).toBeVisible();
  const start = panel.getByRole('button', { name: 'Conversar por voz' });
  test.skip(!(await start.count()), 'La compilación no incluye voz continua.');
  await input.fill("Parcela 01");
  await start.click();
  const room = panel.locator('.voice-room');
  await expect(room).toBeVisible();
  await expect(input).toBeHidden();
  await expect(panel.locator('dialog')).toHaveCount(0);
  const back = room.getByRole('button', { name: 'Volver al chat' });
  await expect(back).toBeInViewport();
  await expect(room.locator('.sv-sprite[data-sheet="voz"] img')).toBeVisible();
  await panel.screenshot({ path: info.outputPath('voz.png'), animations: 'disabled' });
  await back.click();
  await expect(input).toHaveValue('Parcela 01');
  await expect(input).toBeFocused();
  await start.click();
  await expect(room).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
});
