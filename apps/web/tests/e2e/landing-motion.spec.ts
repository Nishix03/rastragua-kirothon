import { expect as baseExpect, test, type Page } from '@playwright/test';

// La guía de bienvenida se prueba en surco-welcome.spec.ts; aquí se da por vista para no tapar la consola.
test.beforeEach(async ({ page, isMobile }) => {
  // En pantalla pequeña no hay portada (Requirement 16.6): lo cubre mobile-landing.spec.ts.
  test.skip(isMobile, 'La portada y el cierre no existen por debajo de 48rem.');
  await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } });
});

// Movimiento de la portada: intro de apertura (R1), apariciones con el scroll (R2) y cierre animado (R3).
test.describe.configure({ timeout: 60_000 });
const expect = baseExpect.configure({ timeout: 10_000 });

const FAREWELL = 'Después de la lluvia, el orden de la visita importa.';

/** Opacidad calculada de cada elemento que coincide con el selector. */
const opacities = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));

/** Baja hasta el final de la página con el teclado (funciona también sin JavaScript en la página). */
async function scrollToEnd(page: Page) {
  await page.locator('body').press('End');
  await expect(page.locator('.footer__legal')).toBeInViewport();
  // Esperar el estado final real, incluso si End inicia un desplazamiento suave.
  if (await page.locator('html.can-reveal').count()) {
    await expect(page.locator('.footer')).toHaveClass(/is-in/);
  }
  await page.locator('.footer').evaluate(async footer => {
    await Promise.all(footer.getAnimations({ subtree: true })
      .filter(a => a.effect?.getTiming().iterations !== Infinity)
      .map(a => a.finished.catch(() => undefined)));
  });
}

test.describe('intro de apertura', () => {
  test('aparece en la primera visita de la sesión y no en la segunda', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('html')).toHaveClass(/has-intro/);
    await expect(page.locator('#intro')).toBeVisible();
    // La salida termina después del dibujo y del fundido.
    await expect(page.locator('#intro')).toHaveCount(0, { timeout: 3_000 });

    await page.goto('/');
    await expect(page.locator('html')).not.toHaveClass(/has-intro/);
    await expect(page.locator('#intro')).toHaveCount(0);
  });

  test('un clic la termina de inmediato', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#intro')).toBeVisible();
    await page.mouse.click(20, 20);
    await expect(page.locator('#intro')).toHaveCount(0, { timeout: 500 });
    await expect(page.getByRole('link', { name: 'Abrir escenario' })).toBeVisible();
  });

  test('a los 1,2 s el CTA de la portada ya se puede pulsar', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1_200);
    await page.getByRole('link', { name: 'Abrir escenario' }).click({ timeout: 1_000 });
    await expect(page).toHaveURL(/#consola$/);
  });
});

test.describe('con movimiento reducido', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no hay intro y todo el contenido está en su estado final', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveClass(/has-intro/);
    await expect(page.locator('#intro')).toHaveCount(0);

    const reveal = await opacities(page, '[data-reveal]');
    expect(reveal.length).toBeGreaterThan(15);
    expect(reveal.every((o) => o === '1')).toBe(true);
    const animated = await page.locator('[data-reveal], .giant__l, .footer__note').evaluateAll((els) => els.filter((el) => el.getAnimations().length > 0).length);
    expect(animated).toBe(0);

    await scrollToEnd(page);
    expect(await opacities(page, '.giant__l')).toEqual(Array(9).fill('1'));
    const transforms = await page.locator('.giant__l, .footer__note').evaluateAll((els) => els.map((el) => getComputedStyle(el).transform));
    expect(transforms.every((t) => t === 'none')).toBe(true);
    await expect(page.locator('.ebb')).toBeHidden();
  });
});

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('todo el contenido es visible y la marca gigante queda en su sitio', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#intro')).toBeHidden();
    const reveal = await opacities(page, '[data-reveal]');
    expect(reveal.length).toBeGreaterThan(15);
    expect(reveal.every((o) => o === '1')).toBe(true);
    expect(await opacities(page, '.giant__l')).toEqual(Array(9).fill('1'));

    await scrollToEnd(page);
    const letters = await page.locator('.giant__l').evaluateAll((els) => els.map((el) => [getComputedStyle(el).opacity, getComputedStyle(el).transform]));
    expect(letters).toEqual(Array(9).fill(['1', 'none']));
    await expect(page.getByRole('heading', { name: FAREWELL })).toBeVisible();
  });
});

test.describe('cierre animado', () => {
  test('al llegar al pie, la marca gigante y las tres etiquetas quedan quietas y legibles', async ({ page }) => {
    await page.goto('/');
    await page.mouse.click(20, 20); // salta la intro
    await scrollToEnd(page);
    const state = await page.locator('.giant__l, .footer__note').evaluateAll((els) =>
      els.map((el) => [getComputedStyle(el).opacity, getComputedStyle(el).transform]),
    );
    expect(state).toHaveLength(12);
    expect(state.every(([o, t]) => o === '1' && t === 'none')).toBe(true);
    await expect(page.locator('.footer__note')).toHaveCount(3);
  });

  test('el titular de la despedida se lee completo como un único encabezado', async ({ page }) => {
    await page.goto('/');
    const heading = page.getByRole('heading', { level: 2, name: FAREWELL });
    await expect(heading).toHaveCount(1);
    // Los sellos y la marca gigante son decorativos.
    await expect(page.locator('.stamps')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('.giant')).toHaveAttribute('aria-hidden', 'true');
  });
});

test('cada elemento del cuaderno entra una vez al llegar y conserva su sitio al volver', async ({ page }) => {
  await page.goto('/');
  await page.mouse.click(20, 20);
  const items = page.locator('.notebook [data-reveal]');
  const last = items.last();
  await last.evaluate(el => el.addEventListener('animationstart', event => {
    if (event.target === el) el.dataset.starts = String(Number(el.dataset.starts ?? 0) + 1);
  }));
  await expect(last).not.toHaveClass(/is-in/);
  const stops = ['.notebook__head', '.route__stop--1', '.route__stop--2', '.route__stop--3', '.route__stop--3 .route__link'];
  const scroll = (selector: string) => page.locator(selector).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  for (const selector of stops) {
    await scroll(selector);
    await expect(page.locator(selector + ':is([data-reveal]), ' + selector + ' [data-reveal]').first()).toHaveClass(/is-in/);
  }
  await expect(page.locator('.notebook [data-reveal]:not(.is-in)')).toHaveCount(0);
  const names = await items.evaluateAll(async elements => {
    const animations = elements.flatMap(el => el.getAnimations());
    await Promise.all(animations.map(a => a.finished));
    return elements.map(el => getComputedStyle(el).animationName);
  });
  expect(names).not.toContain('none');
  expect(new Set(names).size).toBe(names.length);
  await scroll('.hero');
  await scroll('.notebook__head');
  await expect(last).toHaveAttribute('data-starts', '1');
  expect(await items.evaluateAll(els => els.every(el => getComputedStyle(el).opacity === '1' && !el.getAnimations().some(a => a.playState === 'running')))).toBe(true);
});
