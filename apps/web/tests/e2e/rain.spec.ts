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
  await page.locator('#rain-open').click();
  for (const [chance,level] of [[50,1],[79,1],[80,2],[100,2]]) {
    percentage=chance;
    await page.locator('#rain-refresh').click();
    await expect(page.locator('#rain-percent')).toHaveText(chance+'%');
    await expect(page.locator('#lluvia')).toHaveAttribute('data-level',String(level));
  }
  await page.locator('#rain-gps').click();
  await expect(page.locator('#rain-place')).toHaveText('Tu zona');
  await expect.poll(()=>latitude).toBe('-6.71');
  await page.locator('#rain-reset').click();
  await expect(page.locator('#rain-place')).toHaveText('Chiclayo');
});
