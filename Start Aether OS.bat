@echo off
title Aether OS
cd /d "%~dp0"
node -e "process.exit(process.versions.node.localeCompare('20.11', 'en', {numeric: true}) >= 0 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto nonode
call npm ls --omit=dev >nul 2>nul
if not errorlevel 1 goto start
echo Setting up. This happens once for each version and takes about a minute.
call npm install
if errorlevel 1 goto failed
:start
echo Keep this window open. Closing it ends the app and every terminal in it.
node server.js
pause
exit /b

:nonode
echo Aether OS needs Node.js 20.11 or newer. Install the LTS version from https://nodejs.org and then open this file again.
pause
exit /b 1

:failed
echo Setup did not finish. The message above says why.
pause
exit /b 1
