# Álvaro · Desplegar Surco y verificar la demo

El código de la API, el agente y la web está preparado. Para activar las herramientas del modelo despliega **RastraguaSurcoWeb** desde el SHA acordado de main. CDK empaqueta juntos el runtime de AgentCore y la Lambda de Surco. Actualizar únicamente el ZIP de la función deja el modelo anterior.

Amplify publica la web por separado. El stack **Rastragua** corresponde al QR. Si la prueba del apartado 2 ya pasa en AWS, basta con preparar las variables del apartado 1 y seguir con el 3 y el 4 para Surco.

| Qué quieres corregir | Stack en us-east-2 | Endpoint configurado en la web |
| --- | --- | --- |
| Nombre y UUID del reporte QR entre dispositivos | Rastragua | https://lfsakcpwlg.execute-api.us-east-2.amazonaws.com |
| Propuestas del modelo, pronóstico y voz firmada | RastraguaSurcoWeb | https://hd6kpsq945.execute-api.us-east-2.amazonaws.com |

## 1. Publicar la corrección QR disponible en main

1. Usa PowerShell 7.4+, el perfil autorizado de la demo y un checkout limpio del SHA aprobado de main. Coordina una sola ventana de despliegue. Anota el SHA anterior de cada stack, sus outputs, orígenes y parámetros activos. Compara los endpoints de arriba con los outputs y [el flujo de publicación](../../.github/workflows/amplify-main.yml).
2. Desde la raíz, sustituye los valores entre ángulos. Conserva **todos** los orígenes HTTPS permitidos, sin barra final. Compara la cuenta con el ID acordado fuera del repositorio. Detente ante errores o discrepancias.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$perfil = '<perfil-demo>'
$cuenta = '<12 dígitos>'
$region = 'us-east-2'
$origenes = @('https://main.d1w78scu5l2kjd.amplifyapp.com')
$sha = git rev-parse HEAD
if (git status --porcelain) { throw 'Checkout con cambios' }
$actual = aws sts get-caller-identity --profile $perfil --query Account --output text
if ($actual -ne $cuenta) { throw 'Cuenta inesperada' }
npm --prefix services/api ci
npm --prefix services/api run typecheck
npm --prefix services/api test
$params = @{
  Profile = $perfil
  Region = $region
  ExpectedAccount = $cuenta
  CommitSha = $sha
  AllowedOrigins = $origenes
}
./ops/aws/deploy-api.ps1 @params
```

3. Revisa el diff. El [script](../../ops/aws/deploy-api.ps1) instala, compila, sintetiza y revisa el stack Rastragua completo. Para el QR se espera actualizar el código de la API. Detente si aparecen reemplazos de tablas, pérdida de rutas, cambios inesperados en permisos o eliminación de otras integraciones.
4. Con el diff aprobado y el mismo SHA, ejecuta `./ops/aws/deploy-api.ps1 @params -Apply`. Este paso despliega sin otra confirmación interactiva. Espera UPDATE_COMPLETE y comprueba el endpoint.

## 2. Verificar el reporte sin tocar sesiones de presentación

Usa un nombre ficticio. Cualquier persona con el QR de sesión puede ver estos datos durante la vigencia del reporte de 24 horas. La web exige nombre completo y genera UUID v4. El servidor mantiene compatibilidad si falta el objeto entero. Consulta [el contrato](../../contracts/api-v1.md).

```powershell
$api = 'https://lfsakcpwlg.execute-api.us-east-2.amazonaws.com'
$sesion = [guid]::NewGuid().ToString()
$base = "$api/v1/sessions/$sesion"
$id = [guid]::NewGuid().ToString()
$body = @{
  standingWater = $true
  recentHeavyRain = $true
  drainageLimited = $false
  reporter = @{ name = 'Ana Prueba'; id = $id }
} | ConvertTo-Json
$put = Invoke-RestMethod "$base/reports/p03" -Method Put -ContentType 'application/json' -Body $body
$get = (Invoke-RestMethod "$base/scenario").parcels | Where-Object id -eq 'p03'
foreach ($r in @($put, $get)) {
  if ($r.reporter.id -ne $id -or $r.reporter.name -ne 'Ana Prueba') { throw 'Identidad incompleta' }
}
```

- Verifica que un UUID inválido devuelva 400 INVALID_REPORT y que el catálogo público `GET /v1/scenario` excluya reporter. Mantén nombre e ID fuera de logs, prompts y memoria del agente.
- Abre la consola en PC, escanea su QR desde el celular y registra un reporte ficticio. Comprueba el aviso con el mismo nombre e ID. Un guardado sin identidad puede indicar que la web reintentó con el formato antiguo. Revisa la primera respuesta del PUT.

## 3. Qué incluye esta versión

- El [runtime de AgentCore](../../services/surco-runtime/src/server.mjs) declara las herramientas `schedule`, `show` y `layers` para Nova. Solo produce propuestas. Las respuestas en texto libre nunca se interpretan como llamadas.
- El [handler de Surco](../../services/api/src/surco/handler.ts) y la web [validan cada propuesta](../../services/api/src/surco/actions.ts) según el [contrato](../../contracts/surco-actions-v1.md). Un ID inexistente invalida la lista. Se conservan el orden, los permisos por parcela y el PUT idempotente actual. No hace falta conceder al modelo permisos de escritura sobre las inspecciones.
- El chat y la voz por turnos muestran una opción para abrir una ficha o cambiar capas cuando el modelo las propone. Las órdenes directas reconocidas por la consola mantienen sus controles locales. La voz continua devuelve el control a la tarjeta para aprobar inspecciones.
- Una pregunta explícita de lluvia activa `forecast: true` en el chat. La Lambda calcula el parte con Open-Meteo y firma el texto para `/v1/surco/demo/speech`. Se usa el ID actual de la voz masculina de ElevenLabs. Conserva ese valor y comprueba que la voz coincide al escucharla. Si falta audio, la web puede mostrar el texto.
- Las autorizaciones de esta demo son interacciones de la web. El QR y el UUID del trabajador no acreditan identidad. Antes de usar datos de clientes reales o ejecutar transacciones desde el servidor, incorporar cuentas, roles por empresa y aprobaciones verificables de un solo uso.

## 4. Desplegar la Lambda y el runtime de Surco

Sigue [infra/README.md](../../infra/README.md) y [la configuración CDK](../../infra/bin/app.ts). Desde la raíz y en la sesión verificada del paso 1, recupera localmente los valores existentes de la tabla, ARN del secreto y voz. Conserva cualquier configuración JWT activa. Nunca pegues claves ni credenciales en Git.

```powershell
npm --prefix services/api ci
npm --prefix services/api test
npm --prefix services/api run build
npm --prefix services/surco-runtime ci
node --test services/surco-runtime/test/tools.test.mjs
npm --prefix services/surco-runtime run build
npm --prefix infra ci
$env:AWS_REGION = $region
$env:AWS_DEFAULT_REGION = $region
if (!$tablaExistente -or !$surcoSecretArn -or !$surcoVoiceId) { throw 'Faltan parámetros de la demo' }
$cdk = @('RastraguaSurcoWeb', '--profile', $perfil,
  '-c', 'surco=true', '-c', 'surcoDemo=true', '-c', 'surcoStandalone=true',
  '-c', "allowedOrigins=$($origenes -join ',')",
  '-c', "surcoInspectionsTableName=$tablaExistente",
  '-c', "elevenLabsSecretArn=$surcoSecretArn",
  '-c', "elevenLabsVoiceId=$surcoVoiceId")
