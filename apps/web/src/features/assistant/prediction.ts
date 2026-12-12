import { rainReport } from '../../../../../services/api/src/surco/prediction';
import { currentZone } from '../../lib/rain-location';
import type { ConsoleSnapshot } from './types';

export { asksForecast, prediction, RAIN_QUESTION } from '../../../../../services/api/src/surco/prediction';

export function predictOnRequest(text: string, snapshot: ConsoleSnapshot | null, signal: AbortSignal) {
  return rainReport(text, snapshot, signal, currentZone());
}
