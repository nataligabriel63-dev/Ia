#!/usr/bin/env bash
set -euo pipefail

# CineForge Studio — Gerador Automático de APK (Android)
# Requer: Node.js 18+, Java JDK 17+ e Android SDK (ou Bubblewrap CLI)

APP_URL="${1:-https://ais-pre-2x5mkpy3l5bp2lgfje4odl-465092655847.us-west1.run.app}"

echo "=== CineForge Studio: Preparando compilação APK ==="
echo "URL do App: $APP_URL"

if command -v bubblewrap >/dev/null 2>&1; then
  echo "Usando Bubblewrap CLI para gerar APK TWA..."
  cd "$(dirname "$0")/android-twa"
  bubblewrap build
  echo "APK gerado em APK/android-twa/app-release-signed.apk"
  exit 0
fi

echo "Bubblewrap não encontrado. Iniciando build via Capacitor Android..."
cd "$(dirname "$0")/.."
npm run build

if [ ! -d "android" ]; then
  npx --yes @capacitor/cli add android
fi

npx --yes @capacitor/cli sync android
cd android
./gradlew assembleRelease || ./gradlew assembleDebug

echo "APK gerado com sucesso dentro de android/app/build/outputs/apk/"
