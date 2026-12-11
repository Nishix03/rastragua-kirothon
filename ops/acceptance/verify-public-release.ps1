#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Verificación de solo lectura del despliegue público de Rastragua MVP.

.DESCRIPTION
    Comprueba que la URL de Amplify responde por HTTPS, que el endpoint de health
    de la API devuelve 200 con status=ok, y que el endpoint de scenario devuelve
    los datos esperados con simulated=true, parcelas y X-Request-Id.
    
    Envía el origen de Amplify al consultar el escenario y verifica que la respuesta
    admite CORS correctamente y expone X-Request-Id.
    
    Este script es de solo lectura (solo GET) y no requiere credenciales.

.PARAMETER AmplifyUrl
    URL completa de la aplicación desplegada en Amplify Hosting (ej: https://main.xxxxx.amplifyapp.com)

.PARAMETER ApiBaseUrl
    URL base de la API sin sufijo /v1 (ej: https://xxxxx.execute-api.us-east-2.amazonaws.com)

.PARAMETER TimeoutSeconds
    Tiempo de espera en segundos para cada petición HTTP (por defecto: 10)

.EXAMPLE
    .\verify-public-release.ps1 -AmplifyUrl "https://main.d1234.amplifyapp.com" -ApiBaseUrl "https://abc123.execute-api.us-east-2.amazonaws.com"

.EXAMPLE
    .\verify-public-release.ps1 -AmplifyUrl "https://main.d1234.amplifyapp.com" -ApiBaseUrl "https://abc123.execute-api.us-east-2.amazonaws.com" -TimeoutSeconds 15

.NOTES
    Autor: Álvaro (Rastragua - Reto 3)
    Versión: 1.0
    Fecha: 2026-12-11
    
    Este script forma parte del proceso de aceptación del MVP.
    Álvaro se encarga del despliegue y de probar las escrituras.
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, HelpMessage = "URL de Amplify Hosting")]
    [ValidateNotNullOrEmpty()]
    [string]$AmplifyUrl,

    [Parameter(Mandatory = $true, HelpMessage = "URL base de la API (sin /v1)")]
    [ValidateNotNullOrEmpty()]
    [string]$ApiBaseUrl,

    [Parameter(Mandatory = $false)]
    [ValidateRange(5, 60)]
    [int]$TimeoutSeconds = 10
)

# Configuración de colores para output
$script:SuccessColor = 'Green'
$script:ErrorColor = 'Red'
$script:InfoColor = 'Cyan'
$script:WarningColor = 'Yellow'

# Variables para recolectar evidencia
$script:TestResults = @()
$script:RequestId = $null

function Write-TestHeader {
    param([string]$Message)
    Write-Host "`n===================================================" -ForegroundColor $InfoColor
    Write-Host "  $Message" -ForegroundColor $InfoColor
    Write-Host "===================================================`n" -ForegroundColor $InfoColor
}

function Write-Success {
    param([string]$Message)
    Write-Host "✓ $Message" -ForegroundColor $SuccessColor
}

function Write-Failure {
    param([string]$Message)
    Write-Host "✗ $Message" -ForegroundColor $ErrorColor
}

function Write-InfoMessage {
    param([string]$Message)
    Write-Host "ℹ $Message" -ForegroundColor $InfoColor
}

function Add-TestResult {
    param(
        [string]$TestName,
        [bool]$Passed,
        [string]$Details = ""
    )
    
    $script:TestResults += [PSCustomObject]@{
        TestName = $TestName
        Passed   = $Passed
        Details  = $Details
        Time     = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    }
}

