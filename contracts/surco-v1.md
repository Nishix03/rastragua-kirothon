# Contrato de Surco v1

**Estado:** borrador alineado con la implementación de Álvaro en `codex/surco-voice-whatsapp` (`baea3fa`), que todavía no está en `main`. **Se congela cuando Iván y Álvaro aprueben las decisiones de [surco-v1-decisiones.md](surco-v1-decisiones.md).**

**Cómo leerlo:** **Hoy (`baea3fa`)** es lo que hace el código de Álvaro. **Propuesto** es lo que este contrato pide y el código todavía no hace. Las dos cosas no se mezclan. Reemplaza a [surco-v1.propuesta.md](surco-v1.propuesta.md), que queda como historial. Las diferencias entre ambos están en [surco-v1-comparacion.md](surco-v1-comparacion.md). El contrato [api-v1.md](api-v1.md) no cambia.

Ejemplos sintéticos: [examples/surco/](examples/surco/). Cada uno indica si el handler de `baea3fa` ya lo cumple (`IMPLEMENTADO`) o qué campos faltan (`pendingFields`).

## Modo de voz

Este contrato describe **voz por turnos**:
1. La persona habla.
2. `/transcribe` convierte el audio en texto.
3. La persona revisa el texto y lo envía a `/chat`.
4. Surco responde con texto y, si se pide, `/speech` lo dice en voz alta.

Así funciona hoy `baea3fa`. No incluye conversación de voz en tiempo real (ElevenLabs Agents), que es lo que espera el frontend provisional de Iván en `main` (`/v1/assistant/voice-session`). **[D2: aprobación pendiente]**

## Rutas

**Aprobación pendiente (D1).** Estas son las rutas de `baea3fa`, pero todavía no están aprobadas como finales.

Base: `PUBLIC_API_BASE_URL`, sin `/v1`. JSON UTF-8. Todas las respuestas que genera el handler llevan `X-Request-Id` (ID de API Gateway) y `Cache-Control: no-store`. Los errores generados por API Gateway se rigen por el formato del gateway.

| Ruta | Acceso | Propósito |
| --- | --- | --- |
| `POST /v1/surco/chat` | Autenticada | Pregunta por texto, con la sesión del coordinador |
| `POST /v1/surco/transcribe` | Autenticada | Audio a texto |
| `POST /v1/surco/speech` | Autenticada | Texto de Surco a MP3 |
| `POST /v1/surco/demo/chat` | Pública con límites | Igual que chat, solo con el escenario público |
| `POST /v1/surco/demo/transcribe` | Pública con límites | Solo WAV PCM de 16 bits, mono, 16 kHz y 15 s como máximo |
| `POST /v1/surco/demo/speech` | Pública con límites | Igual que speech |

**Acceso privado.** Cada despliegue usa un único autorizador:
- **JWT**, si se despliega con `surcoJwtIssuer` y `surcoJwtAudience`. El token lleva `iss`, `sub` y la claim `surco_session_id` (o `custom:surco_session_id`). `sessionId` debe coincidir con la claim. Si no coincide, o la claim falta, la respuesta es `403 SESSION_FORBIDDEN`.
- **IAM**, en caso contrario. Con IAM se puede consultar cualquier sesión.

**Disponibilidad de la demo.** Las rutas `/v1/surco/demo/*` solo existen si se despliega con `surcoDemo` y hay orígenes permitidos.

**Acceso de la demo.** La petición debe traer un `Origin` permitido y `X-Surco-Client` con un UUID v4 del navegador. La API usa además la IP de origen de API Gateway. Si se envía `sessionId`, la respuesta es `403 SESSION_FORBIDDEN`.

### `POST …/chat`

Petición:

```json
{"message":"¿Por qué la Parcela 01 tiene prioridad alta?","sessionId":"3f2b8c1e-7d4a-4e9b-9c21-5a6f0e8d1b2c"}
```

- `message`: de 1 a 1200 caracteres tras recortar espacios. Si no, `400 INVALID_MESSAGE`.
- `sessionId`: UUID v4 opcional, solo en las rutas privadas. Si no es válido, `400 INVALID_SESSION`.

**Respuesta 200 hoy (`baea3fa`):**

```json
{"text":"…","speechToken":"1797088200.<64 hex>"}
```

