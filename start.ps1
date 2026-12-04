$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path -LiteralPath '.env')) {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    $template = Get-Content -LiteralPath '.env.example' -Raw
    $content = $template -replace '(?m)^POSTGRES_PASSWORD=\r?$', "POSTGRES_PASSWORD=$password"
    [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), $content, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host 'Created local .env (password not displayed).'
}
& docker compose config -q
if ($LASTEXITCODE -ne 0) { throw 'Compose configuration validation failed.' }
& docker compose up -d --build --wait --wait-timeout 180
if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed. See docker compose logs.' }
& docker compose ps
if ($LASTEXITCODE -ne 0) { throw 'Could not list services.' }
Write-Host 'API docs: http://127.0.0.1:8000/docs'
Write-Host 'Run verify.ps1 to verify actual PostgreSQL readiness and recovery.'