function Invoke-SafeWebRequest {
    param(
        [string]$Uri,
        [string]$Method = 'GET',
        [hashtable]$Headers = @{},
        [string]$TestName
    )
    
    try {
        $response = Invoke-WebRequest -Uri $Uri `
            -Method $Method `
            -Headers $Headers `
            -TimeoutSec $TimeoutSeconds `
            -UseBasicParsing `
            -ErrorAction Stop
        
        return @{
            Success      = $true
            Response     = $response
            StatusCode   = $response.StatusCode
            Headers      = $response.Headers
            Content      = $response.Content
            ErrorMessage = $null
        }
    }
    catch {
        $statusCode = $null
        if ($_.Exception.Response) {
            $statusCode = [int]$_.Exception.Response.StatusCode
        }
        
        return @{
            Success      = $false
            Response     = $null
            StatusCode   = $statusCode
            Headers      = $null
            Content      = $null
            ErrorMessage = $_.Exception.Message
        }
    }
}

function Test-AmplifyHttpsResponse {
    Write-TestHeader "TEST 1: Verificar que Amplify responde por HTTPS"
    
    # Validar que la URL es HTTPS
    if (-not $AmplifyUrl.StartsWith("https://")) {
        Write-Failure "La URL de Amplify debe usar HTTPS"
        Add-TestResult -TestName "Amplify HTTPS" -Passed $false -Details "URL no usa HTTPS: $AmplifyUrl"
        return $false
    }
    
    Write-InfoMessage "Consultando: $AmplifyUrl"
    
    $result = Invoke-SafeWebRequest -Uri $AmplifyUrl -TestName "Amplify HTTPS"
    
    if ($result.Success -and $result.StatusCode -eq 200) {
        Write-Success "Amplify responde correctamente (200 OK)"
        Write-InfoMessage "Content-Length: $($result.Response.Headers.'Content-Length')"
        Add-TestResult -TestName "Amplify HTTPS" -Passed $true -Details "Status: 200 OK"
        return $true
    }
    else {
        Write-Failure "Amplify no responde correctamente"
        Write-Failure "Error: $($result.ErrorMessage)"
        if ($result.StatusCode) {
            Write-Failure "Status Code: $($result.StatusCode)"
        }
        Add-TestResult -TestName "Amplify HTTPS" -Passed $false -Details "Error: $($result.ErrorMessage)"
        return $false
    }
}

function Test-ApiHealthEndpoint {
    Write-TestHeader "TEST 2: Verificar endpoint /health de la API"
    
    $healthUrl = "$ApiBaseUrl/health"
    Write-InfoMessage "Consultando: $healthUrl"
    
    $result = Invoke-SafeWebRequest -Uri $healthUrl -TestName "API Health"
    
    if (-not $result.Success) {
        Write-Failure "No se pudo conectar al endpoint de health"
        Write-Failure "Error: $($result.ErrorMessage)"
        Add-TestResult -TestName "API Health" -Passed $false -Details "Error: $($result.ErrorMessage)"
        return $false
    }
    
    if ($result.StatusCode -ne 200) {
        Write-Failure "Health endpoint no devolvió 200 (recibido: $($result.StatusCode))"
        Add-TestResult -TestName "API Health" -Passed $false -Details "Status: $($result.StatusCode)"
        return $false
    }
    
    Write-Success "Health endpoint responde con 200"
    
    # Verificar el contenido JSON
    try {
        $healthData = $result.Content | ConvertFrom-Json
        
        if ($healthData.status -eq "ok") {
            Write-Success "Health status es 'ok'"
            Add-TestResult -TestName "API Health" -Passed $true -Details "Status: 200, Body: {status:'ok'}"
            return $true
        }
        else {
            Write-Failure "Health status no es 'ok' (recibido: '$($healthData.status)')"
            Add-TestResult -TestName "API Health" -Passed $false -Details "Status incorrecto: $($healthData.status)"
            return $false
        }
    }
    catch {
        Write-Failure "No se pudo parsear la respuesta como JSON"
        Write-Failure "Error: $($_.Exception.Message)"
        Add-TestResult -TestName "API Health" -Passed $false -Details "Error parseando JSON"
        return $false
    }
}

function Test-ApiScenarioEndpoint {
    Write-TestHeader "TEST 3: Verificar endpoint /v1/scenario con CORS"
    
    $scenarioUrl = "$ApiBaseUrl/v1/scenario"
    Write-InfoMessage "Consultando: $scenarioUrl"
    
    # Preparar headers con Origin de Amplify
    $headers = @{
        'Origin' = $AmplifyUrl
    }
    
    Write-InfoMessage "Enviando Origin: $AmplifyUrl"
    
    $result = Invoke-SafeWebRequest -Uri $scenarioUrl -Headers $headers -TestName "API Scenario"
    
    if (-not $result.Success) {
        Write-Failure "No se pudo conectar al endpoint de scenario"
        Write-Failure "Error: $($result.ErrorMessage)"
        Add-TestResult -TestName "API Scenario" -Passed $false -Details "Error: $($result.ErrorMessage)"
        return $false
    }
    
    if ($result.StatusCode -ne 200) {
        Write-Failure "Scenario endpoint no devolvió 200 (recibido: $($result.StatusCode))"
        Add-TestResult -TestName "API Scenario" -Passed $false -Details "Status: $($result.StatusCode)"
        return $false
    }
    
    Write-Success "Scenario endpoint responde con 200"
    
    # Verificar X-Request-Id
    $requestIdHeader = $result.Headers['X-Request-Id']
    if ($requestIdHeader) {
        $script:RequestId = $requestIdHeader
        Write-Success "X-Request-Id presente: $requestIdHeader"
    }
    else {
        Write-Failure "X-Request-Id no está presente en la respuesta"
        Add-TestResult -TestName "API Scenario - X-Request-Id" -Passed $false -Details "Header X-Request-Id ausente"
        return $false
    }
    
    # Verificar CORS headers
    $accessControlAllowOrigin = $result.Headers['Access-Control-Allow-Origin']
    $accessControlExposeHeaders = $result.Headers['Access-Control-Expose-Headers']
    
    if ($accessControlAllowOrigin) {
        # Exigir el origen exacto de Amplify, NO aceptar '*'
        if ($accessControlAllowOrigin -eq $AmplifyUrl) {
            Write-Success "CORS Access-Control-Allow-Origin correcto: $accessControlAllowOrigin"
        }
        else {
            Write-Failure "CORS Access-Control-Allow-Origin no coincide con el origen de Amplify"
            Write-Failure "Esperado: $AmplifyUrl (exacto)"
            Write-Failure "Recibido: $accessControlAllowOrigin"
            if ($accessControlAllowOrigin -eq '*') {
                Write-Failure "No se acepta '*' - debe ser el origen exacto de Amplify"
            }
            Add-TestResult -TestName "API Scenario - CORS Origin" -Passed $false -Details "Origin no coincide: esperado=$AmplifyUrl, recibido=$accessControlAllowOrigin"
            return $false
        }
    }
    else {
        Write-Failure "Header Access-Control-Allow-Origin no está presente"
        Add-TestResult -TestName "API Scenario - CORS Origin" -Passed $false -Details "Header CORS ausente"
        return $false
    }
    
    if ($accessControlExposeHeaders) {
        # Validar nombre completo exacto 'X-Request-Id', no subcadenas
        # Dividir por comas y trimear espacios, luego buscar coincidencia exacta
        $exposedHeaders = $accessControlExposeHeaders -split ',' | ForEach-Object { $_.Trim() }
        if ($exposedHeaders -contains 'X-Request-Id') {
            Write-Success "X-Request-Id está expuesto en CORS (nombre completo exacto)"
        }
        else {
            Write-Failure "X-Request-Id no está en Access-Control-Expose-Headers (se requiere nombre completo exacto)"
            Write-Failure "Recibido: $accessControlExposeHeaders"
            Write-Failure "Headers expuestos: $($exposedHeaders -join ', ')"
            Add-TestResult -TestName "API Scenario - CORS Expose Headers" -Passed $false -Details "X-Request-Id no expuesto (exacto)"
            return $false
        }
    }
    else {
        Write-Failure "Header Access-Control-Expose-Headers no está presente"
        Add-TestResult -TestName "API Scenario - CORS Expose Headers" -Passed $false -Details "Header ausente"
        return $false
    }
    
    # Verificar el contenido JSON
    try {
        $scenarioData = $result.Content | ConvertFrom-Json
        
        # Verificar campos requeridos
        $requiredFields = @('scenarioId', 'name', 'simulated', 'parcels')
        $missingFields = @()
        
        foreach ($field in $requiredFields) {
            if (-not $scenarioData.PSObject.Properties[$field]) {
                $missingFields += $field
            }
        }
        
        if ($missingFields.Count -gt 0) {
            Write-Failure "Faltan campos requeridos: $($missingFields -join ', ')"
            Add-TestResult -TestName "API Scenario - Schema" -Passed $false -Details "Campos faltantes: $($missingFields -join ', ')"
            return $false
        }
        
        Write-Success "Todos los campos requeridos están presentes"
        
        # Verificar simulated=true
        if ($scenarioData.simulated -eq $true) {
            Write-Success "Campo 'simulated' es true"
        }
        else {
            Write-Failure "Campo 'simulated' no es true (recibido: $($scenarioData.simulated))"
            Add-TestResult -TestName "API Scenario - Simulated" -Passed $false -Details "simulated=$($scenarioData.simulated)"
            return $false
        }
        
        # Verificar que hay parcelas
        if ($scenarioData.parcels -and $scenarioData.parcels.Count -gt 0) {
            Write-Success "Escenario contiene $($scenarioData.parcels.Count) parcela(s)"
            
            # Verificar campos de la primera parcela
            $firstParcel = $scenarioData.parcels[0]
            $parcelRequiredFields = @('id', 'name', 'crop', 'observations', 'priority', 'reasons')
            $missingParcelFields = @()
            
            foreach ($field in $parcelRequiredFields) {
                if (-not $firstParcel.PSObject.Properties[$field]) {
                    $missingParcelFields += $field
                }
            }
            
            if ($missingParcelFields.Count -gt 0) {
                Write-Failure "Parcela sin campos requeridos: $($missingParcelFields -join ', ')"
                Add-TestResult -TestName "API Scenario - Parcel Schema" -Passed $false -Details "Campos faltantes en parcela"
                return $false
            }
            
            Write-Success "Estructura de parcela correcta (id: $($firstParcel.id), priority: $($firstParcel.priority))"
        }
        else {
            Write-Failure "No hay parcelas en el escenario"
            Add-TestResult -TestName "API Scenario - Parcels" -Passed $false -Details "Array de parcelas vacío"
            return $false
        }
        
        Add-TestResult -TestName "API Scenario" -Passed $true -Details "simulated=true, $($scenarioData.parcels.Count) parcelas, X-Request-Id=$script:RequestId"
        return $true
    }
    catch {
        Write-Failure "No se pudo parsear la respuesta como JSON"
        Write-Failure "Error: $($_.Exception.Message)"
        Add-TestResult -TestName "API Scenario - JSON Parse" -Passed $false -Details "Error parseando respuesta"
        return $false
    }
}

# ============================================================================
# EJECUCIÓN PRINCIPAL
# ============================================================================

Write-Host "`n"
Write-Host "╔════════════════════════════════════════════════════════════════╗" -ForegroundColor $InfoColor
Write-Host "║                                                                ║" -ForegroundColor $InfoColor
Write-Host "║           VERIFICACIÓN DE DESPLIEGUE PÚBLICO                   ║" -ForegroundColor $InfoColor
Write-Host "║              Rastragua MVP - Reto 3                            ║" -ForegroundColor $InfoColor
Write-Host "║                                                                ║" -ForegroundColor $InfoColor
Write-Host "╚════════════════════════════════════════════════════════════════╝" -ForegroundColor $InfoColor
Write-Host ""

Write-InfoMessage "Inicio de verificación: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
Write-InfoMessage "Amplify URL: $AmplifyUrl"
Write-InfoMessage "API Base URL: $ApiBaseUrl"
Write-InfoMessage "Timeout: $TimeoutSeconds segundos"

# Ejecutar tests
$test1 = Test-AmplifyHttpsResponse
$test2 = Test-ApiHealthEndpoint
$test3 = Test-ApiScenarioEndpoint

# ============================================================================
# RESUMEN DE RESULTADOS
# ============================================================================

Write-TestHeader "RESUMEN DE VERIFICACIÓN"

$passedTests = ($script:TestResults | Where-Object { $_.Passed }).Count
$totalTests = $script:TestResults.Count

Write-Host "`nTests ejecutados: $totalTests" -ForegroundColor $InfoColor
Write-Host "Tests exitosos: " -NoNewline
if ($passedTests -eq $totalTests) {
    Write-Host "$passedTests" -ForegroundColor $SuccessColor
}
else {
    Write-Host "$passedTests" -ForegroundColor $WarningColor
}
Write-Host "Tests fallidos: " -NoNewline
$failedTests = $totalTests - $passedTests
if ($failedTests -eq 0) {
    Write-Host "$failedTests`n" -ForegroundColor $SuccessColor
}
else {
    Write-Host "$failedTests`n" -ForegroundColor $ErrorColor
}

# Mostrar detalles de tests
Write-Host "Detalle de tests:" -ForegroundColor $InfoColor
Write-Host "─────────────────────────────────────────────────────────────────"
foreach ($test in $script:TestResults) {
    $status = if ($test.Passed) { "✓ PASS" } else { "✗ FAIL" }
    $color = if ($test.Passed) { $SuccessColor } else { $ErrorColor }
    
    Write-Host "  [$status] " -ForegroundColor $color -NoNewline
    Write-Host "$($test.TestName)" -ForegroundColor White
    if ($test.Details) {
        Write-Host "         $($test.Details)" -ForegroundColor Gray
    }
}
Write-Host "─────────────────────────────────────────────────────────────────`n"

# Información de CloudWatch
if ($script:RequestId) {
    Write-TestHeader "INFORMACIÓN PARA CLOUDWATCH"
    Write-InfoMessage "X-Request-Id capturado: $script:RequestId"
    Write-Host ""
    Write-Host "Para buscar este request en CloudWatch Logs Insights:" -ForegroundColor $InfoColor
    Write-Host ""
    Write-Host "  fields @timestamp, @message, requestId, routeKey, status" -ForegroundColor Gray
    Write-Host "  | filter requestId = ""$script:RequestId""" -ForegroundColor Gray
    Write-Host "  | sort @timestamp desc" -ForegroundColor Gray
    Write-Host ""
}

# Comando de ejecución para evidencia
Write-TestHeader "COMANDO EJECUTADO"
Write-Host ".\verify-public-release.ps1 ``" -ForegroundColor Gray
Write-Host "  -AmplifyUrl ""$AmplifyUrl"" ``" -ForegroundColor Gray
Write-Host "  -ApiBaseUrl ""$ApiBaseUrl""" -ForegroundColor Gray
Write-Host ""

# Resultado final
Write-TestHeader "RESULTADO FINAL"
if ($test1 -and $test2 -and $test3) {
    Write-Host "✓ VERIFICACIÓN EXITOSA" -ForegroundColor $SuccessColor
    Write-Host ""
    Write-Host "Todos los endpoints responden correctamente:" -ForegroundColor $SuccessColor
    Write-Host "  • Amplify HTTPS: OK (200)" -ForegroundColor $SuccessColor
    Write-Host "  • API Health: OK (200, status=ok)" -ForegroundColor $SuccessColor
    Write-Host "  • API Scenario: OK (200, simulated=true, parcelas presentes)" -ForegroundColor $SuccessColor
    Write-Host "  • CORS: Configurado correctamente" -ForegroundColor $SuccessColor
    Write-Host "  • X-Request-Id: Presente y expuesto" -ForegroundColor $SuccessColor
    Write-Host ""
    Write-InfoMessage "El despliegue público está listo para demo."
    Write-Host ""
    exit 0
}
else {
    Write-Host "✗ VERIFICACIÓN FALLIDA" -ForegroundColor $ErrorColor
    Write-Host ""
    Write-Host "Uno o más tests fallaron. Revisar detalles arriba." -ForegroundColor $ErrorColor
    Write-Host ""
    
    if (-not $test1) {
        Write-Host "  ✗ Amplify no responde correctamente" -ForegroundColor $ErrorColor
    }
    if (-not $test2) {
        Write-Host "  ✗ API Health tiene problemas" -ForegroundColor $ErrorColor
    }
    if (-not $test3) {
        Write-Host "  ✗ API Scenario o CORS tienen problemas" -ForegroundColor $ErrorColor
    }
    
    Write-Host ""
    Write-InfoMessage "Álvaro debe revisar el despliegue antes de la demo."
    Write-Host ""
    exit 1
}
