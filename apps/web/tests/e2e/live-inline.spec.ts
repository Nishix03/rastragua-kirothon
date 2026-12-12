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
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: () => {
      document.documentElement.dataset.micRequested = 'yes';
      return new Promise(() => {});
    } });
  });
  await page.goto('/#consola');
  await page.locator('.sv-launcher[data-ready=true]').click();
  const panel = page.locator('.sv-panel');
  const input = panel.locator('.sv-input');
  await expect(input).toBeVisible();
  const start = panel.getByRole('button', { name: 'Conversar por voz' });
  test.skip(!(await start.count()), 'La compilación no incluye voz continua.');
  await expect(panel.locator('.voice-room[inert]')).toHaveCount(1);
  await expect(page.locator('html')).not.toHaveAttribute('data-mic-requested', 'yes');
  await input.fill('Parcela 01');
  const initialSize = await panel.evaluate(el => [el.clientWidth, el.clientHeight]);
  await start.click();
  const room = panel.locator('.voice-room');
  await expect(room).toBeVisible();
  await expect(input).toBeHidden();
  if (initialSize[1] >= 410) {
    expect(await panel.evaluate(el => [el.clientWidth, el.clientHeight])).toEqual(initialSize);
  }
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

test('el botón Escuchar del pronóstico usa la respuesta firmada de Surco', async ({ page }) => {
  test.skip(!!process.env.PLAYWRIGHT_FIXTURE, 'Requiere la API de voz configurada.');
  const scenario = JSON.parse(readFileSync(new URL('../../../../contracts/scenario.example.json', import.meta.url), 'utf8'));
  await page.route(/\/v1\/(scenario|sessions\/)/, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: route.request().url().endsWith('scenario') ? scenario : { inspections: [] },
  }));
  await page.addInitScript(() => localStorage.setItem('rastragua.surco.tour', 'done'));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: Array.from({ length: 7 }, (_, i) => 3600 * (i + Math.floor(Date.now() / 3600000))),
      precipitation_probability: [0, 5, 85, 3, 4, 5, 6] } },
  }));
  let signed = '';
  let speech: unknown;
  await page.route('**/v1/surco/demo/**', route => {
    const request = route.request();
    if (request.url().endsWith('/chat')) {
      expect(request.postDataJSON().forecast).toBe(true);
      signed = 'Chiclayo · La mayor probabilidad de lluvia es del 85 %.';
      return route.fulfill({ json: { text: signed, speechToken: 'firma', forecast: true, weatherAt: '2026-12-12T12:00', weatherPlace: 'Chiclayo' } });
    }
    speech = request.postDataJSON();
    return route.fulfill({ status: 503 });
  });
  await page.goto('/#consola');
  await page.locator('.sv-launcher[data-ready=true]').click();
  const panel = page.locator('.sv-panel');
  await expect(panel.locator('.sv-input')).toBeVisible();
  test.skip(!(await panel.locator('.sv-live').count()), 'La compilación no incluye voz continua.');
  await panel.locator('.sv-input').fill('¿Lloverá hoy?');
  await panel.locator('.sv-input').press('Enter');
  await expect(panel.getByText(/mayor probabilidad de lluvia es del 85/)).toBeVisible();
  expect(speech).toBeFalsy();
  await panel.getByRole('button', { name: 'Escuchar', exact: true }).click();
  await expect.poll(() => speech).toBeTruthy();
  expect(signed).toContain('85 %');
  expect(speech).toEqual({ text: signed, speechToken: 'firma' });
  await expect(panel.getByText(/El audio no está disponible/)).toBeVisible();
});

test('Surco propone dos visitas y solo se guarda la aprobada', async ({ page }) => {
  test.skip(!!process.env.PLAYWRIGHT_FIXTURE, 'Requiere el cliente de Surco.');
  const scenario = JSON.parse(readFileSync(new URL('../../../../contracts/scenario.example.json', import.meta.url), 'utf8'));
  const sent: string[] = [];
  await page.addInitScript(() => localStorage.setItem('rastragua.surco.tour', 'done'));
  await page.route(/\/v1\/(scenario|sessions\/)/, route => {
    const request = route.request();
    const parcelId = request.url().split('/').at(-1);
    if (request.method() === 'PUT' && parcelId) {
      sent.push(parcelId);
      return route.fulfill({ status: 201, json: { parcelId, status: 'PROGRAMADA', createdAt: new Date().toISOString() } });
    }
    return route.fulfill({ json: request.url().endsWith('scenario') ? scenario : { inspections: [] } });
  });
  await page.route('**/v1/surco/demo/chat', route => route.fulfill({ json: {
    text: 'Revisemos P03 y P01.',
    suggestedActions: ['p03', 'p01'].map(parcelId => ({ type: 'SCHEDULE_INSPECTION', parcelId, requiresConfirmation: true })),
  } }));
  await page.goto('/#consola');
  await page.locator('.sv-launcher[data-ready=true]').click();
  const panel = page.locator('.sv-panel');
  await panel.locator('.sv-input').fill('Organiza las visitas de campo');
  await panel.locator('.sv-input').press('Enter');
  const approve = panel.getByRole('button', { name: 'Confirmar y programar P03' });
  await expect(approve).toBeVisible();
  expect(sent).toEqual([]);
  await approve.click();
  await panel.getByRole('button', { name: 'Omitir P01' }).click();
  await expect(panel.getByText('Programada · Parcela 03')).toBeVisible();
  expect(sent).toEqual(['p03']);
});
