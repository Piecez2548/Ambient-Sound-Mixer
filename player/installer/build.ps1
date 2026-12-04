# Builds the player and its installer. The version comes from player/Cargo.toml.
# Release: gh release create player-v<version> target\release\Ambient-Player-<version>-setup.exe --latest=false
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$ver = (Select-String -Path "$root\Cargo.toml" -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$env:Path += ";$env:USERPROFILE\.cargo\bin"
Push-Location $root
try {
    cmd /c "cargo build --release 2>&1"
    if ($LASTEXITCODE) { throw "cargo build failed" }
    $nsis = Get-ChildItem "$env:LOCALAPPDATA\tauri" -Recurse -Filter makensis.exe | Select-Object -First 1 -ExpandProperty FullName
    if (-not $nsis) { throw "makensis.exe not found (it comes with the Tauri CLI's NSIS download)" }
    Push-Location "$root\installer"
    & $nsis "/DVER=$ver" player.nsi | Select-Object -Last 1
    if ($LASTEXITCODE) { throw "makensis failed" }
    Pop-Location
    Write-Host "Built target\release\Ambient-Player-$ver-setup.exe"
} finally { Pop-Location }
