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

test('la guía abre una vez en el primer ingreso, se salta con teclado y Ayuda la repite tras recargar', async ({ page }) => {
  await toConsole(page);
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await expect(dialog.getByText('Guía · paso 1 de 4')).toBeVisible();
  await expect(page.locator('.pc-queue[data-tour-active]')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Siguiente' }).click();
  await expect(dialog.getByRole('log').getByText('Plano y sus capas')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const launcher = page.locator('.sv-launcher[data-ready="true"]');
  await expect(launcher).toBeFocused();
  await expect(page.locator('[data-tour-active]')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(dialog).toBeHidden();
  await launcher.click();
  await dialog.getByRole('button', { name: 'Ayuda' }).click();
  await expect(dialog.getByText('Guía · paso 1 de 4')).toBeVisible();
});

test('la guía se termina con toques y deja el lanzador en su sitio', async ({ page }) => {
  await toConsole(page);
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await expect(dialog.getByText('Guía · paso 1 de 4')).toBeVisible();
  const launcher = page.locator('.sv-launcher[data-ready="true"]');
  for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: 'Siguiente' }).click();
  await expect(dialog.getByText(/Ejemplo · no programa nada/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Terminar' }).click();
  await expect(dialog).toBeHidden();
  await expect(launcher).toBeVisible();
  await expect(launcher).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('rastragua.surco.tour'))).toBe('done');
});

test('la voz graba, deja la transcripción editable y se puede enviar al chat', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rastragua.surco.tour', 'done'));
  await fakeMicrophone(page);
  await toConsole(page);
  await page.locator('.sv-launcher[data-ready="true"]').click();
  const dialog = page.getByRole('dialog', { name: 'Surco' });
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
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await dialog.getByRole('button', { name: /grabar una pregunta/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('permiso para usar el micrófono');
  // El campo de texto sigue disponible.
  await expect(dialog.getByRole('textbox', { name: /Escribe a Surco/ })).toBeEnabled();
});
