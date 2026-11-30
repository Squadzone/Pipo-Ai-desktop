#!/usr/bin/env bash
set -euo pipefail

echo "=== Membangun Pipo Android APK (Android 10–16) ==="

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js belum terpasang."
  exit 1
fi

if ! command -v java >/dev/null 2>&1; then
  echo "Error: JDK 21 belum terpasang (atau buka folder 'android/' lewat Android Studio)."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  npm install --legacy-peer-deps
fi

npm run build
npx cap sync android

chmod +x android/gradlew
(cd android && ./gradlew assembleDebug)

APK_PATH="android/app/build/outputs/apk/debug/app-debug.apk"
if [ -f "$APK_PATH" ]; then
  cp "$APK_PATH" ./pipo-debug.apk
  echo "Selesai! File APK siap di: ./pipo-debug.apk"
else
  echo "Build selesai, cek output di android/app/build/outputs/apk/debug/"
fi
