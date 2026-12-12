import { chiclayo, forecast, location, placeName, type Point } from '../../../../services/api/src/rain/forecast';
import { currentZone, zoneKey, selectedZone } from '../lib/rain-location';

const byId = (id: string) => document.getElementById('rain-' + id)!;
const root = document.getElementById('lluvia')!;
const base = root.dataset.api?.replace(/\/+$/, '');
const note = byId('note');
const details = byId('details');
const notify = byId('notify') as HTMLButtonElement;
const gps = byId('gps') as HTMLButtonElement;
const frame = byId('frame');
const open = byId('open');
const subKey = 'rastragua.rain.until';
const localTime = new Intl.DateTimeFormat('es-PE', {hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
let zone = currentZone();
let revision = 0;
let lastCheck = 0;
let enabled = false;
let pending = false;

function expand(show: boolean) {
  details.hidden = !show;
  open.setAttribute('aria-expanded',String(show));
  if (!show) frame.replaceChildren();
}
open.onclick = () => expand(details.hidden);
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
    byId('level').textContent = ['Lluvia · 6 h', 'Alerta leve · 6 h', 'Alerta alta · 6 h'][level];
    const cells = hours.map(h => {
      const el = document.createElement('span');
      el.textContent = localTime.format((h.time - 3600)*1000);
      if (h === peak) el.dataset.peak = '';
      const b = document.createElement('b');
      b.textContent = h.chance + '%';
      el.append(b);
      return el;
    });
    byId('hours').replaceChildren(...cells);
  } catch {
    if (id !== revision) return;
    delete root.dataset.level;
    byId('hours').replaceChildren();
    byId('percent').textContent = '—';
    byId('level').textContent = 'Sin pronóstico';
  }
}
byId('refresh').onclick = () => { void refresh(); };
async function post(body: object) {
  if (!base) throw new Error('Sin API');
  const result = await fetch(base+'/v1/rain', {method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if (!result.ok) throw new Error('Sin servicio');
  return result.json();
}
function renderPush(value: boolean) {
  enabled = value;
  notify.textContent = value ? 'Desactivar avisos' : 'Activar avisos';
  notify.setAttribute('aria-pressed',String(value));
}
const supports = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function manager() {
  const ready = await Promise.race([navigator.serviceWorker.ready,
    new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Sin conexión')),9000))]);
  return ready.pushManager;
}
async function save(subscription:PushSubscription, point:Point) {
  await post({action:'subscribe',subscription,point});
  localStorage.setItem(subKey,String(Date.now()+90*86400000));
}
async function change(point:Point, reset=false) {
  if (pending) return;
  pending = true;
  try {
    if (enabled) {
      const sub = await (await manager()).getSubscription();
      if (sub) await save(sub,point); else renderPush(false);
    }
    if (reset) localStorage.removeItem(zoneKey); else localStorage.setItem(zoneKey,JSON.stringify(point));
    zone = point;
    frame.replaceChildren();
    note.textContent = enabled ? 'Zona de avisos actualizada.' : '';
    expand(true);
    await refresh();
  } catch { note.textContent = 'No se pudo cambiar la zona. Intenta de nuevo.'; }
  finally { pending = false; }
}
gps.onclick = () => {
  if (!navigator.geolocation) { note.textContent='Tu navegador no permite ubicación. Se conserva la zona actual.'; return; }
  gps.disabled=true;
  note.textContent='Buscando tu zona aproximada…';
  navigator.geolocation.getCurrentPosition(({coords})=>{
    gps.disabled=false;
    const point=location({lat:coords.latitude,lon:coords.longitude});
    if(point) void change(point);
  },()=>{
    gps.disabled=false;
    note.textContent='Ubicación no disponible. Se conserva la zona actual.';
  },{enableHighAccuracy:false,maximumAge:300000,timeout:12000});
};
byId('reset').onclick=()=>void change(chiclayo,true);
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
  if (pending) return;
  if (!supports || !base) {note.textContent='Instala la app y abre un navegador compatible con avisos.';return}
  pending = true;
  notify.disabled = true;
  try {
    if (!enabled && await Notification.requestPermission() !== 'granted') {
      note.textContent='Avisos desactivados. Puedes permitirlos en los ajustes de tu navegador.';
      return;
    }
    const push=await manager();
    let sub=await push.getSubscription();
    if (enabled) {
      if (sub) {
        await post({action:'unsubscribe',subscription:sub});
        await sub.unsubscribe();
      }
      localStorage.removeItem(subKey);
      renderPush(false);
      note.textContent='Avisos desactivados.';
    } else {
      const {publicKey}=await post({action:'config'});
      const fresh = !sub;
      sub ??= await push.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
      try {await save(sub,zone);}
      catch(error) {if (fresh) await sub.unsubscribe(); throw error;}
      renderPush(true);
      note.textContent='Avisos activos desde el 50 % de probabilidad de lluvia.';
    }
  } catch {note.textContent='No se pudo completar el cambio. Comprueba tu conexión y los permisos.';}
  finally {notify.disabled = false; pending = false;}
};
if (supports && Notification.permission === 'granted') {
  void manager().then(push=>push.getSubscription()).then(sub=>{
    if (!pending) renderPush(!!sub && Number(localStorage.getItem(subKey))>Date.now());
  }).catch(()=>{});
}
void refresh();
function resume() { if (!document.hidden && Date.now()-lastCheck>900000) void refresh(); }
document.addEventListener('visibilitychange',resume);
window.addEventListener('online',()=>void refresh());
window.setInterval(resume, 900000);
