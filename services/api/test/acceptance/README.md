# Pruebas de aceptación · Rastragua API

Este directorio está reservado al encargo de Kiro IDE (Iván).

## Punto de entrada para inyectar repositorio de prueba

```ts
import { setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

const repo = new InMemoryRepo();
setRepoForTesting(repo);
```

## Runner disponible

```
npm run test:acceptance
```

Ejecuta únicamente los archivos en `test/acceptance/`.

## Lo que el handler expone

| Export | Propósito |
| --- | --- |
| `handler` | Función Lambda compatible con `APIGatewayProxyEventV2` |
| `setRepoForTesting(repo)` | Inyecta un `InspectionRepository` alternativo antes de invocar el handler |

## Forma de un evento mínimo

```ts
const event = {
  routeKey: "GET /v1/scenario",
  requestContext: { requestId: "test-req-001", http: { method: "GET", path: "/v1/scenario" } },
  pathParameters: {},
  body: null,
};
const result = await handler(event as any);
// result.headers["X-Request-Id"] === "test-req-001"
```

## Variables de entorno

`INSPECTIONS_TABLE_NAME` debe estar definida en entorno live. En pruebas de aceptación con `InMemoryRepo` la variable puede ser cualquier string no vacío porque `setRepoForTesting` evita que el handler construya `DynamoRepo`.
