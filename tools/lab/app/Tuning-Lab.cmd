@echo off
rem FrontWar Tuning Lab (Windows): double-click to start. It opens in your browser; keep this window
rem open while games are playing, and close it to stop (finished games are kept; Resume carries on).
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then double-click this again.
  pause
  exit /b 1
)
node server.mjs %*
set LAB_EXIT=%ERRORLEVEL%
if not "%LAB_EXIT%"=="0" (
  echo.
  echo The Tuning Lab stopped with code %LAB_EXIT%.
  pause
)
exit /b %LAB_EXIT%
