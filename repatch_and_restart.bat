@echo off
chcp 65001 >nul
setlocal

set "SCRIPT_DIR=%~dp0"
set "APP_EXE=%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"

echo [*] Closing Antigravity and re-applying zh-CN localization patch...
powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%install.ps1" -Kill
if errorlevel 1 (
    echo [!] Patch failed. Press any key to exit.
    pause >nul
    exit /b 1
)

if exist "%APP_EXE%" (
    echo [*] Launching Antigravity...
    start "" "%APP_EXE%"
) else (
    echo [+] Patch complete! Please launch Antigravity manually.
)

timeout /t 2 >nul
endlocal
