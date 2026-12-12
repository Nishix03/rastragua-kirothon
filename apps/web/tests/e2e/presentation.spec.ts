import { expect, test } from '@playwright/test';
import scenario from '../../../../contracts/scenario.example.json' with { type: 'json' };

test('cuotas de presentación, alertas, reserva y salida sin persistir credenciales', async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_PRESENTATION, 'Requiere el build live con rutas simuladas.');
  await page.addInitScript(() => {
    localStorage.setItem('rastragua.surco.tour', 'done');
    sessionStorage.setItem('rastragua.intro', '1');
  });
  let used = 0;
  let active = true;
  const apiCalls: (string | undefined)[] = [];
  await page.route('**/v1/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (path.endsWith('/quota')) {
      const { password } = req.postDataJSON();
      const authorization = req.headers().authorization;
      if (password && password !== 'clave-ficticia') return route.fulfill({ status: 401, headers, json: {} });
      const presenter = active && (!!password || authorization === 'Bearer permiso-ficticio');
      const now = Date.now();
      const quotas = ['chat', 'transcribe', 'speech'].map((route, i) => {
        const ipLimit = active ? (presenter ? 500 : 400) : 45;
        const count = i === 1 ? used : 0;
        return { route, ipLimit, ipLeft: ipLimit - count, globalLeft: 1000, globalLimit: 1500,
          left: ipLimit - count, alert: count >= 475 ? 95 : count >= 400 ? 80 : 0, resetAt: now + 3600000 };
      });
      return route.fulfill({ headers, json: { now, active, start: now - 1000, end: now + 3600000, presenter, quotas,
        elevenLabs: !presenter ? undefined : used === 475 ? { status: 'denied' }
          : { status: 'ok', remaining: 1000 - 2 * used, limit: 1000, used: 2 * used, checkedAt: now, resetAt: now + 86400000 },
        token: password ? 'permiso-ficticio' : undefined } });
    }
    if (path.endsWith('/chat')) {
      apiCalls.push(req.headers().authorization);
      return route.fulfill({ headers, json: { text: 'Respuesta de prueba' } });
    }
    return route.fulfill({ headers, json: path.endsWith('/scenario') ? scenario : { inspections: [] } });
  });
  await page.goto('/#consola');
  const settings = page.locator('#ajustes');
  const open = async () => {
    await page.locator('[data-open-settings]:visible').last().click();
    await settings.locator('[data-presentation] summary').click();
  };
  await expect(page.locator('[data-credits-group="api"] .credits__tech-name')).toHaveText([
    'API de Rastragua', 'API de Surco', 'Amazon Bedrock AgentCore', 'Open-Meteo', 'ElevenLabs', 'WhatsApp Business',
  ]);
  await open();
  const input = settings.getByLabel('Clave de presentador');
  const plan = settings.locator('[data-plan]');
  await expect(plan).toBeHidden();
  await input.fill('incorrecta');
  await input.press('Enter');
  await expect(settings).toContainText('Comprueba la clave');
  await input.fill('clave-ficticia');
  await input.press('Enter');
  await expect(settings).toContainText('Reserva habilitada');
  await expect(plan).toContainText('Renovación');
  await expect(plan).toContainText('créditos disponibles');
  expect(await input.inputValue()).toBe('');
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(storage).not.toMatch(/clave-ficticia|permiso-ficticio/);
  used = 400;
  await settings.getByText('Actualizar saldos').click();
  await expect(settings).toContainText('Transcripción al 80 %');
  await expect(plan).toContainText('200 créditos disponibles');
  await expect(plan).toContainText('20 %');
  used = 475;
  await settings.getByText('Actualizar saldos').click();
  await expect(settings).toContainText('Transcripción al 95 %');
  await expect(plan).toContainText('Sin acceso al saldo');
  await settings.locator('[data-settings-close]').click();
  await page.locator('.sv-launcher[data-ready=true]').click();
  const ask = async () => {
    await page.locator('.sv-input').fill('¿Qué parcela reviso primero?');
    await page.locator('.sv-input').press('Enter');
  };
  await ask();
  await expect.poll(() => apiCalls[0]).toBe('Bearer permiso-ficticio');
  await page.keyboard.press('Escape');
  await open();
  used = 0;
  await settings.locator('[data-exit]').click();
  await expect(settings).toContainText('Evento activo · Público');
  await expect(plan).toBeEmpty();
  active = false;
  await settings.getByText('Actualizar saldos').click();
  await expect(settings).toContainText('Cuotas habituales');
  await expect(input).toBeHidden();
  await expect(settings).toContainText('Transcripción · 45 disponibles');
});
