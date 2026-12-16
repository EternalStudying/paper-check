@echo off
setlocal
cd /d "%~dp0"
set "NEXT_TELEMETRY_DISABLED=1"
where node.exe >nul 2>nul
if errorlevel 1 set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
where npm.cmd >nul 2>nul
if errorlevel 1 set "PATH=%USERPROFILE%\.local\bin;%PATH%"
node -e "process.exit(Number(process.versions.node.split('.')[0]) < 24 ? 1 : 0)"
if errorlevel 1 (
  echo Please install Node.js 24 or newer from https://nodejs.org/
  pause
  exit /b 1
)
if not exist "node_modules\.bin\next.cmd" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
if not exist ".next\BUILD_ID" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
node scripts\start-local.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. See the message above and README.md.
pause
exit /b 1
