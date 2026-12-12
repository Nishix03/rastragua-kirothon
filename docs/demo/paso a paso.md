# Álvaro · Desplegar el modo presentación de Surco

Actualiza solo **RastraguaSurcoWeb** en **us-east-2**. El [script de despliegue](./desplegar-presentacion.ps1) prepara Lambda y AgentCore, conserva la voz de ElevenLabs, los orígenes, la tabla y el JWT configurados, y comprueba las cuotas públicas al terminar. La web se publica desde main. El stack del QR queda intacto.

## 1. Comprobar el saldo de ElevenLabs antes de desplegar

- [ ] Entra en [ElevenLabs](https://elevenlabs.io/app/subscription) con la cuenta del equipo y selecciona el espacio de trabajo que usa Surco. No copies la clave de la API.
- [ ] Revisa el saldo antes del evento y comprueba si la clave de Surco tiene un límite de gasto propio. Para la lectura automática, la clave de voz que ya usa Lambda debe poder consultar [GET /v1/user/subscription](https://elevenlabs.io/docs/api-reference/user/subscription/get). Conserva los permisos de voz. No hace falta añadir otra clave a la web.
- [ ] Confirma que el saldo cubre el ensayo y la presentación. Si es insuficiente o no puedes verificarlo, avisa a Iván y prepara el chat de texto como respaldo. Aumentar las cuotas en AWS no añade créditos a ElevenLabs.
- [ ] Después del ensayo de voz del paso 6, vuelve a consultar el saldo. Comunica a Iván cuánto queda y si funcionaron tanto la transcripción como la respuesta hablada.

### Preparar el despliegue

Usa PowerShell 7.4+, Git, Node.js 24, AWS CLI v2 y una copia limpia. Guarda el SHA del último despliegue estable. Si usas SSO, ejecuta `aws sso login --profile NOMBRE_DEL_PERFIL`. Desde la raíz ejecuta

```powershell
git fetch origin main
git switch --detach origin/main
pwsh -NoProfile -File "./docs/demo/desplegar-presentacion.ps1"
```

## 2. Confirmar el horario y revisar CDK

1. Introduce el perfil y los 12 dígitos de la cuenta autorizada. Escribe inicio y fin con fecha completa en hora peruana de 24 horas, por ejemplo `2026-12-15 09:00` y `2026-12-15 11:30`. Incluye el ensayo. El fin es exclusivo.
2. El script compila, prueba y muestra el diff. Espera la ruta POST de cuotas, los parámetros de horario, un secreto generado en Secrets Manager, permisos de lectura para ese secreto y BatchGetItem sobre la tabla de cuotas. Revisa los paquetes de Lambda y AgentCore. Detente ante borrados, sustituciones o permisos ajenos.
3. Revisa cuenta, región, SHA y horas impresas. Escribe `DESPLEGAR` y acepta los cambios de CDK revisados. Para preparar solo el diff usa `-SoloRevision`. El horario se pasa durante el deploy.
4. Espera **Horario y cuotas verificados**. Si el inicio es futuro debe indicar `False` hasta esa hora. Si la ruta aún no responde, comprueba el estado de CloudFormation y vuelve a consultar los saldos en la web. No vuelvas a desplegar a ciegas.

## 3. Habilitar al presentador

En CloudFormation abre **RastraguaSurcoWeb → Outputs → PresenterSecretArn**. Busca ese ARN en Secrets Manager y recupera el valor en privado. Comparte la clave únicamente con el presentador por un canal seguro. Evita mostrarla al proyectar, registrarla en Git o usar la clave de ElevenLabs. El secreto se reutiliza entre eventos. Rótalo si cambia el equipo autorizado.

En la [consola](https://main.d1w78scu5l2kjd.amplifyapp.com/#consola) abre **Configuración → Modo presentación**. Durante el evento ingresa la clave y verifica **Reserva habilitada**. El permiso permanece en memoria y depende de la pestaña, red y horario. Vuelve a entrar tras recargar o cambiar de red. Pulsa **Salir del modo presentador** al terminar.

### Verificar la consulta automática

Con el evento activo y la reserva habilitada, abre **Configuración → Modo presentación**. La sección **ElevenLabs** muestra el saldo incluido del plan, el consumo, el límite, la hora de consulta y la próxima renovación si el proveedor la informa. Se actualiza al entrar y cada 30 segundos con el panel visible. **Actualizar saldos** puede reutilizar una lectura de hasta 30 segundos. El público no recibe los datos del plan.

Contrasta la primera lectura con la cuenta de ElevenLabs. El panel avisa al consumir el 80 % y el 95 %. El saldo corresponde al plan compartido. El gasto adicional y los topes propios de la clave se revisan en ElevenLabs. Los créditos no equivalen a una cantidad fija de turnos de voz.

- **Sin acceso al saldo** indica que ElevenLabs rechazó la consulta. Verifica la vigencia y los permisos de lectura de la clave en el espacio de trabajo correcto.
- **Saldo no disponible** indica que falta la actualización de Lambda o que falló la lectura. Espera 30 segundos, vuelve a consultar y usa el panel de ElevenLabs si persiste. Las cuotas de Surco siguen disponibles si su ruta responde.

## 4. Vigilar la demo y terminar

Solicitudes diarias **por IP / globales**, con contadores compartidos por el público y presentadores durante el evento.

| Servicio | Habitual | Público del evento | Total con reserva |
| --- | --- | --- | --- |
| Chat | 120 / 400 | 800 / 2400 | 1000 / 3000 |
| Transcripción | 45 / 150 | 400 / 1200 | 500 / 1500 |
| Síntesis de voz | 60 / 200 | 400 / 1200 | 500 / 1500 |

El último 20 % queda reservado a presentadores. Un turno de voz puede consumir los tres servicios. Se aplica el menor saldo de red y global. El panel avisa al 80 % y 95 % de cada límite aplicable. Los saldos se actualizan tras las consultas y cada 30 segundos con el panel abierto. También puedes pulsar **Actualizar saldos**.

Los contadores diarios se renuevan a las 19:00 de Perú (00:00 UTC). Al finalizar se recupera automáticamente el saldo habitual del día. Cambiar el inicio crea otros contadores de evento. Para terminar antes, ejecuta el mismo script con `-Desactivar`. Comprueba **Cuotas habituales**.

Antes de presentar revisa créditos y concurrencia de ElevenLabs y capacidad de Bedrock. Las cuotas de Rastragua no garantizan disponibilidad externa. Cada ruta de conversación mantiene el límite de 1 solicitud por segundo con ráfaga de 3. Evita pruebas simultáneas y usa texto si falla el audio.

## 5. Opcional · Comprueba la firma y escucha un MP3

La prueba consume una consulta y una síntesis de la cuota de demo. Usa la misma red y el mismo UUID en ambas peticiones. El token dura cinco minutos y solo vale para el texto exacto. No hace falta escanear un QR ni programar visitas.

```powershell
$web = 'https://main.d1w78scu5l2kjd.amplifyapp.com'
$api = 'https://hd6kpsq945.execute-api.us-east-2.amazonaws.com'
$cabeceras = @{ Origin = $web; 'X-Surco-Client' = [guid]::NewGuid().ToString() }
$post = @{ Method = 'Post'; Headers = $cabeceras; ContentType = 'application/json; charset=utf-8' }
$base = "$api/v1/surco/demo"
$pregunta = @{ message = '¿Cómo uso la página?' } | ConvertTo-Json
$respuesta = Invoke-RestMethod @post -Uri "$base/chat" -Body $pregunta
if ($respuesta.projectInfo -ne $true -or $respuesta.text -notmatch 'Empieza en la cola' -or $respuesta.text -notmatch 'plano') { throw 'Revisa la versión de Lambda y el endpoint' }
if (!$respuesta.speechToken) { throw 'Falta la firma. Revisa ElevenLabs y Secrets Manager' }
$respuesta.text
$voz = @{ text = $respuesta.text; speechToken = $respuesta.speechToken } | ConvertTo-Json
$archivo = Join-Path ([IO.Path]::GetTempPath()) "surco-$([guid]::NewGuid()).mp3"
$audio = Invoke-WebRequest @post -Uri "$base/speech" -Body $voz -OutFile $archivo -PassThru
if ($audio.StatusCode -ne 200 -or $audio.Headers['Content-Type'] -notmatch 'audio/mpeg' -or (Get-Item $archivo).Length -eq 0) { throw 'Audio inválido' }
Write-Host "Abre el MP3 y escucha la voz de Surco en $archivo"
```

Abre el archivo y comprueba que se oye la voz masculina habitual y que explica cómo usar la cola y el plano. Un HTTP 200 por sí solo no confirma el timbre.

## 6. Prueba la conversación real

1. Abre la [demo](https://main.d1w78scu5l2kjd.amplifyapp.com/#consola) en una ventana privada. Entra a Surco, pulsa **Conversar por voz** y permite el micrófono. Las preguntas escritas sobre el proyecto se resuelven localmente y no prueban la voz de Lambda.
2. Haz una pregunta a la vez. Espera a que Surco termine de hablar antes de continuar.

| Pregunta hablada | Qué debes escuchar |
| --- | --- |
| ¿Cómo uso la página? | Cómo elegir una parcela en la cola y encontrarla en el plano. |
| ¿Quién te creó? | KiroLab USAT y los roles de Iván, Piero y Álvaro. |
| ¿Qué hora es? | Fecha y hora actual de Perú, incluso si el dispositivo usa otra zona. |
| ¿Qué servicios de AWS usan? | Amplify, API Gateway, Lambda, DynamoDB, AgentCore y Bedrock, con sus funciones. |
| ¿Cómo hacen las predicciones de lluvia? | Explicación de Open-Meteo sin solicitar un pronóstico. |

3. Repite al menos una pregunta en el celular y otra en PC. Confirma que la voz se mantiene, que el texto coincide y que no aparecen inspecciones ni cambios de parcela. Para probar el pronóstico por separado, pide «¿Lloverá mañana?».

### Lectura de reportes

En una sesión de prueba nueva, abre el QR de la parcela 03 y envía un reporte con el nombre ficticio «Ana Ejemplo». Cuando aparezca en la ficha, pregunta en voz alta «¿Quién reportó en la parcela tres?». Comprueba que diga el nombre y la parcela sin leer el UUID. En otra sesión vacía no debe mencionar a Ana. Cada parcela conserva el reporte vigente más reciente.

La lectura en voz alta envía el texto al servicio de síntesis de ElevenLabs. Usa datos ficticios y evita reproducir datos personales en público. Las respuestas con nombres se excluyen del historial enviado a Bedrock.

### Preguntas abiertas

Pregunta «¿Qué diferencia hay entre AWS Lambda y Bedrock en Rastragua?» y luego «¿Por qué hacen falta los dos?». Debe distinguir las reglas de la API de la conversación con el modelo y mantener el contexto. Prueba «¿Qué pasaría si programo la parcela 01?» sin confirmar nada. Verifica que explica el efecto sin iniciar una inspección. Si preguntas por el rendimiento real de un piloto que no se ha medido, debe indicar qué información falta.

## Si falla

- **Falta projectInfo.** Verifica el SHA, la URL y la función SurcoHandler. Si la web contesta por escrito, aún puede estar usando la respuesta local.
- **Hay texto pero falta speechToken.** Revisa el identificador de voz, la referencia al secreto y el permiso de lectura de la función. No imprimas el secreto.
- **Error 403 o firma inválida.** Comprueba el origen, mantén la misma red y repite el paso 5 completo. **Error 429.** Espera el intervalo de `Retry-After` antes de probar otra vez.
- **El MP3 funciona pero el navegador falla.** Comprueba permisos de micrófono y salida de audio. En la pestaña Red revisa los estados de `transcribe`, `chat` y `speech`. Para investigar en CloudWatch basta con el identificador de solicitud, sin copiar el cuerpo de las peticiones.
- **Regresión tras publicar.** Si CloudFormation está revirtiendo, espera a que termine y revisa sus eventos. Si el despliegue finalizó pero rompió el servicio, recupera en una copia limpia el SHA anterior conocido del stack, conserva los parámetros originales de CDK y repite la compilación, revisión del diff y despliegue con ese SHA. Para una versión anterior al PR 24 omite las comprobaciones de ese PR y valida una conversación que funcionaba antes. No borres el stack.

**Entrega a Iván.** Comunica el SHA, el estado de CloudFormation, si el MP3 usa la voz correcta y el resultado en PC y celular. Si algo falla, añade el paso, el código HTTP y el identificador de solicitud.
