@echo off
REM SoroushPlus filebot launcher (Windows).  Usage:  run.cmd
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js not found. Install Node.js 18+ from https://nodejs.org
  exit /b 1
)

if not exist ".env" (
  echo [X] File .env is missing. Run this first:
  echo     copy .env.example .env
  exit /b 1
)

node src\index.js %*
