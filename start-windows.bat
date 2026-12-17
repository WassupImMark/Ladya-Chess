@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

title Ladya Analysis - Local Desktop Server

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js is not installed.
  echo Download and install Node.js LTS from: https://nodejs.org/
  pause
  exit /b 1
)

if exist ".git" (
  where git >nul 2>nul
  if not errorlevel 1 (
    echo [*] Checking for updates from GitHub...
    git pull --ff-only
    if errorlevel 1 (
      echo [!] Could not fast-forward git pull. Launching current local version...
    )
  )
)

set NEED_INSTALL=0
if not exist "node_modules" set NEED_INSTALL=1
if exist "node_modules" (
  fc /b "package.json" "node_modules\.pkg_sync.json" >nul 2>nul
  if errorlevel 1 set NEED_INSTALL=1
)

if "%NEED_INSTALL%"=="1" (
  echo [*] Installing/updating dependencies...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [!] npm install failed.
    pause
    exit /b 1
  )
  copy /y "package.json" "node_modules\.pkg_sync.json" >nul 2>nul
)

if not exist ".env" (
  echo [*] Creating local .env configuration...
  (
    echo PORT=3000
    echo APP_URL=http://localhost:3000
    echo STOCKFISH_PATH=D:\stockfish\stockfish-windows-x86-64-universal.exe
    echo STOCKFISH_HASH=512
  ) > ".env"
)

echo [*] Starting Ladya Analysis at http://localhost:3000 ...
echo [*] Close this window to stop the server and Stockfish.
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
call npm run dev
if errorlevel 1 (
  echo [!] Server exited with an error.
  pause
)
