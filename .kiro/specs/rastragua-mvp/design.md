# Design Document

## Overview

Rastragua MVP es una aplicación web estática construida con Astro y React que permite a coordinadores de campo priorizar inspecciones de parcelas agrícolas tras lluvias fuertes. La arquitectura frontend se integra con una API HTTP v1 (API Gateway + Lambda + DynamoDB) y soporta dos modos de operación: `fixture` (simulación local) y `live` (conexión a AWS).

## Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Browser                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │  Astro Static Pages (Landing)                      │    │
│  │  ├─ index.astro → Landing con CTA                  │    │
│  │  └─ console.astro → Monta React App                │    │
│  └────────────────────────────────────────────────────┘    │
│                           │                                 │
│  ┌────────────────────────▼───────────────────────────┐    │
│  │  React App (ParcelConsole)                         │    │
│  │  ├─ Estado: parcels, inspections, sessionId       │    │
│  │  ├─ Vista: Lista + Plano + Detalle                │    │
│  │  └─ Lógica: Selección, prioridad, confirmación    │    │
│  └────────────────────────────────────────────────────┘    │
│                           │                                 │
│  ┌────────────────────────▼───────────────────────────┐    │
│  │  Data Layer (DataAdapter)                          │    │
│  │  ├─ FixtureAdapter → localStorage                  │    │
│  │  └─ ApiAdapter → fetch(PUBLIC_API_BASE_URL)       │    │
│  └────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
                            │
                            │ (modo live)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  AWS (Amplify Hosting + API Gateway + Lambda + DynamoDB)   │
└─────────────────────────────────────────────────────────────┘
```

### Component Structure

```
apps/web/
├─ src/
│  ├─ pages/
│  │  ├─ index.astro              # Landing page
│  │  └─ console.astro            # Console page (monta React)
│  ├─ layouts/
│  │  └─ BaseLayout.astro         # Layout base con meta, fonts
│  ├─ features/parcels/
│  │  ├─ ParcelConsole.tsx        # Componente raíz React
│  │  ├─ components/
│  │  │  ├─ ParcelList.tsx        # Lista ordenada de parcelas
│  │  │  ├─ ParcelMap.tsx         # Plano esquemático
│  │  │  ├─ ParcelDetail.tsx      # Detalle con observaciones
│  │  │  ├─ InspectionButton.tsx  # Botón con estados
│  │  │  └─ ErrorMessage.tsx      # Mensaje de error accionable
│  │  ├─ hooks/
│  │  │  ├─ useSession.ts         # Genera y conserva sessionId
│  │  │  ├─ useParcels.ts         # Carga y ordena parcelas
│  │  │  └─ useInspections.ts     # Programa y recupera inspecciones
│  │  └─ types/
│  │     └─ parcel.ts             # Types de Parcel, Inspection
│  ├─ lib/
│  │  ├─ data/
│  │  │  ├─ DataAdapter.ts        # Interface común
│  │  │  ├─ FixtureAdapter.ts     # Implementación fixture
│  │  │  └─ ApiAdapter.ts         # Implementación live
│  │  └─ utils/
│  │     ├─ priority.ts           # Mapeo de prioridades a UI
│  │     └─ observations.ts       # Mapeo de códigos a texto
│  └─ styles/
│     ├─ global.css               # Reset, variables, tipografía
│     └─ console.css              # Estilos de la consola
├─ public/
│  └─ media/
│     └─ hero-fields.webp         # Imagen protagonista optimizada
└─ tests/
   └─ kiro/
      └─ acceptance.spec.ts       # Prueba de aceptación E2E
```

## Data Models

### Parcel

```typescript
interface Parcel {
  id: string;              // "p01", "p02", etc.
  name: string;            // "Parcela Norte A"
  crop: string;            // "Arroz", "Maíz"
  priority: Priority;      // "ALTA" | "MEDIA" | "BAJA"
  observations: Observation[];
  reasons: ReasonCode[];   // ["STANDING_WATER", "RECENT_HEAVY_RAIN"]
}

type Priority = "ALTA" | "MEDIA" | "BAJA";

interface Observation {
  code: ReasonCode;
  label: string;           // Texto comprensible
  present: boolean;
}

type ReasonCode = 
  | "STANDING_WATER"
  | "RECENT_HEAVY_RAIN" 
  | "DRAINAGE_LIMITED"
  | "NO_SIGNALS";
