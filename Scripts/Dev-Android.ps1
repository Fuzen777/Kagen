# Builds Kagen Dev (com.fuzen.kagen.dev) and installs it over USB beside the daily app, which it never touches.
[CmdletBinding()]
param(
    [switch]$Live,
    [string]$Device,
    [string]$Target = 'aarch64'
)

$ErrorActionPreference = 'Stop'
$devPackage = 'com.fuzen.kagen.dev'

. (Join-Path $PSScriptRoot 'Android-Common.ps1')
Initialize-AndroidEnvironment

$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb -PathType Leaf)) {
    throw "adb.exe not found at $adb"
}

$connected = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^(\S+)\s+device$' } | ForEach-Object { ($_ -split '\s+')[0] })
if ($Device) {
    if ($connected -notcontains $Device) { throw "Device $Device is not connected." }
} elseif ($connected.Count -eq 1) {
    $Device = $connected[0]
} elseif ($connected.Count -eq 0) {
    throw "No phone found. Connect it over USB, unlock it, and accept the USB debugging prompt."
} else {
    throw "Several devices are connected. Pass -Device with one of: $($connected -join ', ')"
}

$kagenDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'kagen'
$previousSerial = $env:ANDROID_SERIAL
$env:ANDROID_SERIAL = $Device
Push-Location $kagenDir
try {
    Sync-AndroidProject $kagenDir

    if ($Live) {
        # The phone reaches the dev server through the USB cable, so no Wi-Fi or firewall rule is needed.
        foreach ($port in 1420, 1421) {
            & $adb -s $Device reverse "tcp:$port" "tcp:$port" | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "adb reverse failed for port $port." }
        }
        Write-Host "Starting Kagen Dev with live reload. Press Ctrl+C to stop."
        & npx.cmd --no-install tauri android dev --host 127.0.0.1
        if ($LASTEXITCODE -ne 0) { throw "tauri android dev failed with exit code $LASTEXITCODE." }
        return
    }

    Write-Host "Building Kagen Dev ($Target)..."
    & npx.cmd --no-install tauri android build --apk --debug --target $Target
    if ($LASTEXITCODE -ne 0) { throw "tauri android build failed with exit code $LASTEXITCODE." }

    $apk = Join-Path $kagenDir 'src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk'
    if (-not (Test-Path -LiteralPath $apk -PathType Leaf)) { throw "Debug APK not found at $apk" }

    $aapt = Join-Path (Resolve-HighestVersionDir (Join-Path $env:ANDROID_HOME 'build-tools') 'aapt2.exe') 'aapt2.exe'
    $apkPackage = (& $aapt dump packagename $apk | Out-String).Trim()
    if ($apkPackage -ne $devPackage) {
        throw "Refusing to install: the APK is '$apkPackage', not '$devPackage', so it could replace the daily app."
    }

    Write-Host "Installing Kagen Dev on $Device..."
    & $adb -s $Device install -r $apk
    if ($LASTEXITCODE -ne 0) {
        throw "adb install failed with exit code $LASTEXITCODE. On Xiaomi phones, turn on 'Install via USB' in Developer Options and accept the prompt on the phone."
    }
    & $adb -s $Device shell am start -n "$devPackage/com.fuzen.kagen.MainActivity"
    if ($LASTEXITCODE -ne 0) { throw "Kagen Dev was installed but could not be opened." }
} finally {
    Pop-Location
    $env:ANDROID_SERIAL = $previousSerial
}
