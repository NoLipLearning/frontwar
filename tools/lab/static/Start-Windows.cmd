@echo off
cd /d "%~dp0"
node menu.mjs
set RUNNER_EXIT=%ERRORLEVEL%
echo.
if not "%RUNNER_EXIT%"=="0" echo Runner exited with code %RUNNER_EXIT%.
pause
exit /b %RUNNER_EXIT%
