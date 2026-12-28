<#
  Packs the built Kagen.exe into Kagen-<version>-setup.exe, with Fuzen-Kit's packager. installer.json says what goes in
  it. The packager comes from the Fuzen-Kit commit or tag that Cargo.toml pins, so the app and its setup program always
  match, and is built once per pin. -Dev builds Kagen Dev and packs it into Kagen-Dev-<version>-setup.exe instead. Writes the setup program's path as its only output.
#>
param(
    [string] $ReleaseDir = "",
    [string] $ToolsDir = "",
    [switch] $Dev
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$workspace = Join-Path $root "kagen"

if (-not $ReleaseDir) {
    Push-Location $workspace
    try {
        $metadata = (& cargo metadata --format-version 1 --no-deps) | Out-String | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw "cargo metadata failed." }
    } finally {
        Pop-Location
    }
    $ReleaseDir = Join-Path $metadata.target_directory "release"
}
$appName = if ($Dev) { "Kagen Dev" } else { "Kagen" }
if ($Dev) {
    $previousChannel = $env:FUZEN_CHANNEL
    $env:FUZEN_CHANNEL = "dev"
    Push-Location $workspace
    try {
        & npm.cmd run tauri build -- --no-bundle --config src-tauri/tauri.dev.conf.json | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "Couldn't build Kagen Dev ($LASTEXITCODE)." }
    } finally {
        Pop-Location
        $env:FUZEN_CHANNEL = $previousChannel
    }
}
$program = Join-Path $ReleaseDir "$appName.exe"
if (-not (Test-Path -LiteralPath $program -PathType Leaf)) {
    throw "$appName.exe is not in ${ReleaseDir}: build it first."
}
$productName = (Get-Item -LiteralPath $program).VersionInfo.ProductName
if ($productName -ne $appName) { throw "Refusing to pack: $program is '$productName', not '$appName'." }

$pin = Select-String -LiteralPath (Join-Path $workspace "src-tauri\Cargo.toml") -Pattern '^fuzen-launch = .*\b(rev|tag) = "([^"]+)"'
if (-not $pin) { throw "Cargo.toml does not pin fuzen-launch to a Fuzen-Kit commit or tag." }
$kind, $reference = $pin.Matches[0].Groups[1].Value, $pin.Matches[0].Groups[2].Value
if (-not $ToolsDir) { $ToolsDir = Join-Path (Split-Path $ReleaseDir -Parent) "fuzen-installer" }
$tools = Join-Path $ToolsDir $reference
if (-not (Test-Path -LiteralPath (Join-Path $tools "bin\fuzen-setup.exe") -PathType Leaf)) {
    & cargo install --locked --git "https://github.com/Fuzen777/Fuzen-Kit" "--$kind" $reference --root $tools fuzen-installer | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Couldn't build the packager ($LASTEXITCODE)." }
}

$version = (Get-Content -LiteralPath (Join-Path $workspace "package.json") -Raw | ConvertFrom-Json).version
$output = Join-Path $ReleaseDir "bundle\setup"
New-Item -ItemType Directory -Force -Path $output | Out-Null
$setup = Join-Path $output "$($appName.Replace(' ', '-'))-$version-setup.exe"
$packArguments = @("--manifest", (Join-Path $root "installer.json"), "--version", $version, "--files-from", $ReleaseDir, "--out", $setup)
if ($Dev) { $packArguments += "--dev" }
& (Join-Path $tools "bin\fuzen-pack.exe") @packArguments | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Couldn't pack the setup program ($LASTEXITCODE)." }
$setup
