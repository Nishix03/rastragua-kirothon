# Reporte de aceptación de la API · Rastragua

## Fase 2b · `surco-v1.md` alineado con `/v1/surco/*` y aceptación sobre el handler real

- **Fecha:** 2026-12-11
- **SHA de partida:** `3842273` (`origin/main`). Rama `piero/surco-aceptacion`. El SHA final figura en el PR.
- **Modo:** handler v1 real con `InMemoryRepo`, y handlers de Surco y WhatsApp de `codex/surco-voice-whatsapp` (`baea3fa`) con proveedores simulados (`jest.fn`). Sin AWS ni red.

### Qué cambió

- **`contracts/surco-v1.md`:** borrador alineado con las rutas que ya implementó Álvaro (`/v1/surco/chat`, `/transcribe`, `/speech` y `/v1/surco/demo/*`). Incluye `speechToken`, el WAV de 16 kHz y 15 s de la demo, `Origin` y `X-Surco-Client`, la cuota diaria, los errores reales, los timeouts y WhatsApp. Añade `grounded`, `citations` y `suggestedAction`, pendientes de Álvaro. **No está congelado: espera 8 decisiones de Iván y Álvaro.** `surco-v1.propuesta.md` pasa a historial.
- **`contracts/examples/surco/`:** 11 ejemplos con la forma de `surco-v1.md`. Son nuevos `demo-transcription-invalid-format.json` y `speech-from-chat.json`. Cada ejemplo declara `IMPLEMENTADO` o `PARCIAL` con sus `pendingFields`. Los `speechToken` son los HMAC reales que produce el handler con la clave y la hora simuladas.

### Resultados en esta rama (PowerShell, desde la raíz)

| Comando | Resultado |
| --- | --- |
| `npm.cmd --prefix services/api run typecheck` | correcto (código de salida 0) |
| `npm.cmd --prefix services/api run test:acceptance` | **71 aprobadas y 18 omitidas, 5 suites** (código de salida 0) |
| `npm.cmd --prefix services/api test` | **140 aprobadas y 18 omitidas, 11 suites** (código de salida 0) |

Las 18 omitidas son `surco-integration.pending.test.ts`. Se activan solas cuando los handlers de Surco y WhatsApp estén en `main`.

### Aceptación sobre el handler real de Surco (contra `baea3fa`)

`surco-integration.pending.test.ts` y los 11 ejemplos se copiaron temporalmente a la copia separada de `baea3fa` y se ejecutaron con `npx jest --runInBand --verbose test/acceptance/surco-integration.pending.test.ts` (credenciales AWS ficticias). Resultado: **19 de 19 aprobadas**. Luego se borraron y la copia quedó limpia.

| Grupo | Casos |
| --- | --- |
| Reproducción de los 9 ejemplos de Surco | Estado HTTP, `code`, `X-Request-Id`, `Content-Type` y `Retry-After`, más el cuerpo exacto en errores y en el MP3. En los chats, `text` y `speechToken` exactos, y `readContext` con la sesión. La voz con texto alterado da 403. Los rechazos de audio no consumen cuota ni llaman al proveedor |
| Campos pendientes (3) | `grounded`, `citations`, `suggestedAction` y `reason` siguen ausentes en `baea3fa`. Si Álvaro los añade, la prueba falla para avisar de que el ejemplo pase a `IMPLEMENTADO` |
| WhatsApp (2) | Un aviso por la inspección nueva y ninguno al repetir el stream. `REJECTED` se guarda sin reintento |
| Integración con v1 (4) | El contexto es igual a `GET …/scenario` de la sesión y excluye la otra sesión. El chat no crea inspecciones. El texto sigue en la misma conversación tras el 502 de transcripción. El fallo de entrega conserva la inspección |
| Estado | Registra si los handlers están en el árbol |

### Esperando a otras personas

- **Iván y Álvaro:** las 8 decisiones abiertas de `surco-v1.md`. Las principales son las rutas finales y el modo de voz. Después se congela el contrato.
- **Álvaro:** añadir `grounded`, `reason`, `citations` y `suggestedAction` al chat, y abrir el PR de `codex/surco-voice-whatsapp` a `main`. Con eso se activan las 18 pruebas omitidas.
- **Iván:** avisar cuando el frontend esté listo para la prueba de reportes en dos navegadores.

---

## Fase 2 · Comparación con la rama de Álvaro, aceptación preparada de Surco y reportes por HTTP

