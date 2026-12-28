@echo off
cd /d "%~dp0"
title Meet Teammate
where node >nul 2>nul
if errorlevel 1 (
  echo Meet Teammate needs Node.js 20 or newer. Get it from https://nodejs.org, then open this file again.
  pause
  exit /b 1
)
node app\bin\teammate.mjs %*
if errorlevel 1 pause
