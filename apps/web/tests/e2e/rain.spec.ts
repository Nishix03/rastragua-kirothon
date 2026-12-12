import { expect, test } from '@playwright/test';

test('avisa desde 50 %, eleva a 80 % y respeta la elección de ubicación', async ({page,context})=>{
  await page.addInitScript(()=>localStorage.setItem('rastragua.surco.tour','done'));
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:-6.71234,longitude:-79.8882});
  let latitude = '';
  let percentage = 49;
  await page.route('https://api.open-meteo.com/**',route=>{
    latitude=new URL(route.request().url()).searchParams.get('latitude') ?? '';
    return route.fulfill({json:{hourly:{
      time:Array.from({length:7},(_,i)=>3600*(i+Math.floor(Date.now()/3600000))),
      precipitation_probability:[100,2,percentage,3,4,5,6],
    }}});
  });
  await page.goto('/#consola');
  await expect(page.locator('#lluvia')).toHaveAttribute('data-level','0');
  await expect(page.locator('#rain-place')).toHaveText('Chiclayo');
  // Línea cerrada: lugar, nivel en texto, máximo y cuándo.
  await expect(page.locator('#rain-level')).toHaveText('Sin alerta');
  await expect(page.locator('#rain-when')).toHaveText('Ninguna hora llega al 50 %');
  await expect(page.locator('#rain-details')).toBeHidden();
  await page.locator('#rain-open').click();
  await expect(page.locator('#rain-open')).toHaveAttribute('aria-expanded','true');
  for (const [chance,level] of [[50,1],[79,1],[80,2],[100,2]]) {
    percentage=chance;
    await page.locator('#rain-refresh').click();
    await expect(page.locator('#rain-percent')).toHaveText(chance+'%');
    await expect(page.locator('#lluvia')).toHaveAttribute('data-level',String(level));
    await expect(page.locator('#rain-level')).toHaveText(level === 2 ? 'Alerta alta' : 'Alerta leve');
    await expect(page.locator('#rain-when')).toContainText('Probable desde las');
  }
  await page.locator('#rain-gps').click();
  await expect(page.locator('#rain-place')).toHaveText('Tu zona');
  await expect.poll(()=>latitude).toBe('-6.71');
  await page.locator('#rain-reset').click();
  await expect(page.locator('#rain-place')).toHaveText('Chiclayo');
});

test('el parte abierto muestra columnas por hora, umbrales rotulados y una tabla equivalente', async ({page})=>{
  await page.addInitScript(()=>localStorage.setItem('rastragua.surco.tour','done'));
  await page.route('https://api.open-meteo.com/**',route=>route.fulfill({json:{hourly:{
    time:Array.from({length:7},(_,i)=>3600*(i+Math.floor(Date.now()/3600000))),
    precipitation_probability:[0,85,90,60,30,10,5],
  }}}));
  await page.goto('/#lluvia');
  // El enlace #lluvia abre el parte.
  await expect(page.locator('#rain-details')).toBeVisible();
  await expect(page.locator('#rain-level')).toHaveText('Alerta alta');
  await expect(page.locator('#rain-when')).toContainText('Probable hasta las');
  await expect(page.locator('#rain-hours > li')).toHaveCount(6);
  await expect(page.locator('#rain-hours > li[data-peak]')).toHaveCount(1);
  await expect(page.locator('#rain-hours > li[data-peak] .rain-col__val')).toHaveText('90%');
  await expect(page.locator('.rain-rule--alta')).toContainText('80 %');
  await expect(page.locator('.rain-rule--leve')).toContainText('50 %');
  await expect(page.locator('.rain-caveat')).toContainText('Probabilidad, no intensidad');
  // Tabla para lectores de pantalla con los mismos datos.
  const rows = page.locator('#rain-table tr');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(1)).toContainText('90 %');
  await expect(rows.nth(1)).toContainText('Alerta alta');
  await expect(page.getByRole('table')).toHaveCount(1);
  // Jerarquía de acciones y pie discreto.
  await expect(page.locator('#rain-notify')).toHaveClass(/rain-btn--primary/);
  await expect(page.locator('#rain-gps')).toBeVisible();
  await expect(page.locator('#rain-map')).toBeVisible();
  await expect(page.locator('.rain-foot #rain-refresh')).toBeVisible();
  // Cerrar vuelve a una sola línea.
  await page.locator('#rain-open').click();
  await expect(page.locator('#rain-details')).toBeHidden();
});

test('sin pronóstico se dice en texto y se puede reintentar', async ({page})=>{
  await page.addInitScript(()=>localStorage.setItem('rastragua.surco.tour','done'));
  await page.route('https://api.open-meteo.com/**',route=>route.fulfill({status:503,body:''}));
  await page.goto('/#consola');
  await expect(page.locator('#rain-level')).toHaveText('Sin pronóstico');
  await expect(page.locator('#rain-percent')).toHaveText('—');
  await expect(page.locator('#rain-when')).toContainText('Actualizar');
});

test('volver a Chiclayo prevalece aunque siga cargando el pronóstico del GPS',async({page,context})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('rastragua.surco.tour','done');
    if (!localStorage.getItem('rastragua.rain.gps')) localStorage.setItem('rastragua.rain.gps','on');
  });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:-6.70,longitude:-79.91});
  let release!: () => void;
  const delay=new Promise<void>(resolve=>{release=resolve;});
  await page.route('https://api.open-meteo.com/**',async route=>{
    const lat=Number(new URL(route.request().url()).searchParams.get('latitude'));
    if (lat===-6.70) await delay;
    return route.fulfill({json:{hourly:{
      time:Array.from({length:7},(_,i)=>3600*(i+Math.floor(Date.now()/3600000))),
      precipitation_probability:Array(7).fill(lat===-6.70?95:30),
    }}});
  });
  await page.goto('/#consola');
  await expect(page.locator('#rain-place')).toHaveText('Lambayeque');
  await page.locator('#rain-open').click();
  try {
    await page.locator('#rain-reset').click({timeout:4000});
    await expect(page.locator('#rain-place')).toHaveText('Chiclayo',{timeout:3000});
  } finally { release(); }
  await expect(page.locator('#rain-percent')).toHaveText('30%');
  expect(await page.evaluate(()=>localStorage.getItem('rastragua.rain.gps'))).toBe('off');
  await page.reload();
  await expect(page.locator('#rain-place')).toHaveText('Chiclayo');
  await expect(page.locator('#rain-optin')).toBeHidden();
});
