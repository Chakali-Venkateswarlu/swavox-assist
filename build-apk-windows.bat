@echo off
REM Build the SwaVox Android patient app (APK) in Expo's cloud. No Android SDK needed.
REM Needs Node.js and a free Expo account (expo.dev). Double-click this file.
cd /d "%~dp0mobile"
title SwaVox - build APK
where node >nul 2>nul || (echo Install Node.js 22 LTS from https://nodejs.org first. & goto :end)
echo [1/3] Installing app packages...
call npm install --no-audit --no-fund || goto :fail
echo [2/3] Log in to Expo ^(skip if already logged in^)...
call npx eas-cli whoami >nul 2>nul || call npx eas-cli login || goto :fail
echo [3/3] Building the APK in the cloud ^(10-20 minutes^). A download link appears at the end.
call npx eas-cli build -p android --profile preview || goto :fail
goto :end
:fail
echo.
echo Something failed above. Copy the error text and send it.
:end
pause
