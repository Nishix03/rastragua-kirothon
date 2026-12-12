import { createHash, randomUUID } from 'node:crypto';
import { BatchGetCommand, DeleteCommand, GetCommand, PutCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { CreateScheduleCommand, DeleteScheduleCommand, SchedulerClient } from '@aws-sdk/client-scheduler';
import type { PushSubscription } from 'web-push';

const scheduler = new SchedulerClient({ maxAttempts: 2 });
const table = process.env.ALERTS_TABLE!;
const group = process.env.VISIT_GROUP!;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const parcels = ['p01', 'p02', 'p03'];
const seconds = () => Math.floor(Date.now() / 1000);
const job = (version: string, at: number) => 'visit-' + version + '-' + at;
type Db = DynamoDBDocumentClient;
type Visit = {
  pk: string; parcel: string; times: number[]; version: string; expires: number;
  subscription?: PushSubscription; delivered?: Set<number>;
};
type Input = { device?: string; parcel?: string; action?: string; times?: number[]; previous?: string; subscription?: PushSubscription };
type Reply = (code: number, body?: object) => unknown;
const visible = (item: Visit) => ({
  parcel: item.parcel, times: item.times, version: item.version, push: !!item.subscription,
  delivered: [...(item.delivered ?? [])],
});

// Solo la huella de la clave aleatoria de esta instalación identifica su agenda.
function key(device: string, parcel: string) {
  return 'visit:' + createHash('sha256').update(device).digest('hex') + ':' + parcel;
}

export function validTimes(times: unknown, now: number): times is number[] {
  return Array.isArray(times) && times.length > 0 && times.length <= 5 && new Set(times).size === times.length &&
    times.every(t => Number.isSafeInteger(t) && t % 60 === 0 && t >= now + 60 && t <= now + 90 * 86400);
}

async function removeJobs(visit: Visit) {
  // Un trabajo antiguo que llegue a ejecutarse tampoco puede avisar por otra versión.
  await Promise.allSettled(visit.times.map(at => scheduler.send(new DeleteScheduleCommand({
    GroupName: group, Name: job(visit.version, at),
  }))));
}

export async function agenda(db: Db, body: Input, target: string, limit: () => Promise<boolean>, reply: Reply) {
  const { device, parcel, previous, times } = body;
  if (typeof device !== 'string' || !uuid.test(device)) return reply(400);
  if (body.action === 'list') {
    const result = await db.send(new BatchGetCommand({ RequestItems: {
      [table]: { ConsistentRead: true, Keys: parcels.map(p => ({ pk: key(device, p) })) },
    } }));
    if (result.UnprocessedKeys?.[table]?.Keys?.length) return reply(503);
    const items = (result.Responses?.[table] ?? []) as Visit[];
    return reply(200, { visits: items.filter(v => v.expires > seconds()).map(visible) });
  }
  if (!parcel || !parcels.includes(parcel) || (previous !== undefined && (typeof previous !== 'string' || !uuid.test(previous)))) return reply(400);
  if (body.action !== 'cancel' && (body.action !== 'save' || !validTimes(times, seconds()))) return reply(400);
  if (!await limit()) return reply(429);
  const pk = key(device, parcel);
  const { Item } = await db.send(new GetCommand({ TableName: table, Key: { pk }, ConsistentRead: true }));
  const current = Item as Visit | undefined;
  const active = current && current.expires > seconds() ? current : undefined;
  if (active?.version !== previous) return reply(409);
  const condition = current
    ? { ConditionExpression: '#v = :v', ExpressionAttributeNames: { '#v': 'version' }, ExpressionAttributeValues: { ':v': current.version } }
    : { ConditionExpression: 'attribute_not_exists(pk)' };
  let next: Visit | undefined;
  try {
    if (body.action === 'cancel') {
      if (!active) return reply(404);
      await db.send(new DeleteCommand({ TableName: table, Key: { pk }, ...condition }));
    } else {
      const version = randomUUID();
      next = { pk, version, parcel, times: [...times!].sort((a, b) => a - b), expires: Math.max(...times!) + 86400 };
      if (body.subscription) next.subscription = body.subscription;
      // El evento contiene una referencia, nunca la suscripción, la ubicación o datos del agricultor.
      const results = await Promise.allSettled(next.times.map(at => scheduler.send(new CreateScheduleCommand({
        Name: job(version, at), GroupName: group, ActionAfterCompletion: 'DELETE',
        ScheduleExpression: 'at(' + new Date(at * 1000).toISOString().slice(0, 19) + ')',
        ScheduleExpressionTimezone: 'UTC', FlexibleTimeWindow: { Mode: 'OFF' },
        Target: { Arn: target, RoleArn: process.env.VISIT_ROLE!,
          Input: JSON.stringify({ source: 'surco.visit', pk, version, at }),
          RetryPolicy: { MaximumEventAgeInSeconds: 900, MaximumRetryAttempts: 3 } },
      }))));
      if (results.some(r => r.status === 'rejected')) throw new Error('No se pudo crear el recordatorio');
      await db.send(new PutCommand({ TableName: table, Item: next, ...condition }));
    }
  } catch (error) {
    if (next) await removeJobs(next);
    return reply((error as Error).name === 'ConditionalCheckFailedException' ? 409 : 503);
  }
  if (current) await removeJobs(current);
  return reply(200, next ? { visit: visible(next) } : {});
}

export async function remind(db: Db, event: { pk?: string; version?: string; at?: number },
  send: (sub: PushSubscription, parcel: string, at: number) => Promise<void>) {
  const { pk, version, at } = event;
  if (!pk?.startsWith('visit:') || !version || !at || at > seconds() || at < seconds() - 3600) return;
  const { Item } = await db.send(new GetCommand({ TableName: table, Key: { pk }, ConsistentRead: true }));
  const record = Item as Visit | undefined;
  if (!record || record.version !== version || !record.times.includes(at) || record.delivered?.has(at)) return;
  let expired = false;
  if (record.subscription) {
    try { await send(record.subscription, record.parcel, at); }
    catch (error) {
      if (![404, 410].includes((error as {statusCode:number}).statusCode)) throw new Error('No se pudo enviar el aviso de visita');
      expired = true;
    }
  }
  await db.send(new UpdateCommand({ TableName: table, Key: { pk },
    ConditionExpression: '#v = :v', ExpressionAttributeNames: { '#v': 'version' },
    UpdateExpression: (expired ? 'REMOVE subscription ' : '') + 'ADD delivered :time',
    ExpressionAttributeValues: { ':v': version, ':time': new Set([at]) } }));
  console.info('Visit due', { push: !!record.subscription && !expired });
}
