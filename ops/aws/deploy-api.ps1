#Requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Profile,
    [Parameter(Mandatory)][ValidatePattern('^[a-z]{2}(?:-[a-z0-9]+)+-\d+$')][string]$Region,
    [Parameter(Mandatory)][ValidatePattern('^\d{12}$')][string]$ExpectedAccount,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$CommitSha,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string[]]$AllowedOrigins,
    [switch]$Apply,
    [switch]$Bootstrap
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($Bootstrap -and !$Apply) { throw 'Usa -Bootstrap junto con -Apply solo si las bases permiten preparar la cuenta.' }

$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$api = Join-Path $root 'services/api'
$infra = Join-Path $root 'infra'
$outputs = Join-Path $root '.local/aws/outputs.json'
$stackName = 'Rastragua'
$npmName = if ($IsWindows) { 'npm.cmd' } else { 'npm' }
$npm = (Get-Command $npmName -CommandType Application -TotalCount 1).Source

function Invoke-Npm([string[]]$Arguments) {
    & $npm @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "npm $($Arguments -join ' ') terminó con código $LASTEXITCODE." }
}

function Get-DeployedFeatureContext {
    $PSNativeCommandUseErrorActionPreference = $false
    $aws = (Get-Command aws -CommandType Application -TotalCount 1).Source
    $response = & $aws cloudformation describe-stacks --stack-name $stackName `
        --profile $Profile --region $Region --query 'Stacks[0].Outputs' --output json --no-cli-pager 2>&1
    if ($LASTEXITCODE -ne 0) {
        if (($response -join "`n") -match 'ValidationError.*(?:does not exist|not exist)') { return }
        throw 'No se pudo leer la configuración desplegada de Rastragua con el perfil indicado.'
    }

    $deployed = @{}
    foreach ($entry in (($response -join "`n") | ConvertFrom-Json)) {
        if ($entry) { $deployed[$entry.OutputKey] = $entry.OutputValue }
    }
    if ($deployed.SurcoRuntimeArn) { '-c', 'surco=true' }
    if ($deployed.SurcoDemoEnabled -ceq 'true') { '-c', 'surcoDemo=true' }
    if ($deployed.WhatsAppTargetSecretArn) { '-c', 'whatsapp=true' }
    $settings = [ordered]@{
        elevenLabsSecretArn = 'SurcoElevenLabsSecretArn'
        elevenLabsVoiceId = 'SurcoElevenLabsVoiceId'
        surcoJwtIssuer = 'SurcoJwtIssuer'
        surcoJwtAudience = 'SurcoJwtAudience'
        whatsappTargetSecretArn = 'WhatsAppTargetSecretArn'
        whatsappProvider = 'WhatsAppProvider'
        whatsappPhoneNumberArn = 'WhatsAppPhoneNumberArn'
        whatsappMetaCredentialsSecretArn = 'WhatsAppMetaCredentialsSecretArn'
        whatsappTemplateName = 'WhatsAppTemplateName'
        whatsappTemplateLanguage = 'WhatsAppTemplateLanguage'
        whatsappMetaApiVersion = 'WhatsAppMetaApiVersion'
    }
    foreach ($setting in $settings.GetEnumerator()) {
        $value = $deployed[$setting.Value]
        if ($value) { '-c', "$($setting.Key)=$value" }
    }
}

$head = git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw "git rev-parse HEAD terminó con código $LASTEXITCODE." }
$head = "$head".Trim()
if ($head -ine $CommitSha) { throw 'El checkout debe estar en el SHA acordado antes de sintetizar o aplicar.' }
$dirty = git -C $root status --porcelain
if ($LASTEXITCODE -ne 0) { throw "git status terminó con código $LASTEXITCODE." }
if ($dirty) { throw 'El checkout tiene cambios. Compila desde un checkout limpio del SHA acordado.' }
foreach ($directory in @($api, $infra)) {
    if (!(Test-Path -LiteralPath (Join-Path $directory 'package-lock.json') -PathType Leaf)) {
        throw 'El SHA acordado debe incluir la API y CDK con sus package-lock.json.'
    }
}

