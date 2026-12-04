# Builds the player and its installer. The version comes from player/Cargo.toml.
# Release: gh release create player-v<version> target\release\Ambient-Player-<version>-setup.exe --latest=false
#
# Code signing (optional): set PLAYER_SIGN to the signtool arguments that pick your certificate,
# and everything shipped gets signed: ambient-player.exe, the installer and the uninstaller.
#   Certificate in the Windows store (Certum, Sectigo, ...):  $env:PLAYER_SIGN = '/sha1 <thumbprint>'
#   Azure Trusted Signing:  $env:PLAYER_SIGN = '/dlib <path>\Azure.CodeSigning.Dlib.dll /dmdf <path>\metadata.json'
# PLAYER_SIGN_TS overrides the timestamp server (default: Certum's, matching our certificate).
# Certum SimplySign: open SimplySign Desktop and log in first, then the certificate shows up
# in the Windows store and '/sha1 <thumbprint>' works.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$ver = (Select-String -Path "$root\Cargo.toml" -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$env:Path += ";$env:USERPROFILE\.cargo\bin"

$signCmd = $null
if ($env:PLAYER_SIGN) {
    $signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter signtool.exe |
        Where-Object FullName -match '\\x64\\' | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
    if (-not $signtool) { throw "signtool.exe not found (install the Windows SDK)" }
    $ts = if ($env:PLAYER_SIGN_TS) { $env:PLAYER_SIGN_TS } else { 'http://time.certum.pl' }
    # One small .cmd that NSIS can also call for the installer and uninstaller it writes.
    $signCmd = Join-Path $env:TEMP 'ambient-player-sign.cmd'
    Set-Content -Path $signCmd -Encoding ascii -Value "@`"$signtool`" sign /fd SHA256 /tr $ts /td SHA256 $env:PLAYER_SIGN %1"
}

Push-Location $root
try {
    cmd /c "cargo build --release 2>&1"
    if ($LASTEXITCODE) { throw "cargo build failed" }
    if ($signCmd) {
        cmd /c "`"$signCmd`" `"$root\target\release\ambient-player.exe`""
        if ($LASTEXITCODE) { throw "signing ambient-player.exe failed" }
    }
    $nsis = Get-ChildItem "$env:LOCALAPPDATA\tauri" -Recurse -Filter makensis.exe | Select-Object -First 1 -ExpandProperty FullName
    if (-not $nsis) { throw "makensis.exe not found (it comes with the Tauri CLI's NSIS download)" }
    $defs = @("/DVER=$ver")
    if ($signCmd) { $defs += "/DSIGN=$signCmd" }
    Push-Location "$root\installer"
    & $nsis @defs player.nsi | Select-Object -Last 1
    if ($LASTEXITCODE) { throw "makensis failed" }
    Pop-Location
    $out = "$root\target\release\Ambient-Player-$ver-setup.exe"
    if ($signCmd) {
        $sig = Get-AuthenticodeSignature $out
        Write-Host "Signature: $($sig.Status) ($($sig.SignerCertificate.Subject))"
    } else {
        Write-Host "Not signed (PLAYER_SIGN is not set)"
    }
    Write-Host "Built $out"
} finally { Pop-Location }
