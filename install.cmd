@echo off
where node >nul 2>nul
if errorlevel 1 (
  echo [STOP] Node.js was not found. Install it and run this again: https://nodejs.org 1>&2
  exit /b 1
)
node "%~dp0install.mjs" %*