```

### Inspection

```typescript
interface Inspection {
  parcelId: string;
  status: "PROGRAMADA";
  createdAt: string;       // ISO 8601 UTC
}
```

### Session

```typescript
interface Session {
  id: string;              // UUID v4
  createdAt: number;       // timestamp
}
```

## Key Design Decisions

### 1. Data Layer Abstraction

**Decision:** Usar un `DataAdapter` abstracto con dos implementaciones (`FixtureAdapter`, `ApiAdapter`).

**Rationale:**
- Permite desarrollo y pruebas sin dependencia del backend
- El modo `fixture` puede demostrarse como simulación válida si la API falla
- Ambas implementaciones cumplen el mismo contrato
- La selección del adaptador se hace en tiempo de build con `PUBLIC_DATA_MODE`

**Implementation:**
```typescript
interface DataAdapter {
  getScenario(): Promise<Scenario>;
  getInspections(sessionId: string): Promise<Inspection[]>;
  scheduleInspection(sessionId: string, parcelId: string): Promise<Inspection>;
}

// En tiempo de ejecución
const adapter = import.meta.env.PUBLIC_DATA_MODE === 'fixture'
  ? new FixtureAdapter()
  : new ApiAdapter(import.meta.env.PUBLIC_API_BASE_URL);
```

### 2. Session Management

**Decision:** Generar UUID v4 en el navegador y conservarlo en `localStorage`.

**Rationale:**
- No requiere autenticación ni servidor de sesiones
- Permite recargar y conservar la cola
- Cada navegador tiene su propia sesión de demo
- Simple de implementar y debuggear

**Implementation:**
```typescript
function useSession() {
  const [sessionId, setSessionId] = useState<string>(() => {
    const stored = localStorage.getItem('rastragua_session_id');
    if (stored) return stored;
    
    const newId = crypto.randomUUID();
    localStorage.setItem('rastragua_session_id', newId);
    return newId;
  });
  
  return sessionId;
}
```

### 3. Priority Ordering

**Decision:** Ordenar por prioridad descendente (ALTA → MEDIA → BAJA) y luego por `id` ascendente.

**Rationale:**
- Consistente con las reglas del backend
- Determinista: mismo orden en cada carga
- Visible: la parcela más urgente aparece primero

**Implementation:**
```typescript
const priorityWeight = { ALTA: 3, MEDIA: 2, BAJA: 1 };

function sortParcels(parcels: Parcel[]): Parcel[] {
  return [...parcels].sort((a, b) => {
    const weightDiff = priorityWeight[b.priority] - priorityWeight[a.priority];
    if (weightDiff !== 0) return weightDiff;
    return a.id.localeCompare(b.id);
  });
}
```

### 4. Inspection Button States

**Decision:** Usar una máquina de estados explícita para el botón de inspección.

**Rationale:**
- Evita race conditions y dobles clics
- Estados claros: `idle`, `loading`, `success`, `error`
- El estado `loading` deshabilita el botón
- El estado `error` permite reintento sin perder contexto

**Implementation:**
```typescript
type ButtonState = 'idle' | 'loading' | 'success' | 'error';

function InspectionButton({ parcelId, isScheduled }: Props) {
  const [state, setState] = useState<ButtonState>('idle');
  
  const handleSchedule = async () => {
    setState('loading');
    try {
      await scheduleInspection(sessionId, parcelId);
      setState('success');
    } catch (error) {
      setState('error');
    }
  };
  
  if (isScheduled) return <span>Programada</span>;
  if (state === 'loading') return <button disabled>Enviando...</button>;
  if (state === 'error') return <button onClick={handleSchedule}>Reintentar</button>;
  return <button onClick={handleSchedule}>Programar inspección</button>;
}
```

### 5. Error Handling

**Decision:** Mostrar errores accionables sin cerrar el detalle ni perder selección.

**Rationale:**
- Permite reintento inmediato
- El usuario no pierde el contexto de la parcela
- Si está disponible, muestra `X-Request-Id` para debugging

**Implementation:**
```typescript
interface ApiError {
  code?: string;
  message: string;
  requestId?: string;
}

