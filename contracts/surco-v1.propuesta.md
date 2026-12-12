# Contrato de Surco v1 · Propuesta (historial)

> **Reemplazada por [surco-v1.md](surco-v1.md),** que está alineado con las rutas `/v1/surco/*` que implementó Álvaro. Los ejemplos de `examples/surco/` siguen ahora la forma de `surco-v1.md`. Este documento se conserva como registro de la primera propuesta.

**Estado original:** propuesta pendiente de revisión de Piero, Iván y Álvaro. No está implementada. El contrato vigente sigue siendo [api-v1.md](api-v1.md), que esta propuesta no modifica.

Surco hoy es un motor local en el navegador (`apps/web/src/features/assistant/engine.ts`). Esta propuesta define cómo sería su versión conectada: chat, transcripción, audio y avisos por WhatsApp. Los ejemplos sintéticos están en [examples/surco/](examples/surco/) y el frontend puede usarlos como fixtures desde ya.

Las decisiones marcadas **[PENDIENTE]** dependen de los proveedores (AgentCore, ElevenLabs, WhatsApp), de la autenticación, de la infraestructura (Álvaro) o de la interfaz (Iván). La rama `codex/surco-voice-whatsapp` de Álvaro ya implementa una variante distinta. Las diferencias, una por una, están en [surco-v1-comparacion.md](surco-v1-comparacion.md). Esta propuesta no se ajusta a esa rama hasta que el equipo apruebe cada punto.

## Principios

1. **Contexto delimitado.** El agente solo recibe el escenario autorizado de la sesión que hace la petición. No ve otras sesiones, datos reales ni fuentes externas.
2. **El agente no escribe.** Una respuesta puede *sugerir* una inspección. Programarla exige que la persona confirme en la interfaz, y la interfaz llama al endpoint existente `PUT /v1/sessions/{sessionId}/inspections/{parcelId}`. Mantiene la idempotencia de v1: 201 la primera vez, 200 al repetir con el mismo `createdAt`.
3. **La prioridad no se recalcula en el agente.** Prioridad, razones y orden vienen de `GET /v1/sessions/{sessionId}/scenario` con las reglas de api-v1.
4. **Mismo formato de error que v1:** `{"code","message","requestId"}`, con `X-Request-Id` igual al ID de API Gateway.

## Qué entra al agente

| Entra | No entra |
| --- | --- |
| `scenarioId`, `name`, `simulated` del escenario de la sesión | Escenarios o reportes de otras sesiones |
| Por parcela: `id`, `name`, `crop`, `observations`, `priority`, `reasons`, `reportedAt` | Datos personales, teléfonos o ubicación del dispositivo |
| Inspecciones activas de la sesión: `parcelId`, `status`, `createdAt` | Clima real, pronósticos, SENAMHI o búsquedas web |
| El mensaje actual y como máximo los últimos 6 turnos de la conversación **[PENDIENTE: cifra]** | El audio original: solo se envía al proveedor de transcripción y no se guarda |

El backend arma este contexto en el servidor a partir de `sessionId`. El navegador no puede inyectar parcelas ni prioridades en el cuerpo del chat.

## Qué muestra la interfaz

- `reply.text` como mensaje de Surco.
- `reply.citations` como chips de parcela que seleccionan la parcela en la consola.
- `suggestedAction` como tarjeta de confirmación. Solo «Confirmar y programar» dispara el PUT de inspección.
- Cuando `reply.grounded` es `false`, un aviso de falta de contexto sin chips ni acción.
- En errores, `message` y el `requestId` copiable, como hace hoy `ErrorNotice` en la consola.

## Rutas tentativas

Base en `PUBLIC_API_BASE_URL`, igual que v1. Todas validan `sessionId` como UUID v4 y responden `400 INVALID_SESSION` si no lo es.

| Método y ruta | Éxito | Propósito |
| --- | --- | --- |
| `POST /v1/sessions/{sessionId}/assistant/messages` | 200 | Chat por texto. También recibe el texto que sale de una transcripción. |
| `POST /v1/sessions/{sessionId}/assistant/transcriptions` | 200 | Audio de voz a texto. No responde como chat: el texto vuelve a la interfaz para que la persona lo revise y lo envíe. |
| `POST /v1/sessions/{sessionId}/assistant/speech` | 200 | Texto de una respuesta de Surco a audio. **[PENDIENTE: confirmar si entra en el MVP]** |

### `POST …/assistant/messages`

Petición `application/json`:

```json
{"message":"¿Por qué la Parcela 01 tiene prioridad alta?","parcelId":"p01","conversationId":"0b7e4c2a-9f1d-4a3b-8c5e-6d7f8a9b0c1d"}
```

