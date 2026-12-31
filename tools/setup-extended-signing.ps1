# Run locally on the repo owner's Windows PC. Never send the secret or key through chat.
[CmdletBinding()]
param([string]$Keytool)
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'PhoneBoxExtendedSigning'
$secretFile = Join-Path $base 'github-secret.json'
$keystore = Join-Path $base 'extended-signing.p12'
New-Item -ItemType Directory -Path $base -Force | Out-Null

function Copy-Secret {
    $value = Get-Content -LiteralPath $secretFile -Raw
    Set-Clipboard -Value $value
    Write-Host 'Secret copied to clipboard. Paste into GitHub Actions secret PHONEBOX_EXTENDED_SIGNING.'
    Write-Host "Keep a secure offline backup of $base. Never share or commit these files."
    Write-Host 'Clear the clipboard after saving the secret on GitHub.'
}

if (Test-Path -LiteralPath $secretFile) {
    if (!(Test-Path -LiteralPath $keystore)) { throw 'Existing secret but missing keystore. Restore your backup, do not make a different key.' }
    Copy-Secret
    return
}
if (Test-Path -LiteralPath $keystore) { throw 'Existing keystore but missing secret. Restore your backup; refusing to rotate the key.' }

if (!$Keytool) {
    $found = Get-Command keytool.exe -ErrorAction SilentlyContinue
    if ($found) { $Keytool = $found.Source }
    elseif ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME 'bin\keytool.exe'))) { $Keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe' }
}
if (!$Keytool) {
    Write-Host 'Java keytool not found. Download a portable Temurin JDK 17 from https://adoptium.net/temurin/releases/?version=17, extract it, then run with -Keytool "C:\path\to\jdk\bin\keytool.exe".'
    throw 'Java JDK required once to generate the Android signing key.'
}
if (!(Test-Path -LiteralPath $Keytool -PathType Leaf)) { throw 'Invalid keytool path.' }

$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$password = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
$env:PHONEBOX_EXTENDED_KEY_PASSWORD = $password
try {
    & $Keytool -genkeypair -storetype PKCS12 -keystore $keystore -alias phonebox-extended -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=PhoneBox Extended' -storepass:env PHONEBOX_EXTENDED_KEY_PASSWORD -keypass:env PHONEBOX_EXTENDED_KEY_PASSWORD
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $keystore -PathType Leaf)) { throw 'Key generation failed.' }
    $bundle = @{ pkcs12 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($keystore)); password = $password } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($secretFile, $bundle, (New-Object Text.UTF8Encoding($false)))
}
finally {
    Remove-Item Env:\PHONEBOX_EXTENDED_KEY_PASSWORD -ErrorAction SilentlyContinue
    $password = $null
}
Copy-Secret
