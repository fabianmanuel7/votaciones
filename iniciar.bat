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
echo Iniciando servidor de Premiacion en la Finca...
echo Se abrira una ventana nueva con el servidor y tu navegador con el panel.
echo No cierres la ventana del servidor mientras dure el evento.
echo.

start "Premiacion - Servidor" cmd /k "node_modules\.bin\tsx.cmd server\index.ts"
node scripts\open-admin.mjs

endlocal
