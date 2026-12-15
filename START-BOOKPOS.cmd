@echo off
setlocal
title BookPOS - Local Server
cd /d "%~dp0"

echo.
echo ==========================================
echo              BookPOS Local
echo ==========================================
echo.

if not exist "package.json" (
  echo ERROR: package.json was not found.
  echo Keep this file in the BookPOS project root.
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo Installing BookPOS dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo ERROR: npm install failed. Check the messages above.
    pause
    exit /b 1
  )
)

echo Starting BookPOS at http://localhost:5173/
echo Keep this window OPEN while using BookPOS.
echo Press Ctrl+C here to stop the local server.
echo.

call npm run dev -- --strictPort
if errorlevel 1 (
  echo.
  echo The local server did not start. Port 5173 may already be in use.
  echo Do not switch to another port if you need your existing local data.
  pause
  exit /b 1
)

pause
