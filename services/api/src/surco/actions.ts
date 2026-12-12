export type Action =
  | { type: 'SCHEDULE_INSPECTION'; parcelId: string; requiresConfirmation: true }
  | { type: 'SHOW_PARCEL'; parcelId: string }
  | { type: 'SET_LAYER'; layer: 'water' | 'rain' | 'drainage'; visible: boolean };

// Shared by Lambda and the browser. Reject a malformed plan as a whole.
export function validateActions(value: unknown, allowedIds?: string[], scheduled: string[] = []): Action[] {
  if (!Array.isArray(value) || !value.length || value.length > 12) return [];
  const unique = new Map<string, Action>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || item.type !== value[0].type) return [];
    const { type, parcelId, layer, visible } = item;
    const keys = Object.keys(item).sort().join(',');
    if (type === 'SET_LAYER') {
      if (keys !== 'layer,type,visible' || !['rain', 'drainage', 'water'].includes(layer) || typeof visible !== 'boolean') return [];
      const previous = unique.get(layer);
      if (previous?.type === 'SET_LAYER' && previous.visible !== visible) return [];
      unique.set(layer, { type, layer, visible });
    } else {
      if (typeof parcelId !== 'string' || !/^p0[1-3]$/.test(parcelId) || (allowedIds && !allowedIds.includes(parcelId))) return [];
      if (type === 'SHOW_PARCEL' && keys === 'parcelId,type' && value.length === 1) {
        unique.set(parcelId, { type, parcelId });
      } else if (type === 'SCHEDULE_INSPECTION' && keys === 'parcelId,requiresConfirmation,type' && item.requiresConfirmation === true) {
        if (!scheduled.includes(parcelId)) unique.set(parcelId, { type, parcelId, requiresConfirmation: true });
      } else return [];
    }
  }
  return [...unique.values()];
}

export function describePlan(actions: Action[]) {
  const labels = { water: 'agua', rain: 'lluvia', drainage: 'drenaje' };
  const first = actions[0];
  if (!first) return 'No tengo una propuesta válida pendiente. Indícame las parcelas o capas que quieres revisar.';
  if (first.type === 'SHOW_PARCEL') return 'Puedes abrir la ficha de ' + first.parcelId.toUpperCase() + '.';
  if (first.type === 'SET_LAYER') return 'En el plano te propongo ' + actions.map(action =>
    action.type === 'SET_LAYER' ? (action.visible ? 'mostrar ' : 'ocultar ') + labels[action.layer] : '').join(' y ') + '.';
  const ids = actions.flatMap(action => action.type === 'SCHEDULE_INSPECTION' ? [action.parcelId.toUpperCase()] : []);
  return 'Revisemos ' + ids.join(', ') + '. Te pediré permiso para cada inspección.';
}