function ErrorMessage({ error, onRetry }: Props) {
  return (
    <div role="alert">
      <p>{error.message || 'No se pudo conectar con el servidor'}</p>
      {error.requestId && (
        <details>
          <summary>Detalles técnicos</summary>
          <code>Request ID: {error.requestId}</code>
        </details>
      )}
      <button onClick={onRetry}>Intentar de nuevo</button>
    </div>
  );
}
```

### 6. Accessibility Strategy

**Decision:** Usar elementos semánticos, ARIA cuando necesario, y navegación por teclado.

**Rationale:**
- Cumple con criterio de aceptación 1.12
- Lista y mapa sincronizados con `aria-current` y `aria-selected`
- Foco visible con `outline` personalizado
- Prioridades distinguibles por texto además de color

**Implementation:**
- Lista: `<ul role="list">` con `<button role="listitem">`
- Mapa: `<svg role="img" aria-label="Plano de parcelas">`
- Detalle: `<article>` con encabezados semánticos
- Foco: `:focus-visible { outline: 2px solid var(--color-focus); }`
- Movimiento: `@media (prefers-reduced-motion: reduce) { * { transition: none; }}`

## Components and Interfaces

### ParcelConsole (Root Component)

**Responsibility:** Coordinar estado global, carga inicial y layout.

**State:**
```typescript
{
  sessionId: string,
  parcels: Parcel[],
  inspections: Inspection[],
  selectedParcelId: string | null,
  isLoading: boolean,
  error: Error | null
}
```

**Effects:**
1. `useSession()` → genera o recupera `sessionId`
2. `useParcels(adapter)` → carga `/v1/scenario` y ordena
3. `useInspections(adapter, sessionId)` → carga `/v1/sessions/{sessionId}/inspections`

**Layout:**
```
┌─────────────────────────────────────────┐
│  [Escenario simulado]                   │
├──────────────────┬──────────────────────┤
│  ParcelList      │  ParcelMap           │
│  (40%)           │  (60%)               │
│                  │                      │
│  [Lista ordenada]│  [Plano esquemático] │
│                  │                      │
└──────────────────┴──────────────────────┘
│  ParcelDetail (drawer o modal)          │
│  [Observaciones + Botón]                │
└─────────────────────────────────────────┘
```

### ParcelList

**Responsibility:** Renderizar lista ordenada con sincronización.

**Props:**
```typescript
{
  parcels: Parcel[],
  inspections: Inspection[],
  selectedId: string | null,
  onSelect: (id: string) => void
}
```

**Behavior:**
- Ordenar con `sortParcels(parcels)`
- Marcar programadas con badge visual
- Destacar seleccionada con `aria-current="true"`
- Click → `onSelect(id)` y scroll al detalle

### ParcelMap

**Responsibility:** Renderizar plano esquemático con sincronización.

**Props:**
```typescript
{
  parcels: Parcel[],
  inspections: Inspection[],
  selectedId: string | null,
  onSelect: (id: string) => void
}
```

**Behavior:**
- SVG con rectángulos posicionados
- Color por prioridad (ALTA: rojo, MEDIA: amarillo, BAJA: verde)
- Seleccionada con borde grueso
- Click → `onSelect(id)`

### ParcelDetail

**Responsibility:** Mostrar observaciones y permitir programar.

**Props:**
```typescript
{
  parcel: Parcel,
  inspection: Inspection | null,
  onSchedule: (parcelId: string) => Promise<void>,
  onClose: () => void
}
```

**Behavior:**
- Mapear `reasons` a texto comprensible con `observationsMap`
- Renderizar `InspectionButton` con estado actual
- Manejar `onSchedule` → actualizar lista tras éxito

### InspectionButton

**Responsibility:** Gestionar estados del botón y confirmación.

**Props:**
```typescript
{
  parcelId: string,
  isScheduled: boolean,
  onSchedule: (parcelId: string) => Promise<void>
}
```

**States:** `idle`, `loading`, `success`, `error`

### DataAdapter Interface

**Responsibility:** Abstraer el origen de datos (fixture vs API).

**Interface:**
```typescript
interface DataAdapter {
  getScenario(): Promise<Scenario>;
  getInspections(sessionId: string): Promise<Inspection[]>;
  scheduleInspection(sessionId: string, parcelId: string): Promise<Inspection>;
}
```

**Implementations:**
- `FixtureAdapter`: Lee de `localStorage` y fixture estático
- `ApiAdapter`: Hace fetch a `PUBLIC_API_BASE_URL`

## API Integration

### GET /v1/scenario

**Purpose:** Cargar parcelas con prioridades calculadas.

**Flow:**
```typescript
async function loadScenario(adapter: DataAdapter): Promise<Parcel[]> {
  const scenario = await adapter.getScenario();
  return sortParcels(scenario.parcels);
}
```

**Error Handling:**
- 500/429 → Mostrar error y reintento
- Timeout → Mostrar "Tiempo de espera agotado"
- Network error → Mostrar "Sin conexión"

### GET /v1/sessions/{sessionId}/inspections

**Purpose:** Recuperar inspecciones programadas al recargar.

**Flow:**
```typescript
async function loadInspections(
  adapter: DataAdapter, 
  sessionId: string
): Promise<Inspection[]> {
  return await adapter.getInspections(sessionId);
}
```

**Error Handling:**
- 400 (UUID inválido) → Regenerar sesión
- 500/429 → Mostrar error, permitir continuar sin inspecciones previas

### PUT /v1/sessions/{sessionId}/inspections/{parcelId}

**Purpose:** Programar una inspección.

**Flow:**
```typescript
async function scheduleInspection(
  adapter: DataAdapter,
  sessionId: string,
  parcelId: string
): Promise<Inspection> {
  try {
    const inspection = await adapter.scheduleInspection(sessionId, parcelId);
    return inspection;
  } catch (error) {
    throw new ApiError({
      message: error.message,
      requestId: error.response?.headers.get('X-Request-Id')
    });
  }
}
```

**Error Handling:**
- 201/200 → Éxito, marcar parcela como programada
- 400 → Mostrar "Solicitud inválida"
- 404 → Mostrar "Parcela no encontrada" (no debería ocurrir)
- 500/429 → Mostrar error y reintento con `requestId`

## Error Handling

### Strategy

Errors are handled at three levels:

1. **Network Layer (ApiAdapter):**
   - Catch fetch errors (network failure, timeout)
   - Parse error responses with `code`, `message`, `requestId`
   - Throw `ApiError` with structured data

2. **Component Layer (InspectionButton, ErrorMessage):**
   - Catch errors from hooks
   - Update UI state to `error`
   - Display error message with retry option
   - Preserve context (selected parcel, form state)

3. **Global Layer (ParcelConsole):**
   - Catch errors during initial load
   - Show full-screen error state
   - Allow reload or switch to fixture mode

### Error Types

```typescript
class ApiError extends Error {
  code?: string;
  requestId?: string;
  statusCode?: number;
  
