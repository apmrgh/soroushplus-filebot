# نصب اجرای خودکار بات روی ویندوز (Task Scheduler).
# اجرا:  راست‌کلیک → Run with PowerShell   یا:
#   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$EnvFile = Join-Path $Root '.env'

if (-not (Test-Path $EnvFile)) {
  Write-Error "File .env not found. Run this first:  copy .env.example .env"
}

$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) {
  Write-Error 'Node.js not found. Install Node.js 18+ from https://nodejs.org'
}

$DataDir = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$Script = Join-Path $Root 'src\index.js'
$TaskName = 'SoroushPlusFilebot'
$Log = Join-Path $DataDir 'bot.log'
$ErrLog = Join-Path $DataDir 'bot.err.log'

# اجرای node از طریق cmd تا خروجی و خطاها در فایل‌های لاگ ذخیره شوند.
$CmdArgs = "/c `"`"$Node`" `"$Script`" 1>> `"$Log`" 2>> `"$ErrLog`"`""
$Action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $CmdArgs -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host "OK: scheduled task '$TaskName' installed."
Write-Host "Logs: $Log"
Write-Host "Remove: .\scripts\uninstall-autostart.ps1"
