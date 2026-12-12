# Álvaro · Activar las nuevas respuestas de voz de Surco

**Objetivo.** Escuchar a Surco responder «¿Quién te creó?», «¿Qué hora es?» y «¿Qué servicios de AWS usa Rastragua?» con la voz masculina habitual. El [PR 24](https://github.com/Nishix03/rastragua-kirothon/pull/24) ya publicó la web. El despliegue del PR 24 ya se [verificó](./verificacion-voz-surco.md). Para activar las preguntas abiertas, la lectura de agricultores y la ayuda de la página, vuelve a actualizar la función `surco.handler` del stack **RastraguaSurcoWeb** en **us-east-2**.

Usa PowerShell 7.4 o superior, Node.js 24, Git, AWS CLI v2 y el perfil autorizado de la demo. Ejecuta los bloques en orden en la misma terminal. Los pasos 1 a 3 preparan y revisan el cambio. Solo el paso 4 despliega. Mantén la terminal privada. No compartas credenciales, tokens, ARN ni capturas de la configuración.

## 1. Verifica la cuenta y el código

Desde la raíz del repositorio, usa una copia limpia. Si el perfil usa SSO, inicia sesión con `aws sso login --profile NOMBRE_DEL_PERFIL`. Ten a mano el SHA del último despliegue funcional **del stack de Surco** para poder volver atrás.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$perfil = Read-Host 'Nombre del perfil AWS de la demo'
$cuenta = Read-Host 'ID de 12 dígitos de la cuenta acordada'
$stack = 'RastraguaSurcoWeb'
$region = 'us-east-2'
$env:AWS_REGION = $env:AWS_DEFAULT_REGION = $region
$opciones = @('--profile', $perfil, '--region', $region, '--no-cli-pager')
$actual = aws sts get-caller-identity @opciones --query Account --output text
if ($cuenta -notmatch '^\d{12}$' -or $actual -ne $cuenta) { throw 'Revisa la cuenta' }
if (git status --porcelain) { throw 'Usa una copia limpia del repositorio' }
git fetch origin main
git switch --detach origin/main
$sha = git rev-parse HEAD
git merge-base --is-ancestor 53f7b6446b0226f729950da162dc9340fb90e4ef HEAD
if (!(Test-Path services/api/src/surco/reporters.ts)) { throw 'Falta la versión que lee reportes' }
Write-Host "Versión a revisar $sha"
```

Si Git da error, detente. El último comando de Git verifica que la versión incluye el PR 24. Si hay commits posteriores, revisa también sus cambios antes de desplegar.

## 2. Recupera la configuración activa sin cambiar la voz

Este bloque lee los outputs del stack y solo los dos campos necesarios del entorno de la función. Conserva el orden de los orígenes, la tabla, la referencia al secreto de ElevenLabs, el identificador de voz y el JWT si está habilitado.

```powershell
$web = 'https://main.d1w78scu5l2kjd.amplifyapp.com'
$api = 'https://hd6kpsq945.execute-api.us-east-2.amazonaws.com'
$datos = aws cloudformation describe-stacks @opciones --stack-name $stack --query 'Stacks[0]' --output json | ConvertFrom-Json
if ($datos.StackStatus -notin @('CREATE_COMPLETE','UPDATE_COMPLETE','UPDATE_ROLLBACK_COMPLETE')) { throw 'Revisa el estado del stack' }
$out = @{}
foreach ($item in $datos.Outputs) { $out[$item.OutputKey] = $item.OutputValue }
if ($out.SurcoApiBaseUrl -ne $api -or $out.SurcoDemoEnabled -ne 'true') { throw 'Verifica la API pública y el modo demo' }
$fns = @(aws cloudformation list-stack-resources @opciones --stack-name $stack --query "StackResourceSummaries[?ResourceType=='AWS::Lambda::Function' && starts_with(LogicalResourceId, 'SurcoHandler')].PhysicalResourceId" --output json | ConvertFrom-Json | ForEach-Object { $_ })
if ($fns.Count -ne 1) { throw 'Identifica la función SurcoHandler en CloudFormation antes de continuar' }
$fn = $fns[0]
$cfg = aws lambda get-function-configuration @opciones --function-name $fn --query '{handler:Handler,tabla:Environment.Variables.INSPECTIONS_TABLE_NAME,origenes:Environment.Variables.SURCO_DEMO_ORIGINS,hash:CodeSha256}' --output json | ConvertFrom-Json
if ($cfg.handler -ne 'surco.handler' -or !$cfg.tabla -or $web -notin ($cfg.origenes -split ',')) { throw 'Función, tabla u origen inesperados' }
if (!$out.SurcoElevenLabsSecretArn -or !$out.SurcoElevenLabsVoiceId) { throw 'Falta la configuración de voz' }
$cdk = @($stack, '--profile', $perfil, '-c', 'surco=true', '-c', 'surcoStandalone=true', '-c', 'surcoDemo=true',
  '-c', "allowedOrigins=$($cfg.origenes)", '-c', "surcoInspectionsTableName=$($cfg.tabla)",
  '-c', "elevenLabsSecretArn=$($out.SurcoElevenLabsSecretArn)", '-c', "elevenLabsVoiceId=$($out.SurcoElevenLabsVoiceId)")
if ($out.SurcoJwtIssuer -or $out.SurcoJwtAudience) {
  if (!$out.SurcoJwtIssuer -or !$out.SurcoJwtAudience) { throw 'JWT incompleto' }
  $cdk += @('-c', "surcoJwtIssuer=$($out.SurcoJwtIssuer)", '-c', "surcoJwtAudience=$($out.SurcoJwtAudience)")
}
```

Si algún valor difiere, contrasta [el flujo de Amplify](../../.github/workflows/amplify-main.yml) con [la configuración CDK](../../infra/bin/app.ts). No inventes valores ni cambies la voz para pasar la comprobación.

## 3. Compila y revisa el cambio

```powershell
npm --prefix services/api ci
npm --prefix services/api run typecheck
npm --prefix services/api test -- surco
npm --prefix services/api run build
if (!(Select-String -Path services/api/dist/surco.cjs -SimpleMatch 'reporterAnswer' -Quiet)) { throw 'Falta la nueva respuesta en el paquete' }
npm --prefix services/surco-runtime ci
node --test services/surco-runtime/test/tools.test.mjs
npm --prefix services/surco-runtime run build
npm --prefix infra ci
Push-Location infra
try {
  npm exec -- cdk synth @cdk --quiet
  npm exec -- cdk diff @cdk
} finally { Pop-Location }
```

Busca el cambio en **Code** de **SurcoHandler** y el paquete del runtime de **AgentCore**. Deben actualizarse ambos para habilitar las preguntas abiertas. El stack también contiene el runtime, memoria y avisos de lluvia. Detente si hay sustituciones, borrados, permisos nuevos o cambios ajenos a lo acordado. Si no hay diferencias, pasa al paso 5. Para este cambio no necesitas ejecutar `deploy-api.ps1` ni desplegar el stack `Rastragua` del QR.

## 4. Publica solo el stack revisado

```powershell
if ((git rev-parse HEAD) -ne $sha -or (git status --porcelain)) { throw 'Cambió el código desde la revisión' }
Push-Location infra
try { npm exec -- cdk deploy @cdk } finally { Pop-Location }
$estado = aws cloudformation describe-stacks @opciones --stack-name $stack --query 'Stacks[0].StackStatus' --output text
if ($estado -ne 'UPDATE_COMPLETE') { throw "Revisa CloudFormation, estado $estado" }
$hash = aws lambda get-function-configuration @opciones --function-name $fn --query CodeSha256 --output text
if ($hash -eq $cfg.hash) { Write-Warning 'El código de Surco no cambió. Comprueba la respuesta real.' }
```

## 5. Comprueba la firma y escucha un MP3

La prueba consume una consulta y una síntesis de la cuota de demo. Usa la misma red y el mismo UUID en ambas peticiones. El token dura cinco minutos y solo vale para el texto exacto. No hace falta escanear un QR ni programar visitas.

```powershell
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

- **Falta projectInfo.** Verifica el SHA, la URL y la función del paso 2. Si la web contesta por escrito, aún puede estar usando la respuesta local.
- **Hay texto pero falta speechToken.** Revisa el identificador de voz, la referencia al secreto y el permiso de lectura de la función. No imprimas el secreto.
- **Error 403 o firma inválida.** Comprueba el origen, mantén la misma red y repite el paso 5 completo. **Error 429.** Espera el intervalo de `Retry-After` antes de probar otra vez.
- **El MP3 funciona pero el navegador falla.** Comprueba permisos de micrófono y salida de audio. En la pestaña Red revisa los estados de `transcribe`, `chat` y `speech`. Para investigar en CloudWatch basta con el identificador de solicitud, sin copiar el cuerpo de las peticiones.
- **Regresión tras publicar.** Si CloudFormation está revirtiendo, espera a que termine y revisa sus eventos. Si el despliegue finalizó pero rompió el servicio, recupera en una copia limpia el SHA anterior conocido del stack, conserva el contexto original del paso 2 y repite la compilación, revisión del diff y despliegue con ese SHA. Para una versión anterior al PR 24 omite las comprobaciones de ese PR y valida una conversación que funcionaba antes. No borres el stack.

**Entrega a Iván.** Comunica el SHA, el estado de CloudFormation, si el MP3 usa la voz correcta y el resultado en PC y celular. Si algo falla, añade el paso, el código HTTP y el identificador de solicitud.
