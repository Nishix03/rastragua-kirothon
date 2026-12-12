import { chiclayo, location } from '../../../../services/api/src/rain/forecast';
export const zoneKey = 'rastragua.rain.zone';
export function selectedZone() {
  try { return location(JSON.parse(localStorage.getItem(zoneKey) ?? 'null')); }
  catch { return undefined; }
}
export function currentZone() { return selectedZone() ?? chiclayo; }
