@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -B tools\build_internal.py --select
) else (
    python -B tools\build_internal.py --select
)
if errorlevel 1 (
    echo 打包没有成功。请查看上面的检查结果。
    pause
    exit /b 1
)
pause
