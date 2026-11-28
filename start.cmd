@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 (
  node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul
  if not errorlevel 1 goto run_path
)
if exist "%ProgramFiles%\nodejs\node.exe" (
  "%ProgramFiles%\nodejs\node.exe" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul
  if not errorlevel 1 goto run_installed
)
where winget >nul 2>nul
if errorlevel 1 (
  echo Install or update Microsoft App Installer from https://aka.ms/getwinget and retry.
  exit /b 1
)
echo Installing Node LTS with WinGet. Confirm the standard installer prompts.
winget install --exact --id OpenJS.NodeJS.LTS --source winget
if errorlevel 1 exit /b 1
if exist "%ProgramFiles%\nodejs\node.exe" goto run_installed
echo Node installed. Reopen this terminal and run start.cmd again to refresh PATH.
exit /b 1
:run_installed
set "PATH=%ProgramFiles%\nodejs;%PATH%"
:run_path
node launcher.mjs %*
exit /b %errorlevel%
