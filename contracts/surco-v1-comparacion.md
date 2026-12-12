# Surco v1 · Comparación de la propuesta con la rama de Álvaro

> Las decisiones para cerrar Surco v1 están en [surco-v1-decisiones.md](surco-v1-decisiones.md). Después de esta comparación, el contrato se alineó con las rutas de Álvaro en [surco-v1.md](surco-v1.md), y los ejemplos de `examples/surco/` siguen ahora esa forma. Esta tabla queda como registro de las diferencias con la primera propuesta.

**Referencia de solo lectura:** `origin/codex/surco-voice-whatsapp` en `baea3fa`, que parte de `main` en `b50e5aa`. No está integrada en `main`.
**Propuesta comparada:** [surco-v1.propuesta.md](surco-v1.propuesta.md) en esta rama, que parte de `main` en `3842273`.
**Fuentes revisadas en la rama:** `services/api/src/surco/{handler,providers,demo-quota}.ts`, `services/api/src/whatsapp/{handler,providers}.ts`, `infra/lib/{surco-api,whatsapp-notifications}.ts` y `apps/web/src/features/assistant/{surco-api,voice}.ts`.

Cada diferencia lleva quién la decide. Nada de este documento modifica la rama de Álvaro ni el contrato v1.

## Rutas y autenticación

| Tema | Propuesta | Rama de Álvaro | Decide |
| --- | --- | --- | --- |
| Chat | `POST /v1/sessions/{sessionId}/assistant/messages` | `POST /v1/surco/chat` (IAM o JWT) y `POST /v1/surco/demo/chat` (pública) | Álvaro e Iván |
| Transcripción | `POST /v1/sessions/{sessionId}/assistant/transcriptions` | `POST /v1/surco/transcribe` y `/v1/surco/demo/transcribe` | Álvaro e Iván |
| Audio | `POST /v1/sessions/{sessionId}/assistant/speech` | `POST /v1/surco/speech` y `/v1/surco/demo/speech`, con `speechToken` HMAC válido 5 min | Álvaro |
| Sesión | En la ruta | En el cuerpo (`sessionId`), solo en rutas privadas. La demo devuelve `403 SESSION_FORBIDDEN` si se envía | Álvaro e Iván |
| Autenticación | Sin definir **[PENDIENTE]** | Privada: un autorizador por despliegue, JWT con `surco_session_id` si se configura y si no IAM. Demo: `Origin` permitido, `X-Surco-Client` UUID v4 e IP de origen | Álvaro |

## Formato de chat

| Tema | Propuesta | Rama de Álvaro | Decide |
| --- | --- | --- | --- |
| Petición | `{message, parcelId?, conversationId?}`, `message` de 1 a 500 caracteres | `{message, sessionId?}`, `message` de 1 a 1200 caracteres | Álvaro e Iván |
| Respuesta 200 | `{conversationId, messageId, reply{text, grounded, citations, reason?}, suggestedAction?, grounding?, scenarioId, requestId}` | `{text, speechToken?}`. `text` tiene hasta 4000 caracteres y no hay `requestId` en el cuerpo | Iván (lo que consume la UI) y Álvaro |
| Conversación | `conversationId` del navegador | `runtimeSessionId` = SHA-256 de (principal, sesión). No hay ID visible para la UI | Álvaro |
| Falta de contexto | 200 con `grounded: false` y `reason: MISSING_CONTEXT` | Solo texto. La UI no puede distinguir la falta de contexto | Iván y Álvaro |
| Inspección sugerida | `suggestedAction` con `requiresConfirmation: true` y el PUT de v1 | No hay acción estructurada. Surco no escribe inspecciones ni reportes; su única escritura es la cuota de la demo | Iván y Álvaro |

## Grabación y transcripción

| Tema | Propuesta | Rama de Álvaro | Decide |
| --- | --- | --- | --- |
| Transporte | Cuerpo binario con `Content-Type` de audio | JSON `{mimeType, audioBase64}` | Álvaro |
| Formatos privados | webm, ogg, mp4, mpeg, wav | Lo mismo, más `audio/x-m4a`, `audio/x-wav` y `audio/aac` | Álvaro |
| Formato de la demo | Sin distinción | Solo WAV PCM de 16 bits, mono y 16 kHz, hasta 15 s (480 044 bytes). El navegador graba hasta 15 s | Álvaro e Iván |
| Tamaño | 1 MB y 30 s | Privada: 1 MB. Demo: 15 s | Álvaro |
| Respuesta | `{text, language, durationMs, requestId}` | `{text}` | Álvaro |
| Proveedor | Sin definir | ElevenLabs Scribe v2 (`spa`). La voz usa `eleven_flash_v2_5` en MP3 | Álvaro |

