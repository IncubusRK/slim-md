# Smoke test on the emulator: pushes the sample document into shared storage,
# opens it through a content:// URI (the realistic "Open with" flow), captures
# screenshots and checks for JS/runtime errors in logcat.
param(
    [string]$Doc = "sample\sample.md",
    [string]$Name = "sample.md"
)

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$adb = Join-Path $sdk "platform-tools\adb.exe"
$pkg = "com.marklite.viewer"
$remoteDir = "/sdcard/Download/ml-sample"
$shots = Join-Path $root "screenshots"
New-Item -ItemType Directory -Force -Path $shots | Out-Null

function Shot([string]$name) {
    & $adb shell screencap -p /sdcard/ml-shot.png | Out-Null
    & $adb pull /sdcard/ml-shot.png (Join-Path $shots "$name.png") | Out-Null
    & $adb shell rm -f /sdcard/ml-shot.png | Out-Null
    Write-Host "screenshot: $name.png"
}

& $adb shell mkdir -p "$remoteDir/assets" | Out-Null
& $adb push (Join-Path $root $Doc) "$remoteDir/$Name" | Out-Null
& $adb push (Join-Path $root "sample\assets\pic.svg") "$remoteDir/assets/pic.svg" | Out-Null
& $adb shell am force-stop $pkg | Out-Null
& $adb logcat -c
Start-Sleep -Milliseconds 500

# Empty main screen.
& $adb shell am start -W -n "$pkg/.MainActivity" | Out-Null
Start-Sleep -Seconds 2
Shot "main"

# content:// URI, as delivered by a file manager.
$uri = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fml-sample%2F$Name"
& $adb shell am start -W -a android.intent.action.VIEW -d $uri -t text/markdown --grant-read-uri-permission -n "$pkg/.ViewerActivity" | Out-Null
Start-Sleep -Seconds 5
Shot "viewer-light"

& $adb shell cmd uimode night yes | Out-Null
Start-Sleep -Seconds 2
Shot "viewer-dark"

& $adb shell settings put system accelerometer_rotation 0 | Out-Null
& $adb shell settings put system user_rotation 1 | Out-Null
Start-Sleep -Seconds 2
Shot "viewer-dark-landscape"

& $adb shell settings put system user_rotation 0 | Out-Null
& $adb shell cmd uimode night no | Out-Null

$shared = (& $adb shell run-as $pkg ls cache/shared 2>$null) -join " "
if ($shared -notmatch "No such file") { Write-Host "cache/shared: $shared" }
$errors = (& $adb logcat -d -s chromium:* AndroidRuntime:E 2>$null) |
    Select-String -Pattern "Uncaught|TypeError|ReferenceError|SyntaxError|FATAL EXCEPTION|AndroidRuntime|AndroidRuntime:E"
if ($errors) {
    Write-Host "---- logcat problems ----"
    $errors | ForEach-Object { Write-Host $_ }
    exit 1
}
Write-Host "No JS/runtime errors found."