**Respuesta 200 propuesta. Aprobación pendiente (D3):**

```json
{"text":"…","speechToken":"1797088200.<64 hex>","grounded":true,"citations":["p01"],
 "suggestedAction":{"type":"SCHEDULE_INSPECTION","parcelId":"p01","requiresConfirmation":true,
   "confirmWith":"PUT /v1/sessions/{sessionId}/inspections/{parcelId}"}}
```

| Campo | Estado en `baea3fa` | Significado |
| --- | --- | --- |
| `text` | Implementado | Respuesta de 1 a 4000 caracteres. Si el agente devuelve más, la respuesta es `502 SURCO_PROVIDER_ERROR` |
| `speechToken` | Implementado | Permiso HMAC de 5 minutos para pedir el audio de **ese** texto a `/speech`. Falta si no hay voz configurada o si el texto supera el límite de voz |
| `grounded` | **Pendiente: Álvaro** | `false` cuando la pregunta no se puede responder con el escenario. En ese caso `reason` vale `"MISSING_CONTEXT"`, `citations` queda vacío y no hay `suggestedAction` |
| `citations` | **Pendiente: Álvaro** | Parcelas del escenario que la respuesta menciona. El backend descarta los `id` que no existan |
| `suggestedAction` | **Pendiente: Álvaro** | Inspección sugerida. Nunca se ejecuta en el servidor |

Con estos campos, el frontend puede mostrar citas y la tarjeta de confirmación. Mientras falten, Iván usa el motor local como respaldo. **[D3: aprobación pendiente]**

### `POST …/transcribe`

Petición: `{"mimeType":"audio/wav","audioBase64":"<Base64>"}`.

- **Rutas privadas:** `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/x-m4a`, `audio/mpeg`, `audio/wav`, `audio/x-wav` y `audio/aac`, hasta 1 MB.
- **Demo:** solo `audio/wav` PCM de 16 bits, mono y 16 kHz, hasta 15 s (480 044 bytes con la cabecera).
- **Respuesta 200:** `{"text":"…"}`. El texto vuelve a la interfaz. **No** se envía solo al chat.

### `POST …/speech`

- **Petición:** `{"text":"<texto exacto que devolvió /chat>","speechToken":"<token de esa respuesta>"}`. Las rutas privadas admiten hasta 1800 caracteres y la demo hasta 1000.
- **Respuesta 200:** `Content-Type: audio/mpeg`, con el cuerpo en Base64 (`isBase64Encoded: true`).
- El token está atado al texto, a quien llama y a su vigencia. Cualquier cambio da `403 INVALID_SPEECH_TOKEN`.

## Contexto que recibe el agente

- **Rutas privadas con `sessionId`:** `GET /v1/sessions/{sessionId}/scenario`, es decir, el escenario con los reportes de esa sesión, más las inspecciones activas de la sesión. El servidor lo arma con `readContext(sessionId)`.
- **Rutas privadas sin `sessionId` y demo:** el escenario del catálogo sin reportes, con `inspections: []`.
- **Siempre:** el backend ignora cualquier contexto que llegue en el cuerpo, y el contexto enviado a AgentCore no puede pasar de 32 KB.
- **Conversación:** `runtimeSessionId` es el SHA-256 de quien llama y la sesión. Es estable entre turnos, y no lo envía ni lo ve el navegador.
- **No entran:** otras sesiones, datos personales, el audio original ni fuentes externas.

## Qué exige confirmación

**Hoy (`baea3fa`):** Surco no escribe inspecciones ni reportes. Las dependencias del handler solo leen la tabla v1 (`readContext`), y su rol de IAM solo tiene `dynamodb:Query` sobre esa tabla. Su única escritura es el contador de la cuota de la demo, en una tabla propia (`TransactWriteItems`). Programar una inspección siempre pasa por la tarjeta de confirmación de la interfaz y por `PUT /v1/sessions/{sessionId}/inspections/{parcelId}` de v1, que responde 201 la primera vez y 200 al repetir con el mismo `createdAt`.

## Errores

Cuerpo `{"code","message","requestId"}`, con `requestId` igual a `X-Request-Id`. Las respuestas 200 no llevan `requestId` en el cuerpo, igual que en v1.

