#!/usr/bin/env bash
set -uo pipefail
export PATH="$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH"
export ANDROID_HOME=$HOME/Android/Sdk
export ANDROID_SDK_ROOT=$ANDROID_HOME
export NODE_OPTIONS=--max-old-space-size=3072
cd /data/workspace/scienceprep-app || exit 1
echo "== BUILD START $(date -Is) =="

echo "== stage: java =="
if ! java -version >/dev/null 2>&1; then
  mise install java@temurin-17 || mise install java@17
fi
JAVA_HOME="$(find ~/.local/share/mise/installs/java -maxdepth 1 -type d \( -name 'temurin-17*' -o -name '17*' \) 2>/dev/null | head -1)"
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"
java -version 2>&1 | head -2

echo "== stage: android sdk =="
if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  curl -sL -o /tmp/cmdtools.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  python3 -c "import zipfile,os; zipfile.ZipFile('/tmp/cmdtools.zip').extractall(os.path.join(os.environ['ANDROID_HOME'],'cmdline-tools'))"
  if [ -d "$ANDROID_HOME/cmdline-tools/cmdline-tools" ]; then
    mkdir -p "$ANDROID_HOME/cmdline-tools/latest"
    cp -r "$ANDROID_HOME/cmdline-tools/cmdline-tools/." "$ANDROID_HOME/cmdline-tools/latest/"
    rm -rf "$ANDROID_HOME/cmdline-tools/cmdline-tools"
  fi
fi
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
chmod +x "$ANDROID_HOME/cmdline-tools/latest/bin/"* 2>/dev/null || true
yes | sdkmanager --licenses >/dev/null 2>&1 || true
sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0" "ndk;26.1.10909125"

echo "== stage: npm install =="
npm install --no-audit --no-fund

echo "== stage: expo prebuild =="
npx expo prebuild --platform android --clean --no-install

echo "org.gradle.workers.max=2" >> android/gradle.properties
echo "kotlin.daemon.jvmargs=-Xmx1g" >> android/gradle.properties
grep -q "android.enableShrinkResourcesInReleaseBuilds=true" android/gradle.properties || echo "android.enableShrinkResourcesInReleaseBuilds=true" >> android/gradle.properties
grep -q "android.enableProguardInReleaseBuilds=true" android/gradle.properties || echo "android.enableProguardInReleaseBuilds=true" >> android/gradle.properties

echo "== patch MainApplication for OTA bundle =="
python3 - <<'PYEOF'
p = 'android/app/src/main/java/com/scienceprep/app/MainApplication.kt'
s = open(p).read()
if 'getJSBundleFile' not in s:
    s = s.replace('override fun getJSMainModuleName(): String = ".expo/.virtual-metro-entry"',
'''override fun getJSMainModuleName(): String = ".expo/.virtual-metro-entry"

          override fun getJSBundleFile(): String? {
            val f = java.io.File(this@MainApplication.cacheDir, "ota/index.android.bundle")
            return if (f.exists() && f.length() > 0) f.absolutePath else null
          }''')
if 'attempted' not in s:
    s = s.replace('override fun onCreate() {',
'''override fun onCreate() {
    try {
      val otaDir = java.io.File(cacheDir, "ota")
      val bundleFile = java.io.File(otaDir, "index.android.bundle")
      val healthy = java.io.File(otaDir, "healthy")
      val attempted = java.io.File(otaDir, "attempted")
      if (bundleFile.exists()) {
        if (healthy.exists()) healthy.delete()
        else if (attempted.exists()) { bundleFile.delete(); attempted.delete() }
        else attempted.createNewFile()
      }
    } catch (_: Exception) {}''', 1)
open(p, 'w').write(s)
print('MainApplication patched:', 'getJSBundleFile' in s, 'attempted' in s)
PYEOF


echo "== stage: gradle assembleDebug =="
cd android || exit 1
./gradlew assembleDebug --no-daemon || { echo "BUILD_FAILED_DEBUG"; exit 1; }

echo "== stage: gradle assembleRelease =="
./gradlew assembleRelease --no-daemon || { echo "BUILD_FAILED_RELEASE"; exit 1; }

echo "== stage: sign + collect =="
mkdir -p ../dist
cp app/build/outputs/apk/debug/app-debug.apk ../dist/SciencePrep-debug.apk
APKSIGNER="$ANDROID_HOME/build-tools/35.0.0/apksigner"
KS="$(cd .. && pwd)/keystores/debug.keystore"
mkdir -p "$(dirname "$KS")"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -v -storetype PKCS12 -keystore "$KS" -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -storepass android -keypass android -dname "CN=Android Debug,O=Android,C=US" 2>&1 | tail -1
fi
if "$APKSIGNER" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out ../dist/SciencePrep-latest.apk app/build/outputs/apk/release/app-release.apk; then
  "$APKSIGNER" verify --print-certs ../dist/SciencePrep-latest.apk 2>&1 | head -3
else
  cp app/build/outputs/apk/release/app-release.apk ../dist/SciencePrep-latest-UNSIGNED.apk
  echo "WARN signed output failed; unsigned copied"
fi
ls -lh ../dist
echo "BUILD_DONE $(date -Is)"
