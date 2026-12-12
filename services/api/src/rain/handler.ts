import { agenda, remind } from './agenda';
import { createECDH, createHash, randomUUID } from "node:crypto";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, DeleteCommand, PutCommand, UpdateCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { sendNotification, type PushSubscription } from "web-push";
import { forecast, location, placeName, type Point } from "./forecast";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 }));
const table = process.env.ALERTS_TABLE!;
const origin = process.env.APP_ORIGIN!;
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const seconds = () => Math.floor(Date.now() / 1000);
type Subscriber = { pk: string; subscription: PushSubscription; point: Point; expires: number;
  lastSent?: number; level?: number; version: string };
type Request = { rawPath?: string; pk?: string; version?: string; at?: number; source?: string; headers?: Record<string,string>; body?: string; requestContext?: { http?: {sourceIp?:string} } };
type Vapid = { publicKey: string; privateKey: string; subject: string };
let vapid: Vapid | undefined;
async function keys() {
  if (vapid) return vapid;
  const result = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: process.env.VAPID_SECRET }));
  if (!result.SecretString) throw new Error("No hay clave de notificación");
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(Buffer.from(hash(result.SecretString), "hex"));
  vapid = { subject: origin, publicKey: pair.getPublicKey().toString("base64url"), privateKey: pair.getPrivateKey().toString("base64url") };
  return vapid;
}

