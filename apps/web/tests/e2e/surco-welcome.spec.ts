import { expect as baseExpect, test, type Page } from '@playwright/test';

// Primer ingreso a la consola (R8) y voz de Surco en modo fixture (R9), en escritorio y móvil.
const expect = baseExpect.configure({ timeout: 15_000 });

/** Micrófono sintético: un oscilador del propio navegador hace de entrada de audio. */
async function fakeMicrophone(page: Page) {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices ?? ({} as MediaDevices);
    devices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      osc.connect(out); osc.start();
      return out.stream;
    };
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: devices });
    // Sin red en las pruebas: el reconocimiento del navegador queda fuera y se usa la transcripción simulada.
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  });
}

async function toConsole(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
}

// Regiones de los seis pasos (TOUR_STEPS). En pantalla pequeña la ficha es una hoja cerrada y la acción
// vive en la barra inferior, así que la guía señala la parcela elegida y el botón de la barra.
const STEPS = [
  { title: 'Hola, soy Surco', region: '.pc-head' },
  { title: 'La cola ya viene ordenada', region: '.pc-queue' },
  { title: 'El plano muestra las señales', region: '.pc-map' },
  { title: 'La ficha explica el porqué', region: '.pc-sheet', compact: '.pc-item.is-selected' },
  { title: 'Programa la visita', region: '.pc-action', compact: '.pc-action .pc-cta' },
  { title: 'Aquí me encuentras', region: '.sv-launcher[data-ready="true"]' },
];
const isCompact = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;
const guide = (page: Page) => page.locator('.tour-overlay');
const bubble = (page: Page) => page.getByRole('dialog', { name: /.+/ }).and(page.locator('.tg-bubble'));

/**
 * Con document.elementFromPoint sobre una rejilla de la ventana: cada punto dentro de la región (y fuera del
 * bocadillo) devuelve la región, y cada punto fuera del hueco devuelve el velo. El hueco sigue a la región.
 */
async function expectOnlyRegionUncovered(page: Page, selector: string) {
  await expect.poll(() => page.evaluate(sel => {
    const region = document.querySelector(sel);
    const hole = document.querySelector('[data-testid="tour-hole"]');
    if (!region || !hole) return 'sin región o sin hueco';
    const r = region.getBoundingClientRect();
    const h = ['x', 'y', 'width', 'height'].map(k => Number(hole.getAttribute(k)));
    const margin = 10;
    if ([h[0] - (r.left - margin), h[1] - (r.top - margin), h[2] - (r.width + 2 * margin), h[3] - (r.height + 2 * margin)].some(d => Math.abs(d) > 2)) return 'el hueco no está sobre la región';
    const b = document.querySelector('.tg-bubble')!.getBoundingClientRect();
    const inBubble = (x: number, y: number) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    const vw = innerWidth, vh = innerHeight;
    const errors: string[] = [];
    let seen = 0;
    const probe = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y);
      const inRegion = x > r.left + 2 && x < r.right - 2 && y > r.top + 2 && y < r.bottom - 2;
      const inHole = x >= h[0] && x <= h[0] + h[2] && y >= h[1] && y <= h[1] + h[3];
      if (inRegion && !inBubble(x, y)) {
        seen++;
        if (!el || !region.contains(el)) errors.push(`(${Math.round(x)}, ${Math.round(y)}) dentro de la región da ${el?.className || el?.tagName}`);
      } else if (!inHole && !el?.closest('.tour-overlay')) {
        errors.push(`(${Math.round(x)}, ${Math.round(y)}) fuera del hueco no está velado: ${el?.className || el?.tagName}`);
      }
    };
    for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) probe(vw * i / 16, vh * j / 16);
    // Centro de la parte visible de la región: siempre debe quedar al descubierto.
    probe((Math.max(r.left, 0) + Math.min(r.right, vw)) / 2, (Math.max(r.top, 0) + Math.min(r.bottom, vh)) / 2);
    if (!seen) return 'ningún punto de la región a la vista';
    return errors.length ? errors.slice(0, 3).join(' · ') : 'ok';
  }, selector)).toBe('ok');
}

