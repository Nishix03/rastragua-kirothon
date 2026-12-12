import { expect as baseExpect, test } from '@playwright/test';

// Cabecera compacta y fija de la consola en pantalla pequeña (Requirement 16.1 y 16.5).
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

// La guía se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Cabecera propia de pantalla pequeña (proyecto movil).');
  await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } });
});

test('la cabecera queda fija bajo la barra de marca con escenario, etiqueta y recuento', async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');
  await page.goto('/');
  const head = page.locator('header.pc-head');
  await expect(head.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await expect(head).toContainText('Escenario simulado');
  const count = head.locator('.pc-head__count');
  await expect(count).toBeVisible();
  await expect(count).toContainText('0/3 programadas');
  // En móvil no se ven el resumen lateral (con la píldora de Surco y el segundo engranaje) ni los chips.
  await expect(head.locator('.pc-header-aside')).toBeHidden();
  await expect(head.locator('[data-assistant-slot]')).toBeHidden();
  await expect(head.locator('.pc-tally')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Configuración' }).filter({ visible: true })).toHaveCount(1);

  const barBottom = await page.locator('[data-brandbar]').evaluate((el) => Math.round(el.getBoundingClientRect().bottom));
  // La vista «Cola» cabe casi en una pantalla: con «Plano» (más alto) hay recorrido para que la cabecera se pegue.
  await page.getByRole('tablist', { name: 'Vista de la consola' }).getByRole('tab', { name: 'Plano' }).click();
  // 600 px o hasta el final si la página es más corta; basta con que el recorrido supere lo que hay sobre la
  // cabecera (la alerta de lluvia puede ir encima) para que se pegue.
  const target = await page.evaluate(() => Math.min(600, document.documentElement.scrollHeight - window.innerHeight));
  const needed = await page.locator('.pc-head-sentinel').evaluate((el, bar) => Math.round(el.getBoundingClientRect().top + window.scrollY - bar), barBottom);
  expect(target).toBeGreaterThan(needed + 8);
  await page.evaluate(() => window.scrollBy(0, 600));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(target - 2);
  await expect(head).toBeInViewport();
  // Pegada justo bajo la barra (±2 px) y marcada como despegada del flujo.
  await expect.poll(() => head.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeGreaterThanOrEqual(barBottom - 2);
  expect(await head.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThanOrEqual(barBottom + 2);
  await expect(head).toHaveAttribute('data-stuck', '');

  // Programar una parcela actualiza el recuento.
  await page.getByRole('button', { name: 'Programar inspección' }).click();
  await expect(page.getByRole('status')).toContainText('Programada · Parcela 01');
  await expect(count).toContainText('1/3 programadas');
});

test('el reporte del agricultor se pliega tras una fila de 44 px o más', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: /^Reporte(?: QR)? del agricultor/ });
  await expect(toggle).toBeVisible();
  await expect(page.locator('.fr-invite')).toBeHidden();
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // En móvil la invitación es compacta: «Reporte desde el campo» con «Reportar», «Ver QR» y «Copiar enlace».
  const invite = page.locator('.fr-invite');
  await expect(invite).toBeVisible();
  await expect(invite).toContainText('Reporte desde el campo');
  await expect(invite.getByRole('link', { name: /Reportar/ })).toBeVisible();
  await expect(invite.getByRole('button', { name: 'Ver QR' })).toBeVisible();
  await expect(invite.getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
});

for (const width of [320, 375, 412]) {
  test(`sin scroll horizontal a ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const head = page.locator('header.pc-head');
    await expect(head.locator('.pc-head__count')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // La cabecera cabe en el ancho: el nombre se recorta con elipsis en lugar de empujar el recuento.
    const box = (await head.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    const countBox = (await head.locator('.pc-head__count').boundingBox())!;
    expect(countBox.x + countBox.width).toBeLessThanOrEqual(width);
  });
}