  constructor(data: { message: string; code?: string; requestId?: string; statusCode?: number }) {
    super(data.message);
    this.code = data.code;
    this.requestId = data.requestId;
    this.statusCode = data.statusCode;
  }
}
```

### User-Facing Messages

| Error | User Message | Action |
|-------|--------------|--------|
| Network failure | "No se pudo conectar con el servidor" | Reintento |
| 400 UUID invalid | "Sesión inválida. Recargando..." | Regenerar sesión |
| 404 Parcel not found | "Parcela no encontrada" | Cerrar detalle |
| 429 Rate limit | "Demasiadas solicitudes. Intenta en unos segundos" | Reintento con delay |
| 500 Internal error | "Error del servidor. Intenta de nuevo" | Reintento + requestId |
| Timeout | "Tiempo de espera agotado" | Reintento |

### Recovery Paths

- **Recoverable:** Network errors, 500, 429 → Retry mismo endpoint
- **Partial recovery:** 400 UUID → Regenerate session, reload
- **Non-recoverable:** 404 Parcel → Close detail, stay in console
- **Fallback:** Persistent API failure → Switch to fixture mode (manual)

## Correctness Properties

#### Property 1: Priority Ordering Consistency

Given a set of parcels with priorities, the list must always display them in descending priority order (ALTA → MEDIA → BAJA), then ascending by ID.

**Verification:**
```typescript
function verifyPriorityOrdering(parcels: Parcel[]): boolean {
  const sorted = sortParcels(parcels);
  for (let i = 0; i < sorted.length - 1; i++) {
    const current = sorted[i];
    const next = sorted[i + 1];
    
    const currentWeight = priorityWeight[current.priority];
    const nextWeight = priorityWeight[next.priority];
    
    if (currentWeight < nextWeight) return false;
    if (currentWeight === nextWeight && current.id > next.id) return false;
  }
  return true;
}
```

#### Property 2: Inspection Idempotence

Scheduling the same inspection twice must return the same `createdAt` timestamp and not create duplicate records.

**Verification:**
```typescript
async function verifyIdempotence(
  adapter: DataAdapter,
  sessionId: string,
  parcelId: string
): Promise<boolean> {
  const first = await adapter.scheduleInspection(sessionId, parcelId);
  const second = await adapter.scheduleInspection(sessionId, parcelId);
  
  return first.createdAt === second.createdAt;
}
```

#### Property 3: Session Isolation

Two different sessions must have independent inspection queues.

**Verification:**
```typescript
async function verifySessionIsolation(
  adapter: DataAdapter,
  sessionA: string,
  sessionB: string,
  parcelId: string
): Promise<boolean> {
  await adapter.scheduleInspection(sessionA, parcelId);
  
  const inspectionsB = await adapter.getInspections(sessionB);
  return inspectionsB.length === 0;
}
```

#### Property 4: Persistence After Reload

After scheduling an inspection and reloading, the inspection must still appear in the queue.

**Verification:**
```typescript
async function verifyPersistence(
  adapter: DataAdapter,
  sessionId: string,
  parcelId: string
): Promise<boolean> {
  await adapter.scheduleInspection(sessionId, parcelId);
  
  // Simulate reload: fresh fetch
  const inspections = await adapter.getInspections(sessionId);
  
  return inspections.some(i => i.parcelId === parcelId);
}
```

#### Property 5: List-Map Synchronization

Selecting a parcel in the list must highlight it in the map, and vice versa.

**Verification:**
```typescript
function verifyListMapSync(
  listSelectedId: string | null,
  mapSelectedId: string | null
): boolean {
  return listSelectedId === mapSelectedId;
}
```

#### Property 6: Button State Transitions

The inspection button must follow valid state transitions only.

**Valid transitions:**
```
idle → loading → (success | error)
error → loading → (success | error)
success → (stays at success, shows "Programada")
```

**Invalid transitions:**
```
loading → idle (no cancel)
success → idle (no undo)
success → loading (already scheduled)
```

#### Property 7: Observation Reason Mapping

Every reason code from the API must map to a user-facing label.

**Verification:**
```typescript
const observationsMap: Record<ReasonCode, string> = {
  STANDING_WATER: "Acumulación de agua",
  RECENT_HEAVY_RAIN: "Lluvias fuertes recientes",
  DRAINAGE_LIMITED: "Drenaje limitado",
  NO_SIGNALS: "Sin señales de alerta"
};

