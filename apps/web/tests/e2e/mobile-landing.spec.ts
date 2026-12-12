import { expect as baseExpect, test } from '@playwright/test';

// Pantalla pequeña (Requirement 16.6 y 16.7): la página abre en la consola, sin portada ni descargas de sus imágenes.
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

// La guía de bienvenida se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Comportamiento propio de pantalla pequeña (proyecto movil).');
  await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } });
});

test('abre en la consola, tras la intro, sin portada y sin pedir sus imágenes', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));

  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#intro')).toBeVisible();
  await expect(page.locator('#intro')).toHaveCount(0);
  const heading = page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' });
  await expect(heading).toBeVisible();
  // Visible al cargar, sin desplazarse.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(heading).toBeInViewport();
  // El primer ingreso añade la elección de zona debajo de la línea compacta.
  const optIn = page.locator('#rain-optin');
  await expect(optIn).toBeVisible();
  const first = await page.locator('#rain-open').boundingBox();
  expect(first!.height).toBeLessThan(80);
  expect((await optIn.boundingBox())!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
  await expect(page.locator('#rain-locate')).toBeInViewport();
  await page.locator('#rain-skip').click();
  await expect(optIn).toBeHidden();
  // Tras elegir, las parcelas quedan inmediatamente después del pronóstico.
  const rain = await page.locator('#consola #lluvia').evaluate(el => el.getBoundingClientRect().toJSON());
  const top = await page.locator('.parcel-console').evaluate(el => el.getBoundingClientRect().top);
  expect(rain.top).toBeLessThan(90);
  expect(rain.height).toBeLessThan(80);
  expect(top - rain.bottom).toBeGreaterThanOrEqual(0);
  expect(top - rain.bottom).toBeLessThan(20);

  for (const selector of ['.hero', '.notebook', '.team', '.farewell', '.footer']) {
    await expect(page.locator(selector)).toBeHidden();
  }
  await expect(page.locator('html')).not.toHaveClass(/intro-active/);
  await expect(page.locator('#intro')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Saltar a la consola' })).toBeHidden();

  // Se da tiempo a las peticiones diferidas (inactividad, lazy) antes de revisar la lista.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  const portada = requests.filter((p) => p.startsWith('/media/') || p.startsWith('/team/') || p.startsWith('/og/'));
  expect(portada).toEqual([]);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('la barra de marca se ve desde el inicio y su enlace se alcanza con el foco', async ({ page }) => {
  await page.goto('/');
  const bar = page.locator('[data-brandbar]');
  await expect(bar).toBeVisible();
  await expect(bar).toBeInViewport();
  expect(await bar.evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(bar).not.toHaveAttribute('aria-hidden', 'true');

  const home = page.getByRole('link', { name: 'Rastragua, volver al inicio' });
  await expect(home).toHaveAttribute('href', '#consola');
  // Primer elemento enfocable de la página: el skip-link está oculto en pantalla pequeña.
  await page.locator('body').press('Tab');
  await expect(home).toBeFocused();
  await expect(bar.getByRole('button', { name: 'Configuración' })).toBeVisible();
});
