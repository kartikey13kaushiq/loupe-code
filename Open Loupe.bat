@echo off
title Loupe
where node >nul 2>nul
if errorlevel 1 (
  echo Loupe needs Node.js 20 or newer. Get it from https://nodejs.org and try again.
  pause
  exit /b 1
)
rem Drag a project folder onto this file, or just double-click it.
if "%~1"=="" (
  node "%~dp0dist\loupe.cjs"
) else (
  node "%~dp0dist\loupe.cjs" "%~1"
)
if errorlevel 1 pause
