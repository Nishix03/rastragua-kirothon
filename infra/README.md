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

Para habilitar las rutas web, agrega `-c surcoDemo=true` junto con `surco=true`, la configuración de ElevenLabs y el origen HTTPS exacto de Amplify. Con `PUBLIC_DATA_MODE=live`, el frontend llama a `POST /v1/surco/demo/{chat,transcribe,speech}` y envía un identificador aleatorio en `X-Surco-Client`. Define `PUBLIC_SURCO_API_BASE_URL` para activar el agente. La web manda la sesión pública de práctica, la parcela seleccionada y hasta seis mensajes previos. El servidor obtiene los reportes e inspecciones y firma el texto para ElevenLabs. Las rutas privadas mantienen su autenticación. El audio del micrófono es WAV PCM mono a 16 kHz, con un máximo de 15 segundos.

La web publicada usa el stack independiente `RastraguaSurcoWeb`. Para sintetizarlo, añade `-c surcoStandalone=true` y `-c "surcoInspectionsTableName=$tablaExistente"` a la configuración anterior. Compila Amplify con `PUBLIC_SURCO_API_BASE_URL` igual a la salida `SurcoApiBaseUrl` de ese stack y `PUBLIC_API_BASE_URL` igual a la URL de la API de parcelas. `ops/hosting/amplify.ps1` obtiene el endpoint independiente al preparar una publicación manual o al configurar una rama conectada a Git.

La API comprueba el origen y descuenta la cuota de la IP y del servicio en una sola transacción por llamada al proveedor. Los máximos globales por día UTC son 75 chats, 75 transcripciones y 100 audios. Las respuestas firmadas por el chat habilitan su reproducción durante cinco minutos. Al alcanzar la cuota, la API devuelve `429` con `Retry-After`. El navegador puede usar el chat de reglas cuando el servicio de voz está indisponible.

## Reportes y avisos por WhatsApp

El remitente se activa con `-c whatsapp=true`. Vincula una cuenta y un número de WhatsApp Business, registra el consentimiento de cada destinatario y obtiene la aprobación de Meta para una plantilla de utilidad con un parámetro posicional `{{1}}` en el cuerpo. Para `rastragua_actualizacion_campo`, un ejemplo de cuerpo es `Rastragua actualizó el registro de campo. {{1}}. Consulta la consola para más detalles.` El valor del parámetro contiene el resumen de un reporte o de la confirmación de una inspección.

Guarda la configuración en un secreto de la misma cuenta y región con `phoneNumbers` para hasta cinco números en formato E.164 y `sessionIds` para las sesiones de trabajo autorizadas. El enlace al formulario de campo de cada sesión incluye su identificador en el parámetro `s`. Mantén `enabled` en `false` hasta registrar el consentimiento, configurar esas sesiones y verificar la plantilla. También se admite el formato anterior con `phoneNumber` y `sessionId`.

### Usar Meta Cloud API con el plan gratuito de AWS