test('la guía abre tras la intro con velo, deja ver solo la región de cada paso y Terminar devuelve el foco', async ({ page }) => {
  await toConsole(page);
  const launcher = page.locator('.sv-launcher[data-ready="true"]');
  await expect(guide(page)).toHaveCount(1);
  // El panel de Surco no se abre: la guía vive en su propio velo.
  await expect(page.getByRole('dialog', { name: 'Surco', exact: true })).toHaveCount(0);
  for (const [i, step] of STEPS.entries()) {
    const dialog = page.getByRole('dialog', { name: step.title });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(`Paso ${i + 1} de 6`)).toBeVisible();
    await expect(page.locator('.tour-overlay [aria-live="polite"]')).toContainText(`Paso ${i + 1} de 6`);
    const pose = guide(page).locator('.sv-sprite[data-sheet="guia"]');
    await expect(pose).toBeVisible();
    await expect(pose).toHaveAttribute('data-frame', String(i));
    if (isCompact(page)) {
      await expect(page.locator('.pc-panel--map')).toBeVisible({ visible: step.region === '.pc-map' });
    }
    await expectOnlyRegionUncovered(page, (isCompact(page) && step.compact) || step.region);
    if (i < STEPS.length - 1) await dialog.getByRole('button', { name: 'Siguiente' }).click();
  }
  await expect(page.getByText(/Ejemplo · no programa nada/)).toBeVisible();
  await page.getByRole('button', { name: 'Terminar' }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(launcher).toBeVisible();
  await expect(launcher).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('rastragua.surco.tour'))).toBe('done');
  await expect(page.locator('[data-tour-active]')).toHaveCount(0);
});

test('la guía atrapa el foco, Escape la salta y devuelve el foco al lanzador; Ayuda la repite tras recargar', async ({ page }) => {
  // Dos recorridos y una recarga: más tiempo que el de por defecto cuando corre junto al resto de la batería.
  test.setTimeout(60_000);
  await toConsole(page);
  const first = page.getByRole('dialog', { name: STEPS[0].title });
  await expect(first).toBeVisible();
  await expect(first.getByRole('heading', { name: STEPS[0].title })).toBeFocused();
  await first.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('dialog', { name: STEPS[1].title })).toBeVisible();
  // Tab recorre solo el bocadillo y la cola resaltada, y pasa por la región.
  const where: string[] = [];
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab');
    where.push(await page.evaluate(() => {
      const a = document.activeElement;
      if (a?.closest('.tg-bubble')) return 'guía';
      if (a && document.querySelector('.pc-queue')?.contains(a)) return 'región';
      return `fuera: ${a?.tagName}.${a?.className}`;
    }));
  }
  expect(where.filter(w => w.startsWith('fuera'))).toEqual([]);
  expect(where).toContain('región');
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  const launcher = page.locator('.sv-launcher[data-ready="true"]');
  await expect(launcher).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('rastragua.surco.tour'))).toBe('done');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(guide(page)).toHaveCount(0);
  await launcher.click();
  await page.getByRole('dialog', { name: 'Surco', exact: true }).getByRole('button', { name: 'Ayuda' }).click();
  await expect(page.getByRole('dialog', { name: 'Surco', exact: true })).toHaveCount(0);
  await expect(bubble(page)).toContainText('Paso 1 de 6');
  await expectOnlyRegionUncovered(page, STEPS[0].region);
});

test('«Ver la guía otra vez» de la Configuración repite la guía con el velo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rastragua.surco.tour', 'done'));
  await toConsole(page);
  await expect(page.locator('.sv-launcher[data-ready="true"]')).toBeAttached();
  // En pantalla pequeña el engranaje visible es el de la barra de marca.
  await page.getByRole('button', { name: 'Configuración' }).locator('visible=true').first().click();
  // Con el teclado: el diálogo de Configuración puede seguir animándose al abrirse.
  await page.getByRole('dialog', { name: 'Configuración' }).getByRole('button', { name: /Ver la guía otra vez/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: STEPS[0].title })).toBeVisible();
  await expectOnlyRegionUncovered(page, STEPS[0].region);
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
});

