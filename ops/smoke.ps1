#Requires -Version 7.0
<#
.SYNOPSIS
Verifies the published Rastragua demo and correlates two requests in CloudWatch.
.DESCRIPTION
The smoke test writes one synthetic inspection per run in a fresh demo session.
The inspection expires according to the API contract. Evidence defaults to a
temporary JSON file and contains public release and trace metadata.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri]$AmplifyUrl,
    [Parameter(Mandatory)][uri]$ApiBaseUrl,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$AwsProfile,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Region,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9._/#-]{1,512}$')][string]$ApiLogGroup,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9._/#-]{1,512}$')][string]$LambdaLogGroup,
    [ValidatePattern('^[0-9a-f]{40}$')][string]$Sha,
    [ValidatePattern('^[0-9]+$')][string]$JobId,
    [ValidateSet('SUCCEED')][string]$JobStatus,
    [string]$EvidencePath,
    [ValidateRange(1, 60)][int]$HttpTimeoutSeconds = 15,
    [ValidateRange(5, 600)][int]$LogTimeoutSeconds = 120
)

$ErrorActionPreference = 'Stop'

foreach ($url in @($AmplifyUrl, $ApiBaseUrl)) {
    if (!$url.IsAbsoluteUri -or $url.Scheme -ne 'https' -or $url.UserInfo -or $url.Query -or $url.Fragment) {
        throw 'AmplifyUrl and ApiBaseUrl must be absolute HTTPS URLs without credentials, query, or fragment.'
    }
}
if ($ApiBaseUrl.AbsolutePath.TrimEnd('/') -match '/v1$') {
    throw 'ApiBaseUrl must not include the /v1 suffix.'
}
if ($ApiLogGroup -ceq $LambdaLogGroup) {
    throw 'The API Gateway and Lambda log groups must be distinct.'
}
if (!(Get-Command aws -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'AWS CLI v2 is required for CloudWatch log verification.'
}

$origin = $AmplifyUrl.GetLeftPart([UriPartial]::Authority)
$apiBase = $ApiBaseUrl.AbsoluteUri.TrimEnd('/')
$startedAt = [DateTimeOffset]::UtcNow
if (!$EvidencePath) {
    $EvidencePath = Join-Path ([IO.Path]::GetTempPath()) "rastragua-smoke-$([guid]::NewGuid()).json"
}
$EvidencePath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($EvidencePath)
$evidenceDirectory = [IO.Path]::GetDirectoryName($EvidencePath)
$null = [IO.Directory]::CreateDirectory($evidenceDirectory)
$evidence = [ordered]@{
    checkedAt = $null
    sha = $Sha
    amplifyJobId = $JobId
    amplifyJobStatus = $JobStatus
    amplifyUrl = $AmplifyUrl.AbsoluteUri
    apiBaseUrl = $apiBase
    status = 'failed'
    checks = [ordered]@{}
    requestIds = [ordered]@{}
    cloudWatch = [ordered]@{}
}
$httpOptions = @{ TimeoutSec = $HttpTimeoutSeconds; MaximumRedirection = 0; SkipHttpErrorCheck = $true }
if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('OperationTimeoutSeconds')) {
    $httpOptions.OperationTimeoutSeconds = $HttpTimeoutSeconds
}

function Invoke-SmokeRequest($Check, $Uri, $Method, $Statuses, $Headers = @{}, $Body = $null) {
    $evidence.checks[$Check] = 'started'
    # Only reads and preflights are retried after a network failure; PUT stays single-shot here.
    $attempts = if ($Method -in @('Get', 'Options')) { 3 } else { 1 }
    $bodyOptions = @{}
    if ($null -ne $Body) { $bodyOptions = @{ Body = $Body; ContentType = 'application/json' } }
    for ($attempt = 1; ; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $Uri -Method $Method -Headers $Headers @bodyOptions @httpOptions
            break
        } catch {
            if ($attempt -ge $attempts) {
                throw "$Check did not return an HTTP response after $attempt attempt(s). Verify reachability, TLS, redirects and timeouts."
            }
            Start-Sleep -Seconds 2
        }
    }
    $evidence.checks[$Check] = [int]$response.StatusCode
    if ($response.StatusCode -notin $Statuses) {
        throw "$Check returned HTTP $($response.StatusCode), expected $($Statuses -join ' or ')."
    }
    $response
}

