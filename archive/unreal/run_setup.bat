@echo off
REM Buceo demo: opens the Unreal project and runs setup_buceo.py automatically.
REM Default paths (change them here if you installed elsewhere):
set "PROJECT=C:\Unreal\BuceoDemo\BuceoDemo.uproject"
set "SCRIPT=%~dp0setup_buceo.py"

set "EDITOR="
for %%B in ("%USERPROFILE%\Epic Games" "C:\Program Files\Epic Games" "C:\Epic Games") do (
  for %%V in (5.8 5.9) do (
    if exist "%%~B\UE_%%V\Engine\Binaries\Win64\UnrealEditor.exe" set "EDITOR=%%~B\UE_%%V\Engine\Binaries\Win64\UnrealEditor.exe"
  )
)

if "%EDITOR%"=="" (
  echo [ERROR] Unreal Engine 5.8 not found in "%USERPROFILE%\Epic Games" nor "C:\Program Files\Epic Games".
  echo         Edit run_setup.bat and set the EDITOR path manually.
  pause
  exit /b 1
)
if not exist "%PROJECT%" (
  echo [ERROR] Project not found: %PROJECT%
  echo         Create a Blank project named BuceoDemo in C:\Unreal - see GUIA_FASE1.md, step 4.
  pause
  exit /b 1
)

echo Editor : %EDITOR%
echo Project: %PROJECT%
echo Script : %SCRIPT%
echo.
echo Unreal will open and build the demo by itself (10-30 min). Progress bars will appear.
echo When it finishes, setup_log.txt (next to this file) ends with the word DONE.
start "" "%EDITOR%" "%PROJECT%" -ExecutePythonScript="%SCRIPT%"
