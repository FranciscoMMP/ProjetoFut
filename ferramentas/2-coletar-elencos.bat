@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
%PY% --version >nul 2>nul || (
  echo Python nao encontrado. Instale em https://www.python.org/downloads/ marcando "Add Python to PATH".
  pause
  exit /b 1
)
echo === Coleta de elencos (Serie B, Serie C, Libertadores, Sul-Americana) ===
echo Pode demorar. Se interromper, rode de novo: o que ja foi baixado fica em cache.
echo.
%PY% coletar_elencos.py %*
echo.
pause
