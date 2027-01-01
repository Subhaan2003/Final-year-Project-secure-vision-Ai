@echo off
rem Installs what the service needs and asks for the backend address and the machine token.
setlocal
cd /d "%~dp0"
set "VIRTUAL_ENV="
set "UV=uv"
uv --version >nul 2>nul && goto install
set "UV=py -3 -m uv"
py -3 -m uv --version >nul 2>nul && goto install
echo Installing "uv" (it installs Python packages)...
py -3 -m pip install --user uv && goto install
echo.
echo Python was not found. Install it from https://www.python.org/downloads/ and run setup.cmd again.
pause
exit /b 1

:install
%UV% sync --locked --inexact --no-dev --python 3.12 || goto failed
rem The streaming gateway for live video. Everything else also works without it.
".venv\Scripts\python.exe" -m securevision_onprem.get_mediamtx || echo Live video will not work. Run setup.cmd again later.
echo.
".venv\Scripts\python.exe" -m securevision_onprem setup
set "RESULT=%errorlevel%"
pause
exit /b %RESULT%

:failed
echo.
echo The installation failed. Check the internet connection and run setup.cmd again.
pause
exit /b 1
