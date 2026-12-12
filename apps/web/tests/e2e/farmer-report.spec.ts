import { expect as baseExpect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// El escenario canónico del contrato, leído del disco (sin import de JSON, que exige atributos en ESM).
const scenario = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../contracts/scenario.example.json', import.meta.url)), 'utf8')) as {
  name: string;
  parcels: Array<{ id: string; priority: string; [key: string]: unknown }>;
};

/*
  Reporte del agricultor en dos navegadores (contracts/api-v1.md, rutas de reportes y escenario por sesión).

  La API live se simula con context.route: un backend en memoria, compartido por los contextos, que guarda el último
  reporte por sesión y parcela y devuelve el escenario de la sesión con la prioridad recalculada y reordenado.
  Contexto A: la consola del coordinador. Contexto B: el agricultor abre el enlace de la invitación (?s=<sesión de A>).
  Contexto C: otra consola, con otra sesión, que no debe ver el reporte.

  Necesita un build live (PUBLIC_DATA_MODE=live y cualquier PUBLIC_API_BASE_URL, p. ej. https://api.rastragua.test):
  en el build fixture los datos viven en el localStorage de cada navegador y la prueba se salta sola.
*/
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

type Observations = { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean };
type Priority = 'ALTA' | 'MEDIA' | 'BAJA';
const rank: Record<Priority, number> = { ALTA: 3, MEDIA: 2, BAJA: 1 };

/** Regla del contrato (los tres booleanos deciden; el detalle solo desempata dentro de una prioridad). */
function rule(o: Observations): { priority: Priority; reasons: string[] } {
  const reasons: string[] = [];
  if (o.standingWater) reasons.push('STANDING_WATER');
  if (o.recentHeavyRain) reasons.push('RECENT_HEAVY_RAIN');
  if (o.drainageLimited) reasons.push('DRAINAGE_LIMITED');
  const priority: Priority = o.standingWater || (o.recentHeavyRain && o.drainageLimited) ? 'ALTA' : o.recentHeavyRain || o.drainageLimited ? 'MEDIA' : 'BAJA';
  return { priority, reasons: reasons.length ? reasons : ['NO_SIGNALS'] };
}

function mockApi() {
  const reports = new Map<string, Map<string, Record<string, unknown>>>();
  const calls: string[] = [];
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-Request-Id',
  };
  const reply = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', headers: { ...cors, 'X-Request-Id': `req-${calls.length}` }, body: JSON.stringify(body) });

  async function handle(route: Route) {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    calls.push(`${request.method()} ${url.pathname}`);
    if (url.pathname === '/v1/scenario') return reply(route, scenario);
    const m = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/(scenario|inspections|reports\/([^/]+))$/);
    if (!m) return reply(route, { code: 'NOT_FOUND', message: 'Ruta desconocida', requestId: 'req-404' }, 404);
    const [, session, kind, parcelId] = m;
    const own = reports.get(session) ?? new Map<string, Record<string, unknown>>();
    reports.set(session, own);
    if (kind === 'inspections') return reply(route, { inspections: [] });
    if (kind === 'scenario') {
      const parcels = scenario.parcels.map(p => {
        const r = own.get(p.id);
        return r ? { ...p, reporter: r.reporter, observations: r.observations, priority: r.priority, reasons: r.reasons, reportedAt: r.reportedAt, ...(r.details ? { details: r.details } : {}) } : p;
      });
      // Misma prioridad: primero la reportada (más grave en este escenario), después por id.
      parcels.sort((a, b) => rank[b.priority as Priority] - rank[a.priority as Priority]
        || Number('reportedAt' in b) - Number('reportedAt' in a) || a.id.localeCompare(b.id));
      return reply(route, { ...scenario, parcels });
    }
    const body = JSON.parse(request.postData() ?? '{}') as Observations & { details?: unknown; reporter?: unknown };
    const keys = Object.keys(body).filter(k => k !== 'details' && k !== 'reporter').sort().join(',');
    if (keys !== 'drainageLimited,recentHeavyRain,standingWater') return reply(route, { code: 'INVALID_REPORT', message: 'Cuerpo inválido', requestId: 'req-400' }, 400);
    const observations = { standingWater: body.standingWater, recentHeavyRain: body.recentHeavyRain, drainageLimited: body.drainageLimited };
    const report = { reporter: body.reporter, parcelId, observations, reportedAt: new Date().toISOString(), ...rule(observations), ...(body.details ? { details: body.details } : {}) };
    own.set(parcelId, report);
    return reply(route, report);
  }
  return { calls, attach: (context: BrowserContext) => context.route(/\/v1\/(scenario|sessions\/)/, handle) };
}

async function prepare(context: BrowserContext) {
  // Sin guía de Surco ni intro: la prueba se centra en la cola y el formulario.
  await context.addInitScript(() => {
    try { localStorage.setItem('rastragua.surco.tour', 'done'); sessionStorage.setItem('rastragua.intro', '1'); } catch { /* sin almacenamiento */ }
  });
}

async function openConsole(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: scenario.name })).toBeVisible();
  const live = page.getByText('Escenario simulado · conectado a la API');
  if (!(await live.count())) test.skip(true, 'Build fixture: los reportes viven en el localStorage de cada navegador. Compila con PUBLIC_DATA_MODE=live.');
  // En pantalla pequeña la cola vive tras la pestaña «Cola» del selector: se elige antes de localizarla.
  const colaTab = page.getByRole('tablist', { name: 'Vista de la consola' }).getByRole('tab', { name: 'Cola' });
  if (await colaTab.isVisible()) await colaTab.click();
  return page.getByRole('region', { name: 'Cola de parcelas' });
}

