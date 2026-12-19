@echo off
rem FrontWar Tuning Lab for Windows: double-click. Your runs are kept in Documents\FrontWar Tuning Lab.
rem Keep this window open while games play; close it (or use "Close the lab" on the page) to stop.
title FrontWar Tuning Lab
set "R=%~dp0"
set "LAB=%USERPROFILE%\Documents\FrontWar Tuning Lab"
if not exist "%LAB%" mkdir "%LAB%"
xcopy "%R%lab" "%LAB%" /E /I /Y /Q >nul
"%R%node\node.exe" "%LAB%\server.mjs" --dir "%LAB%"
if errorlevel 1 pause
