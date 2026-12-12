const api = (import.meta.env.PUBLIC_SURCO_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
export const pushCapable = () => !!api && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export class NoticeError extends Error {
  constructor(public status: number) { super('Avisos ' + status); }
}
export async function postNotice(route: 'rain' | 'agenda', body: object) {
  if (!api) throw new Error('Sin API');
  const result = await fetch(api + '/v1/' + route, {method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(22000), cache: 'no-store'});
  if (!result.ok) throw new NoticeError(result.status);
  return result.json();
}
export async function manager() {
  const ready = await Promise.race([navigator.serviceWorker.ready,
    new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Sin conexión')),9000))]);
  return ready.pushManager;
}

// La lluvia y la agenda tienen preferencias independientes en el mismo navegador.
export async function enablePush() {
  if (!pushCapable() || await Notification.requestPermission() !== 'granted') return null;
  const push = await manager();
  const current = await push.getSubscription();
  if (current) return current;
  const { publicKey } = await postNotice('rain',{action:'config'});
  return push.subscribe({userVisibleOnly: true, applicationServerKey: publicKey});
}