export function validSubscription(value: unknown): value is PushSubscription {
  const sub = value as PushSubscription;
  if (typeof sub?.endpoint !== "string" || sub.endpoint.length > 2048 ||
      !/^https:\/\/(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/[\w%:./?&=~-]+$/.test(sub.endpoint)) return false;
  return typeof sub.keys?.p256dh === "string" && /^B[\w-]{86}$/.test(sub.keys.p256dh)
    && typeof sub.keys.auth === "string" && /^[\w-]{22}$/.test(sub.keys.auth);
}
export function shouldSend(level: number, previous = 0, elapsed = Infinity) {
  return level > 0 && (level > previous || elapsed >= 21600);
}
async function forget(pk: string, version?: string) {
  await db.send(new DeleteCommand({ TableName: table, Key: { pk },
    ...(version ? {ConditionExpression: "versionId = :v", ExpressionAttributeValues: {":v":version}} : {}) }));
}
async function dispatch() {
  const groups = new Map<string, Subscriber[]>();
  let cursor: Record<string, any> | undefined;
  do {
    const page = await db.send(new ScanCommand({ TableName: table, ExclusiveStartKey: cursor,
      FilterExpression: "expires > :now AND begins_with(pk,:prefix)",
      ExpressionAttributeValues: {":now":seconds(), ":prefix":"sub:"} }));
    for (const item of page.Items ?? []) {
      const s = { ...item, version: item.versionId } as Subscriber;
      const id = s.point.lat + "," + s.point.lon;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(s);
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  // Hasta 120 zonas por iteración, rotando para repartir el presupuesto de Open-Meteo.
  const zones = Array.from(groups.entries()).sort(([a],[b]) => a.localeCompare(b));
  if (!zones.length) return;
  const start = Math.floor(seconds()/1800) * 120 % zones.length;
  const batch = zones.slice(start).concat(zones.slice(0,start)).slice(0,120);
  const vapidDetails = await keys();
  let sent = 0, failed = 0;
  async function check([,users]: [string,Subscriber[]]) {
    const point = users[0].point;
    const {level,peak} = await forecast(point);
    for (const user of users) {
      if (!shouldSend(level, user.level, seconds() - (user.lastSent ?? 0))) continue;
      try {
        const body = JSON.stringify({ level, chance: peak.chance, place: placeName(point), time: peak.time });
        await sendNotification(user.subscription, body, { vapidDetails, TTL: 1800, timeout: 6000,
          urgency: level === 2 ? "high" : "normal", topic: "surco-rain" });
        await db.send(new UpdateCommand({ TableName: table, Key: { pk: user.pk }, ConditionExpression: "versionId = :v",
          UpdateExpression: "SET lastSent = :now, #level = :level", ExpressionAttributeNames: {"#level":"level"},
          ExpressionAttributeValues: {":now":seconds(), ":level":level, ":v":user.version} }));
        sent++;
      } catch (error) {
        if ([404,410].includes((error as {statusCode:number}).statusCode)) await forget(user.pk,user.version);
        else failed++;
      }
    }
  }
  for(let i=0;i<batch.length;i+=6) {
    const outcomes = await Promise.allSettled(batch.slice(i,i+6).map(check));
    failed += outcomes.filter(r=>r.status==="rejected").length;
  }
  console.info("Rain check", { zones:batch.length, sent, failed });
}
function response(statusCode:number, body:object = {}) {
  return { statusCode, headers: {"Content-Type":"application/json","Cache-Control":"no-store"}, body:JSON.stringify(body) };
}
async function allowed(ip: string) {
  const day = Math.floor(seconds()/86400);
  try {
    await db.send(new UpdateCommand({TableName:table,Key:{pk:"limit:"+hash(day+ip)},
      UpdateExpression:"SET expires = :ttl ADD attempts :one", ConditionExpression:"attribute_not_exists(attempts) OR attempts < :max",
      ExpressionAttributeValues:{":ttl":(day+2)*86400,":one":1,":max":50}}));
  } catch (error) {
    if ((error as Error).name === "ConditionalCheckFailedException") return false;
    throw error;
  }
  return true;
}

export async function handler(event:Request, context?: {invokedFunctionArn:string}) {
  if (!event.requestContext && event.source === 'surco.schedule') return dispatch();
  if (!event.requestContext && event.source === 'surco.visit') {
    return remind(db, event, async (sub, parcel, at) => {
      await sendNotification(sub, JSON.stringify({ kind: 'visit', parcel, at }), {
        vapidDetails: await keys(), urgency: 'high', TTL: 3600, timeout: 6000, topic: 'visit-' + parcel + '-' + at,
      });
    });
  }
  const ip = event.requestContext?.http?.sourceIp;
  if (!ip || event.headers?.origin !== origin || !event.body || event.body.length > 4096) return response(403);
  let body;
  try {body=JSON.parse(event.body);} catch {return response(400);}
  if (!body || typeof body !== 'object') return response(400);
  if (body.subscription !== undefined) {
    if (!validSubscription(body.subscription)) return response(400);
    const {endpoint,keys:{p256dh,auth}} = body.subscription;
    body.subscription = {endpoint,keys:{p256dh,auth}};
  }
  if (event.rawPath === '/v1/agenda' && context) {
    return agenda(db, body, context.invokedFunctionArn, () => allowed(ip), response);
  }
  if (body.action === 'config') return response(200,{publicKey:(await keys()).publicKey});
  if (!body.subscription) return response(400);
  const sub = body.subscription as PushSubscription;
  const pk = 'sub:' + hash(sub.endpoint+'|'+sub.keys.auth);
  if (body.action === 'unsubscribe') { await forget(pk); return response(200); }
  const {Item} = await db.send(new GetCommand({TableName:table, Key:{pk}, ConsistentRead:true}));
  const active = !!Item && Item.expires > seconds();
  if (body.action === 'status') return response(200,{active,expires:active ? Item.expires : 0});
  if (!await allowed(ip)) return response(429);
  if (body.action === 'test' && active) {
    try {
      await sendNotification(sub,JSON.stringify({kind:'test'}),{vapidDetails:await keys(),TTL:120,timeout:6000,topic:'surco-test'});
      return response(200,{accepted:true});
    } catch (error) {
      if ([404,410].includes((error as {statusCode:number}).statusCode)) {
        await forget(pk,Item.versionId);
        return response(410);
      }
      return response(503);
    }
  }
  const point = location(body.point);
  if (body.action !== 'subscribe' || !point) return response(400);
  const same = active && Item.point.lat === point.lat && Item.point.lon === point.lon;
  const expires = seconds()+90*86400;
  await db.send(new PutCommand({ TableName:table, Item:{pk, versionId:randomUUID(),subscription:sub,point,expires,
    ...(same && Item.lastSent ? {lastSent: Item.lastSent, level: Item.level} : {})} }));
  return response(200,{expires});
}
