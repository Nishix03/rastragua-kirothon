# Surco v1 · Registro de decisiones

**Para qué sirve:** cerrar [surco-v1.md](surco-v1.md). Cada decisión indica qué hace hoy el código, qué alternativa hay y qué habría que cambiar en el contrato, en los ejemplos (`examples/surco/`) y en las pruebas (`services/api/test/acceptance/`).

**Código de referencia:** `origin/codex/surco-voice-whatsapp` en `baea3fa` (Álvaro), sin integrar en `main`. Frontend provisional de Iván: `main` en `3842273`. Las rutas a archivos son de esas revisiones.

**Estado:** ninguna decisión está aprobada. Piero redacta y Álvaro e Iván aprueban. `surco-v1.md` se congela cuando las 8 estén cerradas.

| # | Decisión | Estado | Aprueban |
| --- | --- | --- | --- |
| D1 | Rutas finales de Surco | **Aprobación pendiente** | Iván, Álvaro y Piero |
| D2 | Modo de voz | **Aprobación pendiente** | Iván, Álvaro y Piero |
| D3 | `grounded`, `reason`, `citations` y `suggestedAction` en el chat | **Aprobación pendiente** | Álvaro e Iván |
| D4 | Código propio para el fallo de transcripción | Pendiente | Álvaro e Iván |
| D5 | Cuota de las rutas privadas | Pendiente | Álvaro |
| D6 | Corte del navegador | Pendiente | Iván |
| D7 | Evento de WhatsApp: inspección y reporte | **Aprobación pendiente** | Álvaro y Piero |
| D8 | Variables de build de la voz | Pendiente | Iván y Álvaro |

---

## D1 · Rutas finales · Aprobación pendiente

**Hoy en el código**
- **Álvaro:** `POST /v1/surco/{chat,transcribe,speech}`, que en cada despliegue usan IAM o JWT (uno de los dos), y `POST /v1/surco/demo/{chat,transcribe,speech}`, que son públicas, con `Origin`, `X-Surco-Client` y cuota. Las rutas demo solo existen si se despliega con `surcoDemo` (`services/api/src/surco/handler.ts:40-47`, `infra/lib/surco-api.ts:106-117`).
- **Frontend de Álvaro:** llama solo a `/v1/surco/demo/*` (`apps/web/src/features/assistant/surco-api.ts:24`).
- **Frontend provisional de Iván en `main`:** usa `POST /v1/assistant/voice-session` y otras rutas `/v1/assistant/*` (`apps/web/src/features/assistant/voice-agent.ts:121`) que no existen en ningún backend.
- **Primera propuesta de Piero:** `/v1/sessions/{id}/assistant/*`, sin implementar.

**Alternativas**
- **A, la que se propone.** Adoptar `/v1/surco/*` tal como está implementado. Es la que menos trabajo exige.
- **B.** Poner la sesión en la ruta (`/v1/sessions/{id}/surco/*`), para que coincida con v1. Exige que Álvaro cambie el handler, la infraestructura y las pruebas.

**Cambios si se elige A**
- **Contrato:** ninguno. `surco-v1.md` ya describe A.
- **Ejemplos:** ninguno.
- **Pruebas:** ninguna en `services/api`.
- **Iván** cambia `/v1/assistant/*` por `/v1/surco/*` en el frontend.

**Cambios si se elige B**
- **Contrato:** reescribir las rutas y quitar `sessionId` del cuerpo.
- **Ejemplos:** cambiar `request.path` y `request.body` en los 9 ejemplos de Surco.
- **Pruebas:** `surco-examples.test.ts` (lista `SURCO_ROUTES` y comprobación de `sessionId`) y `surco-integration.pending.test.ts` (`eventFrom` y los eventos JWT). Además de los cambios de Álvaro.

## D2 · Modo de voz · Aprobación pendiente

**Hoy en el código**
- **Álvaro:** voz por turnos. `/transcribe` devuelve `{text}` con ElevenLabs Scribe, `/chat` responde por AgentCore y `/speech` devuelve el MP3 si recibe el `speechToken` de ese texto (`handler.ts:242`, `:250` y `:252-266`).
- No hay ninguna ruta de conversación en tiempo real ni de token de ElevenLabs Agents.
- **Frontend provisional de Iván:** espera `/v1/assistant/voice-session` (tiempo real). En la rama de Álvaro, el navegador graba WAV a 16 kHz durante 15 s (`voice.ts:4-5`).

**Alternativas**
- **A, por turnos:** se usan las rutas existentes. «Hablar con Surco» pasa a ser hablar, revisar el texto, enviar y escuchar la respuesta.
- **B, en tiempo real:** Álvaro añade una ruta que emite el token o la URL firmada de ElevenLabs Agents, y configura el agente con las 5 herramientas de cliente (`selectParcel`, `reveal`, `setLayer`, `getConsoleState` y `proposeSchedule`).

**Cambios si se elige A**
- **Contrato:** ninguno, porque `surco-v1.md` ya describe A.
- **Ejemplos:** ninguno.
- **Pruebas:** ninguna.
- **Iván** adapta el cliente de voz.

