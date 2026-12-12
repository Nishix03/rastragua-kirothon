#requires -Version 7.4
# Consulta pública de solo lectura. No envía claves ni consume un turno de voz.
[CmdletBinding()]
param([ValidateSet('Auto', 'Habitual', 'Evento')][string]$Esperado = 'Auto')

$ErrorActionPreference = 'Stop'
$headers = @{
  Origin = 'https://main.d1w78scu5l2kjd.amplifyapp.com'
  'X-Surco-Client' = [guid]::NewGuid().ToString()
}
$uri = 'https://hd6kpsq945.execute-api.us-east-2.amazonaws.com/v1/surco/demo/quota'
$data = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -Body '{}' -ContentType 'application/json' -TimeoutSec 15 -MaximumRedirection 0

if ($data.PSObject.Properties['elevenLabs'] -or $data.PSObject.Properties['token']) {
  throw 'El endpoint público devolvió campos exclusivos del presentador.'
}
if ($null -eq $data.now -or $data.presenter -ne $false -or @($data.quotas).Count -ne 3) {
  throw 'Respuesta inesperada para una consulta pública.'
}
# Al desactivar el evento, Lambda omite ambos campos en el JSON público.
if (($null -eq $data.start) -ne ($null -eq $data.end) -or
    ($null -ne $data.start -and ([long]$data.start -le 0 -or [long]$data.end -le [long]$data.start))) {
  throw 'El horario de presentación está incompleto o es inválido.'
}
$activo = [long]$data.start -le [long]$data.now -and [long]$data.now -lt [long]$data.end
$modo = if ($activo) { 'Evento' } else { 'Habitual' }
if ($data.active -ne $activo -or ($Esperado -ne 'Auto' -and $modo -ne $Esperado)) {
  throw "El estado no coincide con el horario o modo esperado ($Esperado). Revisa Configuración en la web."
}
$limites = if ($activo) {
  @{ chat = @(800, 2400); transcribe = @(400, 1200); speech = @(400, 1200) }
} else {
  @{ chat = @(120, 400); transcribe = @(45, 150); speech = @(60, 200) }
}
foreach ($ruta in 'chat', 'transcribe', 'speech') {
  $filas = @($data.quotas | Where-Object route -eq $ruta)
  $q = $filas[0]
  $red, $globalDiario = $limites[$ruta]
  if ($filas.Count -ne 1 -or $q.ipLimit -ne $red -or $q.globalLimit -ne $globalDiario -or
      $null -eq $q.ipLeft -or $null -eq $q.globalLeft -or $q.ipLeft -lt 0 -or $q.ipLeft -gt $red -or
      $q.globalLeft -lt 0 -or $q.globalLeft -gt $globalDiario -or
      $q.left -ne [math]::Min([long]$q.ipLeft, [long]$q.globalLeft)) {
    throw "Límites o saldos inesperados para $ruta."
  }
  $fraccion = [math]::Min($q.ipLeft / $red, $q.globalLeft / $globalDiario)
  $alerta = if ($fraccion -le 0.05) { 95 } elseif ($fraccion -le 0.20) { 80 } else { 0 }
  if ($q.alert -ne $alerta -or $q.resetAt -le $data.now) { throw "Revisa la alerta o el reinicio de $ruta." }
  [pscustomobject]@{
    Modo = $modo
    Servicio = $ruta
    Red = "$($q.ipLeft)/$red"
    Global = "$($q.globalLeft)/$globalDiario"
    Disponibles = $q.left
    Alerta = $alerta
    CambioPeru = [DateTimeOffset]::FromUnixTimeMilliseconds($q.resetAt).ToOffset([TimeSpan]::FromHours(-5)).ToString('yyyy-MM-dd HH:mm')
  }
}
