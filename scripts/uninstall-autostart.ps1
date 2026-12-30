# حذف اجرای خودکار بات روی ویندوز (Task Scheduler).
# اجرا:  powershell -ExecutionPolicy Bypass -File scripts\uninstall-autostart.ps1
$TaskName = 'SoroushPlusFilebot'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$StopFile = Join-Path $Root 'data\watchdog.stop'
$LockFile = Join-Path $Root 'data\watchdog.lock'
$BotLock = Join-Path $Root 'data\bot.lock'

# Tell the watchdog to stop after the bot exits, then stop the task.
New-Item -ItemType File -Force -Path $StopFile | Out-Null
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item $StopFile -Force -ErrorAction SilentlyContinue
Remove-Item $LockFile -Force -ErrorAction SilentlyContinue
Remove-Item $BotLock -Force -ErrorAction SilentlyContinue
Write-Host "Removed scheduled task '$TaskName'."
