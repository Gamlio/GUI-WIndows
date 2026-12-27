# Khôi phục hoàn toàn màn hình Windows 11 về trạng thái mặc định ban đầu
$ErrorActionPreference = 'SilentlyContinue'

# 1. Tắt AetherSilk / aether-win
Get-Process -Name "AetherSilk","aether-win" | Stop-Process -Force

# 2. Hiện lại ngay lập tức Shell_TrayWnd (Taskbar mặc định Windows)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class TrayRestore {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);
}
"@
$tray = [TrayRestore]::FindWindow("Shell_TrayWnd", $null)
if ($tray -ne [IntPtr]::Zero) { [TrayRestore]::ShowWindow($tray, 5) | Out-Null }
$tray2 = [TrayRestore]::FindWindow("Shell_SecondaryTrayWnd", $null)
if ($tray2 -ne [IntPtr]::Zero) { [TrayRestore]::ShowWindow($tray2, 5) | Out-Null }

# 3. Gỡ khởi động cùng Windows
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "AetherObsidianSilk" /f | Out-Null

# 4. Hiện lại Desktop Icons & tắt Auto-Hide Taskbar
Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced' -Name 'HideIcons' -Value 0
$p = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StuckRects3' -Name 'Settings').Settings
if ($p -and $p.Length -gt 8) {
    $p[8] = 2
    Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StuckRects3' -Name 'Settings' -Value $p
}

# 5. Khôi phục hình nền cũ nếu có
$backupFile = Join-Path $PSScriptRoot "assets\previous_wallpaper.txt"
if (Test-Path $backupFile) {
    $oldWp = (Get-Content $backupFile -Raw).Trim()
    if ($oldWp -and (Test-Path $oldWp)) {
        [TrayRestore]::SystemParametersInfo(0x0014, 0, $oldWp, 0x01 -bor 0x02) | Out-Null
    }
}

Stop-Process -Name explorer -Force
Start-Sleep -Seconds 1
if (-not (Get-Process -Name explorer)) { Start-Process explorer.exe }

Write-Host "Đã khôi phục Windows 11 về mặc định 100%!" -ForegroundColor Cyan