**Cambios si se elige B**
- **Contrato:** sección nueva con la ruta del token, su vigencia, la autenticación, sus errores y las herramientas de cliente, donde `proposeSchedule` exige confirmación.
- **Ejemplos:** nuevos `voice-session.json` y `voice-session-quota.json`.
- **Pruebas:** casos nuevos en `surco-examples.test.ts`, y uno en `surco-integration.pending.test.ts` cuando exista el handler.

## D3 · `grounded`, `reason`, `citations` y `suggestedAction` · Aprobación pendiente

**Hoy en el código**
- El chat responde solo `{text, speechToken?}` (`handler.ts:242`).
- El agente recibe `{message, context}` y devuelve texto libre (`providers.ts`, `invokeRuntime`).
- Sin estos campos, la interfaz no puede distinguir la falta de contexto, mostrar las citas ni ofrecer la tarjeta de confirmación desde la respuesta.

**Alternativas**
- **A, la que se propone.** Álvaro añade los cuatro campos:
  - `citations` filtradas a los `id` del escenario de la sesión;
  - `suggestedAction` solo con `requiresConfirmation: true` y sin ejecutarse en el servidor;
  - `grounded: false` con `reason: "MISSING_CONTEXT"`.
- **B.** Se mantiene solo `text`. Iván deduce la acción con el motor local, a partir del texto o de la pregunta.

**Cambios si se elige A**
- **Contrato:** quitar la marca de pendiente de la tabla del chat en `surco-v1.md`.
- **Ejemplos:** en `chat-parcel-question.json`, `chat-missing-context.json` y `chat-text-after-transcription-failure.json`, pasar `implementation.status` a `IMPLEMENTADO` y quitar `pendingFields`.
- **Pruebas:** en `surco-integration.pending.test.ts`, el caso «los campos marcados como pendientes siguen ausentes» falla a propósito cuando aparecen los campos. Al actualizar los ejemplos deja de aplicarse y la reproducción exige los campos exactos. `surco-examples.test.ts` no cambia.

**Cambios si se elige B**
- **Contrato:** quitar los cuatro campos de `surco-v1.md` y decir que el frontend decide la acción.
- **Ejemplos:** quitar esos campos y `expectedGrounding` de los 3 chats, y pasarlos a `IMPLEMENTADO`.
- **Pruebas:** en `surco-examples.test.ts`, la comprobación de `grounded`, `citations` y `suggestedAction` pasa a comprobar que no estén.

## D4 · Código del fallo de transcripción · Pendiente

**Hoy en el código**
- Cualquier fallo de AgentCore o de ElevenLabs, incluida la transcripción, devuelve `502 SURCO_PROVIDER_ERROR` (`handler.ts:273`).
- Una respuesta del agente de más de 4000 caracteres también da 502.

**Alternativas**
- **A, la que se propone.** `502 TRANSCRIPTION_FAILED` cuando falla la transcripción, para que la interfaz sugiera escribir solo en ese caso.
- **B.** Mantener un único código.

**Cambios si se elige A**
- **Contrato:** fila nueva en la tabla de errores.
- **Ejemplos:** en `transcription-failed.json`, cambiar `response.body.code` y quitar `openDecision`.
- **Pruebas:** añadir `TRANSCRIPTION_FAILED: 502` a `ERROR_STATUS` en `surco-examples.test.ts`. `surco-integration.pending.test.ts` no cambia, porque compara el cuerpo del ejemplo.

**Cambios si se elige B:** ninguno.

## D5 · Cuota de las rutas privadas · Pendiente

**Hoy en el código**
- Solo la demo tiene cuota diaria por IP y global (`demo-quota.ts:11-15`).
- Las rutas privadas solo tienen el throttling de 1 rps con ráfaga 3. Si se supera, API Gateway responde 429 sin `code`.

**Alternativas**
- **A.** Cuota por sesión o por usuario en las rutas privadas, con un código propio, por ejemplo `QUOTA_EXCEEDED`.
- **B.** Dejarlas sin cuota, porque son de uso piloto con autenticación.

**Cambios si se elige A**
- **Contrato:** una fila en la tabla de cuotas y otra en la de errores.
- **Ejemplos:** nuevo `chat-private-quota.json`.
- **Pruebas:** el nuevo código en `ERROR_STATUS` y un caso de reproducción. Los ejemplos se cargan solos.

**Cambios si se elige B:** ninguno.

## D6 · Corte del navegador · Pendiente

