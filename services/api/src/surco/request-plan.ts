import { validateActions, type Action } from "./actions";
import type { SurcoContext } from "./providers";

// Solo el turno del usuario delimita una herramienta estructurada. El historial y la
// respuesta en lenguaje natural no se analizan para obtener acciones o permisos.
export function requestPlan(message: string, context: SurcoContext, selected?: string) {
  const text = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const parcels = context.scenario.parcels;
  const allowed = parcels.map(p => p.id);
  const done = new Set(context.inspections.map(i => i.parcelId));
  const numbered = text.replace(/\b(?:parcelas|lotes)\s+(\d+(?:\s*(?:,|y|o)\s*\d+)+)\b/g,
    (_, list: string) => list.replace(/\d+/g, n => "p" + n));
  const refs = [...numbered.matchAll(/\b(?:p|parcela|lote)\s*(\d+)\b/g)]
    .map(m => "p" + String(Number(m[1])).padStart(2, "0"));
  const ids = [...new Set(refs)];
  const relative = /\b(?:esa|esta|la misma|dicha)\s+parcela\b|\bparcela seleccionada\b/.test(text);
  const selection = selected && allowed.includes(selected) ? selected : undefined;
  const unknown = ids.some(id => !allowed.includes(id));
  const ambiguous = (ids.length > 1 && /\bo\b/.test(text)) || (!ids.length && relative && !selection);
  const clarification = unknown ? "Una de esas parcelas no figura en esta sesión. ¿Qué códigos de la cola quieres revisar?"
    : ambiguous ? "¿Qué parcela quieres revisar? Indícame su código." : undefined;

  function reconcile(value: unknown): Action[] {
    if (clarification) return [];
    const actions = validateActions(value, allowed);
    const first = actions[0];
    if (!first || /\b(no|nunca|excepto|salvo|menos)\b/.test(text)) return [];
    if (first.type === "SET_LAYER") return actions;

    const targets = ids.length ? ids : relative && selection ? [selection] : [];
    if (first.type === "SHOW_PARCEL") {
      return !targets.length || (targets.length === 1 && targets[0] === first.parcelId) ? actions : [];
    }

    const pending = actions.filter((a): a is Extract<Action, { type: "SCHEDULE_INSPECTION" }> => a.type === "SCHEDULE_INSPECTION" && !done.has(a.parcelId));
    if (targets.length) {
      // El modelo puede invertir la lista. Si cambia el conjunto, pedir aclaración.
      const requested = targets.filter(id => !done.has(id));
      const proposals = new Map(pending.map(a => [a.parcelId, a]));
      if (proposals.size !== requested.length || requested.some(id => !proposals.has(id))) return [];
      return requested.map(id => proposals.get(id)!);
    }

    const count = text.match(/\b(\d+|dos|tres|cuatro|cinco)\s+(?:(?:primeras|siguientes)\s+)?(?:parcelas?|inspecciones?|visitas?)\b/);
    if (!count) return pending;
    const words: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5 };
    const limit = words[count[1]] ?? Number(count[1]);
    const priority = text.match(/\b(alta|media|baja)s?\b/)?.[1].toUpperCase();
    const reported = /\b(reportadas?|con reportes?|del qr)\b/.test(text);
    return parcels.filter(p => !done.has(p.id) && (!priority || p.priority === priority) && (!reported || p.reportedAt))
      .slice(0, limit).map(p => ({ type: "SCHEDULE_INSPECTION", parcelId: p.id, requiresConfirmation: true }));
  }
  return { clarification, reconcile };
}
