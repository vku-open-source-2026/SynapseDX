#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 VKU.VIC
set -euo pipefail
export CI=1 EXPO_NO_TELEMETRY=1
npx --no-install expo prebuild --platform android --no-install
mkdir -p android/app/src/main/assets dist
cp ../LICENSE ../NOTICE android/app/src/main/assets/
# Expo's generated release variant embeds the JavaScript bundle and uses its
# debug signing configuration for these local installation tests.
(cd android && bash ./gradlew :app:assembleRelease --max-workers=1 --console=plain \
  -PreactNativeArchitectures=arm64-v8a,x86_64)
name=$(node -p "require('./web/site.json').slug")
apk="dist/${name}-android-test.apk"
cp android/app/build/outputs/apk/release/app-release.apk "$apk"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
signer=apksigner
if [[ -n "$sdk" ]]; then
  latest=$(find "$sdk/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
  signer="$latest/apksigner"
fi
"$signer" verify --verbose "$apk"
unzip -l "$apk" | awk '/assets\/index.android.bundle/ { found=1 } END { exit !found }'
(cd dist && sha256sum "${name}-android-test.apk" > SHA256SUMS.txt)
