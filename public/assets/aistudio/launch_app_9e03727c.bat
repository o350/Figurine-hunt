@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title Calne Ca Tracker - Launcher

rem Always run from the folder containing this .bat file
cd /d "%~dp0"

set "APP_DIR=%~dp0"
set "PORT=3000"
set "URL=http://localhost:%PORT%"
set "PKG_FILE=%APP_DIR%package.json"
set "NM_DIR=%APP_DIR%node_modules"
set "STAMP_FILE=%NM_DIR%\.deps_sha256"

echo ========================================================
echo   Calne Ca Tracker - Localhost Launcher
echo ========================================================
echo.

rem 1. Verify required project files exist
set "MISSING="
for %%F in (package.json server.ts index.html vite.config.ts) do call :check_file "%%F"
if defined MISSING (
    echo [ERROR] Missing required files in "%APP_DIR%":%MISSING%
    echo Place this .bat file in the root folder of the project.
    pause
    exit /b 1
)

rem 2. Locate Node.js 18+ and npm
call :find_node
if not defined NODE_EXE (
    echo [WARN] Node.js 18+ was not found on this PC.
    where winget >nul 2>&1
    if not errorlevel 1 (
        choice /C YN /M "Install Node.js LTS automatically via winget now"
        if errorlevel 2 goto :no_node
        winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        call :find_node
        if not defined NODE_EXE (
            echo [INFO] Node.js installed. Close and double-click this .bat file again to refresh PATH.
            pause
            exit /b 1
        )
    ) else (
        goto :no_node
    )
)

rem 3. If the server is already running on localhost:3000, just open the browser
"%NODE_EXE%" -e "var s=require('net').connect(%PORT%,'127.0.0.1');s.setTimeout(250);s.on('connect',function(){s.end();process.exit(0)});s.on('error',function(){process.exit(1)});s.on('timeout',function(){s.destroy();process.exit(1)});" >nul 2>&1
if not errorlevel 1 (
    echo [OK] App is already running at %URL%
    start "" "%URL%"
    timeout /t 2 >nul
    exit /b 0
)

rem 4. Smart SHA-256 stamp: skip npm install unless package.json changed
set "PKG_HASH="
set "LINE_NO=0"
for /f "usebackq delims=" %%H in (`certutil -hashfile "%PKG_FILE%" SHA256 2^>nul`) do (
    set /a LINE_NO+=1
    call :capture_hash "%%H"
)
set "OLD_HASH="
if exist "%STAMP_FILE%" set /p OLD_HASH=<"%STAMP_FILE%"
if defined OLD_HASH set "OLD_HASH=%OLD_HASH: =%"

set "DEPS_OK=0"
if exist "%NM_DIR%\.bin\tsx.cmd" (
    if defined PKG_HASH if /I "%PKG_HASH%"=="%OLD_HASH%" set "DEPS_OK=1"
)

if "%DEPS_OK%"=="1" (
    echo [OK] Dependencies verified. Fast launching...
) else (
    echo [1/2] Installing dependencies from package.json ...
    call "%NPM_CMD%" install
    if errorlevel 1 (
        echo [ERROR] npm install failed. Check your internet connection.
        pause
        exit /b 1
    )
    if defined PKG_HASH (
        >"%STAMP_FILE%" echo %PKG_HASH%
    )
)

rem 5. Start a quiet background waiter that opens the browser once the port responds
start "" /b "%NODE_EXE%" -e "var net=require('net'),cp=require('child_process'),tries=0;function poll(){var s=net.connect(%PORT%,'127.0.0.1',function(){s.end();cp.spawn('cmd',['/c','start','','%URL%'],{detached:true,stdio:'ignore'}).unref();process.exit(0)});s.on('error',function(){s.destroy();if(++tries<120)setTimeout(poll,250)});}poll();"

rem 6. Launch Express + Vite server (serves UI + live API + /data/snapshots.json)
echo [2/2] Starting Calne Ca Tracker at %URL% ...
echo Close this window or press Ctrl+C to stop the server.
echo.
call "%NPM_CMD%" run dev
if errorlevel 1 (
    echo.
    echo [ERROR] Application exited with an error.
    pause
    exit /b 1
)
exit /b 0

:check_file
if not exist "%APP_DIR%%~1" set "MISSING=%MISSING% %~1"
exit /b 0

:capture_hash
if not "%LINE_NO%"=="2" exit /b 0
set "TMP_H=%~1"
set "PKG_HASH=%TMP_H: =%"
exit /b 0

:find_node
set "NODE_EXE="
set "NPM_CMD=npm.cmd"
for /f "delims=" %%N in ('where node 2^>nul') do (
    if not defined NODE_EXE (
        "%%N" -e "process.exit(Number(process.versions.node.split('.')[0])>=18?0:1)" >nul 2>&1
        if not errorlevel 1 set "NODE_EXE=%%N"
    )
)
if not defined NODE_EXE (
    if exist "%ProgramFiles%\nodejs\node.exe" (
        "%ProgramFiles%\nodejs\node.exe" -e "process.exit(Number(process.versions.node.split('.')[0])>=18?0:1)" >nul 2>&1
        if not errorlevel 1 (
            set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
            set "PATH=%ProgramFiles%\nodejs;%PATH%"
        )
    )
)
where npm.cmd >nul 2>&1
if not errorlevel 1 (
    for /f "delims=" %%M in ('where npm.cmd 2^>nul') do (
        set "NPM_CMD=%%M"
        goto :eof
    )
)
exit /b 0

:no_node
echo Please install Node.js LTS (18+) from https://nodejs.org/
echo Keep "Add to PATH" enabled during setup, then double-click this file again.
pause
exit /b 1
