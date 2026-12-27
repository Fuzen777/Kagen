# Builds, zipaligns, signs, and verifies Kagen's Android release APK outside gitignored Gradle files.
[CmdletBinding()]
param(
    [string]$Destination = 'D:\Apps\Fuzen\Kagen',
    [string]$EnvFile = "$env:USERPROFILE\.android\kagen-release.env",
    [switch]$Install,
    [string]$Target = 'aarch64'
)

$ErrorActionPreference = 'Stop'

function Read-KeyValueFile([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Missing Android signing config at $Path. Expected KAGEN_KEYSTORE_PATH, KAGEN_KEY_ALIAS, KAGEN_STORE_PASS, and KAGEN_KEY_PASS."
    }
    $map = @{}
    foreach ($rawLine in Get-Content -LiteralPath $Path -Encoding utf8) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) { continue }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $map[$key] = $val
    }
    return $map
}

function Resolve-HighestVersionDir([string]$Parent, [string]$RequiredFile = "") {
    if (-not (Test-Path -LiteralPath $Parent -PathType Container)) {
        throw "Directory not found: $Parent"
    }
    $candidates = Get-ChildItem -LiteralPath $Parent -Directory | Sort-Object {
        $v = $null
        if ([version]::TryParse(($_.Name -replace '-.*$', ''), [ref]$v)) { $v } else { [version]'0.0.0' }
    } -Descending
    foreach ($dir in $candidates) {
        if (-not $RequiredFile -or (Test-Path -LiteralPath (Join-Path $dir.FullName $RequiredFile) -PathType Leaf)) {
            return $dir.FullName
        }
    }
    throw "No matching version directory found under $Parent"
}

if (-not $env:ANDROID_HOME) {
    $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
}
if (-not $env:NDK_HOME) {
    $env:NDK_HOME = Resolve-HighestVersionDir (Join-Path $env:ANDROID_HOME 'ndk')
}
if (-not $env:JAVA_HOME) {
    $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
}

$buildTools = Resolve-HighestVersionDir (Join-Path $env:ANDROID_HOME 'build-tools') 'apksigner.bat'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$apksigner = Join-Path $buildTools 'apksigner.bat'
if (-not (Test-Path -LiteralPath $zipalign -PathType Leaf)) {
    throw "zipalign.exe not found in $buildTools"
}

$signing = Read-KeyValueFile $EnvFile
foreach ($required in 'KAGEN_KEYSTORE_PATH', 'KAGEN_KEY_ALIAS', 'KAGEN_STORE_PASS', 'KAGEN_KEY_PASS') {
    if (-not $signing.ContainsKey($required) -or -not $signing[$required]) {
        throw "Missing required key '$required' in $EnvFile"
    }
}
$keystorePath = $signing['KAGEN_KEYSTORE_PATH']
if (-not (Test-Path -LiteralPath $keystorePath -PathType Leaf)) {
    throw "Android keystore not found at $keystorePath"
}

$projectRoot = Split-Path $PSScriptRoot -Parent
$kagenDir = Join-Path $projectRoot 'kagen'
$version = (Get-Content -LiteralPath (Join-Path $kagenDir 'package.json') -Raw | ConvertFrom-Json).version
if (-not $version) {
    throw "Could not read version from kagen/package.json"
}

[void][IO.Directory]::CreateDirectory($Destination)
$alignedTmp = Join-Path ([IO.Path]::GetTempPath()) ("kagen-aligned-" + [guid]::NewGuid().ToString('N') + ".apk")
$signedVersioned = Join-Path $Destination "Kagen-$version-arm64.apk"
$signedLatest = Join-Path $Destination "Kagen-android.apk"
$prevStorePass = $env:KAGEN_STORE_PASS
$prevKeyPass = $env:KAGEN_KEY_PASS

