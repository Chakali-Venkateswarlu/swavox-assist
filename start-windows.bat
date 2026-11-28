@echo off
REM SwaVox Assist - start on Windows. Double-click this file.
REM Uses Docker Desktop if it is running, otherwise Node.js. No API keys needed.
cd /d "%~dp0"
title SwaVox Assist

docker info >nul 2>nul
if %errorlevel%==0 (
  echo Starting with Docker...  Open http://localhost:3000 in Chrome when it says Ready.
  docker compose up --build
  goto :end
)

where node >nul 2>nul
if not %errorlevel%==0 (
  echo.
  echo Neither Docker Desktop nor Node.js was found.
  echo Install Node.js 22 LTS from https://nodejs.org  ^(or start Docker Desktop^) and run this again.
  goto :end
)

echo Docker is not running, so using Node.js.
echo [1/3] Installing packages ^(first time takes a few minutes^)...
call npm install --no-audit --no-fund || goto :fail
echo [2/3] Building...
call npm run build || goto :fail
echo [3/3] Starting.  Open http://localhost:3000 in Chrome.
echo For the phone app, use this PC's address shown by "ipconfig" ^(IPv4^), e.g. http://192.168.1.20:3000
call npm start
goto :end

:fail
echo.
echo Something failed above. Copy the red error text and send it.

:end
pause
