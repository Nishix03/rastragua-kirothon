# Álvaro · Actualizar la demo y ampliar las acciones de Surco

La web ya puede preparar varias inspecciones, mostrar una parcela por turno y esperar cada permiso. Funciona con el PUT actual. El despliegue de Amplify desde main publica la web. Las dos API se actualizan por separado.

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

## 3. Ampliar Surco con Piero e Iván antes de desplegar el segundo stack

**Trabajo pendiente de implementación.** El [handler](../../services/api/src/surco/handler.ts) devuelve texto y metadatos de voz. El [cliente](../../apps/web/src/features/assistant/surco-api.ts) contempla una sugerencia individual. Volver a desplegar el mismo código no añade herramientas al modelo.

1. Piero acuerda con Iván un campo opcional `suggestedActions` en `POST /v1/surco/demo/chat`. Mantener el contrato individual para clientes anteriores y consumir solo una representación por respuesta. Ejemplo propuesto para «manda a revisar P03 y P01».

```json
{
  "text": "Primero revisamos P03 y después P01. Te pediré permiso para cada una.",
  "suggestedActions": [
    {"type":"SCHEDULE_INSPECTION","parcelId":"p03","requiresConfirmation":true},
    {"type":"SCHEDULE_INSPECTION","parcelId":"p01","requiresConfirmation":true}
  ]
}
```

2. En `services/surco-runtime` generar propuestas estructuradas y validar de nuevo en Lambda. Admitir únicamente acciones conocidas, IDs presentes en la sesión y parámetros válidos. Si hay ambigüedad, pedir aclaración. Conservar el orden explícito, quitar duplicados y excluir programadas. Para una cantidad sin lista usar la cola de prioridad. Para mostrar una parcela o activar capas, limitar los valores a los de la consola. Nunca ejecutar instrucciones extraídas del texto libre del modelo.
3. Iván conecta la lista validada al procedimiento de [AssistantDock](../../apps/web/src/features/assistant/AssistantDock.tsx). Cada permiso habilita un solo `PUT /v1/sessions/{sessionId}/inspections/{parcelId}` sin cuerpo. Esperar el resultado antes de avanzar. 201 crea y 200 indica repetición. Omitir o cancelar no envía solicitudes. El permiso actual se controla en la interfaz de demo. Si el servidor llega a ejecutar acciones, exigir identidad autenticada y una aprobación de un solo uso vinculada a sesión, acción, parcela y caducidad. El modelo solo propone.
4. Para pronósticos solicitados, generar en servidor el texto final con datos Open-Meteo, lugar y hora. Devolver ese mismo texto y `speechToken` a la web para `/v1/surco/demo/speech`. Usar el mismo cliente y la voz masculina configurada de ElevenLabs. Evitar reformular el pronóstico entre firma y reproducción o firmar texto arbitrario del cliente. Sin datos o audio, explicar la limitación. Una predicción nunca programa automáticamente.
5. Probar respuestas manipuladas, IDs inexistentes, duplicados, inyección en texto, doble clic, error parcial, token alterado y cuota agotada. Mantener las rutas privadas y los límites de la demo.

## 4. Publicar Surco solo tras validar los cambios anteriores

Sigue [infra/README.md](../../infra/README.md) y [la configuración CDK](../../infra/bin/app.ts). Desde la raíz y en la sesión verificada del paso 1, recupera localmente los valores existentes de la tabla, ARN del secreto y voz. Conserva cualquier configuración JWT activa. Nunca pegues claves ni credenciales en Git.

```powershell
npm --prefix services/api ci
npm --prefix services/api test
npm --prefix services/api run build
npm --prefix services/surco-runtime ci
npm --prefix services/surco-runtime run build
npm --prefix infra ci
$env:AWS_REGION = $region
$env:AWS_DEFAULT_REGION = $region
$cdk = @('RastraguaSurcoWeb', '--profile', $perfil,
  '-c', 'surco=true', '-c', 'surcoDemo=true', '-c', 'surcoStandalone=true',
  '-c', "allowedOrigins=$($origenes -join ',')",
  '-c', "surcoInspectionsTableName=$tablaExistente",
  '-c', "elevenLabsSecretArn=$surcoSecretArn",
  '-c', "elevenLabsVoiceId=$surcoVoiceId")
Push-Location infra
try {
  npm exec -- cdk synth @cdk
  npm exec -- cdk diff @cdk
  # Solo después de revisar el diff en esta misma carpeta:
  # npm exec -- cdk deploy @cdk
} finally { Pop-Location }
```

Verifica que SurcoApiBaseUrl siga apuntando al endpoint de Amplify. En sesiones nuevas, prueba en móvil y PC «manda a revisar tres parcelas». Antes del primer permiso debe haber cero PUT de inspección. Aprueba una, omite otra y cancela el resto. Comprueba una única alta con `GET /v1/sessions/{sessionId}/inspections`. Repite aprobando las tres y comprueba tres altas distintas. En voz, un «sí» solo aprueba la visible. Pide un pronóstico y compara la voz con la respuesta normal.

**Si falla** revisa eventos de CloudFormation y errores, duración y throttles de la Lambda en CloudWatch por hora y requestId. Espera a que finalice cualquier rollback automático. Si el stack quedó actualizado y hay regresión, recompila el SHA previo del stack afectado con sus parámetros anteriores, revisa el diff y redespliega. Conserva las tablas. Comparte con el equipo SHA, stack, hora, resultado y evidencia sin datos personales.
