@echo off
title Eroeffnungstrainer
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js fehlt. Bitte von https://nodejs.org installieren und danach erneut starten.
  pause
  exit /b 1
)
curl -s -f -o nul http://localhost:5173/
if not errorlevel 1 (
  echo Die App laeuft bereits. Der Browser wird geoeffnet.
  start "" http://localhost:5173/
  exit /b 0
)
if not exist node_modules call npm install
if not exist dist\index.html call npm run build
echo.
echo Der Eroeffnungstrainer laeuft, solange dieses Fenster offen ist.
echo.
call npm run preview -- --open http://localhost:5173/
pause
