// Motor de intención local y determinista de Surco. Sin red ni IA: reglas en español, tolerantes a tildes y variantes.
// Lee el ConsoleSnapshot y responde con bloques de un catálogo fijo y, si toca, un procedimiento que ejecuta el dock.
import type { Parcel, Priority } from '../../lib/types';
import {
  activeSignals, contractOrder, CONTRACT_SOURCE, formatTime, inspectionsLabel, joinList, layerLabel, plotCode, priorityShort, ruleClause, signals,
  type SignalInfo,
} from './knowledge';
import type { ConsoleSnapshot, SignalLayer } from './types';

export type Intent =
  | 'first' | 'why' | 'compare' | 'define' | 'count' | 'simulated' | 'rules'
  | 'clarify' | 'show' | 'schedule' | 'schedule-batch' | 'layers'
  | 'out-of-scope' | 'dates' | 'help' | 'no-data' | 'fallback';

export interface Trace { from: string; items: string[]; to: string; quote?: string }

export type Block =
  | { type: 'text'; text: string }
  | { type: 'trace'; trace: Trace }
  | { type: 'parcel'; parcelId: string }
  | { type: 'compare'; a: string; b: string; verdict: string }
  | { type: 'ranking'; parcelIds: string[]; caption: string }
  | { type: 'rules' }
  | { type: 'definition'; code: 'A' | 'B' | 'C'; term: string; text: string }
  | { type: 'limit'; title: string; text: string };

export type RevealTarget = 'map' | 'detail' | 'queue';
export type Procedure =
  | { kind: 'show'; parcelId: string | null; target: RevealTarget }
  | { kind: 'layers'; changes: Partial<Record<SignalLayer, boolean>> }
  | { kind: 'schedule'; parcelIds: string[]; batch: boolean };

export interface Reply { intent: Intent; blocks: Block[]; procedure?: Procedure; suggestions: string[] }

