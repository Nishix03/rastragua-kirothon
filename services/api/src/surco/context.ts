import { BedrockAgentCoreClient, CreateEventCommand, ListEventsCommand } from "@aws-sdk/client-bedrock-agentcore";
import type { SurcoTurn } from "./providers";

const core = new BedrockAgentCoreClient({ maxAttempts: 1 });
const recent = (s: string) => s.trim().slice(0, 600);

export function conversation(scope: string) {
  const memoryId = process.env.SURCO_MEMORY_ID;
  const key = { memoryId, actorId: "surco-" + scope, sessionId: scope };
  return {
    async recall(): Promise<SurcoTurn[]> {
      if (!memoryId) return [];
      try {
        const { events } = await core.send(new ListEventsCommand({
          ...key, includePayloads: true, maxResults: 3,
        }), { abortSignal: AbortSignal.timeout(1800) });
        const turns: SurcoTurn[] = [];
        for (const event of (events ?? []).sort((a,b) => Number(a.eventTimestamp) - Number(b.eventTimestamp))) {
          for (const item of event.payload ?? []) {
            const c = item.conversational;
            if (c?.content?.text && (c.role === "USER" || c.role === "ASSISTANT")) {
              turns.push({ role: c.role === "USER" ? "user" : "assistant", text: recent(c.content.text) });
            }
          }
        }
        return turns.slice(-6);
      } catch (error) {
        console.warn("Surco Memory read", (error as Error).name);
        return [];
      }
    },
    async save(question: string, answer: string) {
      if (!memoryId) return false;
      try {
        await core.send(new CreateEventCommand({
          ...key, eventTimestamp: new Date(), payload: [
            { conversational: { role: "USER", content: { text: recent(question) } } },
            { conversational: { role: "ASSISTANT", content: { text: recent(answer) } } },
          ],
        }), { abortSignal: AbortSignal.timeout(1800) });
        return true;
      } catch (error) {
        console.warn("Surco Memory write", (error as Error).name);
        return false;
      }
    },
  };
}

import { chiclayo, lambayeque, location, placeName } from "../rain/forecast";
const endpoint = "https://api.open-meteo.com/v1/forecast?latitude=-6.70&longitude=-79.91&timezone=America%2FLima&hourly=precipitation_probability&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&daily=precipitation_probability_max,precipitation_sum,temperature_2m_max,temperature_2m_min&forecast_days=3";
interface Conditions {
  time: string; temperature_2m: number; precipitation: number; relative_humidity_2m: number; wind_speed_10m: number;
}
interface Forecast {
  time: string[]; precipitation_probability_max: number[]; precipitation_sum: number[];
  temperature_2m_max: number[]; temperature_2m_min: number[];
}
let cache: { zone: string; hourly?: { time:string[]; precipitation_probability:number[] }; expires: number; current: Conditions; daily: Forecast } | undefined;

export async function weather(message: string, history: SurcoTurn[], preference?: unknown) {
  const matches = /clima|tiempo|temperatura|pron[oó]stico|lluv|llov|precipitaci|humedad|viento|meteorol|calor|fr[ií]o/i;
  const followUp = /mañana|hoy|ahora|tarde|noche|pasado|después|cuándo|hora/i.test(message)
    && history.slice(-2).some(t => matches.test(t.text));
  if (!matches.test(message) && !followUp) return undefined;
  const point = /chiclayo/i.test(message) ? chiclayo : /lambayeque/i.test(message) ? lambayeque : location(preference) ?? chiclayo;
  const name = placeName(point);
  const zone = point.lat + "," + point.lon;
  try {
    if (!cache || cache.zone !== zone || cache.expires < Date.now()) {
      const url = new URL(endpoint);
      url.searchParams.set("latitude", String(point.lat));
      url.searchParams.set("longitude", String(point.lon));
      const response = await fetch(url.href, { signal: AbortSignal.timeout(2500) });
      if (!response.ok) throw new Error("weather");
      const { current: c, daily: d, hourly } = await response.json() as { current: Conditions; daily: Forecast; hourly?: {time:string[]; precipitation_probability:number[]} };
      const age = Date.now() - Date.parse(c.time + ":00-05:00");
      if (!Number.isFinite(age) || age < -900000 || age > 5400000 ||
          ![c.temperature_2m,c.relative_humidity_2m,c.wind_speed_10m,c.precipitation].every(Number.isFinite) ||
          d.time.length !== 3 || !d.time.every(t => /^\d{4}-\d{2}-\d{2}$/.test(t)) ||
          ![d.precipitation_probability_max,d.precipitation_sum,d.temperature_2m_max,d.temperature_2m_min]
            .every(values => values.length === 3 && values.every(Number.isFinite))) throw new Error("weather");
      const start = hourly?.time.findIndex(t => t > c.time) ?? -1;
      const next = hourly && start >= 0 ? {time:hourly.time.slice(start,start+6),precipitation_probability:hourly.precipitation_probability.slice(start,start+6)} : undefined;
      cache = { zone, hourly: next, expires: Date.now() + 600000, current: c, daily: d };
    }
    return { location:name, hourly:cache.hourly, source: "Open-Meteo", timezone: "Lima", current: cache.current, daily: cache.daily };
  } catch {
    return { location:name, unavailable: true };
  }
}
