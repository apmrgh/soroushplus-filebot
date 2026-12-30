# SoroushPlus Filebot watchdog.
# Keeps the bot process alive: starts it, and restarts it 5 seconds after any exit.
# Stop it by creating data\watchdog.stop (or via uninstall-autostart.ps1).
$ErrorActionPreference = 'Continue'

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

$DataDir = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$Log      = Join-Path $DataDir 'bot.log'
$ErrLog   = Join-Path $DataDir 'bot.err.log'
$WatchLog = Join-Path $DataDir 'watchdog.log'
$StopFile = Join-Path $DataDir 'watchdog.stop'
$Entry    = Join-Path $Root 'src\index.js'

function Write-Watch([string]$Message) {
  $line = "{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $WatchLog -Value $line -Encoding UTF8
}

$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) {
  Write-Watch 'ERROR: node.exe not found in PATH'
  exit 1
}

# Single instance guard: if another live watchdog is running, exit quietly.
# (Named mutexes with the Global\ prefix need admin rights; a pid file works everywhere.)
$LockFile = Join-Path $DataDir 'watchdog.lock'
if (Test-Path $LockFile) {
  $otherPid = (Get-Content $LockFile -Raw -ErrorAction SilentlyContinue).Trim()
  if ($otherPid -and (Get-Process -Id $otherPid -ErrorAction SilentlyContinue)) {
    Write-Watch "another watchdog (pid $otherPid) is already running; exiting"
    exit 0
  }
  Remove-Item $LockFile -Force -ErrorAction SilentlyContinue
}
Set-Content -Path $LockFile -Value $PID -Encoding ascii

if (Test-Path $StopFile) { Remove-Item $StopFile -Force -ErrorAction SilentlyContinue }
Write-Watch "watchdog started (node: $Node)"

try {
  while (-not (Test-Path $StopFile)) {
    Write-Watch 'starting bot'
    $startedAt = Get-Date
    # cmd.exe append-redirects so the log files stay plain UTF-8 and keep history across restarts.
    & cmd.exe /c "chcp 65001 >nul & `"$Node`" `"$Entry`" 1>> `"$Log`" 2>> `"$ErrLog`""
    $code = $LASTEXITCODE
    $ran = [int]((Get-Date) - $startedAt).TotalSeconds
    Write-Watch "bot exited (code=$code, ran=${ran}s)"
    if (Test-Path $StopFile) { break }
    Start-Sleep -Seconds 5
  }
} finally {
  Write-Watch 'watchdog stopped'
  Remove-Item $LockFile -Force -ErrorAction SilentlyContinue
  Remove-Item $StopFile -Force -ErrorAction SilentlyContinue
}