/** Nombres de las parcelas de la cola en orden («Parcela 03», …). */
const order = (queue: ReturnType<Page['getByRole']>) =>
  queue.getByRole('button', { name: /^Parcela \d+/ }).evaluateAll(els => els.map(el => el.textContent?.match(/Parcela \d+/)?.[0] ?? ''));

test('el agricultor reporta desde otro navegador y la consola de esa sesión se reordena; otra sesión queda aislada', async ({ browser, baseURL, viewport }) => {
  const api = mockApi();
  const options = { baseURL, viewport };
  const [coordinator, farmer, other] = await Promise.all([browser.newContext(options), browser.newContext(options), browser.newContext(options)]);
  for (const context of [coordinator, farmer, other]) { await prepare(context); await api.attach(context); }

  try {
    // A · consola del coordinador: orden inicial del contrato.
    const consolePage = await coordinator.newPage();
    const queue = await openConsole(consolePage);
    await expect.poll(() => order(queue)).toEqual(['Parcela 01', 'Parcela 02', 'Parcela 03']);
    const session = await consolePage.evaluate(() => localStorage.getItem('rastragua.sessionId'));
    expect(session).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    // En pantalla pequeña la invitación está plegada tras «Reporte del agricultor».
    const fold = consolePage.getByRole('button', { name: /^Reporte(?: QR)? del agricultor/ });
    if (await fold.isVisible()) await fold.click();
    // El enlace de la invitación lleva la misma sesión y apunta al mismo despliegue.
    const href = await consolePage.getByRole('link', { name: /^(Abrir el formulario de reporte|Reportar)\b/ }).getAttribute('href');
    const link = new URL(href!);
    expect(link.origin).toBe(new URL(consolePage.url()).origin);
    expect(link.pathname).toBe('/reportar/');
    expect(link.searchParams.get('s')).toBe(session);

    // B · el agricultor, en otro navegador, abre el enlace y reporta la Parcela 03.
    const farmerPage = await farmer.newPage();
    await farmerPage.goto(link.href);
    await farmerPage.getByRole('button', { name: /Parcela 03/ }).click();
    await farmerPage.getByRole('button', { name: 'Sí, hace más de 2 días' }).click();
    await farmerPage.getByRole('button', { name: 'Casi toda' }).click();
    await farmerPage.getByRole('button', { name: 'Sí, llovió fuerte' }).click();
    await farmerPage.getByRole('button', { name: 'Se desbordó o se rompió' }).click();
    await farmerPage.getByLabel(/Nombre completo/).fill('María León');
    await farmerPage.getByRole('button', { name: 'Enviar reporte' }).click();
    await expect(farmerPage.getByRole('heading', { name: 'Ya llegó al coordinador' })).toBeVisible();
    await expect(farmerPage.getByText('Prioridad alta')).toBeVisible();
    // El navegador del agricultor no adopta la sesión del enlace como propia: el reporte va a la sesión del enlace.
    expect(await farmerPage.evaluate(() => localStorage.getItem('rastragua.sessionId'))).not.toBe(session);
    expect(api.calls).toContain(`PUT /v1/sessions/${session}/reports/p03`);

    // A · sin recargar: «Actualizar la cola» (o el sondeo, o volver a la pestaña) trae el escenario recalculado.
    await consolePage.getByRole('button', { name: 'Actualizar la cola' }).click();
    await expect.poll(() => order(queue)).toEqual(['Parcela 03', 'Parcela 01', 'Parcela 02']);
    const toast = consolePage.getByLabel('Reportes recibidos');
    await expect(toast).toContainText('María León');
    await expect(toast).toContainText(/ID [a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/);
    const reported = queue.getByRole('button', { name: /^Parcela 03/ });
    await expect(reported).toContainText('Prioridad alta');
    const reportTime = reported.getByText(/^Reportada /);
    await expect(reportTime).toBeVisible();
    const crop = await reported.locator('.pc-item__crop').boundingBox();
    const time = await reportTime.boundingBox();
    expect(time!.y).toBeGreaterThanOrEqual(crop!.y + crop!.height);
    await reported.click();
    const detail = consolePage.getByRole('region', { name: 'Parcela 03', exact: true });
    await expect(detail.getByText('Agua acumulada en la parcela')).toBeAttached();
    await expect(detail.getByText('agua hace más de 2 días · casi toda afectada · canal o dren desbordado o roto')).toBeAttached();

    // C · otra sesión: mismo escenario inicial, sin el reporte de A.
    const otherPage = await other.newPage();
    const otherQueue = await openConsole(otherPage);
    const otherSession = await otherPage.evaluate(() => localStorage.getItem('rastragua.sessionId'));
    expect(otherSession).not.toBe(session);
    await expect.poll(() => order(otherQueue)).toEqual(['Parcela 01', 'Parcela 02', 'Parcela 03']);
    await expect(otherQueue.getByRole('button', { name: /^Parcela 03/ })).not.toContainText('Reportada');
    expect(api.calls.filter(c => c.startsWith('PUT')).every(c => c.includes(`/sessions/${session}/`))).toBe(true);
  } finally {
    await Promise.all([coordinator.close(), farmer.close(), other.close()]);
  }
});
