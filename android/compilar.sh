#!/usr/bin/env bash
# Compila el APK firmado y lo deja en descargas/. Necesita ANDROID_HOME, Java 21 y la llave de firma:
#   ALICE_LLAVE=/ruta/alice.jks ALICE_CLAVE=... ./android/compilar.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ALICE_LLAVE:?Falta la ruta de la llave}" "${ALICE_CLAVE:?Falta la clave de la llave}"
npm run build
npx cap sync android
(cd android && ./gradlew --console=plain -q assembleRelease)
mkdir -p descargas
cp android/app/build/outputs/apk/release/app-release.apk descargas/Distribucion-Alice.apk
node -p 'JSON.stringify({ version: require("./package.json").version })' > descargas/version.json
