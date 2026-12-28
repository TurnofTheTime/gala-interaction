@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
set "PYTHON=python"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
set "SHOW=--select"
if /i "%~1"=="--check" set "SHOW="
echo 正在测试并打包公网彩排。此操作不会上传或改动服务器。
"%PYTHON%" -B tools\build_internal.py --public-ip %SHOW%
set "STATUS=%ERRORLEVEL%"
if not "%STATUS%"=="0" echo 公网打包未成功，请勿上传旧包。
if defined SHOW pause
exit /b %STATUS%
