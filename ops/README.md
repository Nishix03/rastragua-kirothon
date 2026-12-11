# Operación AWS

## 1. Comprobar la cuenta de demo

Ejecuta desde la raíz con PowerShell 7.4 o superior, AWS CLI v2, Node 24 y el perfil asignado por el evento. Usa una sesión autenticada por el mecanismo del equipo y confirma la cuenta de demo que te asignaron.

```powershell
aws configure list-profiles
aws configure get region --profile $awsProfile
$check = ./ops/aws/preflight.ps1 -Profile $awsProfile -Region $region -ExpectedAccount $account
$check | Select-Object Cuenta, Region, Bootstrap, VersionBootstrap
$check.Lecturas | Format-List
```

`preflight.ps1` consulta STS, CloudFormation, API Gateway, Lambda, DynamoDB, CloudWatch Logs y Amplify. Las lecturas que permite el perfil y el estado de `CDKToolkit` se pueden comprobar por separado. Los roles usados por CDK pueden tener otros permisos. `preflight.ps1` es de solo lectura. Si falta `CDKToolkit`, `./ops/aws/publish-demo.ps1 @target -Apply -Bootstrap` lo prepara en la cuenta y región confirmadas cuando las bases del evento permiten crearlo. [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) · [Bootstrap de AWS CDK](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html)

## 2. Preparar y publicar el SHA acordado

Acuerda con Piero e Iván el SHA que contiene el handler del contrato y el flujo web conectado a la API. Entra a un checkout limpio de ese SHA. Para el build automático, el propietario de GitHub vincula la app oficial de Amplify y habilita el acceso al repositorio. Guarda el `appId` y la rama con la configuración local del equipo. Para el plan manual, crea o reutiliza la app sin repositorio y su rama con `ensure-app.ps1`. Es idempotente y guarda `appId`, rama y origen en `.local/aws/amplify-app.json`.

```powershell
$app = ./ops/hosting/ensure-app.ps1 -Profile $awsProfile -Region $region
$appId = $app.appId
```

El build manual necesita Node 24 en el `PATH`, igual que `amplify.yml`. [Acceso de Amplify a GitHub](https://docs.aws.amazon.com/amplify/hosting/userguide/setting-up-GitHub-access.html) · [Hosting manual](https://docs.aws.amazon.com/amplify/hosting/userguide/manual-deploys.html)

```powershell
$sha = git rev-parse HEAD
$target = @{
    Profile = $awsProfile
    Region = $region
    ExpectedAccount = $account
    CommitSha = $sha
    AppId = $appId
    Branch = 'main'
    Mode = 'Git'
}
./ops/aws/publish-demo.ps1 @target
./ops/aws/publish-demo.ps1 @target -Apply
```

La primera ejecución identifica el dominio de la rama, compila el handler, sintetiza `Rastragua` con ese CORS y muestra `cdk diff`. Revisa los recursos nuevos y los reemplazos antes de ejecutar `-Apply`. La segunda ejecución repite la comprobación, aplica CDK y registra `ApiBaseUrl`, `GatewayLogGroup` y `LambdaLogGroup` en `.local/aws/outputs.json`. Si falta bootstrap y el evento lo permite, usa `-Apply -Bootstrap`. [AWS, cambios y reemplazos en `cdk diff`](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html)

En modo `Git`, la automatización mantiene las variables existentes de Amplify, configura `PUBLIC_API_BASE_URL` y `PUBLIC_DATA_MODE=live`, y espera un job exitoso para el SHA acordado. Si cambió la configuración, el job válido debe haber empezado con la nueva configuración. En modo `Manual`, fija `$target.Mode = 'Manual'` y el `AppId` de hosting manual. Se construye Astro desde el mismo SHA y se sube el contenido de `dist` con `index.html` en la raíz. Una vez aplicado el stack, la URL del backend y el origen de Amplify se validan con el smoke test. [Configuración del build en Amplify](https://docs.aws.amazon.com/amplify/hosting/userguide/build-settings.html)

Para consultar por separado el dominio o esperar un job del SHA acordado, usa `ops/hosting/amplify.ps1` con `-Action Info` o `-Action Wait`, `-Profile`, `-Region`, `-AppId` y `-Branch`. `Wait` recibe además `-CommitSha`.

## 3. Verificar y recuperar

```powershell
$outputs = (Get-Content .local/aws/outputs.json -Raw | ConvertFrom-Json).Rastragua
./ops/smoke.ps1 -AmplifyUrl $amplifyUrl -ApiBaseUrl $outputs.ApiBaseUrl `
    -AwsProfile $awsProfile -Region $region -ApiLogGroup $outputs.GatewayLogGroup `
    -LambdaLogGroup $outputs.LambdaLogGroup -Sha $sha -JobId $jobId -JobStatus $jobStatus `
    -EvidencePath .local/aws/smoke-latest.json
```

La comprobación cubre HTTPS, health, CORS, el escenario simulado, alta `201`, reintento `200` sin duplicado, una sesión nueva vacía y el `400` esperado. El alta y el error se correlacionan en ambos grupos de CloudWatch. Para buscar otra solicitud, abre la consulta guardada `Rastragua/trazas-por-requestId` en Logs Insights y añade `| filter traceId = "<X-Request-Id>"`. Las alarmas `Rastragua-API-5xx` y `Rastragua-Lambda-errores` se activan con un 5xx o un error de Lambda en 5 minutos. No tienen SNS; para avisos por correo hace falta una suscripción que alguien confirme. Pásale al equipo las URL, el SHA, el job y la hora de verificación. El encargo de Kiro IDE para la comprobación pública de solo lectura se reserva a `ops/acceptance/`. [CloudWatch Logs Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/AnalyzingLogData.html)

`publish-demo.ps1` actualiza `.local/aws/last-healthy.json` después de que el smoke termine con éxito. Si una publicación posterior falla, ese registro identifica el SHA y job sanos para coordinar la recuperación. Comprueba la compatibilidad de API y frontend antes de volver a publicar y ejecuta el smoke otra vez. Los archivos de `.local/` quedan fuera del repositorio.
