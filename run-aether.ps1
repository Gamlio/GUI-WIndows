$tcBin = "D:\HACOM\DevCache\rustup\toolchains\stable-x86_64-pc-windows-msvc\bin"
if (Test-Path $tcBin) {
    $env:PATH = "$tcBin;$env:PATH"
}
$releaseExe = Join-Path $PSScriptRoot "src-tauri\target\release\aether-win.exe"
if ((Test-Path $releaseExe) -and ($args[0] -eq "--startup")) {
    Write-Host "Launching Aether Obsidian Silk Desktop Shell..." -ForegroundColor Cyan
    Start-Process $releaseExe -ArgumentList "--startup"
} elseif ((Test-Path $releaseExe) -and ($args[0] -ne "--dev")) {
    Write-Host "Launching Aether Obsidian Silk Suite..." -ForegroundColor Cyan
    Start-Process $releaseExe
} else {
    Write-Host "Starting Aether in Tauri Dev Mode..." -ForegroundColor Cyan
    Set-Location $PSScriptRoot
    npm run tauri dev
}
