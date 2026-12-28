@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set PYTHONUTF8=1
if not exist ".venv\Scripts\python.exe" (
  py -3.11 -m venv .venv
  if errorlevel 1 goto fail
)
".venv\Scripts\python.exe" -c "import aiohttp, qrcode, PIL, openpyxl, defusedxml" 2>nul
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto fail
)
if /i "%~1"=="--demo" (
  ".venv\Scripts\python.exe" -B -u -m tools.partner_demo
  if errorlevel 1 goto fail
  exit /b 0
)
if /i "%~1"=="--photos" (
  ".venv\Scripts\python.exe" -B -u -m tools.sample_photos
  if errorlevel 1 goto fail
  pause
  exit /b 0
)
echo 请保留此窗口。使用下方账号密码登录，选彩排模式。
echo http://127.0.0.1:8899/host
".venv\Scripts\python.exe" -u -m gala.server --open
if errorlevel 1 goto fail
exit /b 0
:fail
echo 请确认已安装 Python 3.11，首次启动可以联网，且端口 8899 空闲。
pause
exit /b 1
