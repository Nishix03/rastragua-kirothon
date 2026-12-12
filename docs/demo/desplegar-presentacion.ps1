#requires -Version 7.4
[CmdletBinding()]
param([switch]$Desactivar, [switch]$SoloRevision)

function Leer-HoraPeru([string]$etiqueta) {
  $valor = Read-Host "$etiqueta en Perú (yyyy-MM-dd HH:mm)"
  return [DateTimeOffset]::ParseExact("$valor -05:00", 'yyyy-MM-dd HH:mm zzz',
    [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds()
}

Push-Location (Join-Path $PSScriptRoot '../..')
try {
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
  $sha = git rev-parse HEAD
  if ($sha -ne (git rev-parse origin/main)) { throw 'Usa la versión actual de origin/main' }
  $inicio = $fin = 0
  if (!$Desactivar) {
    $inicio = Leer-HoraPeru 'Inicio'
    $fin = Leer-HoraPeru 'Fin'
    if ($inicio -ge $fin -or $fin -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) {
      throw 'El fin debe ser posterior al inicio y a la hora actual'
    }
  }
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

  Write-Host "Cuenta $cuenta · $region · $stack · $sha"
  if ($Desactivar) { Write-Host 'Desactivar la presentación' }
  else {
    foreach ($ms in @($inicio, $fin)) {
      Write-Host ([DateTimeOffset]::FromUnixTimeMilliseconds($ms).ToOffset([TimeSpan]::FromHours(-5)).ToString('yyyy-MM-dd HH:mm zzz'))
    }
  }
  if ($SoloRevision -or (Read-Host 'Tras revisar los cambios, escribe DESPLEGAR para publicar') -cne 'DESPLEGAR') { return }
  if ((git rev-parse HEAD) -ne $sha -or (git status --porcelain)) { throw 'Cambió el código durante la revisión' }
  Push-Location infra
  try {
    npm exec -- cdk deploy @cdk --parameters "PresentationStart=$inicio" --parameters "PresentationEnd=$fin"
  } finally { Pop-Location }
  $final = aws cloudformation describe-stacks @opciones --stack-name $stack --query 'Stacks[0]' --output json | ConvertFrom-Json
  if ($final.StackStatus -ne 'UPDATE_COMPLETE' -or 'PresenterSecretArn' -notin $final.Outputs.OutputKey) {
    throw 'Comprueba el estado y las salidas de CloudFormation'
  }
  $headers = @{ Origin = $web; 'X-Surco-Client' = [guid]::NewGuid().ToString() }
  $info = Invoke-RestMethod "$api/v1/surco/demo/quota" -Method Post -Headers $headers -ContentType 'application/json' -Body '{}'
  $activo = $inicio -le $info.now -and $info.now -lt $fin
  if ($null -eq $info.now -or $info.active -ne $activo -or [long]$info.start -ne $inicio -or [long]$info.end -ne $fin -or $info.presenter) {
    throw 'Lambda no confirmó el horario solicitado'
  }
  $esperado = if ($activo) { @{ chat=800; transcribe=400; speech=400 } } else { @{ chat=120; transcribe=45; speech=60 } }
  foreach ($ruta in $esperado.Keys) {
    $fila = @($info.quotas | Where-Object route -eq $ruta)
    if ($fila.Count -ne 1 -or $fila[0].ipLimit -ne $esperado[$ruta]) { throw "Saldo inesperado en $ruta" }
  }
  $info.quotas | Format-Table route, ipLeft, globalLeft
  Write-Host "Horario y cuotas verificados. Evento activo ahora $activo"
} finally { Pop-Location }
