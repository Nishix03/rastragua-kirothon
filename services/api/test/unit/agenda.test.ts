import { randomUUID } from 'node:crypto';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { SchedulerClient } from '@aws-sdk/client-scheduler';
import { handler } from '../../src/rain/handler';
import { remind, validTimes } from '../../src/rain/agenda';

jest.mock('web-push', () => ({ sendNotification: jest.fn() }));
const next = (Math.ceil(Date.now() / 60000) + 3) * 60;
const device = randomUUID();
const save = { action:'save', device, parcel:'p01', times:[next, next + 86400] };
const call = (data: object) => handler({ rawPath:'/v1/agenda', requestContext: { http: { sourceIp: 'test' } },
  headers: { origin:process.env.APP_ORIGIN! }, body:JSON.stringify(data) }, {invokedFunctionArn:'target'});
afterEach(() => jest.restoreAllMocks());

test('acepta minutos futuros distintos dentro de 90 días, como máximo cinco', () => {
  expect(validTimes([next], next-60)).toBe(true);
  for(const times of [[next-60], [next,next], [], [next+1], [next+91*86400], [next,'x'], Array(6).fill(next).map((t,i)=>t+i*60)])
    expect(validTimes(times, next-60)).toBe(false);
});
test('rechaza destinos, fechas y parcelas ajenos sin programar nada', async () => {
  const jobs=jest.spyOn(SchedulerClient.prototype,'send');
  for (const change of [{parcel:'p04'},{times:[0]},{device:'abc'},{subscription:{endpoint:'https://example.com'}}])
    expect(await call({...save,...change})).toMatchObject({statusCode:400});
  expect(jobs).not.toHaveBeenCalled();
});
test('cada fecha genera un trabajo UTC desechable sin identidad ni suscripción', async () => {
  const db=jest.spyOn(DynamoDBDocumentClient.prototype,'send').mockResolvedValue({} as never);
  const jobs=jest.spyOn(SchedulerClient.prototype,'send').mockResolvedValue({} as never);
  expect(await call(save)).toMatchObject({statusCode:200});
  expect(jobs).toHaveBeenCalledTimes(2);
  const input=jobs.mock.calls[0][0].input as any;
  expect(input).toMatchObject({ActionAfterCompletion:'DELETE',ScheduleExpressionTimezone:'UTC',Target:{Arn:'target'}});
  expect(input.Target.Input).not.toContain(device);
  expect(JSON.parse(input.Target.Input)).toMatchObject({at:next,source:'surco.visit'});
  expect(db.mock.calls.at(-1)?.[0].constructor.name).toBe('PutCommand');
});
test('si falla una fecha elimina los trabajos parciales y conserva la agenda anterior',async()=>{
  const db=jest.spyOn(DynamoDBDocumentClient.prototype,'send').mockResolvedValue({} as never);
  const jobs=jest.spyOn(SchedulerClient.prototype,'send').mockRejectedValueOnce(new Error('offline') as never).mockResolvedValue({} as never);
  expect(await call(save)).toMatchObject({statusCode:503});
  expect(db.mock.calls.some(([c])=>c.constructor.name==='PutCommand')).toBe(false);
  expect(jobs.mock.calls.filter(([c])=>c.constructor.name==='DeleteScheduleCommand')).toHaveLength(2);
});
test('un recordatorio eliminado, editado o ya entregado no se repite',async()=>{
  const at=next-240, pk='visit:fake', version=randomUUID(), event={at,pk,version};
  const item={version,parcel:'p01',times:[at],subscription:{endpoint:'fake'}};
  const db=jest.spyOn(DynamoDBDocumentClient.prototype,'send');
  const client=DynamoDBDocumentClient.prototype, send=jest.fn();
  for(const Item of [undefined,{...item,version:'other'},{...item,delivered:new Set([at])}]){
    db.mockResolvedValueOnce({Item} as never);
    await remind(client,event,send);
  }
  expect(send).not.toHaveBeenCalled();
  db.mockResolvedValueOnce({Item:item} as never).mockResolvedValueOnce({} as never);
  await remind(client,event,send);
  expect(send).toHaveBeenCalledWith(item.subscription,'p01',at);
});
