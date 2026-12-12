/** Máximo horario, nunca una suma ni una estimación de intensidad. */
export interface Point { lat: number; lon: number }
export const chiclayo = { lat: -6.77, lon: -79.84 };
export const lambayeque = { lat: -6.70, lon: -79.91 };

export function location(value: unknown): Point | undefined {
  const { lat, lon } = (value ?? {}) as Point;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

export function placeName(p: Point) {
  if (p.lat === chiclayo.lat && p.lon === chiclayo.lon) return 'Chiclayo';
  if (p.lat === lambayeque.lat && p.lon === lambayeque.lon) return 'Lambayeque';
  return 'Tu zona';
}

export function rainLevel(probability: number) {
  if (!Number.isFinite(probability) || probability < 0 || probability > 100) throw new Error('Probabilidad inválida');
  return probability >= 80 ? 2 : probability >= 50 ? 1 : 0;
}

export function outlook(data: {hourly?: {time: number[]; precipitation_probability: (number | null)[]}}, now = Date.now()) {
  const start = Math.floor(now / 3600000) * 3600;
  const hourly = data.hourly;
  if (!hourly) throw new Error('Falta el pronóstico');
  const hours = Array.from({length: 6}, (_, index) => {
    const time = start + 3600 * (index + 1);
    const chance = hourly.precipitation_probability[hourly.time.indexOf(time)];
    if (typeof chance !== 'number') throw new Error('Pronóstico incompleto');
    rainLevel(chance);
    return { time, chance };
  });
  const peak = hours.reduce((best, h) => h.chance > best.chance ? h : best);
  return { hours, peak, level: rainLevel(peak.chance) };
}

export async function forecast(p: Point) {
  const params = new URLSearchParams({ latitude: String(p.lat), longitude: String(p.lon),
    timeformat: 'unixtime', hourly: 'precipitation_probability', forecast_days: '2' });
  const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {
    signal: AbortSignal.timeout(6500), credentials: 'omit', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) throw new Error('Pronóstico no disponible');
  return outlook(await response.json());
}
