@echo off
setlocal
title Install Loupe
cd /d "%~dp0"
set DONE=

where code >nul 2>nul
if not errorlevel 1 (
  echo Adding Loupe to VS Code...
  call code --install-extension "%~dp0loupe.vsix" --force
  if not errorlevel 1 set DONE=1
) else (
  echo VS Code was not found. In VS Code, open Extensions, choose "Install from VSIX" and pick loupe.vsix.
)

where cursor >nul 2>nul
if not errorlevel 1 (
  echo Adding Loupe to Cursor...
  call cursor --install-extension "%~dp0loupe.vsix" --force
)

where claude >nul 2>nul
if not errorlevel 1 (
  echo Adding Loupe to Claude Code...
  call claude mcp remove loupe --scope user >nul 2>nul
  call claude mcp add loupe --scope user -- node "%~dp0dist\loupe.cjs" mcp
) else (
  echo Claude Code was not found, so that step was skipped.
)

echo.
if defined DONE echo Finished. Restart VS Code, open a project, and point at some code.
pause