function verifyReasonMapping(reasons: ReasonCode[]): boolean {
  return reasons.every(code => code in observationsMap);
}
```

#### Property 8: Error Preservation on Retry

When an API call fails, retrying must send the same request with the same parameters.

**Verification:**
```typescript
async function verifyRetryPreservation(
  adapter: DataAdapter,
  sessionId: string,
  parcelId: string
): Promise<boolean> {
  let firstAttempt = { sessionId: '', parcelId: '' };
  let secondAttempt = { sessionId: '', parcelId: '' };
  
  // Mock adapter to capture parameters
  const mockAdapter = {
    async scheduleInspection(sid: string, pid: string) {
      if (!firstAttempt.sessionId) {
        firstAttempt = { sessionId: sid, parcelId: pid };
        throw new Error('Network error');
      }
      secondAttempt = { sessionId: sid, parcelId: pid };
      return { parcelId: pid, status: 'PROGRAMADA', createdAt: new Date().toISOString() };
    }
  };
  
  try {
    await mockAdapter.scheduleInspection(sessionId, parcelId);
  } catch {}
  
  await mockAdapter.scheduleInspection(sessionId, parcelId);
  
  return firstAttempt.sessionId === secondAttempt.sessionId &&
         firstAttempt.parcelId === secondAttempt.parcelId;
}
```

## Styling Strategy

### Design Tokens

```css
:root {
  /* Prioridades */
  --color-priority-alta: #DC2626;
  --color-priority-media: #F59E0B;
  --color-priority-baja: #10B981;
  
  /* Neutrales */
  --color-bg: #FAFAFA;
  --color-surface: #FFFFFF;
  --color-text: #171717;
  --color-text-muted: #737373;
  
  /* Interacción */
  --color-primary: #2563EB;
  --color-focus: #3B82F6;
  --color-error: #DC2626;
  
  /* Tipografía */
  --font-sans: system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'SF Mono', Monaco, 'Cascadia Code', monospace;
  
  /* Espaciado */
  --space-xs: 0.5rem;
  --space-sm: 0.75rem;
  --space-md: 1rem;
  --space-lg: 1.5rem;
  --space-xl: 2rem;
  
  /* Transiciones */
  --transition-fast: 150ms ease-in-out;
  --transition-normal: 250ms ease-in-out;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --transition-fast: 0ms;
    --transition-normal: 0ms;
  }
}
```

### Responsive Layout

**Mobile-first approach:**
- Mobile (< 768px): Lista vertical, mapa colapsable
- Tablet (768px - 1024px): Lista 40% + Mapa 60%
- Desktop (> 1024px): Lista 30% + Mapa 70%

**Detalle:**
- Mobile: Modal full-screen
- Desktop: Drawer desde la derecha (40% width)

## Performance Strategy

### Image Optimization

- Imagen protagonista en WebP con fallback
- Tamaños: 375w, 768w, 1920w
- `srcset` y `sizes` para responsive
- Lazy loading para mapa esquemático

### Code Splitting

- React se carga solo en `/console`
- Landing es Astro puro (HTML + CSS)
- `ParcelConsole` usa dynamic import si es pesado

### Bundle Size

- Astro genera HTML estático
- React bundle < 50KB gzipped
- CSS crítico inline en `<head>`
- Fonts preconnect o self-hosted

## Testing Strategy

### Acceptance Test

**Location:** `apps/web/tests/kiro/acceptance.spec.ts`

**Runner:** Playwright (acordado con Iván)

**Scenarios:**
1. **Landing to console:** Abrir URL → ver CTA → click → ver consola
2. **Load and display:** Ver parcelas ordenadas → al menos una ALTA, MEDIA, BAJA
3. **Select and detail:** Click parcela ALTA → ver observaciones y razones
4. **Schedule inspection:** Click "Programar inspección" → ver confirmación
5. **Reload persistence:** Recargar página → ver inspección programada
6. **Retry on error:** Simular fallo 500 → ver error → click reintento
7. **Idempotence:** Programar dos veces → ver misma inspección

**Fixture vs Live:**
- Fixture: `PUBLIC_DATA_MODE=fixture` → no hace fetch real
- Live: `PUBLIC_API_BASE_URL=https://...` → consume API desplegada

