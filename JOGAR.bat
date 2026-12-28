@echo off
title Meow Kart
cd /d "%~dp0"

rem Se o jogo ja estiver ligado, so abre o navegador
netstat -ano | findstr /c:":3000 " | findstr LISTENING >nul
if not errorlevel 1 (
  start "" http://localhost:3000
  exit /b
)

if not exist node_modules call npm install --legacy-peer-deps --no-package-lock
if not exist dist\index.html call npm run build

echo.
echo  Meow Kart ligado. Deixe esta janela aberta enquanto joga.
echo.
start "" cmd /c "timeout /t 4 >nul & start http://localhost:3000"
call npm run start
pause
