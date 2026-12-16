#requires -Version 7.0
# Local EVE acceptance only. Run this in a dedicated PowerShell window.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$Host.UI.RawUI.WindowTitle = 'Glory Navy - SeAT 9.10 - Local EVE test'
if (-not $env:TEST_DATABASE_URL) {
    throw 'Set TEST_DATABASE_URL for a dedicated local PostgreSQL test database first.'
}
if (Test-Path -LiteralPath '.tools/go/bin/go.exe') {
    $env:PATH = "$(Join-Path $root '.tools/go/bin');$env:PATH"
}
$binDir = New-Item -ItemType Directory -Force -Path '.local/seat-910'
$exe = Join-Path $binDir.FullName 'eve-stage.test.exe'
Write-Host 'SeAT 9.10 | EVE login test on this computer only'
Write-Host 'Callback    http://127.0.0.1:5211/api/v1/eve/callback'
Write-Host 'Build in progress...'
& go test -c -o $exe ./internal/app
if ($LASTEXITCODE -ne 0) { throw 'Test build failed' }

$start = [System.Diagnostics.ProcessStartInfo]::new()
$start.FileName = $exe
$start.WorkingDirectory = Join-Path $root 'internal/app'
$start.UseShellExecute = $false
$start.Arguments = '-test.run ^TestMemberStage$ -test.v -test.timeout 4h15m'
$start.Environment['SEAT_MEMBER_STAGE'] = 'eve'
Write-Host 'Use a dedicated TEST application. Do not enter an EVE account password.'
$client = (Read-Host 'Test app Client ID').Trim()
if (-not $client) { throw 'Missing Client ID' }
$secret = Read-Host 'Test app Client Secret (hidden)' -AsSecureString
try {
    if ($secret.Length -eq 0) { throw 'Missing Client Secret' }
    $start.Environment['SEAT_STAGE_EVE_CLIENT_ID'] = $client
    $start.Environment['SEAT_STAGE_EVE_CLIENT_SECRET'] = [Net.NetworkCredential]::new('', $secret).Password
    $server = [System.Diagnostics.Process]::Start($start)
} finally {
    $secret.Dispose()
    $start.Environment.Clear()
    $client = $null
}
Write-Host 'When you see Member stage ready, open http://127.0.0.1:5211/login'
Write-Host 'Leave this window open. Ctrl+C stops the local test.'
$server.WaitForExit()
exit $server.ExitCode
