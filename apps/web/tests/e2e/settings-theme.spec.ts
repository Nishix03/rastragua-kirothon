import AxeBuilder from '@axe-core/playwright';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Tema claro y oscuro (Requirement 12.2–12.5): sin parpadeo, conservado al recargar y accesible en los dos temas.
const expect = baseExpect.configure({ timeout: 15_000 });

type Theme = 'light' | 'dark';

/** Guarda el tema y da por vistas la guía y la intro antes de que cargue la página. */
async function preferTheme(page: Page, theme: Theme) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('rastragua.theme', t);
      localStorage.setItem('rastragua.surco.tour', 'done');
      sessionStorage.setItem('rastragua.intro', '1');
    } catch {
      /* sin almacenamiento */
    }
  }, theme);
}

/** Luminancia relativa (WCAG) de un color rgb()/rgba() calculado. */
function luminance(css: string): number {
  const [r, g, b] = (css.match(/[\d.]+/g) ?? ['255', '255', '255']).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('el tema guardado se aplica antes del primer pintado, sin parpadeo', async ({ page }) => {
  await preferTheme(page, 'dark');
  // Sonda instalada antes que cualquier script de la página: anota cuándo aparece data-theme y,
  // en el primer fotograma con <body>, el fondo que se va a pintar.
  await page.addInitScript(() => {
    const w = window as unknown as { __probe: { themeAt?: number; theme?: string; firstFrameBg?: string; firstFrameTheme?: string } };
    w.__probe = {};
    new MutationObserver(() => {
      const t = document.documentElement?.dataset.theme;
      if (t && w.__probe.themeAt === undefined) {
        w.__probe.themeAt = performance.now();
        w.__probe.theme = t;
      }
    }).observe(document, { attributes: true, subtree: true, childList: true, attributeFilter: ['data-theme'] });
    const frame = () => {
      if (!document.body) return requestAnimationFrame(frame);
      w.__probe.firstFrameBg = getComputedStyle(document.body).backgroundColor;
      w.__probe.firstFrameTheme = document.documentElement.dataset.theme;
    };
    requestAnimationFrame(frame);
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const probe = await page.evaluate(() => {
    const w = window as unknown as { __probe: { themeAt?: number; theme?: string; firstFrameBg?: string; firstFrameTheme?: string } };
    const paint = performance.getEntriesByType('paint').map((e) => e.startTime);
    return { ...w.__probe, firstPaint: paint.length ? Math.min(...paint) : Infinity };
  });
  expect(probe.theme).toBe('dark');
  expect(probe.themeAt).toBeLessThan(probe.firstPaint);
  // El primer fotograma ya lleva el fondo oscuro del tema (#141c17), no el papel claro.
  expect(probe.firstFrameTheme).toBe('dark');
  expect(luminance(probe.firstFrameBg ?? '')).toBeLessThan(0.05);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#141c17');
});

test('sin JavaScript de la página (solo el script inline del <head>) el fondo ya es oscuro', async ({ page }) => {
  await preferTheme(page, 'dark');
  // Se bloquean los módulos de Astro y React: el tema no puede depender de ellos.
  await page.route(/\/_astro\/.*\.js$/, (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(luminance(bg)).toBeLessThan(0.05);
});

test('el tema elegido se conserva al recargar', async ({ page }) => {
  // Sin tema guardado y con el sistema en claro: «Según el sistema» da claro.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('rastragua.surco.tour', 'done');
      sessionStorage.setItem('rastragua.intro', '1');
    } catch {
      /* sin almacenamiento */
    }
  });
  await page.goto('/#consola');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const gear = page.locator((page.viewportSize()?.width ?? 1280) < 768 ? 'header.brandbar' : '.parcel-console').getByRole('button', { name: 'Configuración' });
  await gear.click();
  await page.getByRole('dialog', { name: 'Configuración' }).getByRole('radio', { name: /Oscuro/ }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('rastragua.theme'))).toBe('dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme-pref', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(luminance(bg)).toBeLessThan(0.05);
});

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} · ${n.failureSummary?.split('\n')[1] ?? ''}`) }));
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe en tema ${theme === 'light' ? 'claro' : 'oscuro'}`, () => {
    test.beforeEach(async ({ page }) => {
      await preferTheme(page, theme);
    });

    test('portada', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      // La consola se hidrata al acercarse (client:visible): se baja hasta ella antes de analizar la página entera.
      await page.locator('#consola').scrollIntoViewIfNeeded();
      await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test('consola', async ({ page }) => {
      await page.goto('/#consola');
      await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
      await page.getByRole('region', { name: 'Cola de parcelas' }).scrollIntoViewIfNeeded();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test('Surco abierto', async ({ page }) => {
      await page.goto('/#consola');
      await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
      const launcher = page.getByRole('button', { name: 'Abrir Surco, asistente simulado' }).and(page.locator('[data-ready="true"]'));
      await launcher.click();
      await expect(page.getByRole('dialog', { name: 'Surco' })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test('panel de Créditos', async ({ page }) => {
      await page.goto('/#consola');
      await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
      const gear = page.locator((page.viewportSize()?.width ?? 1280) < 768 ? 'header.brandbar' : '.parcel-console').getByRole('button', { name: 'Configuración' });
      await gear.click();
      await page.getByRole('dialog', { name: 'Configuración' }).getByRole('button', { name: /Créditos/ }).click();
      await expect(page.getByRole('dialog', { name: /Créditos/ })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  });
}
