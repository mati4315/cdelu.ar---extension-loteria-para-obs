@echo off
setlocal
title Loteria - Sistema Completo (WS + Watcher)
cd /d "%~dp0"

echo =============================================
echo   Loteria - Sistema Completo
echo   Servidor WS  +  Watcher de Entradas
echo =============================================
echo.

:: ── Token ────────────────────────────────────────
if "%WS_TOKEN%"=="" (
  set "WS_TOKEN=Y5UX1rJdAnsNfot4P6zMOW3mpVi0wCBT"
)

:: ── Verificar service-account.json ───────────────
set "SA_OK=0"
if exist "service-account.json" set "SA_OK=1"
if "%SA_OK%"=="0" (
  echo [IMPORTANTE] No se encontro service-account.json
  echo.
  echo Para que el watcher funcione necesitas:
  echo   1. Ir a Firebase Console ^> Ajustes del proyecto ^> Cuentas de servicio
  echo   2. Generar nueva clave privada
  echo   3. Guardar el archivo como "service-account.json"
  echo      en la misma carpeta que este .bat
  echo.
  echo El servidor WS arrancara igual, pero el watcher
  echo no podra conectarse a Firestore.
  echo.
  pause
)

:: ── Node.js check ─────────────────────────────────
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js no esta instalado.
  pause
  exit /b 1
)

:: ── Instalar dependencias si es necesario ─────────
if not exist node_modules\ws (
  echo Instalando dependencias (primera vez)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] Fallo npm install.
    pause
    exit /b 1
  )
)

:: ── Liberar puerto 688 si esta ocupado ────────────
set "PORT=688"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do (
  taskkill /F /PID %%p >nul 2>&1
  if errorlevel 1 (
    echo [ERROR] No se pudo liberar el puerto %PORT%.
    pause
    exit /b 1
  )
  echo [OK] Puerto %PORT% liberado.
)

:: ── Iniciar servidor WS (ventana actual) ──────────
echo.
echo [OK] Iniciando servidor WebSocket en ws://localhost:%PORT%
start "Loteria WS Server" cmd /c "title Loteria WS Server && node server-ws.js"

:: ── Iniciar watcher (segunda ventana) ─────────────
if "%SA_OK%"=="1" (
  echo [OK] Iniciando watcher de entradas...
  start "Loteria Watcher" cmd /c "title Loteria Watcher && node observe-entries.js"
  echo.
  echo Ambos servicios corriendo en ventanas separadas.
) else (
  echo [INFO] Watcher no iniciado (falta service-account.json)
)

echo =============================================
echo   Sistema iniciado.
echo   - WS Server:  ws://localhost:%PORT%
echo   - Dashboard:  dashboard.html
echo   - OBS Widget: lottery-ball.html
echo =============================================
echo.
echo Cerra esta ventana para detener todo.
echo.

:: Mantener ventana abierta
pause