try {
    Push-Location $kagenDir
    try {
        $genAndroid = Join-Path $kagenDir 'src-tauri\gen\android'
        if (-not (Test-Path -LiteralPath $genAndroid -PathType Container)) {
            Write-Host "Initializing Android project (gen/android)..."
            & npx.cmd --no-install tauri android init --ci
            if ($LASTEXITCODE -ne 0) {
                throw "tauri android init --ci failed with exit code $LASTEXITCODE."
            }
        }

        $iconsSrc = Join-Path $kagenDir 'src-tauri\icons\android'
        $resDst = Join-Path $genAndroid 'app\src\main\res'
        if ((Test-Path -LiteralPath $iconsSrc -PathType Container) -and (Test-Path -LiteralPath $resDst -PathType Container)) {
            Copy-Item -Path (Join-Path $iconsSrc '*') -Destination $resDst -Recurse -Force
        }

        $overlaySrc = Join-Path $kagenDir 'src-tauri\android-overlay'
        if (Test-Path -LiteralPath $overlaySrc -PathType Container) {
            Copy-Item -Path (Join-Path $overlaySrc '*') -Destination $genAndroid -Recurse -Force
        }

        Write-Host "Building Kagen v$version Android release APK ($Target)..."
        & npx.cmd tauri android build --apk --target $Target
        if ($LASTEXITCODE -ne 0) {
            throw "tauri android build failed with exit code $LASTEXITCODE."
        }
    } finally {
        Pop-Location
    }

    $releaseOut = Join-Path $kagenDir 'src-tauri\gen\android\app\build\outputs\apk\universal\release'
    $unsignedApk = Join-Path $releaseOut 'app-universal-release-unsigned.apk'
    if (-not (Test-Path -LiteralPath $unsignedApk -PathType Leaf)) {
        $unsignedApk = Join-Path $releaseOut 'app-universal-release.apk'
    }
    if (-not (Test-Path -LiteralPath $unsignedApk -PathType Leaf)) {
        throw "Release APK not found in $releaseOut"
    }

    Write-Host "Zipaligning APK..."
    & $zipalign -p -f 4 $unsignedApk $alignedTmp
    if ($LASTEXITCODE -ne 0) {
        throw "zipalign failed with exit code $LASTEXITCODE."
    }

    $env:KAGEN_STORE_PASS = $signing['KAGEN_STORE_PASS']
    $env:KAGEN_KEY_PASS = $signing['KAGEN_KEY_PASS']

    Write-Host "Signing APK into $signedVersioned..."
    & $apksigner sign `
        --ks $keystorePath `
        --ks-key-alias $signing['KAGEN_KEY_ALIAS'] `
        --ks-pass env:KAGEN_STORE_PASS `
        --key-pass env:KAGEN_KEY_PASS `
        --out $signedVersioned `
        $alignedTmp
    if ($LASTEXITCODE -ne 0) {
        throw "apksigner sign failed with exit code $LASTEXITCODE."
    }

    Write-Host "Verifying signed APK signature..."
    & $apksigner verify --print-certs $signedVersioned
    if ($LASTEXITCODE -ne 0) {
        throw "apksigner verify failed with exit code $LASTEXITCODE."
    }

    Copy-Item -LiteralPath $signedVersioned -Destination $signedLatest -Force
    Write-Host "Signed APK ready:"
    Write-Host "  $signedVersioned"
    Write-Host "  $signedLatest"

    if ($Install) {
        $adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
        if (-not (Test-Path -LiteralPath $adb -PathType Leaf)) {
            throw "adb.exe not found at $adb"
        }
        $installOut = (& $adb install -r $signedVersioned 2>&1 | Out-String)
        Write-Host $installOut.Trim()
        if ($LASTEXITCODE -ne 0) {
            if ($installOut -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') {
                Write-Warning "The phone currently has a different signing key (e.g. debug APK). Run 'adb uninstall com.fuzen.kagen' once, then re-run Build-Android.cmd -Install (Google Drive sync restores your data on sign-in)."
            }
            throw "adb install failed with exit code $LASTEXITCODE."
        }
    }
} finally {
    $env:KAGEN_STORE_PASS = $prevStorePass
    $env:KAGEN_KEY_PASS = $prevKeyPass
    if (Test-Path -LiteralPath $alignedTmp -PathType Leaf) {
        Remove-Item -LiteralPath $alignedTmp -Force -ErrorAction SilentlyContinue
    }
    $idsig = "$signedVersioned.idsig"
    if (Test-Path -LiteralPath $idsig -PathType Leaf) {
        Remove-Item -LiteralPath $idsig -Force -ErrorAction SilentlyContinue
    }
}