function Assert-AllowedOrigin($Check, $Response) {
    if (($Response.Headers['Access-Control-Allow-Origin'] -join ',').Trim() -cne $origin) {
        throw "$Check did not allow the exact Amplify origin."
    }
}

function Invoke-DemoApi($Check, $Path, $Method, $Status, $Body = $null) {
    $response = Invoke-SmokeRequest $Check "$apiBase$Path" $Method $Status @{ Origin = $origin } $Body
    Assert-AllowedOrigin $Check $response
    $exposedHeaders = $response.Headers['Access-Control-Expose-Headers'] -join ','
    if ($exposedHeaders -split '\s*,\s*' -notcontains 'X-Request-Id') {
        throw "$Check did not expose X-Request-Id through CORS."
    }
    $requestId = $response.Headers['X-Request-Id'] -join ','
    if ($requestId -cnotmatch '^[A-Za-z0-9_+=./-]{1,256}$') {
        throw "$Check did not return a valid X-Request-Id."
    }

    $json = @{ AsHashtable = $true }
    if ((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')) {
        $json.DateKind = 'String'
    }
    try {
        $data = ConvertFrom-Json @json -InputObject $response.Content
    } catch {
        throw "$Check did not return valid JSON."
    }
    if ($data -isnot [System.Collections.IDictionary]) {
        throw "$Check did not return a JSON object."
    }
    [pscustomobject]@{ data = $data; requestId = $requestId }
}

function Assert-Inspection($Check, $Inspection, $ParcelId, $CreatedAt) {
    if ($Inspection -isnot [System.Collections.IDictionary] -or
        $Inspection['parcelId'] -cne $ParcelId -or $Inspection['status'] -cne 'PROGRAMADA' -or
        $null -eq $Inspection['createdAt'] -or $Inspection['createdAt'] -cne $CreatedAt) {
        throw "$Check did not return the expected inspection."
    }
}

function Invoke-LogsCli($Operation, [string[]]$Arguments, [switch]$IgnoreError) {
    $PSNativeCommandUseErrorActionPreference = $false
    $result = & aws logs $Operation @Arguments --profile $AwsProfile --region $Region `
        --cli-connect-timeout 5 --cli-read-timeout 5 --no-cli-pager --no-cli-auto-prompt --output json 2>$null
    if ($LASTEXITCODE -ne 0) {
        if (!$IgnoreError) { throw "AWS Logs $Operation failed. Check the profile, region, and CloudWatch Logs permissions." }
        return
    }
    try {
        $result | ConvertFrom-Json
    } catch {
        if (!$IgnoreError) { throw "AWS Logs $Operation did not return valid JSON." }
    }
}

function Invoke-LogsCliWithRetry($Operation, [string[]]$Arguments, [Diagnostics.Stopwatch]$Clock) {
    while ($true) {
        try {
            return Invoke-LogsCli $Operation $Arguments
        } catch {
            if ($Clock.Elapsed.TotalSeconds -ge $LogTimeoutSeconds) { throw }
            Start-Sleep -Seconds 3
        }
    }
}

function Find-CloudWatchRequests($CreatedId, $InvalidId) {
    $idList = ConvertTo-Json -InputObject @($CreatedId, $InvalidId) -Compress
    $query = @(
        'parse @message ''"requestId":"*"'' as traceId'
        "| filter traceId in $idList"
        '| stats count(*) as matchingEvents by traceId, @log'
    ) -join "`n"
    $evidence.cloudWatch['query'] = $query
    $evidence.cloudWatch['matches'] = [ordered]@{
        created = [ordered]@{ apiGateway = $false; lambda = $false }
        invalidSession = [ordered]@{ apiGateway = $false; lambda = $false }
    }
    $queryFile = [IO.Path]::GetTempFileName()
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $queryId = $null
    $oldMaxAttempts = $env:AWS_MAX_ATTEMPTS
    $env:AWS_MAX_ATTEMPTS = '1'
    try {
        do {
            $request = @{
                logGroupNames = @($ApiLogGroup, $LambdaLogGroup)
                startTime = $startedAt.AddSeconds(-30).ToUnixTimeSeconds()
                endTime = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
                queryString = $query
            }
            [IO.File]::WriteAllText($queryFile, ($request | ConvertTo-Json -Compress))
            $startedQuery = Invoke-LogsCliWithRetry start-query @('--cli-input-json', "file://$queryFile") $clock
            $queryId = $startedQuery.queryId
            if (!$queryId) { throw 'CloudWatch Logs Insights did not return a query ID.' }

            do {
                $response = Invoke-LogsCliWithRetry get-query-results @('--query-id', $queryId) $clock
                if ($response.status -eq 'Complete') { break }
                if ($response.status -notin @('Scheduled', 'Running')) {
                    throw 'The CloudWatch Logs Insights query did not complete successfully.'
                }
                Start-Sleep -Seconds 1
            } while ($clock.Elapsed.TotalSeconds -lt $LogTimeoutSeconds)

            if ($response.status -ne 'Complete') { break }
            $queryId = $null
            foreach ($row in $response.results) {
                $fields = @{}
                foreach ($column in $row) { $fields[$column.field] = $column.value }
                $groupName = ($fields['@log'] -split ':', 2)[-1]
                $check = switch -CaseSensitive ($fields['traceId']) {
                    $CreatedId { 'created' }
                    $InvalidId { 'invalidSession' }
                }
                $source = switch -CaseSensitive ($groupName) {
                    $ApiLogGroup { 'apiGateway' }
                    $LambdaLogGroup { 'lambda' }
                }
                if ($check -and $source) { $evidence.cloudWatch.matches[$check][$source] = $true }
            }
            if ($false -notin $evidence.cloudWatch.matches.created.Values -and
                $false -notin $evidence.cloudWatch.matches.invalidSession.Values) {
                return
            }
            if ($clock.Elapsed.TotalSeconds -lt $LogTimeoutSeconds) { Start-Sleep -Seconds 3 }
        } while ($clock.Elapsed.TotalSeconds -lt $LogTimeoutSeconds)
        throw 'CloudWatch did not contain both request IDs in both log groups within the verification window.'
    } finally {
        try {
            if ($queryId) { $null = Invoke-LogsCli stop-query @('--query-id', $queryId) -IgnoreError }
        } finally {
            $env:AWS_MAX_ATTEMPTS = $oldMaxAttempts
            [IO.File]::Delete($queryFile)
        }
    }
}

try {
    $null = Invoke-SmokeRequest 'Amplify page' $AmplifyUrl Get 200
    $health = Invoke-DemoApi 'API health' '/health' Get 200
    if ($health.data['status'] -cne 'ok') { throw 'API health did not report ok.' }

    $scenario = Invoke-DemoApi 'Demo scenario' '/v1/scenario' Get 200
    $evidence.requestIds['scenario'] = $scenario.requestId
    $parcels = $scenario.data['parcels']
    if ($scenario.data['simulated'] -isnot [bool] -or !$scenario.data['simulated'] -or
        $parcels -isnot [array] -or $parcels.Count -eq 0) {
        throw 'The API did not return a simulated scenario with parcels.'
    }
    $parcelId = $parcels[0]['id']
    if ($parcelId -isnot [string] -or [string]::IsNullOrWhiteSpace($parcelId) -or $parcelId -in @('.', '..')) {
        throw 'The first parcel did not have a valid ID.'
    }

    $session = [guid]::NewGuid()
    $queuePath = "/v1/sessions/$session/inspections"
    $inspectionPath = "$queuePath/$([uri]::EscapeDataString($parcelId))"
    $preflight = Invoke-SmokeRequest 'Inspection preflight' "$apiBase$inspectionPath" Options @(200, 204) @{
        Origin = $origin
        'Access-Control-Request-Method' = 'PUT'
    }
    Assert-AllowedOrigin 'Inspection preflight' $preflight
    if (($preflight.Headers['Access-Control-Allow-Methods'] -join ',') -split '\s*,\s*' -cnotcontains 'PUT') {
        throw 'Inspection preflight did not allow PUT.'
    }

    $created = Invoke-DemoApi 'Create inspection' $inspectionPath Put 201
    $evidence.requestIds['created'] = $created.requestId
    $createdAt = $created.data['createdAt']
    Assert-Inspection 'Create inspection' $created.data $parcelId $createdAt
    if ($createdAt -is [datetime]) {
        $isUtc = $createdAt.Kind -eq [DateTimeKind]::Utc
    } else {
        $parsedDate = [DateTimeOffset]::MinValue
        $isUtc = $createdAt -cmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$' -and
            [DateTimeOffset]::TryParse($createdAt, [ref]$parsedDate)
    }
    if (!$isUtc) { throw 'Create inspection did not return an ISO 8601 UTC createdAt.' }

    $repeat = Invoke-DemoApi 'Repeat inspection' $inspectionPath Put 200
    Assert-Inspection 'Repeat inspection' $repeat.data $parcelId $createdAt
    $queue = Invoke-DemoApi 'Read inspection queue' $queuePath Get 200
    if ($queue.data['inspections'] -isnot [array] -or $queue.data['inspections'].Count -ne 1) {
        throw 'The session queue did not contain exactly one inspection.'
    }
    Assert-Inspection 'Read inspection queue' $queue.data['inspections'][0] $parcelId $createdAt

    $otherSession = [guid]::NewGuid()
    $empty = Invoke-DemoApi 'Read new session' "/v1/sessions/$otherSession/inspections" Get 200
    if ($empty.data['inspections'] -isnot [array] -or $empty.data['inspections'].Count -ne 0) {
        throw 'The new session queue was not empty.'
    }

    # Field report: the farmer reports the last parcel of the queue with all three signals.
    $reportedId = $parcels[-1]['id']
    $reportPath = "/v1/sessions/$session/reports/$([uri]::EscapeDataString($reportedId))"
    $reportPreflight = Invoke-SmokeRequest 'Report preflight' "$apiBase$reportPath" Options @(200, 204) @{
        Origin = $origin
        'Access-Control-Request-Method' = 'PUT'
        'Access-Control-Request-Headers' = 'content-type'
    }
    Assert-AllowedOrigin 'Report preflight' $reportPreflight
    if (($reportPreflight.Headers['Access-Control-Allow-Headers'] -join ',') -split '\s*,\s*' -notcontains 'content-type') {
        throw 'Report preflight did not allow the Content-Type header.'
    }
    $reportBody = '{"standingWater":true,"recentHeavyRain":true,"drainageLimited":true,"details":{"waterDays":"gt2","drainage":"broken","affected":"almostAll"}}'
    $report = Invoke-DemoApi 'Submit field report' $reportPath Put 200 $reportBody
    if ($report.data['parcelId'] -cne $reportedId -or $report.data['priority'] -cne 'ALTA' -or !$report.data['reportedAt'] -or
        $report.data['details'] -isnot [System.Collections.IDictionary] -or $report.data['details']['waterDays'] -cne 'gt2') {
        throw 'The field report did not return the reported parcel with priority ALTA and its details.'
    }
    $sessionScenario = Invoke-DemoApi 'Read session scenario' "/v1/sessions/$session/scenario" Get 200
    $reportedParcel = @($sessionScenario.data['parcels'] | Where-Object { $_['id'] -ceq $reportedId })
    if ($reportedParcel.Count -ne 1 -or $reportedParcel[0]['priority'] -cne 'ALTA' -or !$reportedParcel[0]['reportedAt']) {
        throw 'The session scenario did not apply the field report.'
    }
    # Same priority: the parcel with water for more than two days goes first.
    if ($sessionScenario.data['parcels'][0]['id'] -cne $reportedId) {
        throw 'The session scenario did not order the most severe report first.'
    }
    $queueAfterReport = Invoke-DemoApi 'Queue after report' $queuePath Get 200
    if ($queueAfterReport.data['inspections'].Count -ne 1) {
        throw 'The field report leaked into the inspection queue.'
    }
    $otherScenario = Invoke-DemoApi 'Read other session scenario' "/v1/sessions/$otherSession/scenario" Get 200
    if (@($otherScenario.data['parcels'] | Where-Object { $_.ContainsKey('reportedAt') }).Count -ne 0) {
        throw 'A field report leaked into another session.'
    }

    $invalid = Invoke-DemoApi 'Read invalid session' '/v1/sessions/not-a-uuid/inspections' Get 400
    $evidence.requestIds['invalidSession'] = $invalid.requestId
    if ($invalid.data['code'] -cne 'INVALID_SESSION' -or $invalid.data['requestId'] -cne $invalid.requestId -or
        $invalid.requestId -ceq $created.requestId) {
        throw 'The invalid session did not return INVALID_SESSION with its own matching request ID.'
    }

    Find-CloudWatchRequests $created.requestId $invalid.requestId
    $evidence.status = 'passed'
} finally {
    $evidence.checkedAt = [DateTimeOffset]::UtcNow.ToString('o')
    [IO.File]::WriteAllText($EvidencePath, ($evidence | ConvertTo-Json -Depth 8))
    Write-Verbose "Smoke evidence saved to $EvidencePath."
}

[pscustomobject]($evidence + @{ evidencePath = $EvidencePath })
