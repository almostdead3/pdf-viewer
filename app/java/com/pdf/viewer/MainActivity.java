package com.pdf.viewer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * The whole app. The PDF is parsed by PDF.js (JavaScript, no native PDF code of
 * our own) inside Android's sandboxed WebView renderer. The page is served from
 * a made-up origin that only exists inside this process; every other request is
 * refused. There is deliberately no JavaScript-to-Java bridge.
 */
public class MainActivity extends Activity {
    private static final String HOST = "viewer.invalid";
    private static final String ORIGIN = "https://" + HOST;
    private static final String CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
            + "font-src 'self' blob: data:; connect-src 'self'; worker-src 'self'; "
            + "base-uri 'none'; form-action 'none'";

    private WebView web;
    private Uri pdf;
    private String name = "document.pdf";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri data = getIntent().getData();
        // content:// only, so no caller can point us at a file path.
        if (data == null || !"content".equals(data.getScheme())) {
            fail("Open a PDF file with this app");
            return;
        }
        pdf = data;
        name = displayName(data);

        try {
            web = new WebView(this);
        } catch (RuntimeException e) {
            fail("Android System WebView is not available");
            return;
        }
        web.setBackgroundColor(0xFF000000);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setBlockNetworkLoads(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setWebViewClient(new Client());
        setContentView(web);
        web.loadUrl(ORIGIN + "/app/index.html");
    }

    private void fail(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        finish();
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContentResolver().query(
                uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) {
                return c.getString(0);
            }
        } catch (RuntimeException ignored) {
            // Some providers give no name; keep the default.
        }
        return "document.pdf";
    }

    private static WebResourceResponse respond(int status, String mime, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", CSP);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime, null, status, status == 200 ? "OK" : "Not Found",
                headers, body);
    }

    private static WebResourceResponse notFound() {
        return respond(404, "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeOf(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".mjs") || path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if (!HOST.equals(url.getHost()) || path == null || path.contains("..")) {
                return notFound();
            }
            try {
                if (path.equals("/document")) {
                    return respond(200, "application/pdf", getContentResolver().openInputStream(pdf));
                }
                if (path.equals("/name")) {
                    return respond(200, "text/plain",
                            new ByteArrayInputStream(name.getBytes(StandardCharsets.UTF_8)));
                }
                if (path.startsWith("/app/")) {
                    return respond(200, mimeOf(path), getAssets().open(path.substring(5)));
                }
            } catch (IOException | RuntimeException e) {
                return notFound();
            }
            return notFound();
        }

        /** The page never navigates. The toolbar asks for actions with /action/x URLs. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (HOST.equals(url.getHost()) && url.getPath() != null) {
                switch (url.getPath()) {
                    case "/action/close": finish(); break;
                    case "/action/send": send(); break;
                    case "/action/open": openWith(); break;
                    case "/action/print": print(); break;
                    case "/action/printpages": printPages(); break;
                    default: break;
                }
            }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            fail("This PDF could not be displayed");
            return true;
        }
    }

    private void send() {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("application/pdf");
        i.putExtra(Intent.EXTRA_STREAM, pdf);
        i.setClipData(ClipData.newRawUri(name, pdf));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        choose(i, "Share");
    }

    private void openWith() {
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(pdf, "application/pdf");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        choose(i, "Open with");
    }

    private void choose(Intent i, String title) {
        Intent chooser = Intent.createChooser(i, title);
        chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS,
                new ComponentName[] {new ComponentName(this, MainActivity.class)});
        try {
            startActivity(chooser);
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, "Could not share this file", Toast.LENGTH_LONG).show();
        }
    }

    /** Locked PDFs: prints the pages the viewer has drawn (the page's print layout). */
    private void printPages() {
        PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (manager == null) return;
        manager.print(name, web.createPrintDocumentAdapter(name), null);
    }

    /** Hands the original file to Android's print system, so quality is unchanged. */
    private void print() {
        PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (manager == null) return;
        manager.print(name, new PrintDocumentAdapter() {
            @Override
            public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                    CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
                if (cancel.isCanceled()) {
                    callback.onLayoutCancelled();
                    return;
                }
                callback.onLayoutFinished(new PrintDocumentInfo.Builder(name)
                        .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                        .build(), true);
            }

            @Override
            public void onWrite(PageRange[] pages, final ParcelFileDescriptor destination,
                    final CancellationSignal cancel, final WriteResultCallback callback) {
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try (InputStream in = getContentResolver().openInputStream(pdf);
                                OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                            byte[] buffer = new byte[65536];
                            int n;
                            while (!cancel.isCanceled() && (n = in.read(buffer)) != -1) {
                                out.write(buffer, 0, n);
                            }
                            if (cancel.isCanceled()) {
                                callback.onWriteCancelled();
                            } else {
                                callback.onWriteFinished(new PageRange[] {PageRange.ALL_PAGES});
                            }
                        } catch (IOException | RuntimeException e) {
                            callback.onWriteFailed("Could not read the file");
                        }
                    }
                }).start();
            }
        }, null);
    }

    /** Back closes the menu or search bar first, then the viewer. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("window.handleBack ? window.handleBack() : false",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        if (!"true".equals(handled)) finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
