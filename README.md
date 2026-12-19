# PDF Viewer (`com.pdf.viewer`)

A small offline PDF viewer for Android 10 and newer. Open a PDF from your files,
browser or chat app and choose **PDF Viewer**.

- Search in the file, long-press to select and copy text
- Pinch to zoom, smooth vertical scrolling, page counter with fast-scroll handle
- Share, Open with, Print (including password-protected PDFs)
- Password-protected PDFs

## Safety

- **No permissions at all**, so no internet and no access to your storage.
  It can only read the file you open with it.
- **No launcher icon** and nothing running in the background.
- PDFs are parsed by [Mozilla PDF.js](https://mozilla.github.io/pdf.js/)
  (JavaScript) inside Android's sandboxed WebView. No native PDF code is bundled.
- No JavaScript-to-Java bridge, strict content security policy, PDF scripts are
  not run, links to websites are disabled.
- No ads, analytics or third-party Android libraries. PDF.js is pinned by version
  and SHA-256.
- The build fails if the APK ever gains a permission or a launcher icon.

No app can be guaranteed 100% safe. Keep **Android System WebView** updated: it
is the sandbox. The viewer's code is converted at build time so it also runs on
older WebView versions (Chrome 64 or newer).

Scanned PDFs are pictures of pages, so they have no text to search or select.

## Build

Builds are manual: **Actions → Build APK → Run workflow**. The APK appears under
**Releases**.

For updates to install over the old version, add two repository secrets under
**Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `SIGNING_KEYSTORE_BASE64` | your keystore file, base64-encoded |
| `SIGNING_PASSWORD` | its password (key alias `pdfviewer`) |

Without them each build is signed with a throwaway key, and you must uninstall
before installing a newer one. Never commit the keystore.
