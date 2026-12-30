# نصب اجرای خودکار بات روی ویندوز (Task Scheduler).
# اجرا:  راست‌کلیک → Run with PowerShell   یا:
#   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
#
# یک نگهبان (scripts\watchdog.ps1) اجرا می‌شود که بات را بالا می‌آورد و اگر کرش کرد
# دوباره راهش می‌اندازد. تسک هنگام ورود به ویندوز و همچنین هر ۵ دقیقه یک‌بار
# (برای خودترمیمی) اجرا می‌شود؛ چون تک‌نسخه است، نسخه‌ی تکراری ساخته نمی‌شود.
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

$Watchdog = Join-Path $Root 'scripts\watchdog.ps1'
$TaskName = 'SoroushPlusFilebot'
$Log = Join-Path $DataDir 'bot.log'
$ErrLog = Join-Path $DataDir 'bot.err.log'
$WatchLog = Join-Path $DataDir 'watchdog.log'

$User = "$env:USERDOMAIN\$env:USERNAME"
$Action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Watchdog`"" `
  -WorkingDirectory $Root
$TriggerAtLogon = New-ScheduledTaskTrigger -AtLogOn -User $User
# چک خودترمیم: هر ۵ دقیقه؛ اگر نگهبان مرده باشد دوباره راه می‌افتد (تک‌نسخه).
$TriggerKeepAlive = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$Principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($TriggerAtLogon, $TriggerKeepAlive) `
  -Settings $Settings -Principal $Principal `
  -Description 'SoroushPlus file transfer bot (watchdog supervised, self-healing every 5 min)' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host "OK: scheduled task '$TaskName' installed (watchdog supervised)."
Write-Host "Logs: $Log · $ErrLog · $WatchLog"
Write-Host "Remove: .\scripts\uninstall-autostart.ps1"
