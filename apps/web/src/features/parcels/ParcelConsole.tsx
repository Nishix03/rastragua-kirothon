// Stub del scaffold. Codex lo sustituye conservando esta interfaz pública.
// La página lo monta así: <ParcelConsole client:load mode={mode} apiBaseUrl={apiBaseUrl} />
import scenario from '@contracts/scenario.example.json';

export type DataMode = 'fixture' | 'live';

export interface ParcelConsoleProps {
  /** `fixture` guarda las acciones solo en el navegador; `live` usa la API. */
  mode: DataMode;
  /** Base de la API sin `/v1`. Vacía en modo `fixture`. */
  apiBaseUrl: string;
}

export default function ParcelConsole({ mode }: ParcelConsoleProps) {
  return (
    <section aria-labelledby="consola-titulo">
      <h2 id="consola-titulo">{scenario.name}</h2>
      <p>{mode === 'fixture' ? 'Escenario simulado · datos locales' : 'Escenario simulado · conectado a la API'}</p>
      <ul>
        {scenario.parcels.map((parcel) => (
          <li key={parcel.id}>
            {parcel.name} · {parcel.priority}
          </li>
        ))}
      </ul>
    </section>
  );
}
