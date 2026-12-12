// Adaptador exclusivo para ensayos Playwright sobre la demo publicada.
// Una instancia por ensayo. Adjuntar ANTES de navegar y bloquear service workers.
const { randomUUID } = require('node:crypto');
const { strict: assert } = require('node:assert');

const web = 'https://main.d1w78scu5l2kjd.amplifyapp.com';
const api = 'https://lfsakcpwlg.execute-api.us-east-2.amazonaws.com';
const surco = 'https://hd6kpsq945.execute-api.us-east-2.amazonaws.com/v1/surco/demo/chat';

function ensayo() {
  const id = randomUUID();
  let shared;
  let sent = false;
  const blocked = [];
  async function attach(page) {
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();
      const block = () => {
        blocked.push(method);
        return route.abort();
      };
      if (url.origin === api) {
        const match = /^\/v1\/sessions\/([a-f0-9-]{36})\/(scenario|inspections|reports\/p03)$/.exec(url.pathname);
        if (!match) return block();
        const [, room, action] = match;
        if (!shared && method === 'GET') shared = room;
        if (room !== shared || room === id || url.search) return block();
        if (method !== 'GET') {
          if (method !== 'PUT' || action !== 'reports/p03' || sent ||
              req.postDataJSON()?.reporter?.name !== 'Ana Ejemplo') return block();
          sent = true;
        }
        return route.continue({ url: api + '/v1/sessions/' + id + '/' + action });
      }
      if (req.url() === surco && method === 'POST') {
        const body = req.postDataJSON();
        if (body.sessionId) {
          if (!shared || body.sessionId !== shared) return block();
          body.sessionId = id;
          return route.continue({ postData: JSON.stringify(body) });
        }
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) return block();
      return route.continue();
    });
  }
  function checkQr(url) {
    assert(shared && url === web + '/reportar/?s=' + shared, 'QR público inesperado');
  }
  function verify(expectedReport) {
    assert.equal(blocked.length, 0, 'Operación imprevista durante el ensayo');
    assert.equal(sent, expectedReport, 'Envío de reporte inesperado');
  }
  return { id, attach, checkQr, verify };
}
module.exports = { ensayo };


// Prueba reproducible con dos salas nuevas. Solo las solicitudes de la prueba
// cambian de sala. Nunca abrir el QR de producción fuera del navegador controlado.
async function run() {
  const { chromium, expect } = require('../../apps/web/node_modules/@playwright/test');
  const decode = require('jsqr');
  const browser = await chromium.launch();
  try {
    const room = ensayo();
    const empty = ensayo();
    async function open(target, url, mobile = false) {
      const page = await browser.newPage({
        serviceWorkers: 'block', locale: 'es-PE', reducedMotion: 'reduce',
        isMobile: mobile, hasTouch: mobile,
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 },
      });
      await target.attach(page);
      await page.addInitScript(() => {
        localStorage.setItem('rastragua.surco.tour', 'done');
        sessionStorage.setItem('rastragua.intro', '1');
      });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      return page;
    }
    const pc = await open(room, web + '/#consola');
    const image = pc.locator('img[alt*="Código QR"]');
    const pixels = await image.evaluate(async img => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 730;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 730, 730);
      ctx.drawImage(img, 40, 40, 650, 650);
      return Array.from(ctx.getImageData(0, 0, 730, 730).data);
    });
    const url = decode(Uint8ClampedArray.from(pixels), 730, 730)?.data;
    room.checkQr(url);
    const phone = await open(room, url, true);
    for (const name of [/Parcela 03/, 'Sí, hace más de 2 días', 'Casi toda',
      'Sí, llovió fuerte', 'Se desbordó o se rompió']) {
      await phone.getByRole('button', { name }).tap();
    }
    await phone.getByLabel(/Nombre completo/).fill('Ana Ejemplo');
    await phone.getByRole('button', { name: 'Enviar reporte' }).tap();
    await phone.getByRole('heading', { name: 'Ya llegó al coordinador' }).waitFor();
    await pc.getByRole('button', { name: 'Actualizar la cola' }).click();
    await expect(pc.getByLabel('Reportes recibidos')).toContainText('Ana Ejemplo', { timeout: 15000 });
    await pc.locator('.pc-item').filter({ hasText: 'Parcela 03' }).first().click();
    await expect(pc.locator('.pc-field-report .fr-worker').first()).toContainText('Ana Ejemplo');
    for (const target of [room, empty]) {
      const res = await fetch(surco, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { Origin: web, 'X-Surco-Client': randomUUID(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: target.id, message: '¿Quién reportó en la parcela tres?' }),
      });
      assert.equal(res.status, 200, 'Chat HTTP ' + res.status + ' ' + (res.headers.get('x-request-id') || ''));
      const answer = await res.json();
      assert(answer.speechToken && !/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i.test(answer.text));
      if (target === room) assert(answer.text.includes('Ana Ejemplo') && answer.text.includes('Parcela 03'));
      else assert(!answer.text.includes('Ana') && answer.text.includes('no hay reportes'));
      const visits = await fetch(api + '/v1/sessions/' + target.id + '/inspections', { signal: AbortSignal.timeout(15000) });
      assert(visits.ok && (await visits.json()).inspections.length === 0);
      target.verify(target === room);
    }
    console.log('QR y ficha correctos. Dos respuestas firmadas, nombre aislado y cero inspecciones.');
  } finally { await browser.close(); }
}
if (require.main === module) run().catch(error => {
  console.error('Falló el ensayo aislado.', error.name, /^Chat HTTP/.test(error.message) ? error.message : '', error.stack?.split('\n').find(s => s.includes('at run (')) || '');
  process.exitCode = 1;
});
