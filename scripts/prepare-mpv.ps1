param(
    [switch]$Slim,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$destDir = Join-Path $PSScriptRoot "..\src-tauri\resources"
$dest = Join-Path $destDir "mpv.exe"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null

if ((Test-Path $dest) -and -not $Force) {
    Write-Host "mpv.exe already present at $dest"
    exit 0
}

if ($Slim) {
    $url = "https://github.com/ej3mpl0/ejflix/releases/download/mpv-slim/mpv-slim-x86_64.7z"
    $tmp7z = Join-Path $env:TEMP "ejflix-mpv-slim.7z"
    $tmpDir = Join-Path $env:TEMP "ejflix-mpv-slim"
    Write-Host "Downloading slim mpv from $url"
    Invoke-WebRequest -Uri $url -OutFile $tmp7z
    if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
    7z x $tmp7z "-o$tmpDir" mpv.exe | Out-Null
    Move-Item (Join-Path $tmpDir "mpv.exe") $dest -Force
    Remove-Item $tmp7z, $tmpDir -Recurse -Force
    $mb = [math]::Round((Get-Item $dest).Length / 1MB, 2)
    Write-Host "Installed slim mpv.exe ($mb MB) -> $dest"
    exit 0
}

$source = $null
if (Test-Path -LiteralPath "C:\mpv\mpv.exe") {
    $source = "C:\mpv\mpv.exe"
} elseif ($env:EJFLIX_MPV -and (Test-Path -LiteralPath $env:EJFLIX_MPV)) {
    $source = $env:EJFLIX_MPV
}

if (-not $source) {
    Write-Error "mpv.exe not found. Install mpv to C:\mpv, set EJFLIX_MPV, or run with -Slim."
}

Copy-Item -LiteralPath $source -Destination $dest -Force
Write-Host "Copied $source -> $dest"
