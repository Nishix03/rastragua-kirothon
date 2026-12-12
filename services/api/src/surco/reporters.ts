// Solo lectura. El navegador y Lambda resuelven la misma pregunta con el último reporte de cada parcela.
type ReportParcel = { id: string; name: string; reportedAt?: string; reporter?: { name: string } };
type Scope = 'all' | 'selected' | 'last' | 'invalid' | 'p01' | 'p02' | 'p03';

export function reporterScope(message: string): Scope | undefined {
  const q = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(programa|agenda|cancela|activa|abre|selecciona|confirma)\b/.test(q)) return;
  if (/\b(no leas|no digas|sin nombres|no menciones|no muestres)\b/.test(q)) return;
  if (!((/\b(quien|quienes|nombres?|agricultor(es)?|cosechador(es)?|trabajador(es)?|personas?)\b/.test(q)
    && /\b(report\w*|informaron|registraron|registro|enviaron|envio|avisaron|avisos?|notificaron)\b/.test(q)) || /\bnombres? (de |del )(los |las )?(agricultor|cosechador|trabajador)/.test(q))) return;
  if (/\b(como hago|como envio|como se|quien puede|quienes pueden|como reporta|que es|obligatorio|por que|para que|como puedo)\b/.test(q) && !q.includes('como se llama')) return;
  const match = q.match(/\b(?:p(?:arcela)?\s*)?(?:cero )?(0*\d+|uno|dos|tres|cuatro)\b/);
  if (match) {
    const n = ({ uno: 1, dos: 2, tres: 3 } as Record<string, number>)[match[1]] ?? Number(match[1]);
    return n === 1 ? 'p01' : n === 2 ? 'p02' : n === 3 ? 'p03' : 'invalid';
  }
  if (/\b(esta parcela|seleccionada|actual|esa parcela)\b/.test(q)) return 'selected';
  return /\b(ultimo|ultima|mas reciente|recien)\b/.test(q) ? 'last' : 'all';
}

export function reporterAnswer(scope: Scope, parcels: ReportParcel[], selected?: string | null, lookup?: (id: string) => string | undefined) {
  const id = scope === 'selected' ? selected : scope;
  const candidates = scope === 'all' || scope === 'last' ? parcels : parcels.filter(p => p.id === id);
  if (!candidates.length) return 'No encuentro esa parcela en esta sesión. Prueba con la 01, 02 o 03.';
  const reports = candidates.filter(p => p.reportedAt).sort((a, b) => Date.parse(b.reportedAt!) - Date.parse(a.reportedAt!));
  if (!reports.length) return 'Todavía no hay reportes vigentes para esa consulta en esta sesión.';
  const lines = (scope === 'last' ? reports.slice(0, 1) : reports).map(p => {
    const name = lookup ? lookup(p.id) : p.reporter?.name;
    return name ? `${name} reportó en ${p.name}.` : `${p.name} tiene un reporte sin nombre.`;
  });
  return lines.join(' ');
}
