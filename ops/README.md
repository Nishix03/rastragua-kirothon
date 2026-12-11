# Operación AWS · Rastragua

Álvaro mantiene los scripts de despliegue y diagnóstico en esta carpeta.
El encargo de solo lectura para Kiro IDE escribe en `acceptance/`.

La base CDK se sintetiza desde la raíz con `npm --prefix infra run synth`.
Cuando estén listas las rutas del MVP, registra la URL de Amplify, el SHA de lanzamiento
y un identificador de solicitud que se pueda buscar en CloudWatch.
Usa `ApiBaseUrl`, `LambdaLogGroup` y `GatewayLogGroup` como salidas del stack.

---

## Requisitos del stack para el handler de Piero

### Artefacto

| Campo | Valor |
|---|---|
| Ruta | `services/api/dist/index.cjs` |
| Build | `npm ci && npm run build` desde `services/api` |
| Handler | `index.handler` |
| Runtime | `NODEJS_24_X` ✓ (ya en el stack) |
| Timeout recomendado | 5 s ✓ (ya en el stack) |

### Variable de entorno obligatoria

```
INSPECTIONS_TABLE_NAME=<nombre de la tabla DynamoDB del entorno>
```

Añadir al `Function` del stack:

```ts
environment: {
  INSPECTIONS_TABLE_NAME: inspectionsTable.tableName,
},
```

### Tabla DynamoDB

| Atributo | Tipo | Rol |
|---|---|---|
| `pk` | String | Partition key — `SESSION#<uuid>` |
| `sk` | String | Sort key — `PARCEL#<id>` |
| `expiresAt` | Number | TTL attribute (segundos Unix) |

Crear la tabla y activar TTL sobre `expiresAt`:

```ts
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";

const inspectionsTable = new Table(this, "InspectionsTable", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  sortKey:      { name: "sk", type: AttributeType.STRING },
  billingMode:  BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: "expiresAt",
});
```

### Permisos mínimos IAM para el handler

```ts
inspectionsTable.grantReadWriteData(handler);
// Equivale a: dynamodb:Query, dynamodb:GetItem, dynamodb:PutItem
```

### Rutas que debe declarar API Gateway

El stack ya registra `GET /health`.
Añadir las rutas del MVP:

```ts
const routes: [HttpMethod, string][] = [
  [HttpMethod.GET,  "/v1/scenario"],
  [HttpMethod.GET,  "/v1/sessions/{sessionId}/inspections"],
  [HttpMethod.PUT,  "/v1/sessions/{sessionId}/inspections/{parcelId}"],
];
for (const [method, path] of routes) {
  api.addRoutes({ path, methods: [method], integration });
}
```

### CORS

Permitir el origen de Amplify y exponer `X-Request-Id`:

```ts
const api = new HttpApi(this, "HttpApi", {
  createDefaultStage: false,
  corsPreflight: {
    allowOrigins: [process.env["ALLOWED_ORIGIN"] ?? "*"],
    allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.PUT, CorsHttpMethod.OPTIONS],
    allowHeaders: ["content-type"],
    exposeHeaders: ["x-request-id"],
  },
});
```

---

## Smoke tests de integración

Una vez desplegado, ejecutar desde la raíz del repo:

```bash
API_BASE_URL=https://<id>.execute-api.<region>.amazonaws.com \
  npx ts-node ops/acceptance/smoke.ts
```

Los tests no requieren credenciales AWS ni datos previos.
Usan un UUID aleatorio por ejecución y verifican:
- health, escenario, cola vacía, alta 201, reintento 200 con mismo `createdAt`,
  lectura de una fila, aislamiento de segunda sesión,
  errores 400/404 y presencia de `X-Request-Id`.

Salida esperada con API funcional:

```
Smoke tests → https://...

  OK  GET /health devuelve 200 y {status:ok}
  OK  GET /health incluye X-Request-Id
  OK  GET /v1/scenario devuelve 200 con parcelas ordenadas
  OK  GET /v1/scenario — cada parcela tiene reasons con al menos un elemento
  OK  GET inspecciones sesión nueva → cola vacía
  OK  PUT inspección — primer alta devuelve 201
  OK  PUT inspección — reintento devuelve 200 con mismo createdAt
  OK  GET inspecciones tras alta → una sola fila
  OK  Aislamiento: segunda sesión tiene cola vacía
  OK  PUT sesión inválida → 400 INVALID_SESSION
  OK  PUT parcela desconocida → 404 PARCEL_NOT_FOUND
  OK  GET sesión inválida → 400 INVALID_SESSION
  OK  X-Request-Id presente en respuesta de error

13 pruebas — 13 OK, 0 FAIL
```

Para buscar una solicitud en CloudWatch, copia el valor de `X-Request-Id` de cualquier
respuesta y filtra con:

```
{ $.requestId = "<valor>" }
```

en el log group `LambdaLogGroup` de la salida del stack.
