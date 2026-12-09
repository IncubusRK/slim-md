# Starts the Pixel_10_Pro AVD (if needed) and waits until Android is booted.
param(
    [switch]$Headless,
    [int]$TimeoutMinutes = 8
)

$ErrorActionPreference = "Stop"
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$adb = Join-Path $sdk "platform-tools\adb.exe"
$emulator = Join-Path $sdk "emulator\emulator.exe"

$attached = (& $adb devices) | Select-String -Pattern "^emulator-\d+\s+device"
if (-not $attached) {
    $arguments = @("-avd", "Pixel_10_Pro", "-no-snapshot-load", "-no-boot-anim", "-netdelay", "none", "-netspeed", "full")
    if ($Headless) { $arguments += "-no-window" }
    Write-Host "Starting emulator..."
    Start-Process -FilePath $emulator -ArgumentList $arguments
    & $adb wait-for-device
}

$deadline = (Get-Date).AddMinutes($TimeoutMinutes)
$booted = ""
do {
    Start-Sleep -Seconds 3
    $booted = (& $adb shell getprop sys.boot_completed 2>$null) -join ""
} until ($booted.Trim() -eq "1" -or (Get-Date) -gt $deadline)

if ($booted.Trim() -ne "1") { throw "Emulator did not boot within $TimeoutMinutes minutes" }

& $adb shell input keyevent 82 | Out-Null
Write-Host "Emulator ready:" (& $adb shell getprop ro.build.version.release)