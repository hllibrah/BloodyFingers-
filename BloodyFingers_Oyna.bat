@echo off
chcp 65001 >nul
title BloodyFingers - KASET #049
cd /d "%~dp0"

set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" (
  set "NODE_EXE=node"
)

"%NODE_EXE%" "%~dp0scripts\launch.mjs"
if errorlevel 1 (
  echo.
  echo [BloodyFingers] Baslatma sirasinda bir hata olustu.
  pause
  exit /b 1
)
