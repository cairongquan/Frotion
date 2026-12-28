@echo off
cd /d "%~dp0"
if not exist public\app.js (
  call npm.cmd ci || exit /b 1
  call npm.cmd run build || exit /b 1
)
py -3 preview.py
pause
