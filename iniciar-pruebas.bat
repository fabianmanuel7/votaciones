@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo [ERROR] Faltan las dependencias. Ejecuta instalar.bat una vez con internet.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo [ERROR] Falta compilar la aplicacion. Ejecuta instalar.bat una vez con internet.
  pause
  exit /b 1
)

echo.
echo Iniciando servidor en MODO DE PRUEBA (base separada en data\pruebas)...
echo.

start "Premiacion - Servidor (PRUEBA)" cmd /k "node_modules\.bin\tsx.cmd server\index.ts --test"
node scripts\open-admin.mjs --test

endlocal