if ($surcoJwtIssuer -or $surcoJwtAudience) {
  $cdk += @('-c', "surcoJwtIssuer=$surcoJwtIssuer", '-c', "surcoJwtAudience=$surcoJwtAudience")
}
Push-Location infra
try {
  npm exec -- cdk synth @cdk
  npm exec -- cdk diff @cdk
} finally { Pop-Location }
```

Revisa que el diff actualice los artefactos del agente y de la función, mantenga la tabla y los orígenes, y conserve las rutas privadas. Para aplicar desde la raíz después de revisar el diff, usa la misma sesión.

```powershell
Push-Location infra
try { npm exec -- cdk deploy @cdk } finally { Pop-Location }
```

## 5. Comprobar el despliegue

Comprueba que `SurcoApiBaseUrl` coincide con `PUBLIC_SURCO_API_BASE_URL` de Amplify. Prueba primero el agente desde la consola. En la pestaña Red del navegador, revisa la respuesta de `POST /v1/surco/demo/chat` al pedir «Organiza las visitas de campo para P03 y P01». Debe proponer ambas con `requiresConfirmation: true` en `suggestedActions`. Si el modelo pide aclaraciones, indica el orden y solicita la propuesta. Prueba también «Quisiera tener a la vista la ficha de P02» y «Me gustaría ver el plano sin la capa de lluvia». Las órdenes locales de varias inspecciones funcionan incluso con la Lambda anterior y por sí solas no demuestran que el agente se haya actualizado.

Pide «¿Lloverá mañana en Chiclayo?». Espera `forecast: true`, lugar, hora y firma si hay datos y voz disponibles. Al pulsar Escuchar se debe reproducir el mismo texto por `/speech`. Evita compartir las firmas en capturas o logs.

En sesiones nuevas, prueba en móvil y PC «manda a revisar tres parcelas». Antes del primer permiso debe haber cero PUT de inspección. Aprueba una, omite otra y cancela el resto. Comprueba una única alta con `GET /v1/sessions/{sessionId}/inspections`. Repite aprobando las tres y comprueba tres altas distintas. En voz, un «sí» solo aprueba la visible. Pide un pronóstico y compara la voz con la respuesta normal.

**Si falla** revisa eventos de CloudFormation y errores, duración y throttles de la Lambda en CloudWatch por hora y requestId. Espera a que finalice cualquier rollback automático. Si el stack quedó actualizado y hay regresión, recompila el SHA previo del stack afectado con sus parámetros anteriores, revisa el diff y redespliega. Conserva las tablas. Comparte con el equipo SHA, stack, hora, resultado y evidencia sin datos personales.