test('la voz graba, deja la transcripción editable y se puede enviar al chat', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rastragua.surco.tour', 'done'));
  await fakeMicrophone(page);
  await toConsole(page);
  await page.locator('.sv-launcher[data-ready="true"]').click();
  const dialog = page.getByRole('dialog', { name: 'Surco', exact: true });
  await dialog.getByRole('button', { name: /grabar una pregunta/ }).click();
  await expect(dialog.locator('.sv-voice.is-recording')).toBeVisible();
  await dialog.getByRole('button', { name: 'Detener la grabación' }).click();
  const input = dialog.getByRole('textbox', { name: /Escribe a Surco/ });
  await expect(input).toHaveValue('¿Qué parcela reviso primero?');
  await expect(dialog.locator('.sv-voice__text')).toContainText('Transcripción simulada');
  await input.fill('¿Qué parcela reviso primero hoy?');
  await input.press('Enter');
  await expect(dialog.locator('.sv-msg--user')).toContainText('¿Qué parcela reviso primero hoy?');
  await expect(dialog.getByRole('button', { name: 'Escuchar' }).last()).toBeVisible();
});

test('un permiso de micrófono denegado se explica y se anuncia', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rastragua.surco.tour', 'done');
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denegado', 'NotAllowedError'); };
  });
  await toConsole(page);
  await page.locator('.sv-launcher[data-ready="true"]').click();
  const dialog = page.getByRole('dialog', { name: 'Surco', exact: true });
  await dialog.getByRole('button', { name: /grabar una pregunta/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('permiso para usar el micrófono');
  // El campo de texto sigue disponible.
  await expect(dialog.getByRole('textbox', { name: /Escribe a Surco/ })).toBeEnabled();
});

test('la guía bloquea la página con rueda, teclado y gesto táctil y la libera al salir', async ({ page, isMobile }) => {
  await toConsole(page);
  await expect(guide(page)).toBeVisible();
  await expect(page.locator('.tg-avatar .sv-avatar__float')).toHaveCSS('animation-name', 'tour-saludo');
  await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
  await page.waitForTimeout(800);
  const y = () => page.evaluate(() => window.scrollY);
  const start = await y();
  await page.mouse.move(120, 180);
  for (const delta of [500, -500]) {
    await page.mouse.wheel(0, delta);
    await page.keyboard.press(delta > 0 ? 'PageDown' : 'PageUp');
    await page.waitForTimeout(300);
    expect(await y()).toBe(start);
  }
  if (isMobile) {
    const cdp = await page.context().newCDPSession(page);
    for (const [type, top] of [['touchStart', 420], ['touchMove', 300], ['touchMove', 140], ['touchEnd', 0]] as const) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: top ? [{ x: 125, y: top }] : [] });
    }
    await page.waitForTimeout(300);
    expect(await y()).toBe(start);
  }
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveCSS('overflow-y', 'hidden');
  await page.mouse.wheel(0, 380);
  await expect.poll(y).not.toBe(start);
});

test('si falta la hoja de ilustraciones, la guía conserva el avatar original', async ({ page }) => {
  await page.route('**/assistant/surco-guia-24.webp', route => route.abort());
  await toConsole(page);
  await expect(guide(page).locator('.sv-avatar__img.is-shown')).toBeVisible();
  await expect(guide(page).locator('.sv-sprite')).toBeHidden();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(guide(page).locator('.sv-avatar__img.is-shown')).toBeVisible();
});

test('Siguiente conserva contraste tras pulsar y pasar el puntero en tema oscuro', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rastragua.theme', 'dark'));
  await toConsole(page);
  const next = guide(page).getByRole('button', { name: 'Siguiente' });
  await next.click();
  await next.click();
  await expect(guide(page)).toContainText('El plano muestra las señales');
  await next.hover();
  await expect(next).toBeEnabled();
  await expect.poll(() => next.evaluate(el => {
    const css = getComputedStyle(el);
    const canvas = document.createElement('canvas').getContext('2d')!;
    const luminance = (color: string) => {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data).map(n => {
        const v = n / 255;
        return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const a = luminance(css.color), b = luminance(css.backgroundColor);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  })).toBeGreaterThanOrEqual(4.5);
  await next.click();
  await expect(guide(page)).toContainText('La ficha explica el porqué');
});