## Contexto autorizado por sesión

Las dos versiones coinciden en lo esencial:
- El contexto se arma en el servidor.
- El backend ignora cualquier contexto que llegue en el cuerpo.
- Se usa `buildSessionScenario` con los reportes y las inspecciones de la sesión.
- Ninguna versión ve otras sesiones.

Hay dos diferencias:

1. **La demo pública no usa la sesión.** `/v1/surco/demo/chat` envía al agente el escenario del catálogo sin reportes y con `inspections: []`. En la demo, Surco no ve los reportes del agricultor ni las inspecciones que muestra la consola. **[PENDIENTE: Iván y Álvaro deciden si la demo acepta la sesión del navegador con alguna prueba de posesión.]**
2. **El límite está en bytes.** La rama limita el contexto enviado a AgentCore a 32 KB. La propuesta limita el historial a 6 turnos. **[PENDIENTE: Álvaro]**

## Errores y `X-Request-Id`

Las dos versiones devuelven `X-Request-Id` en todas las respuestas, también en el audio MP3, y `{code, message, requestId}` en los errores.

| Situación | Propuesta | Rama de Álvaro |
| --- | --- | --- |
| Cuerpo no JSON | `INVALID_MESSAGE` 400 | `INVALID_BODY` 400 |
| Audio vacío o ilegible | `INVALID_AUDIO` 400 | `INVALID_AUDIO` 400 (Base64 inválido o vacío) |
| Tipo no admitido | `UNSUPPORTED_MEDIA_TYPE` 415 | `INVALID_AUDIO_TYPE` 415. En la demo, un WAV que no es PCM16 mono a 16 kHz da `INVALID_AUDIO_FORMAT` 415 |
| Demasiado grande o largo | `AUDIO_TOO_LARGE` 413 | `PAYLOAD_TOO_LARGE` 413 |
| Sin autenticación o sesión ajena | No definido | `UNAUTHORIZED` 401, `SESSION_FORBIDDEN` 403, `DEMO_ORIGIN_FORBIDDEN` 403 e `INVALID_DEMO_CLIENT` 400 |
| Fallo del agente | `PROVIDER_ERROR` 502 | `SURCO_PROVIDER_ERROR` 502 |
| Fallo de transcripción | `TRANSCRIPTION_FAILED` 502 | `SURCO_PROVIDER_ERROR` 502, igual que el fallo del agente |
| Timeout del proveedor | `PROVIDER_TIMEOUT` 504 | `SURCO_PROVIDER_ERROR` 502 si el handler alcanza a responder |
| Timeout de la integración de API Gateway | — | `504 Gateway Timeout` si vence su plazo de 28 s. Es una respuesta generada por el gateway ([AWS](https://repost.aws/knowledge-center/api-gateway-504-errors)) |
| Servicio sin configurar | No definido | `SURCO_UNAVAILABLE` 503 |
| Cuota | `QUOTA_EXCEEDED` 429 con `Retry-After` | `DEMO_QUOTA_EXCEEDED` 429 con `Retry-After` hasta la medianoche UTC. Si la cuota no responde, `DEMO_QUOTA_UNAVAILABLE` 503 con `Retry-After: 5` |
| Voz sin permiso | No definido | `INVALID_SPEECH` 400 e `INVALID_SPEECH_TOKEN` 403 |

**[PENDIENTE: Álvaro]** Hay que decidir si se separan el fallo de transcripción y el timeout del fallo genérico. Con un solo código, la UI no puede sugerir «escribe tu pregunta» solo cuando falla la voz.

## Cuotas y timeouts

| Tema | Propuesta | Rama de Álvaro |
| --- | --- | --- |
| Cuota | 30 mensajes y 10 audios por sesión cada 24 h | Solo en la demo, por día UTC y ruta: chat 75 global y 12 por IP; transcripción 75 y 12; voz 100 y 18. Las rutas privadas no tienen cuota |
| Throttling | El del stage v1 (10 rps, ráfaga 20) | 1 rps y ráfaga 3 en cada ruta de Surco |
| Integración de API Gateway | 30 s, máximo de HTTP API | 28 s |
| Lambda | 25 s | 27 s, 256 MB |
| Agente | 20 s | AgentCore 20 s, sin reintentos (`maxAttempts: 1`) |
| Transcripción y voz | 15 s | ElevenLabs 20 s cada una. Secrets Manager 2,2 s y cuota 2 s |
| Navegador | 28 s | 31 s. El plazo de integración es de 28 s y el de Lambda es de 27 s. El navegador puede recibir un error del servicio antes de que se agote su propio plazo |

**[PENDIENTE]** Álvaro e Iván deben acordar la cuota de las rutas privadas y alinear el corte del navegador por debajo de 28 s.

## WhatsApp

| Tema | Propuesta | Rama de Álvaro | Decide |
| --- | --- | --- | --- |
| Disparador | Evento `inspection.scheduled` cuando el PUT devuelve 201 | DynamoDB Stream (`INSERT` y `MODIFY`) filtrado por `status = PROGRAMADA` o `sk` con prefijo `REPORT#` | Álvaro |
| Eventos | Solo inspección | Inspección (`INSPECTION`) y reporte de campo (`REPORT`). Un `MODIFY` notifica una inspección solo si se recrea tras vencer, y un reporte solo si su `reportedAt` es posterior al anterior | Álvaro y Piero |
| Consentimiento | **[PENDIENTE]** | Secreto con `enabled: true` explícito, de 1 a 5 teléfonos E.164 y de 1 a 20 sesiones UUID v4. Con `enabled: false` no envía nada. Solo se notifican las sesiones listadas | Álvaro |
| Estados | `PENDIENTE` → `ENVIADO` → `ENTREGADO` o `FALLIDO` | Tabla de entregas: `CLAIMED` → `ACCEPTED`, `REJECTED` o `UNKNOWN`. `THROTTLED` libera la reserva y se reintenta. Que el proveedor acepte el mensaje no confirma que se entregó | Álvaro |
| Idempotencia | `sesión#parcela#createdAt` | `TIPO#sha256(sesión, parcela, createdAt o reportedAt, teléfono)`. Es una clave por destinatario, con TTL de 7 días | Álvaro |
| Reintentos | Ninguno en servidor | Stream con lotes de 1, `retryAttempts: 2`, `maxRecordAge: 15 min` y `reportBatchItemFailures`. Se reintenta `THROTTLED`, un fallo de configuración o un fallo de almacenamiento; la reserva impide reenviar. Un resultado `UNKNOWN` conserva la reserva y no se reenvía | Álvaro |
| Fallo de entrega | La inspección queda registrada | Igual. El aviso se dispara después de la escritura y no toca la tabla de inspecciones | Coinciden |

## Correcciones aplicadas a la propuesta

- `grounding` aparecía en el ejemplo de chat pero no en el contrato. Ahora está documentado.
- La duración excesiva de una grabación figuraba a la vez como `INVALID_AUDIO` 400 y como `AUDIO_TOO_LARGE` 413. Ahora el tamaño y la duración dan 413, y 400 queda solo para el audio vacío o ilegible.
- La continuidad por texto enlazaba un ejemplo que no la mostraba. Ahora enlaza [chat-text-after-transcription-failure.json](examples/surco/chat-text-after-transcription-failure.json).
- La clave de idempotencia de WhatsApp no tenía en cuenta varios destinatarios. Queda marcada como pendiente, con la variante por teléfono de la rama de Álvaro como alternativa.
- El inventario de ejemplos pasa de 8 a 9.

## Pendiente de aprobación

| Decisión | Responsable |
| --- | --- |
| Rutas definitivas: sesión en la ruta o en el cuerpo, y si existe la demo pública | Álvaro e Iván |
| Forma de la respuesta de chat: texto plano o `reply`, `citations` y `suggestedAction` | Iván y Álvaro |
| Si la demo ve la sesión (reportes e inspecciones) | Iván y Álvaro |
| Transporte del audio (binario o Base64) y límites de duración | Álvaro |
| Códigos separados para transcripción y timeout | Álvaro |
| Cuota en rutas privadas y corte del navegador por debajo de 28 s | Álvaro e Iván |
| WhatsApp: eventos de reporte, estados, idempotencia por destinatario y reintentos | Álvaro y Piero |
