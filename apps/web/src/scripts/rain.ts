import { chiclayo, forecast, location, placeName, rainLevel, type Point } from '../../../../services/api/src/rain/forecast';
import { manager, enablePush, pushCapable, postNotice, NoticeError } from '../lib/web-push';
import { currentZone, zoneKey, selectedZone } from '../lib/rain-location';

const byId = (id: string) => document.getElementById('rain-' + id)!;
const root = document.getElementById('lluvia')!;
const opt = byId('optin');
const test = byId('test') as HTMLButtonElement;
const locate = byId('locate') as HTMLButtonElement;
const choice = 'rastragua.rain.gps';
const post = (body: object) => postNotice('rain', body);
const note = byId('note');
const details = byId('details');
const notify = byId('notify') as HTMLButtonElement;
const gps = byId('gps') as HTMLButtonElement;
const frame = byId('frame');
const open = byId('open');

const localTime = new Intl.DateTimeFormat('es-PE', {hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
// Presentación: nombre del nivel y frase de cuándo llega o para la lluvia (umbral leve, 50 %).
const levelName = ['Sin alerta', 'Alerta leve', 'Alerta alta'];
/** Cada valor horario cubre la hora que termina en `time`; se rotula por su inicio. */
const hourOf = (time: number) => localTime.format((time - 3600) * 1000);
function whenText(hours: {time: number; chance: number}[]) {
  const wet = hours.map(h => h.chance >= 50);
  if (!wet.includes(true)) return 'Ninguna hora llega al 50 %';
  if (wet[0]) {
    const dry = wet.indexOf(false);
    return dry < 0 ? 'Probable durante las 6 h' : 'Probable hasta las ' + hourOf(hours[dry].time);
  }
  return 'Probable desde las ' + hourOf(hours[wet.indexOf(true)].time);
}
let zone = currentZone();
let revision = 0;
let lastCheck = 0;
let enabled = false;
let pending = false;
let gpsRequest = 0;
const resetZone = byId('reset') as HTMLButtonElement;
function setPending(value: boolean) {
  pending = resetZone.disabled = value;
}

function expand(show: boolean) {
  details.hidden = !show;
  open.setAttribute('aria-expanded',String(show));
  if (!show) frame.replaceChildren();
}
open.onclick = () => {
  if (!details.hidden) note.textContent='';
  expand(details.hidden);
};
if (window.location.hash === '#lluvia') expand(true);
window.addEventListener('hashchange', () => {if (window.location.hash === '#lluvia') expand(true)});

async function refresh() {
  const id = ++revision;
  lastCheck = Date.now();
  byId('place').textContent = placeName(zone);
  byId('reset').hidden = !selectedZone();
  gps.querySelector('span')!.textContent = selectedZone() ? 'Actualizar GPS' : 'Usar ubicación';
  try {
    const {hours,peak,level} = await forecast(zone);
    if (id !== revision) return;
    root.dataset.level = String(level);
    byId('percent').textContent = peak.chance + '%';
    byId('level').textContent = levelName[level];
    byId('when').textContent = whenText(hours);
    byId('updated').textContent = ' · actualizado ' + localTime.format(Date.now());
    // Pluviómetro en miniatura de la línea cerrada.
    byId('spark').querySelectorAll('i').forEach((bar, i) => bar.style.setProperty('--p', String((hours[i]?.chance ?? 0) / 100)));
    // Columnas de agua (visual) y tabla equivalente (lectores de pantalla), desde los mismos datos.
    const cols = hours.map(h => {
      const li = document.createElement('li');
      li.style.setProperty('--p', String(h.chance / 100));
      li.dataset.level = String(rainLevel(h.chance));
      if (h === peak) li.dataset.peak = '';
      li.innerHTML = '<span class="rain-col__val"></span><span class="rain-col__tube"><span class="rain-col__water"></span></span><span class="rain-col__hour"></span>';
      li.querySelector('.rain-col__val')!.textContent = h.chance + '%';
      li.querySelector('.rain-col__hour')!.textContent = hourOf(h.time);
      return li;
    });
    byId('hours').replaceChildren(...cols);
    byId('table').replaceChildren(...hours.map(h => {
      const tr = document.createElement('tr');
      for (const text of [hourOf(h.time) + ' a ' + localTime.format(h.time * 1000), h.chance + ' %', levelName[rainLevel(h.chance)]]) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    }));
  } catch {
    if (id !== revision) return;
    delete root.dataset.level;
    byId('hours').replaceChildren();
    byId('table').replaceChildren();
    byId('spark').querySelectorAll('i').forEach(bar => bar.style.removeProperty('--p'));
    byId('percent').textContent = '—';
    byId('level').textContent = 'Sin pronóstico';
    byId('when').textContent = 'No se pudo consultar. Prueba Actualizar.';
    byId('updated').textContent = '';
  }
}
byId('refresh').onclick = () => { void refresh(); };
function renderPush(value: boolean) {
  enabled = value;
  test.hidden = !value;
  notify.textContent = value ? 'Desactivar avisos' : 'Activar avisos';
  notify.setAttribute('aria-pressed',String(value));
}
const save = (subscription:PushSubscription, point:Point) => post({action:'subscribe',subscription,point});
function preference(value: string) {
  try {localStorage.setItem(choice, value);} catch { /* sesión privada */ }
  opt.hidden = true;
}
byId('skip').onclick = () => preference('off');
async function change(point:Point, reset=false, automatic=false) {
  if (pending) return;
  setPending(true);
  try {
    if (enabled && (zone.lat !== point.lat || zone.lon !== point.lon)) {
      const sub = await (await manager()).getSubscription();
      if (sub) await save(sub,point); else renderPush(false);
    }
    if (reset) localStorage.removeItem(zoneKey); else localStorage.setItem(zoneKey,JSON.stringify(point));
    preference(reset ? 'off' : 'on');
    zone = point;
    frame.replaceChildren();
    if (!automatic) {
      note.textContent = enabled ? 'Zona de avisos actualizada.' : 'Zona actualizada. Puedes activar los avisos de lluvia.';
      expand(true);
    }
    // refresh descarta las respuestas anteriores mediante revision. No bloquea los controles.
    void refresh();
  } catch { note.textContent = 'No se pudo cambiar la zona. Intenta de nuevo.'; }
  finally { setPending(false); }
}
function locateUser(automatic = false) {
  if (pending || gps.disabled) return;
  if (!navigator.geolocation) { note.textContent='Tu navegador no permite ubicación. Se conserva la zona actual.'; return; }
  const request = ++gpsRequest;
  gps.disabled = locate.disabled = true;
  if (!automatic) note.textContent='Buscando tu zona aproximada…';
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if (request !== gpsRequest) return;
    gps.disabled = locate.disabled = false;
    const point=location({lat:coords.latitude,lon:coords.longitude});
    if (point) void change(point, false, automatic);
  },(error)=>{
    if (request !== gpsRequest) return;
    gps.disabled = locate.disabled = false;
    if (error.code === 1) preference('off');
    note.textContent='Ubicación no disponible. Se conserva la zona actual.';
  },{enableHighAccuracy:false,maximumAge:300000,timeout:12000});
}
gps.onclick = locate.onclick = () => locateUser();
resetZone.onclick=()=>{
  // Si el GPS tarda en responder, prevalece la elección manual de la zona.
  gpsRequest++;
  gps.disabled = locate.disabled = false;
  void change(chiclayo,true);
};
byId('map').onclick=()=>{
  if (frame.firstChild) {frame.replaceChildren();return}
  const {lat,lon}=zone;
  const map=document.createElement('iframe');
  map.title='Zona de referencia en OpenStreetMap';
  map.referrerPolicy='no-referrer';
  map.src='https://www.openstreetmap.org/export/embed.html?layer=mapnik&bbox='+[lon-.05,lat-.03,lon+.05,lat+.03].join(',')+'&marker='+lat+','+lon;
  frame.append(map);
};
notify.onclick=async()=>{
  if (pending || gps.disabled) return;
  if (!pushCapable()) {note.textContent='Instala la app en la pantalla de inicio y ábrela en un navegador compatible.';return}
  setPending(true);
  notify.disabled = true;
  try {
    if (enabled) {
      const sub = await (await manager()).getSubscription();
      if (sub) await post({action:'unsubscribe',subscription:sub});
      renderPush(false);
      note.textContent='Avisos de lluvia desactivados. Tu agenda se conserva.';
    } else {
      const sub = await enablePush();
      if (!sub) {note.textContent='Avisos desactivados. Puedes permitirlos en los ajustes de tu navegador.';return;}
      await save(sub,zone);
      renderPush(true);
      // Una suscripción nueva puede tardar unos segundos en propagarse al proveedor.
      test.disabled = true;
      test.textContent = 'Preparando prueba…';
      setTimeout(() => {
        test.disabled = false;
        test.textContent = 'Probar aviso';
      }, 12000);
      note.textContent='Avisos activos desde el 50 % de probabilidad de lluvia.';
    }
  } catch {note.textContent='No se pudo completar el cambio. Comprueba tu conexión y los permisos.';}
  finally {notify.disabled = false; setPending(false);}
};
test.onclick=async()=>{
  if (pending) return;
  setPending(true);
  test.disabled = true;
  try {
    const sub = await (await manager()).getSubscription();
    if (!sub) throw new NoticeError(410);
    const sent = Date.now();
    await post({action:'test',subscription:sub});
    note.textContent='Prueba enviada. Comprueba las notificaciones del dispositivo.';
    const ready = await navigator.serviceWorker.ready;
    if (!ready.getNotifications) return;
    for (let attempt = 0; attempt < 8; attempt++) {
      if (!enabled || details.hidden) break;
      if ((await ready.getNotifications({tag:'rastragua-test'})).some(n=>n.data?.receivedAt >= sent)) {
        note.textContent='Prueba recibida en este dispositivo.';
        break;
      }
      await new Promise(resolve=>setTimeout(resolve,700));
    }
  } catch (error) {
    if (error instanceof NoticeError && error.status===410) {
      renderPush(false);
      await (await manager()).getSubscription().then(s=>s?.unsubscribe()).catch(()=>{});
    }
    note.textContent='No se pudo enviar la prueba. Revisa los permisos y vuelve a activar los avisos.';
  } finally {test.disabled = false; setPending(false);}
};

