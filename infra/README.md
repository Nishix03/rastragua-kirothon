# Stack de demo de Rastragua

Usa Node.js 24. Instala las dependencias de `services/api` e `infra` mediante `npm ci` en cada directorio del checkout acordado. Desde `infra/`, `npm run synth` compila la API y sintetiza el stack `Rastragua`. Para un origen de Amplify ya asignado, pásalo como `-c "allowedOrigins=$origenAmplify"`. Se admiten orígenes HTTPS exactos separados por comas. Para el primer despliegue de la API, puedes omitir el origen hasta conocer el dominio de Hosting.

Para sintetizar con un paquete de API ya compilado, ejecuta `npm exec -- cdk synth Rastragua --no-lookups` desde `infra/`. El directorio predeterminado del paquete es `services/api/dist` desde la raíz del repositorio. Puedes usar `-c "apiAssetPath=$directorioDist"` para indicar otro directorio que contenga el `index.cjs` del SHA acordado.

Para `cdk diff` y `cdk deploy`, usa el perfil y la región del entorno asignado. Ejecuta ambos desde `infra/` con el mismo artefacto y origen. El stack publica `ApiBaseUrl`, `LambdaLogGroup` y `GatewayLogGroup`. Los grupos conservan los eventos siete días. La tabla se retiene al eliminar el stack y DynamoDB elimina los registros vencidos mediante TTL.

## Activar Surco

Surco usa una Lambda dedicada detrás de la HTTP API y un runtime de AgentCore con Nova Lite. Sintetiza y despliega con `surco=true` en una cuenta habilitada para AgentCore Runtime, en una región con Nova Lite disponible en la propia región, como `us-east-2`. [Regiones de AgentCore](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) · [Disponibilidad de Nova Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html)

