# Contrato HTTP v1 · Propuesta para congelar en el arranque

Base de la URL configurada en `PUBLIC_API_BASE_URL`, sin sufijo `/v1`. JSON UTF-8. Fechas UTC en ISO 8601. Ejemplo canónico de catálogo en [scenario.example.json](scenario.example.json). Piero es propietario del contrato. Iván consume las respuestas y Álvaro provisiona las rutas exactas.

| Método y ruta | Éxito | Cuerpo o propósito |
| --- | --- | --- |
| `GET /health` | 200 | `{"status":"ok"}`. Comprueba que el handler responde. La prueba de escritura comprueba DynamoDB. |
| `GET /v1/scenario` | 200 | Objeto del fixture con `scenarioId`, `name`, `simulated` y `parcels`. Cada parcela incluye `id`, `name`, `crop`, `observations`, `priority` y `reasons`. |
| `GET /v1/sessions/{sessionId}/inspections` | 200 | `{"inspections":[]}` para una sesión sin registros. Si hay registros activos, devuelve objetos con forma de inspección. |
| `PUT /v1/sessions/{sessionId}/inspections/{parcelId}` | 201 al crear, 200 al repetir | Sin cuerpo. Registra una única inspección por par sesión/parcela y devuelve el objeto de inspección. |

Inspección de ejemplo

```json
{"parcelId":"p01","status":"PROGRAMADA","createdAt":"2026-12-11T15:00:00Z"}
```

- Corresponde `400` para UUID v4 inválido o un cuerpo inesperado, `404` para parcela desconocida y `500` para error interno. Los errores de aplicación usan `{"code":"INVALID_SESSION","message":"Sesión de demo inválida","requestId":"..."}`. La UI también contempla fallos de red y respuestas del gateway como 429.
- En respuestas del handler, `X-Request-Id` usa el ID de API Gateway que se registra en CloudWatch. CORS permite el origen autorizado de Amplify y expone ese encabezado a la aplicación.
- La sesión se conserva en el navegador. Cualquier inspección expira lógicamente a las 24 h. Usar escritura condicional para crear o reemplazar solo un registro vencido, conservar `createdAt` en los reintentos y filtrar vencidos en lecturas. El TTL de DynamoDB limpia los registros de manera asíncrona.
- Reglas ilustrativas. `ALTA` cuando se observa acumulación de agua o coinciden lluvias fuertes y drenaje limitado. `MEDIA` cuando se observa solo uno de esos dos factores. `BAJA` cuando todos son falsos. `reasons` contiene códigos de las observaciones verdaderas en el orden `STANDING_WATER`, `RECENT_HEAVY_RAIN`, `DRAINAGE_LIMITED`; si todos son falsos es `["NO_SIGNALS"]`. Ordenar por prioridad descendente y luego por `id` ascendente. Las reglas son deterministas y simuladas.