- `message`: texto obligatorio, de 1 a 500 caracteres tras recortar espacios.
- `parcelId`: opcional. Parcela seleccionada en la consola. Si no existe en el escenario, la respuesta es `404 PARCEL_NOT_FOUND`.
- `conversationId`: opcional, UUID v4 generado por el navegador. Sin él empieza una conversación nueva.
- Cualquier otra clave devuelve `400 INVALID_MESSAGE`.

Respuesta 200:

```json
{
  "conversationId": "0b7e4c2a-9f1d-4a3b-8c5e-6d7f8a9b0c1d",
  "messageId": "msg-0001",
  "reply": {"text": "…", "grounded": true, "citations": ["p01"]},
  "suggestedAction": {"type": "SCHEDULE_INSPECTION", "parcelId": "p01", "requiresConfirmation": true,
    "confirmWith": "PUT /v1/sessions/{sessionId}/inspections/{parcelId}"},
  "grounding": {"p01": {"priority": "ALTA", "reasons": ["STANDING_WATER", "RECENT_HEAVY_RAIN", "DRAINAGE_LIMITED"]}},
  "scenarioId": "lluvias-lambayeque",
  "requestId": "…"
}
```

- `grounding`: por cada parcela citada, la `priority` y las `reasons` que el backend leyó del escenario de la sesión. La UI no las muestra como cálculo propio. Sirven para auditar que el texto no contradice el escenario.

- `reply.grounded` es `false` cuando la pregunta no se puede responder con el escenario. Entonces `reply.reason` vale `"MISSING_CONTEXT"`, `citations` va vacío y no hay `suggestedAction`. Es una respuesta 200, no un error.
- `citations` solo contiene `id` presentes en el escenario de la sesión. El backend descarta las que no existan antes de responder.
- `suggestedAction` es opcional y nunca se ejecuta en el servidor. Si la parcela ya tiene inspección activa, se omite.

### `POST …/assistant/transcriptions`

- Cuerpo binario con `Content-Type` `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg` o `audio/wav`. **[PENDIENTE: formatos que acepte el proveedor elegido]**
- Máximo 1 MB y 30 s de audio. **[PENDIENTE: confirmar con el proveedor. API Gateway HTTP API admite hasta 10 MB por petición.]**
- Respuesta 200: `{"text":"…","language":"es","durationMs":4200,"requestId":"…"}`.

### `POST …/assistant/speech` [PENDIENTE]

- Petición `{"text":"…"}` de 1 a 500 caracteres. Respuesta `audio/mpeg` con `X-Request-Id`. Los errores siguen siendo JSON.

## Códigos de error

| HTTP | `code` | Cuándo |
| --- | --- | --- |
| 400 | `INVALID_SESSION` | `sessionId` no es UUID v4 |
| 400 | `INVALID_MESSAGE` | Falta `message`, está vacío, supera 500 caracteres o hay claves extra |
| 400 | `INVALID_AUDIO` | Grabación vacía o ilegible |
| 404 | `PARCEL_NOT_FOUND` | `parcelId` no existe en el escenario |
| 413 | `AUDIO_TOO_LARGE` | El audio supera el tamaño o la duración máximos |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Formato de audio no admitido |
| 429 | `QUOTA_EXCEEDED` | La sesión agotó su cuota de mensajes o de audio. Incluye la cabecera `Retry-After` en segundos |
| 429 | (gateway) | Límite de solicitudes de API Gateway (hoy 10 rps, ráfaga 20). Puede llegar sin cuerpo JSON |
| 502 | `PROVIDER_ERROR` | El proveedor del agente o de audio respondió con error |
| 502 | `TRANSCRIPTION_FAILED` | El proveedor no pudo transcribir un audio válido |
| 504 | `PROVIDER_TIMEOUT` | El proveedor no respondió a tiempo |
| 500 | `INTERNAL_ERROR` | Error interno |

El `message` está en español y está pensado para mostrarse tal cual. No incluye detalles del proveedor. Esos detalles se registran en CloudWatch junto al `requestId`.

## Límites y timeouts propuestos

| Límite | Valor propuesto | Estado |
| --- | --- | --- |
| Timeout de integración de API Gateway | 30 s, máximo fijo de HTTP API ([cuotas de AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)) | Restricción de AWS |
| Timeout de la Lambda de chat | 25 s | **[PENDIENTE]** |
| Espera máxima al agente | 20 s, después `504 PROVIDER_TIMEOUT` | **[PENDIENTE]** |
| Espera máxima a transcripción o audio | 15 s | **[PENDIENTE]** |
| Corte en el navegador | 28 s, después error de red con reintento | **[PENDIENTE: Iván]** |
| Cuota por sesión | 30 mensajes y 10 audios cada 24 h | **[PENDIENTE: costo del proveedor]** |
| Reintentos automáticos | Ninguno en el servidor. El navegador ofrece «Reintentar» | **[PENDIENTE]** |

