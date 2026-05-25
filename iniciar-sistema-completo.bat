@echo off
setlocal
title Loteria - Servidor WS + Watcher
cd /d "%~dp0"

:: ── Token ────────────────────────────────────────
if "%WS_TOKEN%"=="" set "WS_TOKEN=Y5UX1rJdAnsNfot4P6zMOW3mpVi0wCBT"

:: ── Node.js check ─────────────────────────────────
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js no instalado.
  pause & exit /b 1
)

:: ── Dependencias ──────────────────────────────────
if not exist node_modules\ws (
  echo Instalando dependencias...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install fallo.
    pause & exit /b 1
  )
)

:: ── Iniciar watcher en ventana separada ──────────
if exist "service-account.json" (
  echo [OK] Iniciando watcher de entradas...
  start "Loteria Watcher" node observe-entries.js
) else (
  echo [SKIP] Watcher omitido (falta service-account.json)
)

:: ── Iniciar servidor WS (AQUI MISMO) ─────────────
echo [OK] Iniciando servidor WebSocket...
echo.
echo =============================================
echo   Servidor corriendo en ws://localhost:688
echo   Cerra esta ventana para detener todo.
echo =============================================
echo.

call node server-ws.js

echo.
echo Servidor detenido.
pause
