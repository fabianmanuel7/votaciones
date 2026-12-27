@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

echo.
echo ==================================================
echo   Instalacion - Premiacion en la Finca
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js.
  echo Instala Node.js 24 LTS desde https://nodejs.org y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se encontro npm. Reinstala Node.js 24 LTS.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node --version') do set NODE_VERSION=%%v
echo Node.js detectado: %NODE_VERSION%
echo.

echo [1/3] Instalando dependencias (necesita internet)...
call npm install
if errorlevel 1 (
  echo.
  echo [ERROR] Fallo npm install. Revisa tu conexion a internet y vuelve a intentar.
  pause
  exit /b 1
)
echo.

echo [2/3] Compilando la aplicacion...
call npm run build
if errorlevel 1 (
  echo.
  echo [ERROR] Fallo la compilacion. Revisa los mensajes anteriores.
  pause
  exit /b 1
)
echo.

echo [3/3] Configurando el PIN del panel
set "PIN1="
set /p "PIN1=Define el PIN del panel (4 a 8 digitos): "
if "%PIN1%"=="" (
  echo [ERROR] El PIN no puede estar vacio.
  pause
  exit /b 1
)
set "PIN2="
set /p "PIN2=Repite el PIN: "
if not "%PIN1%"=="%PIN2%" (
  echo [ERROR] Los PIN no coinciden.
  pause
  exit /b 1
)
node scripts\setup.mjs --pin "%PIN1%"
if errorlevel 1 (
  echo [ERROR] El PIN no es valido. Debe tener entre 4 y 8 digitos numericos.
  pause
  exit /b 1
)

echo.
echo ==================================================
echo   Instalacion lista.
echo   Ahora ejecuta iniciar.bat (funciona sin internet).
echo   Para ensayar usa iniciar-pruebas.bat.
echo ==================================================
echo.
pause
endlocal
