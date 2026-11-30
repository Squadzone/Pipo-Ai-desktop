@echo off
setlocal enabledelayedexpansion
echo === Membangun Pipo Android APK (Android 10-16) ===

where node >nul 2>nul
if errorlevel 1 (
  echo Error: Node.js belum terpasang.
  exit /b 1
)

where java >nul 2>nul
if errorlevel 1 (
  echo Error: JDK 21 belum terpasang ^(atau buka folder android lewat Android Studio^).
  exit /b 1
)

if not exist node_modules (
  call npm install --legacy-peer-deps
  if errorlevel 1 exit /b 1
)

call npm run build
if errorlevel 1 exit /b 1

call npx cap sync android
if errorlevel 1 exit /b 1

pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  exit /b 1
)
popd

if exist android\app\build\outputs\apk\debug\app-debug.apk (
  copy /Y android\app\build\outputs\apk\debug\app-debug.apk pipo-debug.apk >nul
  echo Selesai! File APK siap di: pipo-debug.apk
) else (
  echo Build selesai, cek output di android\app\build\outputs\apk\debug\
)