La Lambda procesa los reportes e inspecciones de DynamoDB y llama por HTTPS a Meta Cloud API. En Meta for Developers, habilita WhatsApp en la app de tu portafolio. Para una prueba, usa el número de prueba de Meta y verifica allí los destinatarios. El entorno de pruebas permite enviar plantillas sin método de pago. En producción, Meta puede cobrar por cada plantilla entregada. [Configuración de prueba de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started#step-3-send-and-receive-messages) · [Precios de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/)

Guarda en un segundo secreto el JSON `{"accessToken":"<token de Meta>","phoneNumberId":"<Phone Number ID>"}`. En Ohio, el secreto del remitente es `rastragua/surco/whatsapp-meta-sender` y el de los destinatarios es `rastragua/surco/whatsapp-recipients`. Usa un token del remitente con `whatsapp_business_messaging`. Los tokens temporales del panel sirven para pruebas. Usa un token de usuario del sistema para la integración de producción. [Tokens de WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens)

Desde `infra/`, sintetiza `Rastragua` con estos parámetros y el origen de Amplify. Usa el código de idioma exacto que Meta aprobó. Sustituye `synth` por `deploy` con los mismos argumentos y el perfil de AWS del proyecto para aplicar la configuración.

```powershell
npm exec -- cdk synth Rastragua --no-lookups -c whatsapp=true -c whatsappProvider=meta `
  -c "allowedOrigins=$origenAmplify" -c "whatsappTargetSecretArn=$destinatariosArn" `
  -c "whatsappMetaCredentialsSecretArn=$remitenteMetaArn" `
  -c whatsappTemplateName=rastragua_actualizacion_campo -c whatsappTemplateLanguage=es
```

La integración usa Graph API `v26.0` por defecto. `whatsappMetaApiVersion` permite fijar otra versión vigente. Para AWS End User Messaging Social, usa `whatsappProvider=aws` y `whatsappPhoneNumberArn` en lugar del secreto del remitente Meta. Este proveedor exige acceso a AWS End User Messaging Social. [Configurar un remitente de AWS](https://docs.aws.amazon.com/end-user-messaging/latest/userguide/whatsapp-send-outbound.html)

La tabla de entregas conserva el estado por evento y destinatario para deduplicar reintentos. Los registros guardados en Rastragua siguen disponibles si WhatsApp falla. Un ID de mensaje confirma que el proveedor aceptó el envío. La confirmación de entrega al dispositivo llega por el evento de estado de WhatsApp. [Eventos de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview)

## Memoria, voz y clima de Surco

La web de práctica usa el stack RastraguaSurcoWeb. AgentCore Memory conserva eventos de texto durante siete días. Cada evento incluye hasta 600 caracteres de la pregunta y 600 de la respuesta. El identificador se deriva del cliente, la IP y la sesión. Si cambia alguno, se separan los historiales. La Lambda recupera hasta tres pares de mensajes y usa el hilo del navegador cuando la memoria está indisponible. El audio se procesa para la transcripción y no se guarda en Memory.

En **Conversar por voz**, habla hasta 15 segundos por turno. Una pausa de unos 700 ms envía el audio. El micrófono se cierra mientras se procesa y reproduce la respuesta de ElevenLabs. Terminar la conversación, ocultar la pestaña o cerrar el panel detiene el ciclo. Para editar antes de enviar, usa el botón de micrófono individual.

La zona predeterminada es Chiclayo, Perú. Puedes elegir tu ubicación o preguntar por Chiclayo o Lambayeque de forma explícita. La Lambda consulta [Open-Meteo](https://open-meteo.com/) para la demo no comercial y conserva el resultado hasta diez minutos por instancia. Incluye condiciones actuales y tres días de pronóstico. Los datos meteorológicos son estimaciones y se mantienen separados del escenario simulado. [Datos bajo licencia CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Al publicar, comprueba dos turnos sin pulsar Enviar, una pregunta sobre la temperatura con fecha y fuente, y la recuperación de un dato después de recargar el mismo navegador. El proveedor de voz usa su propia cuota. Los despliegues de GitHub Actions publican la web. El backend se actualiza por separado con CDK.

### Avisos de lluvia y aplicación instalable

En la consola y en Reportar, el panel de lluvia muestra la mayor probabilidad horaria para las próximas seis franjas. El nivel es leve de 50 a 79 % y alto de 80 a 100 %. La probabilidad no mide intensidad. La previsión se actualiza cada 15 minutos mientras la página está visible. **Usar ubicación** solicita permiso para una lectura puntual y guarda la zona redondeada a 0,01° en este navegador. **Ver mapa** abre OpenStreetMap en esa zona. La previsión usa [Open-Meteo para uso no comercial](https://open-meteo.com/en/pricing).

Usa **Instalar app** en Configuración o en el panel de lluvia. En iPhone, agrega la web a inicio y ábrela desde su icono antes de activar los avisos. El service worker almacena recursos estáticos y ofrece una página de reconexión. El chat, el pronóstico y los reportes requieren conexión.

**Activar avisos** solicita permiso de notificaciones. El endpoint POST /v1/rain del stack RastraguaSurcoWeb registra la suscripción Web Push y la zona en DynamoDB durante 90 días. El botón **Desactivar avisos** elimina la suscripción. Secrets Manager guarda la semilla privada de VAPID. EventBridge ejecuta una Lambda cada 30 minutos que agrupa las suscripciones por zona y rota hasta 120 zonas por ejecución. Antes de seis horas solo repite si sube el nivel. Elimina endpoints caducados (404 o 410). El navegador y su servicio de notificaciones determinan la entrega final.

Para verificar el despliegue revisa el estado de la regla RainEveryHalfHour, los conteos de la Lambda RainAlerts y las respuestas de /v1/rain. La acción config devuelve la clave pública para el navegador. El sitio debe coincidir con el origen HTTPS autorizado. Los créditos de AWS y la cuota de ElevenLabs se gestionan por separado.
