@echo off
rem Double-click: import the new Neon zips from Downloads, rebuild the site, commit and push.
cd /d "%~dp0"
python publish.py %*
echo.
pause