| HTTP | `code` | Cuándo |
| --- | --- | --- |
| 400 | `INVALID_BODY` | El cuerpo no es un objeto JSON |
| 400 | `INVALID_MESSAGE` | `message` vacío o de más de 1200 caracteres |
| 400 | `INVALID_SESSION` | `sessionId` no es UUID v4 |
| 400 | `INVALID_AUDIO` | `audioBase64` vacío o con Base64 inválido |
| 400 | `INVALID_SPEECH` | Falta el texto o el token, o el texto supera el límite |
| 400 | `INVALID_DEMO_CLIENT` | Demo sin `X-Surco-Client` válido o sin IP de origen |
| 401 | `UNAUTHORIZED` | Ruta privada sin IAM ni JWT |
| 403 | `SESSION_FORBIDDEN` | Sesión ajena al JWT, o `sessionId` en la demo |
| 403 | `DEMO_ORIGIN_FORBIDDEN` | `Origin` no permitido |
| 403 | `INVALID_SPEECH_TOKEN` | Token de voz inválido, vencido o de otro texto |
| 404 | `NOT_FOUND` | Ruta inexistente |
| 413 | `PAYLOAD_TOO_LARGE` | El cuerpo de chat o de voz supera 16 KB, o el audio supera 1 MB (15 s en la demo) |
| 415 | `INVALID_AUDIO_TYPE` | Tipo de audio no admitido |
| 415 | `INVALID_AUDIO_FORMAT` | En la demo, un WAV que no es PCM16 mono de 16 kHz |
| 429 | `DEMO_QUOTA_EXCEEDED` | Cuota diaria de la demo agotada. `Retry-After` indica los segundos hasta la medianoche UTC |
| 502 | `SURCO_PROVIDER_ERROR` | Fallo de AgentCore o ElevenLabs, incluida la transcripción, o una respuesta del agente vacía o de más de 4000 caracteres. **Hoy**, un único código. **Propuesto:** `TRANSCRIPTION_FAILED` propio (D4) |
| 503 | `SURCO_UNAVAILABLE` | Servicio sin configurar, o ruta demo sin tabla de cuota |
| 503 | `DEMO_QUOTA_UNAVAILABLE` | La cuota no respondió. `Retry-After: 5` |