## Voz: casos que debe cubrir la aceptación

| Caso | Resultado esperado | Ejemplo |
| --- | --- | --- |
| Grabación inválida (vacía o corrupta) | `400 INVALID_AUDIO` sin llamar al proveedor | [transcription-invalid-audio.json](examples/surco/transcription-invalid-audio.json) |
| Grabación demasiado grande o larga | `413 AUDIO_TOO_LARGE` sin llamar al proveedor | Sin ejemplo propio. Misma forma de error |
| Fallo de transcripción del proveedor | `502 TRANSCRIPTION_FAILED`. La interfaz ofrece escribir el mensaje | [transcription-failed.json](examples/surco/transcription-failed.json) |
| Cuota agotada | `429 QUOTA_EXCEEDED` con `Retry-After` | [chat-quota-exceeded.json](examples/surco/chat-quota-exceeded.json) |
| Continuidad por texto | Tras cualquier fallo de voz, `POST …/messages` sigue funcionando con la misma `conversationId` | [chat-text-after-transcription-failure.json](examples/surco/chat-text-after-transcription-failure.json) |

## Avisos por WhatsApp · Propuesta para acordar con Álvaro

**[PENDIENTE con Álvaro: evento disparador, estados, plantilla, destinatario y política de reintentos.]**

- **Evento propuesto:** `inspection.scheduled`. Se emite solo cuando `PUT …/inspections/{parcelId}` crea la inspección (HTTP 201). Una repetición (HTTP 200) no emite nada.
- **Clave de idempotencia del evento:** `sessionId` + `parcelId` + `createdAt`. Un mismo evento entregado dos veces produce un solo aviso por destinatario. **[PENDIENTE con Álvaro:** con varios destinatarios, la entrega necesita una clave por teléfono. Su rama usa `sha256(sesión, parcela, createdAt, teléfono)`.**]**
- **Eventos de reporte:** la rama de Álvaro también avisa de reportes de campo. **[PENDIENTE con Álvaro y Piero:** si entran en el MVP.**]**
- **Estados propuestos:** `PENDIENTE` → `ENVIADO` → `ENTREGADO`, o `FALLIDO`.
- **Fallo de entrega:** el aviso queda `FALLIDO` y la inspección sigue registrada. Ni la respuesta del PUT ni la cola de la sesión cambian.

| Caso | Resultado esperado | Ejemplo |
| --- | --- | --- |
| Inspección nueva | Un evento `inspection.scheduled` y un aviso | [whatsapp-inspection-scheduled.json](examples/surco/whatsapp-inspection-scheduled.json) |
| Repetición de la misma operación | PUT 200 con el mismo `createdAt` y ningún evento nuevo | Documentado en el mismo ejemplo |
| Fallo de entrega | Aviso `FALLIDO`. La inspección sigue en `GET …/inspections` | [whatsapp-delivery-failed.json](examples/surco/whatsapp-delivery-failed.json) |

## Ejemplos sintéticos

| Archivo | Caso |
| --- | --- |
| [chat-parcel-question.json](examples/surco/chat-parcel-question.json) | Pregunta sobre una parcela autorizada, con inspección sugerida |
| [chat-missing-context.json](examples/surco/chat-missing-context.json) | Falta de contexto: respuesta 200 con `grounded: false` |
| [chat-provider-error.json](examples/surco/chat-provider-error.json) | Fallo del proveedor del agente |
| [chat-quota-exceeded.json](examples/surco/chat-quota-exceeded.json) | Límite de uso de la sesión |
| [transcription-invalid-audio.json](examples/surco/transcription-invalid-audio.json) | Grabación inválida |
| [transcription-failed.json](examples/surco/transcription-failed.json) | Fallo de transcripción |
| [chat-text-after-transcription-failure.json](examples/surco/chat-text-after-transcription-failure.json) | Continuidad por texto tras el fallo de voz |
| [whatsapp-inspection-scheduled.json](examples/surco/whatsapp-inspection-scheduled.json) | Inspección nueva y repetición sin aviso duplicado |
| [whatsapp-delivery-failed.json](examples/surco/whatsapp-delivery-failed.json) | Fallo de entrega que conserva la inspección |

Cada ejemplo tiene `request` y `response` (`status`, `headers`, `body`). Los datos son ficticios y usan el escenario de [scenario.example.json](scenario.example.json). `services/api/test/acceptance/surco-examples.test.ts` comprueba que los ejemplos sean coherentes con el escenario y con esta propuesta.

## Qué queda fuera de esta propuesta

La implementación de rutas, los adaptadores de AgentCore, ElevenLabs y WhatsApp, y las pruebas contra proveedores empiezan cuando el contrato esté acordado y exista una integración que probar.