Guarda la clave de ElevenLabs en AWS Secrets Manager en la misma cuenta y región. El valor puede ser la clave como texto o un objeto JSON con `apiKey`. Usa el ARN completo del secreto para CDK y el identificador de la voz seleccionada en ElevenLabs. Con una clave KMS administrada por el cliente, permite descifrar al rol de la Lambda de Surco. [Gestión de claves de ElevenLabs](https://elevenlabs.io/docs/overview/administration/workspaces/api-keys)

Para publicar el chat mientras se provisiona el secreto, usa `surco=true` y omite los dos valores de ElevenLabs. Las rutas de voz devuelven `503` hasta actualizar el stack con el ARN y el identificador de voz.

Desde la raíz del repositorio, instala y compila los dos paquetes. Luego usa `npm run synth` desde `infra/` con los valores del entorno.

```powershell
npm --prefix services/api ci
npm --prefix services/surco-runtime ci
npm --prefix services/surco-runtime run build
npm --prefix infra ci

Push-Location infra
try {
    npm run synth -- -c surco=true -c "elevenLabsSecretArn=$surcoSecretArn" `
      -c "elevenLabsVoiceId=$surcoVoiceId" -c "allowedOrigins=$origenAmplify"
} finally {
    Pop-Location
}
```

Para desplegar, usa `cdk diff` y `cdk deploy` con los mismos valores, cuenta y región. La salida `SurcoRuntimeArn` identifica el runtime y `SurcoLogGroup` identifica los registros de su Lambda. Las rutas nuevas usan IAM y se invocan con SigV4. Para un cliente web que ya tenga proveedor de identidad, agrega `-c "surcoJwtIssuer=$emisorJwt"` y `-c "surcoJwtAudience=$audienciaJwt"` al mismo comando. El frontend usa el token de ese proveedor como `Authorization: Bearer …`.

Tras el primer despliegue, `ops/aws/deploy-api.ps1` conserva la configuración de Surco a partir de las salidas de CloudFormation y recompila el runtime al publicar el siguiente SHA. Para activar ElevenLabs o cambiar la autorización de Surco, aplica los parámetros nuevos con CDK antes de continuar las publicaciones ordinarias.

| Ruta `POST` | Entrada JSON | Respuesta `200` |
| --- | --- | --- |
| `/v1/surco/chat` | `message` y, si corresponde, `sessionId` | `text` y `speechToken` cuando puede autorizar audio |
| `/v1/surco/transcribe` | `audioBase64` y `mimeType` | `text` |
| `/v1/surco/speech` | `text` y `speechToken` devueltos por el chat | Audio `audio/mpeg` |

Sin `sessionId`, el chat usa el escenario de demostración. Con JWT, el usuario solo puede abrir una sesión si el identificador coincide con una atribución `surco_session_id` o `custom:surco_session_id` controlada por el proveedor de identidad. Usa una llamada de chat, una grabación de prueba en español y la reproducción de una respuesta para verificar los tres recorridos del backend.

### Voz de Surco desde Amplify

Para habilitar las rutas web, agrega `-c surcoDemo=true` junto con `surco=true`, la configuración de ElevenLabs y el origen HTTPS exacto de Amplify. Con `PUBLIC_DATA_MODE=live`, el frontend llama a `POST /v1/surco/demo/{chat,transcribe,speech}` y envía un identificador aleatorio en `X-Surco-Client`. Usa `PUBLIC_SURCO_API_BASE_URL` si está definida y `PUBLIC_API_BASE_URL` como respaldo. Las rutas web usan el escenario público y las privadas mantienen el acceso autenticado a sesiones. El audio del micrófono es WAV PCM mono a 16 kHz, con un máximo de 15 segundos.

La web publicada usa el stack independiente `RastraguaSurcoWeb`. Para sintetizarlo, añade `-c surcoStandalone=true` y `-c "surcoInspectionsTableName=$tablaExistente"` a la configuración anterior. Compila Amplify con `PUBLIC_SURCO_API_BASE_URL` igual a la salida `SurcoApiBaseUrl` de ese stack y `PUBLIC_API_BASE_URL` igual a la URL de la API de parcelas. `ops/hosting/amplify.ps1` obtiene el endpoint independiente al preparar una publicación manual o al configurar una rama conectada a Git.

La API comprueba el origen y descuenta la cuota de la IP y del servicio en una sola transacción por llamada al proveedor. Los máximos globales por día UTC son 75 chats, 75 transcripciones y 100 audios. Las respuestas firmadas por el chat habilitan su reproducción durante cinco minutos. Al alcanzar la cuota, la API devuelve `429` con `Retry-After`. El navegador puede usar el chat de reglas cuando el servicio de voz está indisponible.

## Reportes y avisos por WhatsApp

El remitente se activa con `-c whatsapp=true` en una cuenta autorizada para AWS End User Messaging Social. Vincula una cuenta y un número de WhatsApp Business, registra el consentimiento de cada destinatario y obtiene la aprobación de Meta para una plantilla de utilidad con un parámetro de cuerpo `{{1}}` para el resumen. Un ejemplo de cuerpo es `Rastragua actualizó el registro de campo. {{1}}. Consulta la consola para más detalles.` [Enviar avisos salientes](https://docs.aws.amazon.com/end-user-messaging/latest/userguide/whatsapp-send-outbound.html)

Guarda la configuración en un secreto de la misma cuenta y región con `phoneNumbers` para hasta cinco números en formato E.164 y `sessionIds` para las sesiones de trabajo autorizadas. El enlace al formulario de campo de cada sesión incluye su identificador en el parámetro `s`. Mantén `enabled` en `false` hasta registrar el consentimiento, configurar esas sesiones y verificar la plantilla. También se admite el formato anterior con `phoneNumber` y `sessionId`. Al sintetizar y desplegar, indica `whatsappTargetSecretArn`, `whatsappPhoneNumberArn`, `whatsappTemplateName` y `whatsappTemplateLanguage`. Usa el código de idioma aprobado para esa plantilla. `whatsappMetaApiVersion` permite indicar otra versión compatible con el número registrado.

La Lambda procesa reportes de campo guardados e inspecciones recién confirmadas. El reporte incluye parcela, prioridad y observaciones. La tabla de entregas conserva el estado por evento y destinatario para deduplicar reintentos. Los registros guardados en Rastragua siguen disponibles si WhatsApp falla. El ID devuelto por AWS confirma la aceptación del envío. Consulta el evento de estado de WhatsApp para comprobar la entrega al dispositivo. [Estados de WhatsApp](https://docs.aws.amazon.com/social-messaging/latest/userguide/managing-event-destinations.html)