**Respuestas de API Gateway fuera del contrato de errores de Surco**
- `429 Too Many Requests` por throttling ([AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)).
- `504 Gateway Timeout` si se agota el plazo de la integración en API Gateway, configurado en 28 s ([AWS](https://repost.aws/knowledge-center/api-gateway-504-errors)). La Lambda tiene su propio límite de 27 s y puede fallar antes.

La UI trata las dos como un fallo transitorio, con «Reintentar».

## Cuotas y timeouts

| Límite | Valor en `baea3fa` |
| --- | --- |
| Cuota de la demo por día UTC | Chat: 75 en total y 12 por IP. Transcripción: 75 y 12. Voz: 100 y 18 |
| Cuota de las rutas privadas | Ninguna, solo el throttling. **[D5]** |
| Throttling de cada ruta de Surco | 1 rps, ráfaga 3 |
| Integración de API Gateway | 28 s. El máximo de HTTP API es 30 s ([cuotas de AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)) |
| Lambda | 27 s, 256 MB |
| AgentCore | 20 s, sin reintentos |
| ElevenLabs (transcripción y voz) | 20 s cada una |
| Corte del navegador | Hoy, 31 s en el frontend de `baea3fa`. **Propuesto:** menos de 28 s **[D6, Iván]** |

## WhatsApp

**El evento está pendiente de aprobación (D7).** La tabla describe lo que hace hoy `baea3fa`.

Se implementa como un DynamoDB Stream sobre la tabla de v1, así que nunca afecta a la respuesta del PUT.

| Tema | Comportamiento en `baea3fa` |
| --- | --- |
| Eventos | `INSPECTION`: una inspección nueva `PROGRAMADA`, o una recreada después de vencer. `REPORT`: un reporte de campo nuevo o más reciente. **[D7: si `REPORT` entra en el MVP]** |
| Consentimiento | Lo da el operador, no cada agricultor. Es un secreto con `enabled: true` explícito, de 1 a 5 teléfonos E.164 y de 1 a 20 sesiones, y solo se notifican las sesiones listadas. Con `enabled: false` no se envía nada. Si el secreto es inválido, el registro se reintenta |
| Idempotencia | Una clave por destinatario: `TIPO#sha256(sesión, parcela, createdAt o reportedAt, teléfono)`, que se reserva antes de enviar |
| Estados de entrega | `CLAIMED` → `ACCEPTED`, `REJECTED` o `UNKNOWN`. Que el proveedor acepte el mensaje no confirma que se entregó |
| Reintentos | Se reintenta ante `THROTTLED` (se libera la reserva de ese destinatario), ante fallos de configuración y ante fallos de almacenamiento al reservar o al guardar el resultado. Lotes de 1, 2 reintentos y 15 min como máximo. Una reserva ya guardada impide reenviar. `UNKNOWN` conserva la reserva y no se reenvía |
| Fallo de entrega | Se guarda `REJECTED` o `UNKNOWN`. La inspección sigue en `GET …/inspections` |

## Decisiones abiertas

El detalle de cada decisión está en [surco-v1-decisiones.md](surco-v1-decisiones.md): qué hace hoy el código, qué alternativa queda y qué cambio exige en el contrato, los ejemplos y las pruebas.

| # | Decisión | Estado | Aprueban |
| --- | --- | --- | --- |
| D1 | Rutas finales `/v1/surco/*` | **Aprobación pendiente** | Iván, Álvaro y Piero |
| D2 | Modo de voz: por turnos o en tiempo real | **Aprobación pendiente** | Iván, Álvaro y Piero |
| D3 | `grounded`, `reason`, `citations` y `suggestedAction` en el chat | **Aprobación pendiente** | Álvaro e Iván |
| D4 | `TRANSCRIPTION_FAILED` como código propio | Pendiente | Álvaro e Iván |
| D5 | Cuota de las rutas privadas | Pendiente | Álvaro |
| D6 | Corte del navegador por debajo de 28 s | Pendiente | Iván |
| D7 | Evento de WhatsApp: inspección y reporte | **Aprobación pendiente** | Álvaro y Piero |
| D8 | Variables de build de la voz | Pendiente | Iván y Álvaro |

## Ejemplos

| Archivo | Caso | Estado en `baea3fa` |
| --- | --- | --- |
| [chat-parcel-question.json](examples/surco/chat-parcel-question.json) | Pregunta sobre una parcela, con inspección sugerida | Parcial: faltan `grounded`, `citations` y `suggestedAction` |
| [chat-missing-context.json](examples/surco/chat-missing-context.json) | Falta de contexto | Parcial: faltan `grounded`, `reason` y `citations` |
| [chat-provider-error.json](examples/surco/chat-provider-error.json) | Fallo de AgentCore | Implementado |
| [chat-quota-exceeded.json](examples/surco/chat-quota-exceeded.json) | Cuota diaria de la demo agotada | Implementado |
| [transcription-invalid-audio.json](examples/surco/transcription-invalid-audio.json) | Audio vacío | Implementado |
| [demo-transcription-invalid-format.json](examples/surco/demo-transcription-invalid-format.json) | WAV de la demo con formato incorrecto | Implementado |
| [transcription-failed.json](examples/surco/transcription-failed.json) | Fallo de transcripción | Implementado (código pendiente de D4) |
| [chat-text-after-transcription-failure.json](examples/surco/chat-text-after-transcription-failure.json) | Continuidad por texto | Parcial, igual que el chat |
| [speech-from-chat.json](examples/surco/speech-from-chat.json) | Voz con `speechToken`, y rechazo de un texto alterado | Implementado |
| [whatsapp-inspection-scheduled.json](examples/surco/whatsapp-inspection-scheduled.json) | Inspección nueva y repetición sin aviso duplicado | Implementado |
| [whatsapp-delivery-failed.json](examples/surco/whatsapp-delivery-failed.json) | Fallo de entrega que conserva la inspección | Implementado |

## Pruebas

- `services/api/test/acceptance/surco-examples.test.ts` comprueba en `main` que los ejemplos respeten este contrato y el escenario.
- `services/api/test/acceptance/surco-integration.pending.test.ts` reproduce cada ejemplo contra el handler real de Surco y WhatsApp, con proveedores simulados. Se omite mientras esos handlers no estén en `main`. Su ejecución contra `baea3fa` está en `REPORTE.md`.
