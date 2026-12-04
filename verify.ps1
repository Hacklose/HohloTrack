$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Invoke-Compose {
    & docker compose @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose command failed: $args" }
}
function Get-StatusCode([string]$Path) {
    $code = & curl.exe --silent --show-error --max-time 8 --output NUL --write-out '%{http_code}' "http://127.0.0.1:8000$Path"
    if ($LASTEXITCODE -ne 0) { return '000' }
    return [string]$code
}
function Assert-Status([string]$Path, [string]$Expected) {
    $actual = Get-StatusCode $Path
    if ($actual -ne $Expected) { throw "$Path expected HTTP $Expected, got $actual" }
    Write-Host "$Path -> $actual OK"
}
function Wait-Ready {
    for ($i = 0; $i -lt 30; $i++) {
        if ((Get-StatusCode '/health/ready') -eq '200') { return }
        Start-Sleep -Seconds 2
    }
    throw 'API/database readiness did not recover.'
}

Invoke-Compose config -q
Wait-Ready
Assert-Status '/health/live' '200'
Assert-Status '/health/ready' '200'
Invoke-Compose exec -T api python -m pytest -q -p no:cacheprovider
try {
    Invoke-Compose stop db
    Assert-Status '/health/live' '200'
    Assert-Status '/health/ready' '503'
} finally {
    Invoke-Compose start db
    Wait-Ready
}
Assert-Status '/health/live' '200'
Assert-Status '/health/ready' '200'
& curl.exe --fail --silent --show-error --max-time 10 --output contracts/openapi.json http://127.0.0.1:8000/openapi.json
if ($LASTEXITCODE -ne 0) { throw 'OpenAPI export failed.' }
Write-Host 'All stage 01 local acceptance checks passed.'
