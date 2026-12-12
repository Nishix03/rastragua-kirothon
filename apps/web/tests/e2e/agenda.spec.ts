import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('una visita de varios días no registra nada hasta confirmar, se puede editar y cancelar',async({page})=>{
  test.skip(!process.env.PLAYWRIGHT_BASE_URL || !!process.env.PLAYWRIGHT_FIXTURE, 'Usa la web con la API y respuestas controladas.');
  const scenario = JSON.parse(readFileSync(new URL('../../../../contracts/scenario.example.json', import.meta.url),'utf8'));
  let visit: { parcel:string; times:number[]; version:string; push:boolean; delivered:number[] } | undefined;
  let puts = 0;
  await page.addInitScript(()=>{localStorage.setItem('rastragua.surco.tour','done');sessionStorage.setItem('rastragua.intro','1');});
  await page.route(/\/v1\/(scenario|sessions\/)/, route => {
    const req=route.request();
    if (req.method()==='PUT') {
      puts++;
      return route.fulfill({status:201,json:{parcelId:'p01',status:'PROGRAMADA',createdAt:new Date().toISOString()}});
    }
    return route.fulfill({json:req.url().endsWith('scenario') ? scenario : {inspections:[]}});
  });
  await page.route('**/v1/agenda',route=>{
    const body=route.request().postDataJSON();
    if (body.action==='list') return route.fulfill({json:{visits:visit?[visit]:[]}});
    if (body.action==='save') visit={parcel:body.parcel,times:body.times,version:crypto.randomUUID(),push:false,delivered:[]};
    else if (body.action==='cancel') visit=undefined;
    return route.fulfill({json:{visit}});
  });
  await page.goto('/#consola');
  const dialog=page.locator('.ag-dialog');
  await page.getByRole('button',{name:'Programar inspección'}).click();
  await expect(dialog).toBeVisible();
  await dialog.getByText('Añadir otro día',{exact:false}).click();
  const opt=dialog.getByRole('checkbox');
  if (await opt.count()) await opt.uncheck();
  expect(puts).toBe(0);
  expect(visit).toBeUndefined();
  await dialog.getByText('Guardar en agenda').click();
  await expect(dialog.getByRole('status')).toContainText('Guardada');
  expect(visit?.times).toHaveLength(2);
  expect(puts).toBe(1);
  const ics=decodeURIComponent((await dialog.locator('a[download]').getAttribute('href'))!);
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  await dialog.getByText('Editar').click();
  await dialog.getByRole('button',{name:'Quitar día 2'}).click();
  await dialog.getByText('Guardar en agenda').click();
  await expect(dialog.getByRole('status')).toContainText('Guardada');
  expect(visit?.times).toHaveLength(1);
  await dialog.getByText('Editar').click();
  page.once('dialog',confirm=>confirm.accept());
  await dialog.getByText('Quitar fechas y avisos').click();
  await expect(dialog.getByRole('status')).toContainText('Se quitaron');
  expect(visit).toBeUndefined();
  expect(puts).toBe(1);
});
