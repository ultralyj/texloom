@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Need Node.js 22.13 or later. Download from https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies...
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

node server/start.mjs --open
if errorlevel 1 pause