**Hoy en el código**
- El frontend de Álvaro corta a los 31 s (`surco-api.ts:30`). La integración de API Gateway corta a los 28 s (`infra/lib/surco-api.ts:109-111`).
- Si vence el plazo de integración, API Gateway responde `504 Gateway Timeout` ([AWS](https://repost.aws/knowledge-center/api-gateway-504-errors)). La Lambda tiene un límite de 27 s y puede fallar antes. Una respuesta del servicio puede llegar al navegador antes de su corte de 31 s.

**Alternativa:** bajar el corte del navegador a 25 s o 27 s.

**Cambios en Piero:** solo actualizar la fila de `surco-v1.md`. Sin cambios en ejemplos ni pruebas. El cambio de código es de Iván.

## D7 · Evento de WhatsApp · Aprobación pendiente

**Hoy en el código**
- **Origen de los avisos:** un DynamoDB Stream de la tabla v1, filtrado por `status = PROGRAMADA` o por `sk` con prefijo `REPORT#` (`infra/lib/whatsapp-notifications.ts:74-75`).
- **Aviso de inspección:** se envía con cada inspección nueva, o recreada después de vencer.
- **Aviso de reporte:** se envía con cada reporte de campo nuevo o más reciente (`services/api/src/whatsapp/handler.ts:44-86`).
- **Destinatarios y sesiones:** los fija el operador en un secreto, con `enabled: true`, de 1 a 5 teléfonos y de 1 a 20 sesiones.
- **Idempotencia:** una clave por destinatario, `TIPO#sha256(sesión, parcela, createdAt o reportedAt, teléfono)` (`whatsapp/handler.ts:89`).
- **Reintentos:** se reintenta ante `THROTTLED`, fallos de configuración y fallos de almacenamiento. Un `UNKNOWN` no se reenvía.

**Alternativas**
- **A.** Solo avisos de inspección, que es lo que pedía el plan de Piero. Exige quitar el filtro `REPORT#` y la rama `REPORT` del handler.
- **B.** Inspección y reporte, como en el código actual.
- **C.** Pasar a un evento explícito emitido por la API, como en la primera propuesta. Exige rediseñar la infraestructura.

**Cambios si se elige A**
- **Contrato:** quitar `REPORT` de la sección de WhatsApp.
- **Ejemplos:** ninguno, porque los dos ejemplos ya son de inspección.
- **Pruebas:** ninguna en Piero.

**Cambios si se elige B**
- **Contrato:** quitar la marca de pendiente.
- **Ejemplos:** nuevo `whatsapp-report.json`.
- **Pruebas:** un caso de reproducción en `surco-integration.pending.test.ts`, que se añade cuando se apruebe.

**Cambios si se elige C**
- **Contrato:** reescribir la sección.
- **Ejemplos:** sustituir `streamRecord` por el evento en los 2 ejemplos de WhatsApp.
- **Pruebas:** rehacer `whatsappDeps` y `streamRecord` en la suite de integración.

## D8 · Variables de build de la voz · Pendiente

**Hoy en el código**
- **En `main`:** `PUBLIC_VOICE_MODE` (`fixture` o `api`), `PUBLIC_VOICE_AGENT` (`elevenlabs` activa el tiempo real) y `PUBLIC_VOICE_BASE_URL` (`apps/web/.env.example:5-9` y `src/env.d.ts:11-15`).
- **En la rama de Álvaro:** el cliente usa la URL base de la API y `/v1/surco/demo`.

**Alternativa:** depende de D1 y D2. Si se elige la voz por turnos, `PUBLIC_VOICE_AGENT` sobra y `PUBLIC_VOICE_BASE_URL` puede ser la misma `PUBLIC_API_BASE_URL`.

**Cambios en Piero:** solo una nota en `surco-v1.md`. Sin cambios en ejemplos ni pruebas. Las variables de Amplify son de Álvaro.

---

## Correcciones hechas en `surco-v1.md` tras contrastarlo con `baea3fa`

| Decía | El código o AWS dicen | Corrección |
| --- | --- | --- |
| La respuesta 200 del chat se mostraba con `grounded`, `citations` y `suggestedAction` | El handler devuelve solo `{text, speechToken?}` | Se separan la respuesta actual y la propuesta (D3) |
| «Surco no escribe: el handler no tiene ninguna dependencia de escritura» | La demo escribe en la tabla de cuota (`TransactWriteItems`) | No escribe inspecciones ni reportes. Solo la cuota de la demo |
| Rutas privadas con «IAM o JWT», como si fueran a la vez | Cada despliegue usa una de las dos: JWT si hay `surcoJwtIssuer` y `surcoJwtAudience`, IAM si no | Se aclara |
| «Un 503 sin cuerpo JSON viene de un timeout o de throttling» | HTTP API devuelve `429` por throttling ([AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)) y `504` si vence la integración ([AWS](https://repost.aws/knowledge-center/api-gateway-504-errors)) | Se distinguen los errores de API Gateway de los `503` que devuelve el handler de Surco |
| 413 solo por el audio | El cuerpo de chat y de voz también tiene un límite de 16 KB | Se añade |
| Sin mención de respuestas largas | Una respuesta del agente de más de 4000 caracteres da 502 | Se añade |
| Reintentos de WhatsApp «solo `THROTTLED` y configuración» | También ante fallos de almacenamiento, al reservar o al guardar el resultado. La reserva impide reenviar | Se corrige |
| Las rutas demo como siempre disponibles | Solo existen si se despliega con `surcoDemo`. Si no se despliegan, API Gateway no tiene esas rutas. Si llegan al handler sin tabla de cuota, la respuesta es `503 SURCO_UNAVAILABLE` | Se aclara |
