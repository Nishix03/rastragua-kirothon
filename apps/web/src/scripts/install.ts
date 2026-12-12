// Instalar Rastragua como app (PWA) y registrar el service worker.
// Con el aviso nativo disponible, el botón lo abre; si no, explica en la voz de la marca cómo añadirla a inicio,
// junto al parte de lluvia (#rain-note) o, si la página no lo tiene, en la pista del propio botón.
interface InstallEvent extends Event { prompt():Promise<void>; userChoice?:Promise<{outcome:'accepted'|'dismissed'}> }
let promptEvent: InstallEvent | undefined;
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-install]'));
const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?:boolean}).standalone;
function installed(){ buttons.forEach(btn=>btn.hidden=true); }
function say(btn: HTMLButtonElement, text: string) {
  const note = document.getElementById('rain-note');
  const hint = btn.querySelector<HTMLElement>('.settings__hint');
  if (note && !hint) { note.textContent = text; return; }
  if (hint) { hint.textContent = text; return; }
  btn.title = text;
}
if(standalone) installed();
window.addEventListener('appinstalled', installed);
window.addEventListener('beforeinstallprompt', e=>{
  e.preventDefault();
  promptEvent=e as InstallEvent;
  buttons.forEach(btn=>btn.dataset.installReady='');
});
buttons.forEach(btn => btn.onclick = async () => {
  if(promptEvent) {
    const event = promptEvent;
    promptEvent = undefined;
    buttons.forEach(b=>delete b.dataset.installReady);
    await event.prompt();
    const choice = await event.userChoice?.catch(()=>undefined);
    if (choice?.outcome === 'accepted') say(btn, 'Rastragua instalada. Puedes activar los avisos en el parte de lluvia.');
  } else {
    say(btn, /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'En Safari, toca Compartir y luego «Agregar a inicio». Rastragua se abrirá como app.'
      : 'Abre el menú del navegador y elige «Instalar aplicación» o «Añadir a pantalla de inicio».');
  }
});
// La consola solo se hidrata al entrar en la ventana.
function revealAgenda() {
  if (/^#agenda(?:-p0[1-3])?$/.test(location.hash)) document.getElementById('consola')?.scrollIntoView();
}
revealAgenda();
window.addEventListener('hashchange',revealAgenda);
if('serviceWorker' in navigator && import.meta.env.PROD){
  navigator.serviceWorker.addEventListener('message',e=>{
    if (typeof e.data === 'string' && /^agenda-p0[1-3]$/.test(e.data)) {
      if (location.hash === '#'+e.data) window.dispatchEvent(new Event('hashchange'));
      else location.hash=e.data;
    }
    if(e.data==='open-rain'){
      location.hash='lluvia';
      document.getElementById('lluvia')?.scrollIntoView();
      const btn=document.getElementById('rain-open');
      if(btn?.getAttribute('aria-expanded')==='false')btn.click();
    }
  });
  void navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
}
export {};
