#!/usr/bin/env bash
# Builds PDF Viewer with only the Android SDK command-line tools: no Gradle,
# no third-party Android libraries. The one outside component is PDF.js,
# downloaded at a fixed version and checked against a fixed SHA-256.
set -euo pipefail
cd "$(dirname "$0")"

PDFJS_VERSION=6.5.438
PDFJS_SHA256=7461aefcd27c4ef0dd76f9ca5760f09466eb6b3f934432670c12132e7b3d6faa
VERSION_CODE="${VERSION_CODE:-1}"

if [ -z "${ANDROID_JAR:-}" ]; then
  SDK="${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}"
  ANDROID_JAR="$(ls -d "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"
  TOOLS="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
  export PATH="$TOOLS:$PATH"
fi

rm -rf build && mkdir -p build/classes build/assets build/dex build/pdfjs

curl -fsSL -o build/pdfjs.tgz \
  "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-$PDFJS_VERSION.tgz"
echo "$PDFJS_SHA256  build/pdfjs.tgz" | sha256sum -c -
tar -xzf build/pdfjs.tgz -C build/pdfjs
P=build/pdfjs/package

cp app/web/* build/assets/
cp "$P"/legacy/build/pdf.min.mjs "$P"/legacy/build/pdf.worker.min.mjs \
   "$P"/legacy/web/pdf_viewer.mjs "$P"/legacy/web/pdf_viewer.css build/assets/
cp -r "$P"/legacy/web/images "$P"/cmaps "$P"/standard_fonts "$P"/iccs build/assets/
mkdir build/assets/wasm
cp "$P"/wasm/{jbig2,openjpeg,qcms_bg}.wasm \
   "$P"/wasm/LICENSE_* build/assets/wasm/
# Plain-JavaScript versions of the image decoders, used when the WebView is too
# old to run WebAssembly under this app's strict security policy (Chrome < 97).
cp "$P"/wasm/{jbig2,openjpeg}_nowasm_fallback.js build/assets/wasm/
cp "$P"/LICENSE build/assets/LICENSE_PDFJS

# Make the web files run on old Android System WebView versions (Chrome 64+):
#  1. PDF.js sizes page layers with the CSS function round(), which only the
#     newest WebView knows; plain calc() gives the same size to the pixel.
#  2. esbuild and lightningcss (both pinned to exact versions) rewrite newer
#     JavaScript and CSS syntax into older syntax and do nothing else.
#  3. compat.js, small fill-ins for newer built-in functions, goes in front of
#     the PDF.js worker (and is loaded first in the page).
sed -i -E 's/round\(down, (var\(--total-scale-factor\) \* \$\{[A-Za-z0-9_]+\}px), var\(--scale-round-[xy]\)\)/calc(\1)/g' \
  build/assets/pdf.min.mjs
if grep -q 'round(down, var(--total-scale-factor)' build/assets/pdf.min.mjs; then
  echo "FAIL: PDF.js still uses CSS round()"; exit 1
fi
npm install --prefix build/tools --no-save --ignore-scripts --no-audit --no-fund \
  esbuild@0.25.0 lightningcss@1.30.1 >/dev/null
ESBUILD=build/tools/node_modules/.bin/esbuild
for f in pdf.min.mjs pdf.worker.min.mjs pdf_viewer.mjs viewer.js check.js compat.js \
    wasm/jbig2_nowasm_fallback.js wasm/openjpeg_nowasm_fallback.js; do
  "$ESBUILD" "build/assets/$f" --target=chrome64 --allow-overwrite \
    --outfile="build/assets/$f" --log-level=error
done
for f in viewer.css pdf_viewer.css; do
  NODE_PATH=build/tools/node_modules node tools/lower-css.cjs "build/assets/$f" "build/assets/$f.tmp"
  mv "build/assets/$f.tmp" "build/assets/$f"
done
cat build/assets/compat.js build/assets/pdf.worker.min.mjs > build/worker.tmp
mv build/worker.tmp build/assets/pdf.worker.min.mjs

# Safety gate: fail the build if syntax too new for old WebView is still present.
if grep -lE '(^|[^A-Za-z0-9_])static ?\{|\?\?=|\|\|=|&&=' build/assets/*.mjs build/assets/viewer.js build/assets/compat.js 2>/dev/null; then
  echo "FAIL: newer JavaScript syntax is still present"; exit 1
fi
if grep -nE '(^|[ ;{])inset:|light-dark\(|^\s*&' build/assets/*.css | head -3 | grep .; then
  echo "FAIL: newer CSS is still present"; exit 1
fi

aapt2 compile --dir app/res -o build/res.zip
aapt2 link -o build/unsigned.apk -I "$ANDROID_JAR" --manifest app/AndroidManifest.xml \
  -A build/assets --min-sdk-version 29 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "1.0.$VERSION_CODE" build/res.zip

javac -Xlint:-options --release 8 -classpath "$ANDROID_JAR" -d build/classes \
  $(find app/java -name '*.java')
if command -v d8 >/dev/null; then
  d8 --release --min-api 29 --lib "$ANDROID_JAR" --output build/dex $(find build/classes -name '*.class')
else
  dalvik-exchange --dex --min-sdk-version=29 --output=build/dex/classes.dex build/classes
fi
(cd build/dex && zip -q ../unsigned.apk classes.dex)
zipalign -f -p 4 build/unsigned.apk build/aligned.apk

# Sign with your own key if given, otherwise with a throwaway one.
if [ -z "${KEYSTORE:-}" ]; then
  KEYSTORE=build/temporary.jks
  export KEYSTORE_PASSWORD=temporary
  keytool -genkeypair -keystore "$KEYSTORE" -storepass temporary -keypass temporary \
    -alias pdfviewer -keyalg RSA -keysize 3072 -validity 10000 -dname CN=temporary
  echo "WARNING: signed with a temporary key; the next build cannot update this one."
fi
apksigner sign --ks "$KEYSTORE" --ks-key-alias pdfviewer \
  --ks-pass env:KEYSTORE_PASSWORD --key-pass env:KEYSTORE_PASSWORD \
  --out build/PDFViewer.apk build/aligned.apk
apksigner verify build/PDFViewer.apk

# Safety gate: the build fails if the app ever gains a permission or a launcher icon.
if aapt dump permissions build/PDFViewer.apk | grep -q 'uses-permission'; then
  echo "FAIL: the APK requests a permission"; exit 1
fi
if aapt dump badging build/PDFViewer.apk | grep -q 'launchable-activity'; then
  echo "FAIL: the APK has a launcher icon"; exit 1
fi
if aapt dump badging build/PDFViewer.apk | grep -q 'application-debuggable'; then
  echo "FAIL: the APK is debuggable"; exit 1
fi
echo "OK: no permissions, no launcher icon, not debuggable"
ls -lh build/PDFViewer.apk
