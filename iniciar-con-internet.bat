@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo [ERROR] Faltan las dependencias. Usa el paquete listo del release o ejecuta instalar.bat con internet.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo [ERROR] Falta compilar la aplicacion. Usa el paquete listo del release o ejecuta instalar.bat con internet.
  pause
  exit /b 1
)

echo.
echo Iniciando servidor local + tunel Cloudflare (necesita internet).
echo Si no hay internet, cierra esta ventana y usa iniciar.bat (modo offline con el router).
echo.

start "Premiacion - Servidor" cmd /k "node_modules\.bin\tsx.cmd server\index.ts"
node scripts\open-admin.mjs
node scripts\cloudflare-tunnel.mjs

echo.
echo Tunel cerrado. La ventana del servidor local sigue abierta para el modo offline con el router.
pause
endlocal