async function restore() {
  const previousRequest = gpsRequest;
  let selected: string | null = null;
  try { selected = localStorage.getItem(choice); } catch { /* pedir la elección en esta sesión */ }
  if (pushCapable() && Notification.permission === 'granted') {
    notify.disabled = true;
    try {
      const subscription = await (await manager()).getSubscription();
      if (subscription) {
        const result = await post({action:'status', subscription});
        renderPush(result.active === true);
        if (enabled && result.expires*1000 < Date.now()+7*86400000) await save(subscription,zone);
      }
    } catch {note.textContent='No se pudo verificar el estado de los avisos. Revisa la conexión.';}
    finally { notify.disabled = false; }
  }
  // Solo se vuelve a consultar automáticamente si ya aceptó en la web y el sistema mantiene el permiso.
  if (selected === 'on' && navigator.permissions) {
    const geo = await navigator.permissions.query({name:'geolocation'}).catch(()=>undefined);
    if (previousRequest !== gpsRequest) return;
    if (geo?.state === 'granted') { locateUser(true); return; }
    selected = null;
  }
  opt.hidden = selected !== null || !navigator.geolocation;
}
void restore();
void refresh();
function resume() { if (!document.hidden && Date.now()-lastCheck>900000) void refresh(); }
document.addEventListener('visibilitychange',resume);
window.addEventListener('online',()=>void refresh());
window.setInterval(resume, 900000);
