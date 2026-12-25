# حذف اجرای خودکار بات روی ویندوز (Task Scheduler).
# اجرا:  powershell -ExecutionPolicy Bypass -File scripts\uninstall-autostart.ps1
$TaskName = 'SoroushPlusFilebot'
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Removed scheduled task '$TaskName'."
