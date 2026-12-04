@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist cache (
  echo Pasta cache nao encontrada. Rode antes o 2-coletar-elencos.bat.
  pause
  exit /b 1
)
powershell -NoProfile -Command "Compress-Archive -Path 'cache\*' -DestinationPath 'cache.zip' -Force"
echo.
echo Pronto: ferramentas\cache.zip (so respostas publicas da API, sem o token).
pause
