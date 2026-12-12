import { chiclayo, lambayeque, outlook, placeName, rainLevel, type Point } from '../rain/forecast';

interface RainSnapshot {
  parcels: { name: string; observations: { standingWater: boolean; drainageLimited: boolean } }[];
}

export const RAIN_QUESTION = '¿Qué lluvia se espera en las próximas 6 horas?';
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function asksForecast(text: string) {
  const q = normalize(text);
  // Un escenario hipotético sobre la lluvia necesita razonamiento, no un parte automático.
  if (/\b(que pasaria|que ocurriria|como cambiaria|como afectaria|que harias|que haria|que pasa si|y si)\b/.test(q)) return false;
  if (/\b(no|sin|evita|omite)\b.*(predi|pronostic|llover|clima|lluvia|open.meteo|preve)/.test(q)) return false;
  if (/\b(que es|definicion de|que significa|gracias por|programa|programar|activa|desactiva|oculta|muestra la capa|apaga|enciende)\b/.test(q)) return false;
  const topic = /\b(lluvia|llueve|llovera|llover|clima|tiempo|precipitacion|pronostico|predicciones|prediccion|predecir|prevision|open[- ]?meteo)\b/;
  const question = /[¿?]|\b(que|cuando|cuanto|como|cual|dime|dame|consulta|estima|calcula|haz|hazme|quiero|necesito|puedes|habra)\b/;
  const command = /^(surco[, ]+)?(predice|prediceme|pronostica|preve|pronostico|prediccion|predicciones|prevision|llovera|va a llover|probabilidad de lluvia|clima para)\b/;
  if (/\b(ayer|historico|historial|pasada|reportada|reportado)\b/.test(q) && !/predi|pronostic|prevision/.test(q)) return false;
  return command.test(q) || (topic.test(q) && question.test(q)
    && /predecir|predic|pronostic|prevision|open[- ]?meteo|llover|llueve|hoy|manana|proxim|espera|preve|riesgo|cuando|habra|probabilidad|como estara/.test(q));
}

type Hour = { time: number; chance: number };
// El mismo parte va a pantalla y a la voz. Expresa los intervalos completos
// de Open-Meteo en hora peruana antes de generar la firma.
const lima = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', hourCycle: 'h23' });
const names = ['', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once'];
function hour(seconds: number) {
  const h = Number(lima.format(seconds * 1000));
  if (h === 0) return 'la medianoche';
  if (h === 12) return 'el mediodía';
  const period = h < 6 ? 'madrugada' : h < 12 ? 'mañana' : h < 19 ? 'tarde' : 'noche';
  return (h % 12 === 1 ? 'la ' : 'las ') + names[h % 12] + ' de la ' + period;
}

export function prediction(hours: Hour[], snapshot: RainSnapshot | null, tomorrow: boolean) {
  const peak = hours.reduce((a, b) => b.chance > a.chance ? b : a);
  const level = rainLevel(peak.chance);
  const exposed = snapshot?.parcels.filter(p => p.observations.standingWater || p.observations.drainageLimited);
  const window = tomorrow ? 'Mañana' : 'En las próximas 6 horas';
  const timing = hours.every(h => h.chance === peak.chance)
    ? `la probabilidad de lluvia es del ${peak.chance} % en cada hora.`
    : `la mayor probabilidad de lluvia es del ${peak.chance} %, entre ${hour(peak.time - 3600)} y ${hour(peak.time)}.`;
  const impact = level === 0 ? 'Ninguna hora alcanza el 50 %. El agua ya acumulada puede permanecer.'
    : exposed?.length ? `Si llueve, el agua podría persistir en ${exposed.map(p => p.name).join(', ')} por el agua acumulada o el drenaje limitado que indica la consola.`
    : 'Si llueve, comprueba el drenaje en campo.';
  return `${window}, ${timing} ${impact} El porcentaje indica probabilidad de lluvia, no intensidad ni riesgo de inundación.`;
}

// Se llama únicamente desde una pregunta. No cambia las prioridades ni registra inspecciones.
export async function rainReport(text: string, snapshot: RainSnapshot | null, signal: AbortSignal, zone: Point) {
  const q = normalize(text);
  const point = /chiclayo/.test(q) ? chiclayo : /lambayeque/.test(q) ? lambayeque : zone;
  const place = placeName(point);
  const tomorrow = /\bmanana\b/.test(q) && !/esta manana/.test(q);
  if (/pasado manana|semana|mes que viene|\d+ dias/.test(q)) {
    return { text: 'Puedo estimar la lluvia de las próximas 6 horas o de mañana. ¿Qué periodo prefieres?' };
  }
  const params = new URLSearchParams({ latitude: String(point.lat), longitude: String(point.lon),
    timeformat: 'unixtime', timezone: 'America/Lima', hourly: 'precipitation_probability', forecast_days: '3' });
  const control = new AbortController();
  const abort = () => control.abort();
  const timer = setTimeout(abort, 6500);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const res = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {
      signal: control.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error();
    const data = await res.json() as Parameters<typeof outlook>[0];
    const now = Date.now();
    // Perú usa UTC−5. Los intervalos de precipitación se rotulan por su hora de fin.
    const nextDay = (Math.floor((now / 1000 - 18000) / 86400) + 1) * 86400 + 18000;
    const hours = tomorrow
      ? [0, 6, 12, 18].flatMap(offset => outlook(data, (nextDay + offset * 3600) * 1000).hours)
      : outlook(data, now).hours;
    return { text: `${place} · ${prediction(hours, snapshot, tomorrow)}`, weatherPlace: place,
      weatherAt: new Date(now - 18000000).toISOString().slice(0, 16) };
  } catch {
    return { text: `No obtuve un pronóstico completo de Open-Meteo para ${place}. Vuelve a pedírmelo en unos minutos.` };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
