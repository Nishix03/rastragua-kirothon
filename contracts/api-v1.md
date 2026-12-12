# Contrato HTTP v1 · Propuesta para congelar en el arranque

Base de la URL configurada en `PUBLIC_API_BASE_URL`, sin sufijo `/v1`. JSON UTF-8. Fechas UTC en ISO 8601. Ejemplo canónico de catálogo en [scenario.example.json](scenario.example.json). Piero es propietario del contrato. Iván consume las respuestas y Álvaro provisiona las rutas exactas.

| Método y ruta | Éxito | Cuerpo o propósito |
| --- | --- | --- |
| `GET /health` | 200 | `{"status":"ok"}`. Comprueba que el handler responde. La prueba de escritura comprueba DynamoDB. |
| `GET /v1/scenario` | 200 | Objeto del fixture con `scenarioId`, `name`, `simulated` y `parcels`. Cada parcela incluye `id`, `name`, `crop`, `observations`, `priority` y `reasons`. |
| `GET /v1/sessions/{sessionId}/inspections` | 200 | `{"inspections":[]}` para una sesión sin registros. Si hay registros activos, devuelve objetos con forma de inspección. |
| `PUT /v1/sessions/{sessionId}/inspections/{parcelId}` | 201 al crear, 200 al repetir | Sin cuerpo. Registra una única inspección por par sesión/parcela y devuelve el objeto de inspección. |
| `GET /v1/sessions/{sessionId}/scenario` | 200 | Mismo objeto que `GET /v1/scenario`, con el último reporte de campo de cada parcela aplicado a sus `observations`, la prioridad recalculada con las reglas de abajo y el mismo orden. Las parcelas reportadas incluyen además `reportedAt`. Sin reportes coincide con `GET /v1/scenario`. |
| `PUT /v1/sessions/{sessionId}/reports/{parcelId}` | 200 | Cuerpo JSON con `standingWater`, `recentHeavyRain` y `drainageLimited` booleanos. Guarda el reporte del agricultor; el último reemplaza al anterior y expira a las 24 h. Devuelve `parcelId`, `observations`, `reportedAt`, `priority` y `reasons`. |

Reporte de ejemplo

```json
{"parcelId":"p03","observations":{"standingWater":true,"recentHeavyRain":true,"drainageLimited":false},"reportedAt":"2026-12-11T15:00:00Z","priority":"ALTA","reasons":["STANDING_WATER","RECENT_HEAVY_RAIN"]}
```

Las rutas de reportes son aditivas: las cuatro rutas anteriores no cambian. `drainageLimited` se pregunta al agricultor como «¿el canal o el dren saca el agua?». Un cuerpo inválido devuelve `400` con `INVALID_REPORT`.

**Identificación del cosechador.** El formulario exige nombre completo y envía `"reporter":{"name":"Ana López","id":"550e8400-e29b-41d4-a716-446655440000"}`. Solo admite esas dos claves. El nombre normalizado a NFC lleva de 3 a 80 unidades UTF-16, contiene al menos dos palabras que empiezan con letra y admite letras, marcas diacríticas, espacios, puntos, apóstrofos y guiones. El cliente genera un UUID v4 aleatorio. Es una etiqueta de demo sin autenticación. Por compatibilidad con clientes v1 anteriores, solo el servidor admite la ausencia del objeto completo. Un objeto inválido produce `400 INVALID_REPORT`.

El PUT y la parcela en el GET de la sesión devuelven `reporter` solo si se incluyó en el último reporte. Comparte su caducidad de 24 h y es visible para quien tenga el QR de esa sesión. Usar nombres ficticios. Se excluye del catálogo público, las reglas de prioridad, los mensajes a modelos y los registros de diagnóstico. El resto de claves permitidas sigue siendo el mismo.

**Detalle opcional del reporte.** El cuerpo puede incluir `details` con exactamente tres claves, coherentes con los booleanos:

| Clave | Valores | Coherencia |
| --- | --- | --- |
| `waterDays` | `none`, `lt1` (menos de 1 día), `1to2` (1 a 2 días), `gt2` (más de 2 días) | `standingWater` es `true` si y solo si `waterDays` no es `none` |
| `drainage` | `ok`, `slow` (tapado o lento), `broken` (roto o desbordado) | `drainageLimited` es `true` si y solo si `drainage` no es `ok` |
| `affected` | `none`, `lt50` (menos de la mitad), `gte50` (la mitad o más), `almostAll` (casi toda) | libre |

El detalle no cambia la prioridad: las reglas siguen usando los tres booleanos. En `GET /v1/sessions/{sessionId}/scenario`, las parcelas con detalle lo incluyen en `details` y, dentro de la misma prioridad, el orden pasa a ser por gravedad: más tiempo con agua, más parte afectada y peor estado del canal o dren, y después `id`. La duración pesa más porque un suelo saturado se queda sin oxígeno entre 24 y 48 h.

Inspección de ejemplo

```json
{"parcelId":"p01","status":"PROGRAMADA","createdAt":"2026-12-11T15:00:00Z"}
```

- Corresponde `400` para UUID v4 inválido o un cuerpo inesperado, `404` para parcela desconocida y `500` para error interno. Los errores de aplicación usan `{"code":"INVALID_SESSION","message":"Sesión de demo inválida","requestId":"..."}`. La UI también contempla fallos de red y respuestas del gateway como 429.
- En respuestas del handler, `X-Request-Id` usa el ID de API Gateway que se registra en CloudWatch. CORS permite el origen autorizado de Amplify y expone ese encabezado a la aplicación.
- La sesión se conserva en el navegador. Cualquier inspección expira lógicamente a las 24 h. Usar escritura condicional para crear o reemplazar solo un registro vencido, conservar `createdAt` en los reintentos y filtrar vencidos en lecturas. El TTL de DynamoDB limpia los registros de manera asíncrona.
- Reglas ilustrativas. `ALTA` cuando se observa acumulación de agua o coinciden lluvias fuertes y drenaje limitado. `MEDIA` cuando se observa solo uno de esos dos factores. `BAJA` cuando todos son falsos. `reasons` contiene códigos de las observaciones verdaderas en el orden `STANDING_WATER`, `RECENT_HEAVY_RAIN`, `DRAINAGE_LIMITED`; si todos son falsos es `["NO_SIGNALS"]`. Ordenar por prioridad descendente y luego por `id` ascendente. Las reglas son deterministas y simuladas.
