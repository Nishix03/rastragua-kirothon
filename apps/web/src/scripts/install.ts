interface InstallEvent extends Event { prompt():Promise<void> }
let promptEvent: InstallEvent | undefined;
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-install]'));
const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?:boolean}).standalone;
function installed(){ buttons.forEach(btn=>btn.hidden=true); }
if(standalone) installed();
window.addEventListener('appinstalled', installed);
window.addEventListener('beforeinstallprompt', e=>{e.preventDefault();promptEvent=e as InstallEvent;});
buttons.forEach(btn => btn.onclick = async () => {
  if(promptEvent) {
    const event = promptEvent;
    promptEvent = undefined;
    await event.prompt();
  } else {
    document.querySelector<HTMLDialogElement>('#ajustes[open]')?.close();
    document.getElementById('lluvia')?.scrollIntoView();
    const message = document.getElementById('rain-note');
    if (message) message.textContent = /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'En Safari, pulsa Compartir y luego Agregar a inicio.'
      : 'En el menú del navegador, elige Instalar aplicación o Añadir a pantalla de inicio, si está disponible.';
  }
});
if('serviceWorker' in navigator && import.meta.env.PROD){
  navigator.serviceWorker.addEventListener('message',e=>{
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
