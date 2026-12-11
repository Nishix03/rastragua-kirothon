#Requires -Version 7.0
<#
.SYNOPSIS
Comprobación pública de solo lectura del despliegue de Rastragua.

.DESCRIPTION
Hace solo peticiones GET y no usa credenciales.

1. La página de Amplify responde 200 por HTTPS.
2. GET /health devuelve 200 y {"status":"ok"}.
3. GET /v1/scenario, enviado con el origen de Amplify, devuelve 200, un
   X-Request-Id, simulated=true (booleano) y al menos una parcela con los
   campos del contrato. La respuesta debe autorizar exactamente ese origen
   (no se acepta *) y exponer X-Request-Id como nombre completo en
   Access-Control-Expose-Headers.

El nombre del encabezado se compara sin distinguir mayúsculas, porque los
nombres de encabezados HTTP no distinguen mayúsculas y API Gateway puede
devolverlos en minúsculas. El origen sí se compara exacto.

Códigos de salida: 0 si todo pasa, 1 si falla alguna comprobación y 2 si los
parámetros no son válidos. El X-Request-Id del escenario se imprime con una
consulta de CloudWatch Logs Insights para buscarlo.

.PARAMETER AmplifyUrl
URL HTTPS de la app en Amplify Hosting. El origen CORS se deriva de ella
(esquema, host y puerto), así que una barra final no cambia el resultado.

.PARAMETER ApiBaseUrl
URL base de la API sin el sufijo /v1. Es el output ApiBaseUrl del stack.

.PARAMETER TimeoutSeconds
Tiempo máximo de cada petición, en segundos.

.EXAMPLE
pwsh -NoProfile -File ops/acceptance/verify-public-release.ps1 -AmplifyUrl $amplifyUrl -ApiBaseUrl $apiBaseUrl

.NOTES
Para probar el propio script sin red se admite http solo en localhost.
El entorno publicado siempre debe usar HTTPS.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri]$AmplifyUrl,
    [Parameter(Mandatory)][uri]$ApiBaseUrl,
    [ValidateRange(1, 60)][int]$TimeoutSeconds = 15
)

$ErrorActionPreference = 'Stop'

function Test-PublicUrl([uri]$Url) {
    if (-not $Url.IsAbsoluteUri -or $Url.UserInfo -or $Url.Query -or $Url.Fragment) {
        return $false
    }
    if ($Url.Scheme -eq 'https') {
        return $true
    }
    return ($Url.Scheme -eq 'http' -and $Url.IsLoopback)
}

foreach ($entry in @(@('AmplifyUrl', $AmplifyUrl), @('ApiBaseUrl', $ApiBaseUrl))) {
    if (-not (Test-PublicUrl $entry[1])) {
        [Console]::Error.WriteLine("$($entry[0]) debe ser una URL HTTPS absoluta sin credenciales, query ni fragmento.")
        exit 2
    }
}
if ($ApiBaseUrl.AbsolutePath.TrimEnd('/') -match '/v1$') {
    [Console]::Error.WriteLine('ApiBaseUrl no debe incluir el sufijo /v1.')
    exit 2
}

$origin = $AmplifyUrl.GetLeftPart([UriPartial]::Authority)
$pageUrl = $AmplifyUrl.AbsoluteUri
$apiBase = $ApiBaseUrl.AbsoluteUri.TrimEnd('/')
$startedAt = [DateTimeOffset]::UtcNow

$httpOptions = @{ TimeoutSec = $TimeoutSeconds; MaximumRedirection = 0; SkipHttpErrorCheck = $true }
if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('OperationTimeoutSeconds')) {
    $httpOptions.OperationTimeoutSeconds = $TimeoutSeconds
}

$results = [System.Collections.Generic.List[object]]::new()
$scenarioRequestId = $null

function Add-Result([string]$Check, [bool]$Passed, [string]$Detail) {
    $results.Add([pscustomobject]@{ Check = $Check; Passed = $Passed; Detail = $Detail })
    if ($Passed) {
        Write-Host "[OK]    $Check - $Detail" -ForegroundColor Green
    }
    else {
        Write-Host "[FALLO] $Check - $Detail" -ForegroundColor Red
    }
}

function Invoke-PublicGet([string]$Uri, [hashtable]$Headers = @{}) {
    try {
        $response = Invoke-WebRequest -Uri $Uri -Method Get -Headers $Headers @httpOptions
        return @{ Response = $response; Error = $null }
    }
    catch {
        return @{ Response = $null; Error = $_.Exception.Message }
    }
}

function Get-HeaderValue($Response, [string]$Name) {
    $value = $Response.Headers[$Name]
    if ($null -eq $value) {
        return $null
    }
    return (@($value) -join ',').Trim()
}

function ConvertFrom-JsonBody($Response) {
    $content = $Response.Content
    if ($content -is [byte[]]) {
        $content = [Text.Encoding]::UTF8.GetString($content)
    }
    try {
        return ($content | ConvertFrom-Json -AsHashtable)
    }
    catch {
        return $null
    }
}

Write-Host "Comprobación pública de Rastragua ($($startedAt.ToString('u')))"
Write-Host "Página:   $pageUrl"
Write-Host "API base: $apiBase"
Write-Host "Origen:   $origin"
if ($AmplifyUrl.Scheme -eq 'http' -or $ApiBaseUrl.Scheme -eq 'http') {
    Write-Warning 'Modo de prueba local con http en localhost. El entorno publicado debe usar HTTPS.'
}
Write-Host ''

