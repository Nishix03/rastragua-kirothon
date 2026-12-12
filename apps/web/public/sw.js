const cacheName = 'rastragua-static-v2';
const offline = '/offline.html';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([offline, '/brand/icon-192.png'])).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) if (key.startsWith('rastragua-static-') && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  const url=new URL(req.url);
  if (req.method!=='GET' || url.origin!==self.location.origin) return;
  if (req.mode==='navigate') {
    event.respondWith(fetch(req).catch(()=>caches.match(offline)));
    return;
  }
  if (!/^\/(_astro|fonts)\//.test(url.pathname) || url.search) return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const hit=await cache.match(req);
    if(hit) return hit;
    const response=await fetch(req);
    if(response.ok && !response.redirected && !response.headers.get('content-type')?.includes('text/html')){
      const copy=response.clone();
      event.waitUntil((async()=>{
        await cache.put(req,copy);
        const keys=await cache.keys();
        if(keys.length>90) await cache.delete(keys.find(key=>key.url.includes('/_astro/')) || req);
      })().catch(()=>{}));
    }
    return response;
  })());
});
self.addEventListener('push',event=>{
  if(!event.data)return;
  let data;
  try { data=event.data.json(); } catch { return; }
  if (!data) return;
  const {kind,chance,place,time,parcel,at}=data;
  if (kind==='test') {
    event.waitUntil(self.registration.showNotification('Rastragua · Prueba de avisos',{
      icon:'/brand/icon-192.png', tag:'rastragua-test', data:{receivedAt:Date.now()}, body:'Este dispositivo recibe avisos. Esta es una prueba sin alerta de lluvia.'
    }));
    return;
  }
  if (kind==='visit') {
    if (!/^p0[1-3]$/.test(parcel)||!Number.isInteger(at)||Math.abs(Date.now()/1000-at)>3600) return;
    const hour = new Date(at*1000).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    event.waitUntil(self.registration.showNotification('Revisar Parcela '+parcel.slice(1),{
      body:'Visita de campo · '+hour+'. Toca para ver tu agenda.',
      icon:'/brand/icon-192.png', tag:'visit-'+parcel+'-'+at, data:{parcel}
    }));
    return;
  }
  if(!Number.isFinite(chance)||chance<50||chance>100||!Number.isFinite(time)||time*1000<Date.now())return;
  const hour=new Date(time*1000).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  event.waitUntil(self.registration.showNotification(chance>=80?'Alerta alta de lluvia':'Alerta leve de lluvia',{
    tag:'rastragua-lluvia',renotify:true,icon:'/brand/icon-192.png',
    body:place+' · '+chance+' % de probabilidad de lluvia en la hora que termina a las '+hour+'. Fuente: Open-Meteo.'
  }));
});
self.addEventListener('notificationclick', event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const parcel=event.notification.data?.parcel;
    const visit=/^p0[1-3]$/.test(parcel);
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of windows) if(new URL(client.url).pathname==='/'){
      client.postMessage(visit ? 'agenda-'+parcel : 'open-rain');
      return client.focus();
    }
    return self.clients.openWindow(visit ? '/#agenda-'+parcel : '/#lluvia');
  })());
});
