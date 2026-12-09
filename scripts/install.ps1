# Builds the debug APK and installs it on the running emulator/device.
param(
    [switch]$Release
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$adb = Join-Path $sdk "platform-tools\adb.exe"

Push-Location $root
try {
    if ($Release) {
        & .\gradlew.bat assembleRelease
        $apk = Join-Path $root "app\build\outputs\apk\release\app-release.apk"
    } else {
        & .\gradlew.bat assembleDebug
        $apk = Join-Path $root "app\build\outputs\apk\debug\app-debug.apk"
    }
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed" }
    if (-not (Test-Path $apk)) { throw "APK not found: $apk" }

    & $adb install -r -g $apk
    if ($LASTEXITCODE -ne 0) { throw "adb install failed" }
    Write-Host "Installed: $apk"
} finally {
    Pop-Location
}