# 1. Página de Amplify
$page = Invoke-PublicGet $pageUrl
if ($page.Error) {
    Add-Result 'Página HTTPS' $false "sin respuesta HTTP: $($page.Error)"
}
elseif ([int]$page.Response.StatusCode -ne 200) {
    Add-Result 'Página HTTPS' $false "HTTP $([int]$page.Response.StatusCode), se esperaba 200"
}
else {
    Add-Result 'Página HTTPS' $true 'HTTP 200'
}

# 2. GET /health
$health = Invoke-PublicGet "$apiBase/health"
if ($health.Error) {
    Add-Result 'GET /health' $false "sin respuesta HTTP: $($health.Error)"
}
else {
    $healthStatus = [int]$health.Response.StatusCode
    $healthBody = ConvertFrom-JsonBody $health.Response
    if ($healthStatus -ne 200) {
        Add-Result 'GET /health' $false "HTTP $healthStatus, se esperaba 200"
    }
    elseif ($healthBody -isnot [hashtable] -or $healthBody['status'] -cne 'ok') {
        Add-Result 'GET /health' $false 'HTTP 200 pero el cuerpo no es {"status":"ok"}'
    }
    else {
        Add-Result 'GET /health' $true 'HTTP 200, status=ok'
    }
}

# 3. GET /v1/scenario con el origen de Amplify
$scenario = Invoke-PublicGet "$apiBase/v1/scenario" @{ Origin = $origin }
if ($scenario.Error) {
    Add-Result 'GET /v1/scenario' $false "sin respuesta HTTP: $($scenario.Error)"
}
else {
    $response = $scenario.Response
    $scenarioStatus = [int]$response.StatusCode
    Add-Result 'GET /v1/scenario' ($scenarioStatus -eq 200) "HTTP $scenarioStatus"

    $requestId = Get-HeaderValue $response 'X-Request-Id'
    if ($requestId -and $requestId -cmatch '^[A-Za-z0-9_+=./-]{1,256}$') {
        $scenarioRequestId = $requestId
        Add-Result 'X-Request-Id' $true $requestId
    }
    else {
        Add-Result 'X-Request-Id' $false 'ausente o con formato inválido'
    }

    $allowOrigin = Get-HeaderValue $response 'Access-Control-Allow-Origin'
    if ($allowOrigin -ceq $origin) {
        Add-Result 'CORS Allow-Origin' $true "origen exacto $origin"
    }
    elseif ($null -eq $allowOrigin) {
        Add-Result 'CORS Allow-Origin' $false "sin Access-Control-Allow-Origin para $origin"
    }
    elseif ($allowOrigin -eq '*') {
        Add-Result 'CORS Allow-Origin' $false "devuelve *, se exige el origen exacto $origin"
    }
    else {
        Add-Result 'CORS Allow-Origin' $false "devuelve '$allowOrigin', se esperaba '$origin'"
    }

    $exposeValue = Get-HeaderValue $response 'Access-Control-Expose-Headers'
    $exposed = @()
    if ($exposeValue) {
        $exposed = @($exposeValue -split '\s*,\s*' | Where-Object { $_ })
    }
    if ($exposed -contains 'X-Request-Id') {
        Add-Result 'CORS Expose-Headers' $true "incluye X-Request-Id ($exposeValue)"
    }
    elseif ($exposeValue) {
        Add-Result 'CORS Expose-Headers' $false "no incluye X-Request-Id como nombre completo ($exposeValue)"
    }
    else {
        Add-Result 'CORS Expose-Headers' $false 'sin Access-Control-Expose-Headers'
    }

    $body = ConvertFrom-JsonBody $response
    if ($body -isnot [hashtable]) {
        Add-Result 'Escenario simulado' $false 'el cuerpo no es un objeto JSON'
        Add-Result 'Parcelas' $false 'el cuerpo no es un objeto JSON'
    }
    else {
        if ($body['simulated'] -is [bool] -and $body['simulated']) {
            Add-Result 'Escenario simulado' $true 'simulated=true'
        }
        else {
            Add-Result 'Escenario simulado' $false "simulated debe ser el booleano true (recibido: $($body['simulated'] | ConvertTo-Json -Compress))"
        }

        $parcels = $body['parcels']
        $parcelFields = @('id', 'name', 'crop', 'observations', 'priority', 'reasons')
        if ($parcels -isnot [array] -or $parcels.Count -eq 0) {
            Add-Result 'Parcelas' $false 'parcels debe ser una lista con al menos una parcela'
        }
        else {
            $incomplete = @($parcels | Where-Object {
                    $parcel = $_
                    $parcel -isnot [hashtable] -or @($parcelFields | Where-Object { -not $parcel.ContainsKey($_) }).Count -gt 0
                })
            if ($incomplete.Count -gt 0) {
                Add-Result 'Parcelas' $false "$($incomplete.Count) de $($parcels.Count) parcelas sin los campos $($parcelFields -join ', ')"
            }
            else {
                Add-Result 'Parcelas' $true "$($parcels.Count) parcelas con los campos del contrato"
            }
        }
    }
}

$failed = @($results | Where-Object { -not $_.Passed })
Write-Host ''
Write-Host "Resultado: $($results.Count - $failed.Count) de $($results.Count) comprobaciones correctas."

if ($scenarioRequestId) {
    Write-Host ''
    Write-Host 'Consulta de CloudWatch Logs Insights (grupos de API Gateway y de Lambda):'
    Write-Host "fields @timestamp, @log, @message | filter @message like `"$scenarioRequestId`" | sort @timestamp asc"
}

if ($failed.Count -gt 0) {
    Write-Host 'Verificación fallida.' -ForegroundColor Red
    exit 1
}
Write-Host 'Verificación correcta.' -ForegroundColor Green
exit 0
