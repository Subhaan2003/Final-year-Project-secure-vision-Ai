@echo off
rem Runs the service in this window. End it with stop.cmd.
setlocal
cd /d "%~dp0"
title Secure Vision AI - on-premises service
if not exist ".venv\Scripts\python.exe" (
  echo Run setup.cmd first.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" -m securevision_onprem run
if errorlevel 1 (
  pause
  exit /b 1
)
