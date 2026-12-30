@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js. Instala Node.js 24 LTS.
  pause
  exit /b 1
)
if not exist "scripts\setup.mjs" (
  echo [ERROR] Falta scripts\setup.mjs.
  pause
  exit /b 1
)

echo.
echo Cambiar el PIN del panel (no necesita internet).
echo Cierra primero la ventana del servidor si esta abierta.
echo.
set "PIN1="
set /p "PIN1=Define el nuevo PIN del panel (4 a 8 digitos): "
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
echo PIN actualizado. Vuelve a iniciar con iniciar.bat.
pause
endlocal
