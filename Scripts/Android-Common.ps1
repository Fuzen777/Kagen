# Shared by Build-Android.ps1 and Dev-Android.ps1: locates the Android toolchain and prepares the generated Android project.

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

function Initialize-AndroidEnvironment {
    if (-not $env:ANDROID_HOME) {
        $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    }
    if (-not $env:NDK_HOME) {
        $env:NDK_HOME = Resolve-HighestVersionDir (Join-Path $env:ANDROID_HOME 'ndk')
    }
    if (-not $env:JAVA_HOME) {
        $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
    }
}

# Creates gen/android when missing, then copies Kagen's icons and overlay files into it. Run from the kagen folder.
function Sync-AndroidProject([string]$KagenDir) {
    $genAndroid = Join-Path $KagenDir 'src-tauri\gen\android'
    if (-not (Test-Path -LiteralPath $genAndroid -PathType Container)) {
        Write-Host "Initializing Android project (gen/android)..."
        & npx.cmd --no-install tauri android init --ci
        if ($LASTEXITCODE -ne 0) {
            throw "tauri android init --ci failed with exit code $LASTEXITCODE."
        }
    }

    $iconsSrc = Join-Path $KagenDir 'src-tauri\icons\android'
    $resDst = Join-Path $genAndroid 'app\src\main\res'
    if ((Test-Path -LiteralPath $iconsSrc -PathType Container) -and (Test-Path -LiteralPath $resDst -PathType Container)) {
        Copy-Item -Path (Join-Path $iconsSrc '*') -Destination $resDst -Recurse -Force
    }

    # Debug builds are Kagen Dev, with the ribbon icon. Emptied first, so nothing from an earlier overlay stays.
    $debugRes = Join-Path $genAndroid 'app\src\debug\res'
    if (Test-Path -LiteralPath $debugRes -PathType Container) {
        Remove-Item -LiteralPath $debugRes -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $debugRes | Out-Null
    Copy-Item -Path (Join-Path $KagenDir 'src-tauri\icons\dev\android\*') -Destination $debugRes -Recurse -Force

    $overlaySrc = Join-Path $KagenDir 'src-tauri\android-overlay'
    if (Test-Path -LiteralPath $overlaySrc -PathType Container) {
        Copy-Item -Path (Join-Path $overlaySrc '*') -Destination $genAndroid -Recurse -Force
    }
}