- **Fecha:** 2026-12-11
- **SHA de partida:** `3842273` (`origin/main`, con el PR #3 integrado). Rama `piero/surco-aceptacion`. El SHA final figura en el PR.
- **Línea base:** `services/api/` y `contracts/` en `3842273` son idénticos a `8d2d680`, donde se midieron 50 pruebas de aceptación y 119 en total (`git diff --stat 8d2d680 3842273 -- services/api contracts` sale vacío).
- **Modo:** handler Lambda real con `InMemoryRepo`, y un servidor `node:http` local que envuelve ese mismo handler. Simuladores `jest.fn`. Sin AWS, DynamoDB, navegador ni proveedores.

### Comandos y resultados en esta rama (PowerShell, desde la raíz)

```powershell
npm.cmd --prefix services/api ci
npm.cmd --prefix services/api run typecheck
npm.cmd --prefix services/api run test:acceptance
npm.cmd --prefix services/api test
```

| Paso | Línea base | Con esta entrega |
| --- | --- | --- |
| `ci` | — | código de salida 0 |
| `typecheck` | correcto | correcto (código de salida 0) |
| `test:acceptance` | 50 aprobadas, 3 suites | **63 aprobadas y 4 omitidas, 5 suites** (código de salida 0) |
| `test` | 119 aprobadas, 9 suites | **132 aprobadas y 4 omitidas, 11 suites** (código de salida 0) |

Las 4 omitidas son la aceptación preparada de Surco y WhatsApp. Se activan solas cuando `src/surco/handler.ts` y `src/whatsapp/handler.ts` lleguen a `main`.

### Pruebas con simuladores en la rama de Álvaro (solo lectura)

- **Rama:** `origin/codex/surco-voice-whatsapp` en `baea3fa`, en una copia separada (`git worktree add --detach`). No se integró ni se modificó.
- **Comando:** desde `services/api`, `npm ci` y luego `npx jest --runInBand --verbose test/unit/surco.test.ts test/unit/surco-demo.test.ts test/unit/whatsapp.test.ts`. Credenciales AWS ficticias (`AWS_ACCESS_KEY_ID=invalid-test`) y `AWS_EC2_METADATA_DISABLED=true`. Las tres suites simulan los proveedores con `jest.fn`, `jest.spyOn(<Cliente>.prototype, "send")` y `jest.spyOn(fetch)`.
- **Resultado:** 3 suites, **34 de 34 aprobadas** (código de salida 0): `surco.test.ts` 8, `surco-demo.test.ts` 5 y `whatsapp.test.ts` 21.
- **Aceptación preparada contra esa rama:** `surco-integration.pending.test.ts` se copió temporalmente a esa copia y se ejecutó: **5 de 5 aprobadas**. Luego se borró y `git status` quedó limpio.

### Cobertura de chat, voz y WhatsApp

| Caso | Cubierto en `baea3fa` | Qué se añade aquí |
| --- | --- | --- |
| Contexto de la sesión | Sí. Se ignora el contexto del cuerpo y solo se lee la sesión con IAM o un JWT de esa sesión (`surco.test.ts`) | Prueba preparada: el contexto que llega al agente es igual a `GET /v1/sessions/{id}/scenario` con el reporte aplicado, y excluye la otra sesión |
| Confirmación antes de programar | Solo de forma estructural: el handler no tiene dependencias de escritura. La confirmación está en el frontend | Prueba preparada: el chat no crea inspecciones. Solo el PUT de v1 lo hace, con 201 y luego 200 |
| Audio inválido | Sí: tipo, Base64, tamaño y WAV de la demo (`surco.test.ts`, `surco-demo.test.ts`) | — |
| Fallo de transcripción | No | Prueba preparada: 502 con `requestId` igual a la cabecera, sin llamar al agente. Ejemplo `transcription-failed.json` |
| Cuota agotada | Sí, en la demo: `DEMO_QUOTA_EXCEEDED` 429 con `Retry-After`. Las rutas privadas no tienen cuota | Ejemplo `chat-quota-exceeded.json`. La cuota privada queda pendiente |
| Continuidad por texto | No | Prueba preparada: tras el 502, el chat por texto responde con el mismo `runtimeSessionId`. Ejemplo nuevo `chat-text-after-transcription-failure.json` |
| Aviso duplicado | Sí: registros repetidos y un resultado ambiguo no se reenvían (`whatsapp.test.ts`) | — |
| Fallo de entrega sin perder la inspección | En parte: se prueba la clasificación `REJECTED` o `UNKNOWN`, pero no la inspección | Prueba preparada: `REJECTED` se guarda sin reintento y `GET …/inspections` conserva la inspección |

Las diferencias de contrato con esa rama y lo que queda pendiente de aprobación están en [contracts/surco-v1-comparacion.md](../../../../contracts/surco-v1-comparacion.md).

### Casos nuevos en esta rama

| Archivo | Casos | Estado |
| --- | --- | --- |
| `field-reports-http.test.ts` | 4 | Activos y aprobados: (1) el cliente del agricultor envía el reporte y el de la consola, con otra conexión, ve `p01:ALTA, p03:ALTA, p02:MEDIA` con las razones y el `reportedAt` del reporte; (2) un tercer cliente con otra sesión ve el fixture y una cola vacía; (3) dos PUT desde la consola dan 201 y 200 con una sola fila, visible desde el otro cliente; (4) un error por HTTP trae `X-Request-Id` igual al `requestId` del cuerpo y no pisa el último reporte válido |
| `surco-examples.test.ts` | +8 (de 28 a 36) | Activos y aprobados: el nuevo ejemplo pasa las 3 comprobaciones por archivo; el inventario de la propuesta enlaza los 9 ejemplos; el `grounding` coincide con las citas en los dos chats con contexto; la acción sugerida apunta a una parcela citada; y la continuidad por texto sigue al fallo en la misma sesión y conversación |
| `surco-integration.pending.test.ts` | 4 preparados y 1 de estado | Los 4 están omitidos en `main` porque los handlers aún no existen. Se validaron 5 de 5 contra `baea3fa` |

### Casos pendientes

- Activar las 4 pruebas preparadas cuando se integren los handlers de Álvaro. El código de fallo de transcripción depende de la decisión pendiente: `TRANSCRIPTION_FAILED` o `SURCO_PROVIDER_ERROR`.
- Decisiones de contrato que esperan a Álvaro e Iván, listadas en `surco-v1-comparacion.md`.
- Prueba en dos navegadores y conexión de Surco a la interfaz, cuando Piero avise que el frontend está listo.
- Pruebas contra AWS y proveedores reales, cuando haya un entorno autorizado.

### Fallos del producto

Ninguno en `main`. No se cambió código de `src/`.

---

## Fase 1b · Sincronización con `main`, gravedad por `details` y `X-Request-Id` en los ejemplos

- **Fecha:** 2026-12-11
- **SHA comprobado:** `831d82f`. Es el merge normal de `origin/main` (`02e7bf1`) en `piero/api` (`9728e24`), sin conflictos y sin reescribir historial. Sobre ese árbol se ejecutaron las pruebas. El SHA final del commit de pruebas figura en el PR.
- **Modo:** handler Lambda real (`src/handler.ts`) con `InMemoryRepo` inyectado mediante `setRepoForTesting`. Sin AWS, sin DynamoDB, sin navegador y sin proveedores externos.

### Comandos ejecutados desde la raíz (PowerShell)

```powershell
npm.cmd --prefix services/api ci
npm.cmd --prefix services/api run typecheck
npm.cmd --prefix services/api run test:acceptance
npm.cmd --prefix services/api test
```

### Resultados reales

| Paso | Tras el merge, antes de esta entrega | Con esta entrega |
| --- | --- | --- |
| `ci` | código de salida 0 | código de salida 0 |
| `typecheck` | correcto | correcto (código de salida 0) |
| `test:acceptance` | 41 aprobadas, 3 suites | **50 aprobadas, 3 suites** (código de salida 0) |
| `test` | 110 aprobadas, 9 suites (`main` aportó 9 unitarias) | **119 aprobadas, 9 suites** (código de salida 0) |

### Casos nuevos (9)

| Archivo | Caso | Comprueba |
| --- | --- | --- |
| `field-reports-contract.test.ts` | Misma prioridad, distinta gravedad por `details` | En la sesión A, p02 y p03 se reportan solo con agua acumulada (ALTA, `["STANDING_WATER"]`). p02 lleva `{"waterDays":"lt1","drainage":"ok","affected":"lt50"}` y p03 `{"waterDays":"gt2","drainage":"ok","affected":"almostAll"}`, valores de `contracts/api-v1.md` coherentes con los booleanos. El PUT y `GET /v1/sessions/A/scenario` devuelven ambos `details`, y la más grave (p03) va primero aunque el id la pondría después. El orden es `p03, p01, p02`, y p01 sigue sin `details` |
| `surco-examples.test.ts` | Una prueba por ejemplo (8): cada respuesta HTTP lleva `X-Request-Id` no vacío | Recorre la respuesta principal, la del reintento (`repeat.response`) y la de la consulta posterior al fallo (`afterFailure.response`). En errores y en rutas `/assistant/`, `requestId` del cuerpo es igual a la cabecera. En las respuestas de inspección de v1 se conserva su forma, sin `requestId` en el cuerpo |

La prueba anterior «sesión UUID v4 y X-Request-Id coherente» pasa a llamarse «sesiones UUID v4 en todas sus peticiones» y ahora revisa también las peticiones anidadas. El total de esa suite cambia de 20 a 28.

### Ejemplos corregidos

- `whatsapp-inspection-scheduled.json`: `repeat.response` no tenía cabeceras. Se añadió `X-Request-Id`.
- `whatsapp-delivery-failed.json`: `afterFailure.response` no tenía cabeceras. Se añadió `X-Request-Id`.

Los cuerpos no cambian: son los de inspección del contrato v1.

### Fallos del producto

Ninguno. No se cambió código de `src/`.

---

## Fase 1 · Reportes de campo en el handler y ejemplos de Surco

- **Fecha:** 2026-12-11
- **Base comprobada:** `origin/piero/api` en `8733fc6`, que es `main` en `b50e5aa` más `contracts/plan-piero.md`. El SHA del commit que añade estas pruebas figura en el PR.
- **Modo:** handler Lambda real (`src/handler.ts`) con `InMemoryRepo` inyectado mediante `setRepoForTesting`. Sin AWS, sin DynamoDB, sin navegador y sin proveedores externos.
- **Datos:** dos sesiones sintéticas (`3f2b8c1e-…` como A y `8a1d4f6e-…` como B) y el escenario de `contracts/scenario.example.json`.

### Comandos ejecutados desde la raíz (PowerShell)

```powershell
npm.cmd --prefix services/api ci
npm.cmd --prefix services/api run typecheck
npm.cmd --prefix services/api run test:acceptance
npm.cmd --prefix services/api test
```

### Resultados reales

| Paso | Línea base `b50e5aa` | Con la fase 1 |
| --- | --- | --- |
| `ci` | — | código de salida 0 |
| `typecheck` | correcto | correcto (código de salida 0) |
| `test:acceptance` | 12 aprobadas, 1 suite | **41 aprobadas, 3 suites** (código de salida 0) |
| `test` | 72 aprobadas, 7 suites | **101 aprobadas, 9 suites** (código de salida 0) |

Las 29 pruebas nuevas son las de abajo. Las 72 de la línea base no cambiaron y siguen aprobadas.

### Casos nuevos · `field-reports-contract.test.ts` (9)

`test/unit/field-reports.test.ts` ya cubre estas reglas a nivel de router. Estos casos las repiten a través del handler Lambda real con eventos de API Gateway HTTP API v2.

| Caso | Comprueba |
| --- | --- |
| Escenario sin reportes | `GET /v1/sessions/A/scenario` es igual al fixture del contrato: `p01:ALTA, p02:MEDIA, p03:BAJA` |
| Dos reportes válidos de p03 en A | El primero (solo lluvia) deja p03 en MEDIA, detrás de p02 por id. El segundo (solo agua) deja p03 en ALTA con `["STANDING_WATER"]`. El orden pasa a `p01, p03, p02`, `reportedAt` es el del último y p02 no lleva `reportedAt` |
| Reporte inválido posterior | `400 INVALID_REPORT`, `X-Request-Id` igual a `requestId` del cuerpo, y el escenario queda igual al del último reporte válido |
| Sesión B aislada | Mientras A queda en `p03:ALTA, p02:MEDIA, p01:BAJA`, B sigue igual al fixture y sin `reportedAt` |
| Inspección tras el reporte en A | Primer PUT `201`, reintento `200` con el mismo cuerpo y `createdAt`, `GET` con una sola fila, B con `{"inspections":[]}`, y el reporte sigue aplicado |
| Errores con `X-Request-Id` (4) | Reporte con sesión inválida `400 INVALID_SESSION`, parcela desconocida `404 PARCEL_NOT_FOUND`, reporte sin cuerpo `400 INVALID_REPORT` y escenario de sesión inválida `400 INVALID_SESSION`. Cada cuerpo es `{code, message, requestId}` y coincide con la cabecera |

### Casos nuevos · `surco-examples.test.ts` (20)

Comprueban que los ejemplos sintéticos de `contracts/examples/surco/` son coherentes con el escenario real y con `contracts/surco-v1.propuesta.md`. **No prueban una implementación de Surco, que todavía no existe.**

| Caso | Comprueba |
| --- | --- |
| Inventario | Están los 8 ejemplos de la propuesta |
| Sesión y request ID (8) | Cada ejemplo usa una sesión UUID v4. Cuando hay cabecera y cuerpo, `X-Request-Id` coincide con `requestId` |
| Formato de error (4) | Proveedor, cuota, audio inválido y transcripción usan `{code, message, requestId}` con el HTTP de la tabla de códigos |
| Pregunta sobre parcela | El contexto del agente lista exactamente las parcelas del escenario. Las citas existen y su prioridad y razones coinciden con `buildSessionScenario` |
| Inspección sugerida | `requiresConfirmation: true` y se confirma con `PUT /v1/sessions/{sessionId}/inspections/{parcelId}` |
| Falta de contexto | HTTP 200 con `grounded: false`, `MISSING_CONTEXT`, sin citas ni acción |
| Límite de uso | `429 QUOTA_EXCEEDED` con `Retry-After` positivo |
| Fallo de transcripción | La continuidad apunta al chat por texto |
| WhatsApp, inspección nueva | 201 con un evento, repetición 200 con el mismo `createdAt` y 0 eventos. La clave de idempotencia es `sesión#parcela#createdAt` |
| WhatsApp, fallo de entrega | Estado final `FALLIDO` y la inspección sigue en `GET …/inspections` |

### Fallos del producto

Ninguno. Todos los casos pasaron sin cambiar código de `src/`.

### Pendiente para otras fases

- Prueba de reportes en dos navegadores y conexión de Surco a la interfaz, cuando Piero avise que el frontend está listo.
- DynamoDB, CORS y API Gateway desplegados, con URL de un entorno autorizado y permiso explícito para datos sintéticos.
- Pruebas reales de AgentCore, ElevenLabs y WhatsApp, cuando se acuerde el contrato y Álvaro entregue las rutas.

---
## Historial · Primera entrega del contrato HTTP v1

**Fecha:** 2026-12-11  
**Encargo:** Kiro IDE → Piero  
**Archivo de prueba:** `services/api/test/acceptance/api-contract.test.ts`

---

## Archivos modificados

```
services/api/package.json               ← +@types/aws-lambda (devDependency)
services/api/package-lock.json          ← actualización automática del lock
services/api/test/acceptance/api-contract.test.ts  ← NUEVO (prueba completa)
```

**Cambios fuera de `test/acceptance/`:**  
Solo la dependencia `@types/aws-lambda@^8.10.165` en `devDependencies` para los tipos de `APIGatewayProxyEventV2` y `APIGatewayProxyResultV2`. Sin cambios en el backend, router, handler ni configuración del runner.

---

## Comando ejecutado

```bash
npm.cmd run test:acceptance
```

Desde: `services/api/`

---

## Resultado

**✅ TODAS LAS PRUEBAS PASARON**

```
Test Suites: 1 passed, 1 total
Tests:       12 passed, 12 total
Snapshots:   0 total
Time:        1.706 s
Exit Code:   0
```

---

## Casos probados (12 de 12 exitosos)

### GET /v1/scenario (3 casos)
✅ Devuelve 200 y coincide con el fixture del contrato  
✅ El orden de prioridad coincide con el fixture (primera ALTA, última BAJA)  
✅ Los códigos de `reasons` coinciden exactamente con el fixture

### GET /v1/sessions/{sessionId}/inspections (1 caso)
✅ Una sesión UUID v4 nueva devuelve 200 con `{ "inspections": [] }`

### PUT /v1/sessions/{sessionId}/inspections/{parcelId} (2 casos)
✅ El primer PUT sin cuerpo devuelve 201 y una inspección PROGRAMADA  
✅ Repetir el mismo PUT devuelve 200 con el mismo `createdAt`

### Lectura y aislamiento (2 casos)
✅ El siguiente GET devuelve exactamente una inspección  
✅ Un segundo UUID v4 (sesión distinta) sigue teniendo la cola vacía

### Validación y códigos de error (2 casos)
✅ Un UUID inválido devuelve 400 con código `INVALID_SESSION`  
✅ Una parcela desconocida devuelve 404 con código `PARCEL_NOT_FOUND`

### X-Request-Id (2 casos)
✅ Coincide con `requestContext.requestId` en una respuesta exitosa  
✅ Coincide con `requestContext.requestId` en una respuesta de error Y en el campo `requestId` del cuerpo del error

---

## Implementación técnica

- **Handler real:** Invoca `handler(event)` de `src/handler.ts` con eventos completos de API Gateway HTTP API v2
- **Repositorio inyectado:** `InMemoryRepo` nuevo por cada caso mediante `setRepoForTesting()`
- **Datos ficticios:** UUID v4 válidos (`550e8400-e29b-4d26-a716-446655440000`, `661f9511-f30c-4e37-b827-557766551111`), parcelas conocidas (`p01`) y desconocidas (`zz99`), UUID inválido (`not-a-uuid`)
- **Sin AWS:** Todo ejecutado en local, sin credenciales ni acceso a DynamoDB real
- **Variable de entorno:** `INSPECTIONS_TABLE_NAME=test-table` (el repo inyectado evita que se construya `DynamoRepo`)

---

## Verificación de regresión

Ejecuté `npm test` para confirmar que las 33 pruebas unitarias previas siguen pasando:

```
Test Suites: 4 passed, 4 total  (3 unit + 1 acceptance)
Tests:       45 passed, 45 total  (33 unit + 12 acceptance)
Exit Code:   0
```

**Sin regresiones detectadas.**

---

## Logs del handler

Cada invocación del handler genera un log JSON estructurado con `requestId`, `route`, `statusCode` y `durationMs`. Ejemplos capturados durante la ejecución:

```json
{"requestId":"req-acceptance-001","route":"GET /v1/scenario","statusCode":200,"durationMs":0}
{"requestId":"req-acceptance-001","route":"PUT /v1/sessions/{sessionId}/inspections/{parcelId}","statusCode":201,"durationMs":1}
{"requestId":"req-acceptance-002","route":"PUT /v1/sessions/{sessionId}/inspections/{parcelId}","statusCode":200,"durationMs":0}
{"requestId":"req-acceptance-001","route":"GET /v1/sessions/{sessionId}/inspections","statusCode":400,"durationMs":0}
{"requestId":"test-custom-req-id-001","route":"GET /v1/scenario","statusCode":200,"durationMs":0}
{"requestId":"test-error-req-id-002","route":"GET /v1/sessions/{sessionId}/inspections","statusCode":400,"durationMs":1}
```

Confirma que:
- `requestId` siempre coincide con el del evento
- Las rutas usan plantillas (no URLs completas)
- No se registran sesiones, cuerpos ni credenciales

---

## Fallo del producto detectado

**Ninguno.** Todos los casos del contrato pasaron. El handler cumple:

- ✅ Devuelve exactamente las claves del contrato
- ✅ 201 en primer alta, 200 en reintento con mismo `createdAt`
- ✅ Lectura devuelve una fila tras alta, aislamiento entre sesiones
- ✅ 400 para UUID inválido, 404 para parcela desconocida
- ✅ `X-Request-Id` coincide en headers y body de errores
- ✅ Escenario ordenado (prioridad descendente, id ascendente)
- ✅ `reasons` con códigos correctos en orden fijo
- ✅ `simulated: true` presente

---

## Punto de entrada confirmado

El `README.md` de `test/acceptance/` documenta correctamente el punto de entrada:

```ts
import { handler, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

setRepoForTesting(new InMemoryRepo());
process.env["INSPECTIONS_TABLE_NAME"] = "test-table";
```

La prueba usa exactamente este patrón en el `beforeEach()` de cada suite.

---

## Conclusión

✅ **12/12 pruebas pasaron**  
✅ **Sin fallos del producto**  
✅ **Sin regresiones en las 33 pruebas unitarias**  
✅ **Solo se modificó `test/acceptance/`** (más la dependencia de tipos requerida)  
✅ **Sin cambios en backend, configuración del runner ni AWS**

El contrato HTTP v1 de Rastragua está completamente verificado en local.
