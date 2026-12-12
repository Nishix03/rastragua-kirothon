import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
const script=readFileSync('public/sw.js','utf8');
function worker(){
  const showNotification=vi.fn().mockResolvedValue(undefined);
  const handlers:Record<string,Function>={};
  const postMessage=vi.fn();
  const self={
    clients:{matchAll:async()=>[{url:'https://example.org/',postMessage,focus:vi.fn()}]},
    registration:{showNotification},
    addEventListener:(name:string,fn:Function)=>{handlers[name]=fn;},
  };
  runInNewContext(script,{self,URL});
  const push=(payload:object)=>handlers.push({data:{json:()=>payload}, waitUntil:vi.fn()});
  return {push,showNotification,handlers,postMessage};
}
it.each([[0,0],[49,0],[50,1],[79,1],[80,2],[100,2],[101,0]])('procesa el aviso horario al %i por ciento',(chance,level)=>{
  const {push,showNotification}=worker();
  push({chance,place:'Chiclayo',time:Math.floor(Date.now()/1000)+3600});
  if(!level)expect(showNotification).not.toHaveBeenCalled();
  else expect(showNotification).toHaveBeenCalledWith(level===2?'Alerta alta de lluvia':'Alerta leve de lluvia',expect.objectContaining({tag:'rastragua-lluvia'}));
});
it('ignora pronósticos vencidos y lleva otra vez a la parcela al tocar el aviso de visita',async()=>{
  const {push,showNotification,handlers,postMessage}=worker();
  push({chance:95,place:'Chiclayo',time:1});
  push({kind:'visit',parcel:'p02',at:Math.floor(Date.now()/1000)});
  expect(showNotification).toHaveBeenCalledTimes(1);
  const [title,notification]=showNotification.mock.calls[0];
  expect(title).toBe('Revisar Parcela 02');
  const pending:Promise<void>[]=[];
  handlers.notificationclick({notification:{...notification,close:vi.fn()},waitUntil:(p:Promise<void>)=>{pending.push(p);}});
  await Promise.all(pending);
  expect(postMessage).toHaveBeenCalledWith('agenda-p02');
});
