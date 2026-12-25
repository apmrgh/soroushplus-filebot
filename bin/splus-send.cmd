@echo off
REM Send a file from Windows to the SoroushPlus bot chat.
REM Usage:  splus-send.cmd C:\path\to\file.pdf
setlocal
node "%~dp0splus-send.js" %*