/** Minúsculas, sin tildes ni signos: «¿Por qué P01 es ALTA?» → «por que p01 es alta». */
export function normalize(input: string): string {
  return input.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[¿?¡!.,;:«»"'“”()[\]{}/\\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

const has = (t: string, re: RegExp) => re.test(t);

interface Ctx { s: ConsoleSnapshot; parcels: Parcel[]; code: (p: Parcel) => string; byId: (id: string | null) => Parcel | undefined; done: Set<string> }

function context(s: ConsoleSnapshot): Ctx {
  const parcels = s.parcels;
  const index = new Map(parcels.map((p, i) => [p.id, i]));
  return {
    s, parcels,
    code: p => plotCode(p, index.get(p.id) ?? 0),
    byId: id => parcels.find(p => p.id === id),
    done: new Set(s.scheduledIds),
  };
}

/** Parcelas citadas en el texto en orden de aparición: «p01», «p 1», «parcela 01», «la de maíz», el id. */
export function findParcels(text: string, parcels: Parcel[]): Parcel[] {
  const t = normalize(text);
  const hits: { at: number; parcel: Parcel }[] = [];
  const push = (at: number, parcel: Parcel | undefined) => { if (parcel) hits.push({ at, parcel }); };
  const byNumber = (n: number) => parcels.find((p, i) => Number(plotCode(p, i).slice(1)) === n);
  for (const m of t.matchAll(/\b(?:p|parcela|la parcela|lote)\s?0*(\d{1,3})\b/g)) push(m.index ?? 0, byNumber(Number(m[1])));
  parcels.forEach(p => {
    const id = normalize(p.id);
    const crop = normalize(p.crop);
    const idAt = t.search(new RegExp(`\\b${id}\\b`));
    if (idAt >= 0) push(idAt, p);
    const cropAt = crop ? t.search(new RegExp(`\\b${crop}\\b`)) : -1;
    if (cropAt >= 0) push(cropAt, p);
  });
  hits.sort((a, b) => a.at - b.at);
  return hits.map(h => h.parcel).filter((p, i, all) => all.indexOf(p) === i);
}

const RE = {
  schedule: /\b(program\w*|agend\w*|registr\w*|apunt\w*|(?:mand\w*|envi\w*) (?:a )?(?:revisar|inspeccionar)|revisa|inspecciona)\b/,
  all: /\b(todas|todos|lote(?! \d)|cada una)\b|\blas (altas|medias|bajas)\b/,
  why: /\b(por que|porque|explica\w*|razon\w*|motivo\w*|justifica\w*)\b/,
  compare: /\b(compar\w*|diferencia\w*|vs|versus|frente a|contra)\b/,
  define: /\b(que significa|que es|que son|que quiere decir|significado|define|definicion|a que se refiere)\b/,
  count: /\bcuant[ao]s?\b/,
  countTopic: /\b(inspecc\w*|programad\w*|llevo|llevamos|faltan|pendiente\w*|quedan)\b/,
  simulated: /\b(simulad\w*|ficticio\w*|inventad\w*|son reales|es real|datos reales|de verdad|fixture)\b/,
  rules: /\b(calcul\w*|criterio\w*|reglas?|prioriza\w*|como decide\w*|como ordena\w*|orden de la cola|como se ordena\w*)\b/,
  show: /\b(muestra\w*|ensena\w*|llevame|lleva|abre|abrir|selecciona\w*|ver|ve a|ir a|vamos a|enfoca\w*|centra\w*|senala\w*)\b/,
  first: /\b(primer[oa]?|empiezo|empezar|empiezo|urgente\w*|mayor prioridad|mas prioritari\w*|siguiente|reviso|revisar|inspecciono)\b/,
  top: /\b(mas urgente|mayor prioridad|mas prioritari\w*|primera|la que va primero|la mas alta|top)\b/,
  selectedRef: /\b(esta|seleccionada|actual|elegida|la que tengo)\b/,
  layerVerbOn: /\b(muestra\w*|enciende|activa\w*|pon|ver|ensena\w*|vuelve a mostrar|restaura\w*)\b/,
  layerVerbOff: /\b(oculta\w*|quita\w*|apaga\w*|esconde\w*|desactiva\w*|sin)\b/,
  layerWord: /\b(capas?|agua|lluvias?|drenajes?)\b/,
  only: /\b(solo|solamente|unicamente)\b/,
  help: /\b(hola|buenas|ayuda|ayudame|que puedes|que sabes|quien eres|como funcionas|que haces|opciones)\b/,
  outOfScope: /\b(clima|tiempo real|pronostic\w*|manana|semana que viene|va a llover|llovera|senamhi|temperatura\w*|humedad relativa|fertiliz\w*|abono\w*|sembrar|siembr\w*|cosech\w*|plaga\w*|fumig\w*|pesticid\w*|precio\w*|seguro agrario|indeci|alerta oficial|satelit\w*|real time)\b/,
  agronomy: /\b(recomiend\w*|recomendacion\w*|aconsej\w*|consejo\w*|que hago con|como salvo|como protejo)\b/,
  dates: /\b(fecha|que dia|cuando (sera|toca|es|va|vienen|llega|se hace|hago)|a que hora (sera|vienen|ira|llega))\b/,
};

function layerOf(word: string): SignalLayer | null {
  if (/^agua/.test(word)) return 'water';
  if (/^lluvia/.test(word)) return 'rain';
  if (/^drenaje/.test(word)) return 'drainage';
  return null;
}

function termOf(t: string): SignalInfo | null {
  if (/\bdrenaje/.test(t)) return signals[2];
  if (/\blluvia/.test(t)) return signals[1];
  if (/\bagua/.test(t) || /\banega/.test(t) || /\bcharco/.test(t)) return signals[0];
  return null;
}

function traceFor(c: Ctx, p: Parcel): Trace {
  const on = activeSignals(p);
  return {
    from: `las observaciones de ${c.code(p)}`,
    items: on.length ? on.map(s => s.short) : ['sin señales activas'],
    to: `regla ${p.priority} del contrato`,
    quote: ruleClause(p),
  };
}

function firstPending(c: Ctx, priority?: Priority): Parcel | undefined {
  return c.parcels.find(p => !c.done.has(p.id) && (!priority || p.priority === priority));
}

export function suggestionsFor(s: ConsoleSnapshot | null): string[] {
  if (!s || s.parcels.length === 0) return ['¿Qué es un escenario simulado?', '¿Cómo se calcula la prioridad?'];
  const c = context(s);
  const out: string[] = [];
  const selected = c.byId(s.selectedId);
  const next = firstPending(c);
  out.push('¿Qué parcela reviso primero?');
  if (c.parcels.some(p => p.reportedAt && !c.done.has(p.id))) out.push('Programa todas las parcelas reportadas');
  if (next) out.push(next === c.parcels[0] ? 'Programa la inspección de la parcela más urgente' : `Programa la inspección de ${c.code(next)}`);
  if (selected) out.push(`¿Por qué ${c.code(selected)} es ${priorityShort[selected.priority].toLowerCase()}?`);
  const highPending = c.parcels.filter(p => p.priority === 'ALTA' && !c.done.has(p.id));
  if (highPending.length > 1) out.push('Programa todas las de prioridad alta');
  if (c.parcels.length > 1) {
    const a = selected ?? c.parcels[0];
    const b = c.parcels.find(p => p !== a) ?? c.parcels[1];
    out.push(`Compara ${c.code(a)} y ${c.code(b)}`);
  }
  if (s.scheduledIds.length) out.push('¿Cuántas inspecciones llevo?');
  const allOn = Object.values(s.layers).every(Boolean);
  out.push(allOn ? 'Muestra solo el agua' : 'Muestra todas las capas');
  out.push('¿Qué significa drenaje limitado?');
  out.push('¿Cómo se calcula la prioridad?');
  return out.filter((v, i, a) => a.indexOf(v) === i).slice(0, 6);
}

const text = (t: string): Block => ({ type: 'text', text: t });

const CAN_DO = 'Puedo decirte qué parcela va primero y por qué, comparar parcelas, explicar las señales y las reglas, mover la consola (seleccionar, mostrar capas) y preparar inspecciones para que tú las confirmes.';

/** Responde a una frase con bloques del catálogo y, si procede, un procedimiento. Pura y determinista. */
export function respond(input: string, snapshot: ConsoleSnapshot | null): Reply {
  const t = normalize(input);
  const s = snapshot;
  const reply = (intent: Intent, blocks: Block[], procedure?: Procedure, suggestions?: string[]): Reply =>
    ({ intent, blocks, procedure, suggestions: suggestions ?? suggestionsFor(s) });

  if (!t) return reply('fallback', [text('Escribe una pregunta o elige una de las acciones sugeridas.')]);

  // Límites honestos primero: nada de clima real, pronósticos, SENAMHI ni recomendaciones agronómicas.
  const aboutConsole = /\b(parcela\w*|revis\w*|inspecc\w*|cola|consola|p\s?\d+)\b/.test(t);
  if (has(t, RE.outOfScope) || (has(t, RE.agronomy) && !aboutConsole)) {
    return reply('out-of-scope', [
      { type: 'limit', title: 'Fuera de mi alcance', text: 'Soy un asistente simulado que solo lee el escenario ficticio de esta consola. No consulto el clima real, pronósticos ni datos de SENAMHI, y no doy recomendaciones agronómicas.' },
      text(CAN_DO),
    ]);
  }
  if (has(t, RE.dates)) {
    return reply('dates', [
      { type: 'limit', title: 'Sin fechas de inspección', text: 'La consola no fija fechas ni horarios de visita. Solo registra la hora en que programas la inspección y la conserva 24 horas en esta sesión de demo.' },
      text('Si quieres, preparo la inspección de la parcela que va primero para que la confirmes.'),
    ]);
  }

  if (!s || s.parcels.length === 0) {
    if (has(t, RE.simulated)) return simulatedReply(s, reply);
    if (has(t, RE.rules)) return rulesReply(reply);
    return reply('no-data', [text('Todavía no tengo el escenario cargado en la consola. Cuando aparezcan las parcelas podré responder sobre ellas.')]);
  }
  const c = context(s);
  const selected = c.byId(s.selectedId);

  const numbered = t.replace(/\b(?:parcelas?|lotes?) ((?:\d+ (?:y |o )?)+\d+)\b/g,
    (_, list: string) => list.replace(/\d+/g, n => 'p' + n));
  const refs = findParcels(numbered, c.parcels);
  const unknown = [...numbered.matchAll(/\b(?:p|parcela|lote) ?0*(\d+)\b/g)]
    .find(m => !c.parcels.some(p => Number(c.code(p).slice(1)) === Number(m[1])));
  const schedule = has(t, RE.schedule) && !has(t, RE.count) && !has(t, RE.define);
  const visual = has(t, RE.show) || has(t, RE.layerVerbOn) || has(t, RE.layerVerbOff);
  const prohibited = /\b(?:no|nunca) (?:me |se )?(?:abras|muestres|ocultes|apagues|enciendas|actives|desactives|cambies|toques|selecciones|programes|agendes|mandes|envies)\b/.test(t);
  if (schedule || visual || prohibited) {
    if (unknown) return reply('clarify', [text('Esa parcela no figura en la cola. ¿Qué código quieres revisar?')]);
    if (refs.length > 1 && (/\bo\b/.test(t) || (!schedule && !has(t, RE.compare)))) {
      return reply('clarify', [text('¿Qué parcela quieres revisar? Indica un código o pide programar ambas con «y».')]);
    }
    if (prohibited || /\b(no|nunca|excepto|menos|salvo)\b/.test(t)) {
      return reply('clarify', [text('Dejé la consola sin cambios. Indícame solo las parcelas o capas que quieres modificar.')]);
    }
  }

  // Capas del plano.
  const layerWords = [...t.matchAll(/\b(agua|lluvias?|drenajes?)\b/g)].map(m => layerOf(m[1])).filter((l): l is SignalLayer => !!l);
  const mentionsLayers = /\bcapas?\b/.test(t) || (layerWords.length > 0 && refs.length === 0 && !/\bparcela/.test(t));
  if (mentionsLayers && !has(t, RE.define) && !has(t, RE.why) && (has(t, RE.layerVerbOn) || has(t, RE.layerVerbOff) || has(t, RE.only))) {
    const changes: Partial<Record<SignalLayer, boolean>> = {};
    const all: SignalLayer[] = ['water', 'rain', 'drainage'];
    const off = has(t, RE.layerVerbOff);
    if (has(t, RE.only) && layerWords.length) all.forEach(l => { changes[l] = layerWords.includes(l); });
    else if (layerWords.length) layerWords.forEach(l => { changes[l] = !off; });
    else all.forEach(l => { changes[l] = !off; });
    const pending = (Object.entries(changes) as [SignalLayer, boolean][]).filter(([l, v]) => s.layers[l] !== v);
    if (!pending.length) {
      return reply('layers', [text('El plano ya está así: no hay ninguna capa que cambiar.'),
        { type: 'trace', trace: { from: 'el estado de la consola', items: all.map(l => `${layerLabel[l]} ${s.layers[l] ? 'visible' : 'oculta'}`), to: 'sin cambios' } }]);
    }
    const desc = pending.map(([l, v]) => `${v ? 'muestro' : 'oculto'} la capa de ${layerLabel[l]}`);
    return reply('layers', [text(`De acuerdo: ${joinList(desc)} y te llevo al plano.`)], { kind: 'layers', changes: Object.fromEntries(pending) });
  }

  // Una cantidad toma pendientes de la cola. Una lista explícita conserva el orden indicado.
  const quantity = t.match(/\b(\d+|dos|tres|cuatro|cinco) (?:primeras |siguientes )?(?:parcelas|inspecciones|visitas)\b/);
  const words: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5 };
  const limit = quantity ? words[quantity[1]] ?? Number(quantity[1]) : undefined;
  if (schedule && limit === 0) {
    return reply('schedule-batch', [text('Indícame las parcelas que sí quieres revisar, por ejemplo «Programa P02 y P01». No envié ninguna solicitud.')]);
  }
  if (schedule && (has(t, RE.all) || limit !== undefined || refs.length > 1)) {
    const priority: Priority | undefined = /\balta/.test(t) ? 'ALTA' : /\bmedia/.test(t) ? 'MEDIA' : /\bbaja/.test(t) ? 'BAJA' : undefined;
    const reportedOnly = /\b(reportad[ao]s?|con reportes?|del qr)\b/.test(t);
    const scope = (reportedOnly ? 'reportadas ' : '') + (priority ? `de prioridad ${priorityShort[priority].toLowerCase()}` : 'del escenario');
    const matching = (refs.length ? refs : c.parcels).filter(p => (!reportedOnly || p.reportedAt) && (!priority || p.priority === priority));
    const targets = matching.filter(p => !c.done.has(p.id)).slice(0, limit);
    const trace: Trace = { from: 'la cola de la API', items: matching.map(p => `${c.code(p)} ${priorityShort[p.priority].toLowerCase()}${c.done.has(p.id) ? ' (programada)' : ''}`), to: `${targets.length} por programar` };
    if (!matching.length) return reply('schedule-batch', [text(`No hay parcelas ${scope} en este escenario.`), { type: 'trace', trace }]);
    if (!targets.length) return reply('schedule-batch', [text(`Todas las parcelas ${scope} ya están programadas en esta sesión. No vuelvo a enviar nada.`), { type: 'trace', trace }]);
    const fewer = limit && targets.length < limit ? 'Solo hay ' + targets.length + ' pendientes. ' : '';
    return reply('schedule-batch', [
      text(fewer + 'Revisaremos ' + targets.map(c.code).join(' → ') + '. Te pediré permiso antes de programar cada inspección.'),
      { type: 'trace', trace },
    ], { kind: 'schedule', parcelIds: targets.map(p => p.id), batch: true });
  }

  // Programar una.
  if (schedule) {
    let target: Parcel | undefined = refs[0];
    let note = '';
    if (!target && has(t, RE.top)) {
      target = firstPending(c);
      if (target && target !== c.parcels[0]) note = `${c.code(c.parcels[0])} ya está programada, así que la más urgente pendiente es ${c.code(target)}.`;
      if (!target) return reply('schedule', [text('Todas las parcelas del escenario ya tienen la inspección programada en esta sesión.')]);
    }
    if (!target) target = selected ?? firstPending(c);
    if (!target) return reply('schedule', [text('No encuentro una parcela pendiente para programar.')]);
    if (c.done.has(target.id)) {
      const next = firstPending(c);
      return reply('schedule', [
        text(`${target.name} ya tiene la inspección programada en esta sesión. No la vuelvo a enviar.${next ? ` La siguiente pendiente es ${c.code(next)}.` : ''}`),
        { type: 'parcel', parcelId: target.id },
      ], undefined, next ? [`Programa la inspección de ${c.code(next)}`, '¿Cuántas inspecciones llevo?'] : undefined);
    }
    return reply('schedule', [
      ...(note ? [text(note)] : []),
      text(`Plan para programar la inspección de ${target.name} (${c.code(target)}). Te pido confirmación antes de enviar nada.`),
      { type: 'trace', trace: traceFor(c, target) },
    ], { kind: 'schedule', parcelIds: [target.id], batch: false });
  }

  // Definiciones de señales y de prioridad.
  const term = termOf(t);
  if (has(t, RE.define) && has(t, RE.simulated)) return simulatedReply(s, reply);
  if (has(t, RE.define) && term && refs.length === 0) {
    const withSignal = c.parcels.filter(p => p.observations[term.key]);
    const extra = term.key === 'standingWater'
      ? 'En las reglas, el agua acumulada basta por sí sola para que una parcela sea alta.'
      : 'En las reglas, la lluvia fuerte y el drenaje limitado suben a alta solo si coinciden; uno solo da prioridad media.';
    return reply('define', [
      { type: 'definition', code: term.code, term: term.label, text: term.definition },
      text(extra),
      { type: 'trace', trace: { from: `la señal ${term.code} del escenario`, items: withSignal.length ? withSignal.map(p => `${c.code(p)} sí`) : ['ninguna parcela la tiene'], to: CONTRACT_SOURCE } },
    ]);
  }
  if (has(t, RE.simulated)) return simulatedReply(s, reply);
  if (has(t, RE.rules) || (has(t, RE.define) && /\bprioridad/.test(t))) return rulesReply(reply);

  // Recuento.
  if (has(t, RE.count) && (has(t, RE.countTopic) || /\bparcelas?\b/.test(t))) {
    const done = c.parcels.filter(p => c.done.has(p.id));
    const pending = c.parcels.filter(p => !c.done.has(p.id));
    const asksParcels = /\bparcelas?\b/.test(t) && !has(t, RE.countTopic);
    const lead = asksParcels
      ? `El escenario tiene ${c.parcels.length} ${c.parcels.length === 1 ? 'parcela' : 'parcelas'}; llevas ${inspectionsLabel(done.length)} en esta sesión.`
      : `Llevas ${inspectionsLabel(done.length)} de ${c.parcels.length} ${c.parcels.length === 1 ? 'parcela' : 'parcelas'} en esta sesión.`;
    const timeOf = (p: Parcel) => formatTime(s.inspections?.find(i => i.parcelId === p.id)?.createdAt);
    const timed = done.filter(p => timeOf(p));
    const when = timed.length ? ` Registradas: ${joinList(timed.map(p => `${c.code(p)} a las ${timeOf(p)}`))}.` : '';
    return reply('count', [
      text(`${lead}${when}${pending.length ? ` Pendientes: ${joinList(pending.map(c.code))}.` : ' No queda ninguna pendiente.'}`),
      { type: 'ranking', parcelIds: c.parcels.map(p => p.id), caption: 'Estado de la cola' },
      { type: 'trace', trace: { from: s.inspections ? 'las inspecciones registradas en la consola' : 'el estado de la consola', items: [`${done.length} programadas`, `${pending.length} pendientes`, ...(timed.length ? ['hora de registro real'] : [])], to: 'inspecciones de esta sesión (se conservan 24 h)' } },
    ]);
  }

  // Comparación.
  if (has(t, RE.compare)) {
    let [a, b]: (Parcel | undefined)[] = refs;
    if (a && !b) b = a === selected ? c.parcels.find(p => p !== a) : selected ?? c.parcels.find(p => p !== a);
    if (!a) { a = c.parcels[0]; b = c.parcels[1]; }
    if (!a || !b || a === b) return reply('compare', [text('Necesito dos parcelas distintas para comparar. Prueba con «Compara P01 y P02».')]);
    const [first, second] = c.parcels.indexOf(a) <= c.parcels.indexOf(b) ? [a, b] : [b, a];
    const onlyFirst = signals.filter(sg => first.observations[sg.key] && !second.observations[sg.key]).map(sg => sg.short);
    const onlySecond = signals.filter(sg => second.observations[sg.key] && !first.observations[sg.key]).map(sg => sg.short);
    const diff = [
      onlyFirst.length ? `${joinList(onlyFirst)} solo en ${c.code(first)}` : '',
      onlySecond.length ? `${joinList(onlySecond)} solo en ${c.code(second)}` : '',
    ].filter(Boolean).join('; ');
    const verdict = first.priority === second.priority
      ? `Tienen la misma prioridad (${priorityShort[first.priority].toLowerCase()}); la cola las ordena por id, por eso ${c.code(first)} va antes.`
      : `${c.code(first)} va antes en la cola: prioridad ${priorityShort[first.priority].toLowerCase()} frente a ${priorityShort[second.priority].toLowerCase()}.`;
    return reply('compare', [
      text(`${verdict}${diff ? ` Diferencia: ${diff}.` : ' Comparten las mismas señales.'}`),
      { type: 'compare', a: first.id, b: second.id, verdict },
      { type: 'trace', trace: { from: `las observaciones de ${c.code(first)} y ${c.code(second)}`, items: [`${c.code(first)} → ${first.priority}`, `${c.code(second)} → ${second.priority}`], to: 'orden de la API', quote: contractOrder } },
    ], undefined, [`Programa la inspección de ${c.code(first)}`, `¿Por qué ${c.code(second)} es ${priorityShort[second.priority].toLowerCase()}?`, '¿Cómo se calcula la prioridad?']);
  }

  // Por qué.
  if (has(t, RE.why) && !has(t, RE.show)) {
    const p = refs[0] ?? (has(t, RE.top) || has(t, RE.first) ? c.parcels[0] : selected) ?? c.parcels[0];
    return whyReply(c, p, reply);
  }

  // Mostrar en la consola.
  if (has(t, RE.show)) {
    const target: RevealTarget = /\b(plano|mapa)\b/.test(t) ? 'map' : /\bcola\b/.test(t) ? 'queue' : 'detail';
    let p = refs[0];
    if (!p && (has(t, RE.top) || has(t, RE.first))) p = c.parcels[0];
    if (!p && target === 'detail') p = selected ?? c.parcels[0];
    if (p) {
      const where = target === 'map' ? 'en el plano' : target === 'queue' ? 'en la cola' : 'en su ficha';
      return reply('show', [text(`Selecciono ${p.name} (${c.code(p)}, prioridad ${priorityShort[p.priority].toLowerCase()}) y te la muestro ${where}.`), { type: 'parcel', parcelId: p.id }, { type: 'trace', trace: traceFor(c, p) }],
        { kind: 'show', parcelId: p.id, target },
        [`¿Por qué ${c.code(p)} es ${priorityShort[p.priority].toLowerCase()}?`, `Programa la inspección de ${c.code(p)}`, '¿Qué parcela reviso primero?']);
    }
    return reply('show', [text(target === 'map' ? 'Te llevo al plano de parcelas.' : 'Te llevo a la cola de parcelas.')], { kind: 'show', parcelId: null, target });
  }

  // Qué va primero.
  if (has(t, RE.first) || has(t, RE.top)) {
    const top = c.parcels[0];
    const next = firstPending(c);
    const blocks: Block[] = [];
    if (!next) blocks.push(text(`Según la cola, ${top.name} (${c.code(top)}) va primero, pero ya programaste todas las inspecciones de esta sesión.`));
    else if (next === top) blocks.push(text(`Revisa primero ${top.name} (${c.code(top)}): encabeza la cola que devuelve la API, con prioridad ${priorityShort[top.priority].toLowerCase()}.`));
    else blocks.push(text(`${c.code(top)} encabeza la cola, pero ya está programada. La siguiente sin programar es ${next.name} (${c.code(next)}), prioridad ${priorityShort[next.priority].toLowerCase()}.`));
    const focus = next ?? top;
    blocks.push({ type: 'parcel', parcelId: focus.id }, { type: 'trace', trace: traceFor(c, focus) },
      { type: 'ranking', parcelIds: c.parcels.map(p => p.id), caption: 'Cola de la API, en su orden' });
    return reply('first', blocks, undefined, next
      ? [`Programa la inspección de ${c.code(next)}`, `Muéstrame ${c.code(next)}`, `¿Por qué ${c.code(next)} es ${priorityShort[next.priority].toLowerCase()}?`]
      : ['¿Cuántas inspecciones llevo?', '¿Cómo se calcula la prioridad?']);
  }

  if (has(t, RE.define) && term) {
    return reply('define', [{ type: 'definition', code: term.code, term: term.label, text: term.definition }]);
  }

  if (has(t, RE.help)) {
    return reply('help', [text(`Soy Surco, el asistente simulado de esta consola. ${CAN_DO} No uso IA ni datos reales: respondo con reglas locales sobre «${s.scenarioName}».`)]);
  }

  // Solo una parcela citada: la explico.
  if (refs.length === 1 && t.split(' ').length <= 4) return whyReply(c, refs[0], reply);

  return reply('fallback', [
    text('No tengo una respuesta para eso. Soy un asistente simulado con reglas locales: entiendo preguntas sobre este escenario y puedo mover la consola por ti.'),
  ]);
}

function whyReply(c: Ctx, p: Parcel, reply: (i: Intent, b: Block[], pr?: Procedure, sg?: string[]) => Reply): Reply {
  const on = activeSignals(p);
  const lead = on.length === 0
    ? `${p.name} (${c.code(p)}) es baja porque no tiene ninguna señal activa.`
    : `${p.name} (${c.code(p)}) es ${priorityShort[p.priority].toLowerCase()} porque tiene ${joinList(on.map(s => s.short))}.`;
  const pos = c.parcels.indexOf(p) + 1;
  return reply('why', [
    text(`${lead} Ocupa el puesto ${pos} de ${c.parcels.length} en la cola.`),
    { type: 'parcel', parcelId: p.id },
    { type: 'trace', trace: traceFor(c, p) },
  ], undefined, [
    ...(c.done.has(p.id) ? [] : [`Programa la inspección de ${c.code(p)}`]),
    `Muéstrame ${c.code(p)}`,
    ...(c.parcels.length > 1 ? [`Compara ${c.code(p)} y ${c.code(c.parcels.find(x => x !== p)!)}`] : []),
  ]);
}

function rulesReply(reply: (i: Intent, b: Block[]) => Reply): Reply {
  return reply('rules', [
    text('La prioridad no la calculo yo: llega calculada desde la API con reglas ilustrativas y deterministas. Así las define el contrato:'),
    { type: 'rules' },
    { type: 'trace', trace: { from: 'contracts/api-v1.md', items: ['agua acumulada', 'lluvia fuerte reciente', 'drenaje limitado'], to: 'ALTA · MEDIA · BAJA', quote: contractOrder } },
  ]);
}

function simulatedReply(s: ConsoleSnapshot | null, reply: (i: Intent, b: Block[]) => Reply): Reply {
  const name = s?.scenarioName ? `«${s.scenarioName}»` : 'El escenario de la consola';
  const mode = s?.mode === 'live'
    ? 'Ahora la consola está conectada a la API de la demo, que sirve ese mismo escenario ficticio.'
    : 'Ahora la consola usa los datos locales del escenario, sin conexión a la API.';
  return reply('simulated', [
    text(`${name} es un escenario ficticio, preparado para la demo de Rastragua. Las parcelas, los cultivos y las observaciones no vienen de sensores ni de SENAMHI, y las reglas de prioridad son ilustrativas. Sirve para ensayar la decisión, no para operar en campo.`),
    text(mode),
    { type: 'trace', trace: { from: 'el escenario cargado', items: ['simulated: true', s?.mode === 'live' ? 'modo API' : 'modo datos locales'], to: 'datos ficticios' } },
  ]);
}
