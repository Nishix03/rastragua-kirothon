import { expect, test, type Page } from '@playwright/test';

// Modo voz simulado (build fixture) con un micrófono sintético de Chromium: «Hablar con Surco», grabar,
// revisar y editar el texto, confirmar la propuesta y volver al chat con la transcripción en el historial.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

const programs = () => test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL) && !process.env.PLAYWRIGHT_FIXTURE, 'Programa una inspección local.');

async function prepare(page: Page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ }
    // Sin red en las pruebas: el reconocimiento del navegador queda fuera y la transcripción es simulada.
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    // Registra las pistas del micrófono para comprobar que se liberan.
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const tracks: MediaStreamTrack[] = [];
    (window as unknown as { __micTracks: MediaStreamTrack[] }).__micTracks = tracks;
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
}

const liveTracks = (page: Page) => page.evaluate(() =>
  (window as unknown as { __micTracks: MediaStreamTrack[] }).__micTracks.filter(t => t.readyState === 'live').length);

async function openVoiceMode(page: Page) {
  await page.locator('.sv-launcher[data-ready="true"]').click();
  const dialog = page.getByRole('dialog', { name: 'Surco' });
  await dialog.getByRole('button', { name: 'Hablar con Surco' }).click();
  const view = dialog.getByRole('region', { name: 'Modo voz con Surco' });
  await expect(view).toBeVisible();
  await expect(view.getByText('Modo voz simulado')).toBeVisible();
  return { dialog, view };
}

test('graba con el micrófono sintético, revisa el texto y programa solo tras confirmar', async ({ page }) => {
  programs();
  await prepare(page);
  const { dialog, view } = await openVoiceMode(page);
  await expect(dialog.getByRole('textbox', { name: 'Escribe a Surco' })).toBeHidden();

  await view.getByRole('button', { name: 'Hablar' }).click();
  await expect(view.getByText('Te escucho')).toBeVisible({ timeout: 15_000 });
  await expect(view.locator('.sv-sprite[data-sheet="voz"][data-frame="1"]')).toBeVisible();
  await expect(view.locator('.sv-avatar__float')).toHaveCSS('animation-name', 'voz-escucha');
  await expect(view.locator('.sv-vm__clock')).toContainText('/ 00:15');
  expect(await liveTracks(page)).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  await view.getByRole('button', { name: 'Detener y transcribir' }).click();

  // El micrófono se suelta al parar y el texto queda editable, sin enviarse solo.
  const draft = view.getByRole('textbox');
  await expect(draft).toBeFocused();
  await expect(view.getByText(/Transcripción simulada/)).toBeVisible();
  expect(await liveTracks(page)).toBe(0);
  await draft.fill('Programa la inspección de la parcela más urgente');
  await view.getByRole('button', { name: 'Enviar pregunta' }).click();

  const confirm = view.getByRole('button', { name: 'Confirmar y programar' });
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  const queue = page.getByRole('region', { name: 'Cola de parcelas' });
  await expect(queue).toContainText('0 inspecciones programadas');
  await confirm.click();
  await expect(queue).toContainText('1 inspección programada');

  await view.getByRole('button', { name: 'Volver al chat' }).last().click();
  await expect(view).toBeHidden();
  const log = dialog.getByRole('log');
  await expect(log.locator('.sv-msg--user')).toContainText('Programa la inspección de la parcela más urgente');
  await expect(log.getByRole('button', { name: 'Confirmar y programar' })).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Escribe a Surco' })).toBeFocused();
});

test('Escape termina la conversación y cerrar el panel mientras graba suelta el micrófono', async ({ page }) => {
  await prepare(page);
  const { dialog, view } = await openVoiceMode(page);
  await view.getByRole('button', { name: 'Hablar' }).click();
  // El dispositivo sintético de Chromium puede tardar en abrirse con varios navegadores a la vez.
  await expect(view.getByRole('button', { name: 'Detener y transcribir' })).toBeVisible({ timeout: 15_000 });
  expect(await liveTracks(page)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(view.getByText('Conversación terminada')).toBeVisible();
  expect(await liveTracks(page)).toBe(0);
  await expect(dialog).toBeVisible();

  await view.getByRole('button', { name: 'Volver al chat' }).click();
  await dialog.getByRole('button', { name: 'Hablar con Surco' }).click();
  await view.getByRole('button', { name: 'Hablar' }).click();
  // El dispositivo sintético de Chromium puede tardar en abrirse con varios navegadores a la vez.
  await expect(view.getByRole('button', { name: 'Detener y transcribir' })).toBeVisible({ timeout: 15_000 });
  expect(await liveTracks(page)).toBeGreaterThan(0);
  await dialog.getByRole('button', { name: 'Cerrar Surco' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => liveTracks(page)).toBe(0);
});
