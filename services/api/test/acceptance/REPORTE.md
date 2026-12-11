# Reporte de pruebas de aceptación del contrato HTTP v1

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