### Component Tests

**Location:** `apps/web/tests/parcels/`

**Runner:** Vitest + React Testing Library

**Coverage:**
- `ParcelList`: ordenamiento, selección, sincronización
- `ParcelMap`: renderizado SVG, colores por prioridad
- `ParcelDetail`: mapeo de observaciones, botón condicional
- `InspectionButton`: estados, deshabilitar durante loading
- `ErrorMessage`: mostrar mensaje, requestId, reintento

## Deployment

### Build Configuration

**Command:** `npm run build`

**Output:** `apps/web/dist/`

**Environment Variables:**
- `PUBLIC_DATA_MODE`: `fixture` | `live`
- `PUBLIC_API_BASE_URL`: URL base de API Gateway (sin `/v1`)

### Amplify Configuration

**File:** `amplify.yml` (propiedad de Álvaro)

```yaml
version: 1
frontend:
  phases:
    preBuild:
      commands:
        - cd apps/web
        - npm ci
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: apps/web/dist
    files:
      - '**/*'
  cache:
    paths:
      - apps/web/node_modules/**/*
```

## Security Considerations

- **No secrets en el bundle:** `PUBLIC_API_BASE_URL` es público
- **CORS:** Backend permite origen de Amplify y expone `X-Request-Id`
- **Validación:** Backend valida UUID v4 de sesión y parcela conocida
- **Rate limiting:** Gateway aplica límites, frontend maneja 429
- **XSS:** React escapa por defecto, no usar `dangerouslySetInnerHTML`

## Open Questions

1. **¿Qué runner de pruebas prefieres?** Playwright vs Cypress para aceptación.
2. **¿Dónde vive el fixture?** `contracts/scenario.example.json` o `apps/web/src/lib/data/fixture.json`?
3. **¿Plano esquemático SVG inline o imagen?** ¿Se genera dinámicamente o es estático?
4. **¿Límite de inspecciones por sesión?** ¿Permitimos programar todas o máximo N?

## Next Steps

1. Crear `tasks.md` con tareas de implementación
2. Configurar Playwright en `apps/web/tests/kiro/`
3. Implementar `DataAdapter` y fixture
4. Implementar componentes React core
5. Implementar landing page Astro
6. Integrar con API real
7. Verificar rendimiento y accesibilidad
8. Documentar en `docs/demo/acceptance.md`