$origins = foreach ($origin in $AllowedOrigins) {
    $url = [uri]$origin
    if (!$url.IsAbsoluteUri -or $url.Scheme -cne 'https' -or $url.UserInfo -or
        $url.GetLeftPart([UriPartial]::Authority) -cne $origin -or $origin -match '[,*]') {
        throw 'Cada origen debe ser HTTPS, sin ruta ni barra final.'
    }
    $origin
}

$target = & (Join-Path $PSScriptRoot 'preflight.ps1') -Profile $Profile -Region $Region `
    -ExpectedAccount $ExpectedAccount -SkipServiceProbes
if ($Apply -and $target.Bootstrap -eq 'Ausente' -and !$Bootstrap) {
    throw 'Falta CDKToolkit en la cuenta y región verificadas. Si las bases permiten crearlo, ejecuta con -Apply -Bootstrap.'
}
if ($Apply -and $target.Bootstrap -ne 'Preparado' -and !($Bootstrap -and $target.Bootstrap -eq 'Ausente')) {
    throw "El bootstrap de CDK está en estado '$($target.Bootstrap)'. -Apply requiere 'Preparado', o 'Ausente' junto con -Bootstrap. Comprueba CDKToolkit antes de aplicar."
}
$featureContext = @(Get-DeployedFeatureContext)
if ($featureContext -contains 'surco=true') {
    $runtime = Join-Path $root 'services/surco-runtime'
    if (!(Test-Path -LiteralPath (Join-Path $runtime 'package-lock.json') -PathType Leaf)) {
        throw 'Surco ya está publicado. Usa un SHA que incluya el runtime antes de actualizar el stack.'
    }
    Invoke-Npm @('--prefix', $runtime, 'ci')
    Invoke-Npm @('--prefix', $runtime, 'run', 'build')
}

Invoke-Npm @('--prefix', $api, 'ci')
Invoke-Npm @('--prefix', $api, 'run', 'build')
Invoke-Npm @('--prefix', $infra, 'ci')

$oldRegion = $env:AWS_REGION
$oldDefaultRegion = $env:AWS_DEFAULT_REGION
try {
    $env:AWS_REGION = $Region
    $env:AWS_DEFAULT_REGION = $Region
    Push-Location -LiteralPath $infra
    try {
        $common = @($stackName, '--profile', $Profile, '-c', "allowedOrigins=$($origins -join ',')") + $featureContext
        Invoke-Npm (@('exec', '--', 'cdk', 'synth') + $common + '--no-lookups')
        if ($Bootstrap -and $target.Bootstrap -eq 'Ausente') {
            Invoke-Npm @('exec', '--', 'cdk', 'bootstrap', "aws://$ExpectedAccount/$Region", '--profile', $Profile)
        }
        if (!$Apply) {
            Invoke-Npm (@('exec', '--', 'cdk', 'diff') + $common + @('--method', 'template'))
            return
        }
        Invoke-Npm (@('exec', '--', 'cdk', 'diff') + $common)

        New-Item -ItemType Directory -Path (Split-Path -Parent $outputs) -Force | Out-Null
        if (Test-Path -LiteralPath $outputs) { Remove-Item -LiteralPath $outputs -Force }
        # El diff de la ejecución sin -Apply es la revisión; -Apply confirma esos cambios sin TTY.
        Invoke-Npm (@('exec', '--', 'cdk', 'deploy') + $common + @('--outputs-file', $outputs, '--require-approval', 'never'))

        if (!(Test-Path -LiteralPath $outputs -PathType Leaf)) { throw 'cdk deploy no generó el archivo de salidas.' }
        $stack = (Get-Content -LiteralPath $outputs -Raw | ConvertFrom-Json).$stackName
        foreach ($key in @('ApiBaseUrl', 'GatewayLogGroup', 'LambdaLogGroup')) {
            if (!$stack.$key) { throw "El stack desplegado no devolvió la salida $key." }
        }
        [pscustomobject]@{
            CommitSha = $head
            ApiBaseUrl = $stack.ApiBaseUrl
            GatewayLogGroup = $stack.GatewayLogGroup
            LambdaLogGroup = $stack.LambdaLogGroup
            OutputsPath = $outputs
        }
    } finally {
        Pop-Location
    }
} finally {
    $env:AWS_REGION = $oldRegion
    $env:AWS_DEFAULT_REGION = $oldDefaultRegion
}
