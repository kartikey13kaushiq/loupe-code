@echo off
setlocal enabledelayedexpansion
title Install Loupe
cd /d "%~dp0"
set DONE=
set CLAUDE=

where code >nul 2>nul
if not errorlevel 1 (
  echo Adding Loupe to VS Code...
  call code --install-extension "%~dp0loupe.vsix" --force
  if not errorlevel 1 set DONE=1
  echo.
  echo Version now in VS Code:
  call code --list-extensions --show-versions | findstr /i "loupe-code"
  echo.
) else (
  echo VS Code was not found. In VS Code, open Extensions, choose "Install from VSIX" and pick loupe.vsix.
)

where cursor >nul 2>nul
if not errorlevel 1 (
  echo Adding Loupe to Cursor...
  call cursor --install-extension "%~dp0loupe.vsix" --force
)

rem Claude Code: its own command, or the copy inside its VS Code extension.
where claude >nul 2>nul
if not errorlevel 1 set "CLAUDE=claude"
if not defined CLAUDE for /d %%D in ("%USERPROFILE%\.vscode\extensions\anthropic.claude-code-*") do if exist "%%D\resources\native-binary\claude.exe" set "CLAUDE=%%D\resources\native-binary\claude.exe"
if defined CLAUDE (
  echo Adding Loupe to Claude Code...
  call "!CLAUDE!" mcp remove loupe --scope user >nul 2>nul
  call "!CLAUDE!" mcp add loupe --scope user -- node "%~dp0dist\loupe.cjs" mcp
  if not exist "%USERPROFILE%\.claude\skills\loupe" mkdir "%USERPROFILE%\.claude\skills\loupe"
  copy /y "%~dp0agents\loupe\SKILL.md" "%USERPROFILE%\.claude\skills\loupe\SKILL.md" >nul
  echo In Claude Code, type /loupe to start.
) else (
  echo Claude Code was not found, so that step was skipped.
)

echo.
if defined DONE echo Finished. Close every VS Code window, open it again, and look for the Loupe icon in the left bar.
pause
