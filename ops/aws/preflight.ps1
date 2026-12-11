#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Profile,
    [Parameter(Mandatory)][ValidatePattern('^[a-z]{2}(?:-[a-z0-9]+)+-\d+$')][string]$Region,
    [ValidatePattern('^\d{12}$')][string]$ExpectedAccount,
    [switch]$SkipServiceProbes
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$aws = Get-Command aws -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (!$aws) { throw 'AWS CLI no está disponible en PATH. Instala AWS CLI v2 para verificar el acceso.' }

function Invoke-AwsCheck([string[]]$Arguments) {
    $output = & $aws.Source @Arguments --profile $Profile --region $Region --no-cli-pager `
        --cli-connect-timeout 10 --cli-read-timeout 15 --output json 2>&1
    $code = $LASTEXITCODE
    return @{ Code = $code; Text = ($output -join "`n") }
}

function Get-CheckStatus($Result) {
    if ($Result.Code -eq 0) { return 'Disponible' }
    if ($Result.Text -match 'AccessDenied|Unauthorized|not authorized') { return 'Acceso denegado' }
    return 'Sin verificar'
}

$identity = Invoke-AwsCheck @('sts', 'get-caller-identity', '--query', 'Account')
if ($identity.Code -ne 0) {
    throw 'STS no pudo confirmar la cuenta con el perfil y la región indicados. Revisa la sesión de AWS CLI y la conectividad.'
}
$account = $identity.Text | ConvertFrom-Json
if ($account -notmatch '^\d{12}$') { throw 'STS devolvió una cuenta con formato inesperado.' }
if ($ExpectedAccount -and $ExpectedAccount -ne $account) {
    throw 'El perfil resuelve a una cuenta distinta a la cuenta asignada para la demo.'
}

$toolkit = Invoke-AwsCheck @(
    'cloudformation', 'describe-stacks', '--stack-name', 'CDKToolkit', '--query',
    "Stacks[0].{Status:StackStatus,Version:Outputs[?OutputKey=='BootstrapVersion'].OutputValue | [0]}"
)
$bootstrap = switch (Get-CheckStatus $toolkit) {
    'Disponible' {
        $toolkitState = $toolkit.Text | ConvertFrom-Json
        if ($toolkitState.Status -in @('CREATE_COMPLETE', 'UPDATE_COMPLETE', 'UPDATE_ROLLBACK_COMPLETE', 'IMPORT_COMPLETE', 'IMPORT_ROLLBACK_COMPLETE') -and $toolkitState.Version -match '^\d+$') {
            'Preparado'
        } else {
            'Revisar estado o versión'
        }
    }
    'Sin verificar' {
        if ($toolkit.Text -match 'ValidationError.*(?:does not exist|not exist)') { 'Ausente' }
        else { 'Sin verificar' }
    }
    default { 'Sin verificar' }
}

$services = [ordered]@{}
if (!$SkipServiceProbes) {
    $checks = [ordered]@{
        CloudFormation = @('cloudformation', 'list-stacks', '--max-items', '1')
        ApiGateway = @('apigatewayv2', 'get-apis', '--max-items', '1')
        Lambda = @('lambda', 'list-functions', '--max-items', '1')
        DynamoDB = @('dynamodb', 'list-tables', '--max-items', '1')
        CloudWatchLogs = @('logs', 'describe-log-groups', '--max-items', '1')
        Amplify = @('amplify', 'list-apps', '--max-items', '1')
    }
    foreach ($service in $checks.Keys) {
        $services[$service] = Get-CheckStatus (Invoke-AwsCheck $checks[$service])
    }
}

[pscustomobject]@{
    Cuenta = $account
    Region = $Region
    ComprobadoUtc = [DateTimeOffset]::UtcNow.ToString('o')
    Bootstrap = $bootstrap
    VersionBootstrap = if ($bootstrap -eq 'Preparado') { $toolkitState.Version } else { $null }
    Lecturas = [pscustomobject]$services
}
