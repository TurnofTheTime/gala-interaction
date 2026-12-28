@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
call "启动互动台.cmd" --photos
