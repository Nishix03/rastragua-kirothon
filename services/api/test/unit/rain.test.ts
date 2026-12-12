import { forecast, location, outlook, rainLevel } from '../../src/rain/forecast';
import { shouldSend, validSubscription, handler } from '../../src/rain/handler';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { sendNotification } from 'web-push';

jest.mock('web-push', () => ({ sendNotification: jest.fn() }));
const time = Math.floor(Date.now() / 3600000) * 3600;
const sample = (chance:number) => ({
  hourly: { time:Array.from({length:7},(_,i)=>time+3600*i), precipitation_probability:[95,1,40,chance,10,0,15] }
});
afterEach(()=>{jest.restoreAllMocks();jest.clearAllMocks()});

test.each([[0,0],[49,0],[50,1],[65,1],[79,1],[80,2],[100,2]])('probabilidad %i', (chance,level)=>{
  expect(rainLevel(chance)).toBe(level);
});
test('excluye la hora pasada, no suma porcentajes ni interpreta campos ausentes como cero',()=>{
  expect(outlook(sample(65)).peak).toEqual({time:time+10800,chance:65});
  expect(()=>outlook({})).toThrow();
  expect(()=>outlook(sample(101))).toThrow();
  expect(()=>rainLevel(-1)).toThrow();
});
test('agrupa la ubicación y rechaza datos fuera del mapa',()=>{
  expect(location({lat:-6.7652,lon:-79.842})).toEqual({lat:-6.77,lon:-79.84});
  expect(location({lat:98,lon:240})).toBeUndefined();
});
test('solo envía al entrar al nivel o tras seis horas',()=>{
  expect(shouldSend(0)).toBe(false);
  expect(shouldSend(1)).toBe(true);
  expect(shouldSend(1,1,3600)).toBe(false);
  expect(shouldSend(2,1,60)).toBe(true);
  expect(shouldSend(2,2,21600)).toBe(true);
});
const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'a'.repeat(22),p256dh:'B'+'a'.repeat(86)}};
test('valida el destino de las notificaciones',()=>{
  expect(validSubscription(sub)).toBe(true);
  expect(validSubscription({...sub,endpoint:'https://example.org/'})).toBe(false);
  expect(validSubscription({...sub,endpoint:'https://fcm.googleapis.com.example.org/'})).toBe(false);
});
test('el envío programado consulta cada zona una vez y descarta suscripciones vencidas',async()=>{
  const record = {subscription:sub,point:{lat:-6.77,lon:-79.84},versionId:'one'};
  const send=jest.spyOn(DynamoDBDocumentClient.prototype,'send').mockImplementation(async()=>({Items:[
    {...record,pk:'sub:1'},{...record,pk:'sub:2',level:2,lastSent:Math.floor(Date.now()/1000)}
  ]}));
  jest.spyOn(SecretsManagerClient.prototype,'send').mockImplementation(async()=>({SecretString:'test seed'}));
  const http=jest.spyOn(global,'fetch').mockResolvedValue(Response.json(sample(80)));
  (sendNotification as jest.Mock).mockRejectedValueOnce({statusCode:410});
  await handler({source:'surco.schedule'});
  expect(http).toHaveBeenCalledTimes(1);
  expect(sendNotification).toHaveBeenCalledTimes(1);
  expect(JSON.parse((sendNotification as jest.Mock).mock.calls[0][1])).toMatchObject({chance:80,level:2,place:'Chiclayo'});
  expect(send.mock.calls[1][0].constructor.name).toBe('DeleteCommand');
});
test('un proveedor caído no produce alertas inventadas',async()=>{
  jest.spyOn(global,'fetch').mockResolvedValue(new Response('error',{status:503}));
  await expect(forecast({lat:-6.7,lon:-79.91})).rejects.toThrow();
});
