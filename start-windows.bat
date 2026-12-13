@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Install LTS from https://nodejs.org and run again. & pause & exit /b 1)
node scripts\start.mjs
pause
