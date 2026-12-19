import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const versionData = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8'));

const APP_NAME = 'FS File Manager';
const APP_ID = 'com.fuminostudio.filemanager';
const VERSION_NAME = String(versionData.version || '0.10.0').replace(/^v/, '');
const VERSION_CODE = Number(versionData.buildNumber) || 1000;
const ENABLE_ADS = process.env.ENABLE_ADS === 'true';

const ADMOB_APP_ID = 'ca-app-pub-5153449828839989~9821148999';
const ADMOB_BANNER_ID = 'ca-app-pub-5153449828839989/5540315177';
const ADMOB_INTERSTITIAL_ID = 'ca-app-pub-5153449828839989/5313084465';
const ADMOB_NATIVE_ID = 'ca-app-pub-5153449828839989/5690332299';
const ADMOB_APP_OPEN_ID = 'ca-app-pub-5153449828839989/3064168952';
const ADMOB_DEP_LINE = `    implementation 'com.google.android.gms:play-services-ads:23.6.0'`;

// 1. Patch android/app/build.gradle (applicationId, versionName, versionCode, optional AdMob)
const appGradlePath = path.join(root, 'android', 'app', 'build.gradle');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');
  gradle = gradle.replace(/applicationId\s+["'][^"']+["']/, `applicationId "${APP_ID}"`);
  gradle = gradle.replace(/namespace\s+["'][^"']+["']/, `namespace "${APP_ID}"`);
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${VERSION_CODE}`);
  gradle = gradle.replace(/versionName\s+["'][^"']+["']/, `versionName "${VERSION_NAME}"`);
  // Always strip previous play-services-ads line first for clean switching between ads/noads builds
  gradle = gradle.replace(/\n?\s*implementation\s+['"]com\.google\.android\.gms:play-services-ads:[^'"]+['"]\s*/g, '\n');
  if (ENABLE_ADS) {
    gradle = gradle.replace(/dependencies\s*\{/, `dependencies {\n${ADMOB_DEP_LINE}`);
  }
  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(`Updated build.gradle -> ${APP_ID} v${VERSION_NAME} (${VERSION_CODE}) [ads=${ENABLE_ADS}]`);
} else {
  console.warn('android/app/build.gradle not found yet.');
}

// 1b. Prepend Google's Maven Central mirror in android/build.gradle to avoid HTTP 429 rate limits
const rootGradlePath = path.join(root, 'android', 'build.gradle');
if (fs.existsSync(rootGradlePath)) {
  let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
  const mirrorSnippet = `maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }`;
  if (!rootGradle.includes('maven-central.storage-download.googleapis.com')) {
    rootGradle = rootGradle.replace(
      /mavenCentral\(\)/g,
      `${mirrorSnippet}\n        mavenCentral()`
    );
    fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
    console.log('Added Google Maven Central mirror to android/build.gradle');
  }
}

// 2. Patch android/app/src/main/res/values/strings.xml (app_name, title_activity_main, package_name)
const stringsPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
if (fs.existsSync(stringsPath)) {
  let stringsXml = fs.readFileSync(stringsPath, 'utf8');
  stringsXml = stringsXml.replace(
    /<string name="app_name">[^<]*<\/string>/,
    `<string name="app_name">${APP_NAME}</string>`
  );
  stringsXml = stringsXml.replace(
    /<string name="title_activity_main">[^<]*<\/string>/,
    `<string name="title_activity_main">${APP_NAME}</string>`
  );
  stringsXml = stringsXml.replace(
    /<string name="package_name">[^<]*<\/string>/,
    `<string name="package_name">${APP_ID}</string>`
  );
  stringsXml = stringsXml.replace(
    /<string name="custom_url_scheme">[^<]*<\/string>/,
    `<string name="custom_url_scheme">${APP_ID}</string>`
  );
  fs.writeFileSync(stringsPath, stringsXml, 'utf8');
  console.log(`Updated strings.xml -> ${APP_NAME}`);
}

// 3. Ensure Android storage, media, and All Files Access permissions exist in AndroidManifest.xml
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  if (!manifest.includes('xmlns:tools=')) {
    manifest = manifest.replace(
      /<manifest([^>]*?)>/,
      `<manifest$1 xmlns:tools="http://schemas.android.com/tools">`
    );
  }

  const permissionsToAdd = [
    `<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />`,
    `<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />`,
    `<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />`,
    `<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />`,
    `<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />`,
    `<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" tools:ignore="ScopedStorage" />`,
    `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />`,
    `<uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" tools:ignore="QueryAllPackagesCondition" />`,
  ];

  const missing = permissionsToAdd.filter((line) => {
    const match = line.match(/android:name="([^"]+)"/);
    return match ? !manifest.includes(match[1]) : false;
  });

  if (missing.length > 0) {
    manifest = manifest.replace(
      /<application/,
      `${missing.map((l) => `    ${l}`).join('\n')}\n\n    <application`
    );
  }

  // Allow cleartext strictly to loopback (127.0.0.1 / localhost) for local HTTP 206 video streaming
  if (!manifest.includes('android:networkSecurityConfig=')) {
    manifest = manifest.replace(
      /<application(\s)/,
      `<application\n        android:networkSecurityConfig="@xml/network_security_config"$1`
    );
  }

  // Ensure FileProvider is declared for opening APKs / videos / large files natively
  if (!manifest.includes('androidx.core.content.FileProvider')) {
    const providerXml = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>`;
    manifest = manifest.replace(/<\/application>/, `${providerXml}\n    </application>`);
  }

  // Always clean prior AdMob metadata/permission before applying current ENABLE_ADS state
  manifest = manifest.replace(/\s*<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"[^>]*\/>\s*/g, '\n        ');
  manifest = manifest.replace(/\s*<uses-permission\s+android:name="com\.google\.android\.gms\.permission\.AD_ID"[^>]*\/>\s*/g, '\n    ');

  if (ENABLE_ADS) {
    const adPerms = [
      `<uses-permission android:name="android.permission.INTERNET" />`,
      `<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />`,
      `<uses-permission android:name="com.google.android.gms.permission.AD_ID" />`,
    ];
    const missingAdPerms = adPerms.filter((line) => {
      const m = line.match(/android:name="([^"]+)"/);
      return m ? !manifest.includes(m[1]) : false;
    });
    if (missingAdPerms.length > 0) {
      manifest = manifest.replace(
        /<application/,
        `${missingAdPerms.map((l) => `    ${l}`).join('\n')}\n    <application`
      );
    }
    const adMeta = `\n        <meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${ADMOB_APP_ID}" />`;
    manifest = manifest.replace(/<\/application>/, `${adMeta}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`Updated AndroidManifest.xml with storage permissions, APK install, loopback config, FileProvider [ads=${ENABLE_ADS}]`);
}

// 3b. Write res/xml/file_paths.xml and res/xml/network_security_config.xml
const xmlDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
if (fs.existsSync(path.join(root, 'android', 'app', 'src', 'main', 'res'))) {
  fs.mkdirSync(xmlDir, { recursive: true });
  const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="external_files" path="." />
    <external-files-path name="app_external_files" path="." />
    <cache-path name="cache" path="." />
    <files-path name="files" path="." />
    <root-path name="root" path="." />
</paths>
`;
  fs.writeFileSync(path.join(xmlDir, 'file_paths.xml'), filePathsXml, 'utf8');

  const networkSecurityXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
`;
  fs.writeFileSync(path.join(xmlDir, 'network_security_config.xml'), networkSecurityXml, 'utf8');
}

// 3c. Copy pre-generated folder app icons & splash screen into Android res/
const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');
const assetsSrcDir = path.join(root, 'android-assets');
if (fs.existsSync(resDir) && fs.existsSync(assetsSrcDir)) {
  const densities = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  for (const density of densities) {
    const srcDensity = path.join(assetsSrcDir, density);
    const dstDensity = path.join(resDir, density);
    if (fs.existsSync(srcDensity)) {
      fs.mkdirSync(dstDensity, { recursive: true });
      for (const file of fs.readdirSync(srcDensity)) {
        fs.copyFileSync(path.join(srcDensity, file), path.join(dstDensity, file));
      }
    }
  }
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n    <color name="launch_screen_background">#FFFFFF</color>\n</resources>\n`,
    'utf8'
  );
  const srcSplash = path.join(assetsSrcDir, 'drawable', 'splash.jpg');
  if (fs.existsSync(srcSplash)) {
    const dstNodpi = path.join(resDir, 'drawable-nodpi');
    fs.mkdirSync(dstNodpi, { recursive: true });
    fs.copyFileSync(srcSplash, path.join(dstNodpi, 'splash_screen.jpg'));
    const dstDrawable = path.join(resDir, 'drawable');
    fs.mkdirSync(dstDrawable, { recursive: true });
    fs.writeFileSync(
      path.join(dstDrawable, 'launch_screen.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item android:drawable="@color/launch_screen_background" />\n    <item>\n        <bitmap android:gravity="fill" android:src="@drawable/splash_screen" />\n    </item>\n</layer-list>\n`,
      'utf8'
    );
    // Also replace legacy drawable/splash.png references cleanly if Capacitor generates them
    fs.copyFileSync(srcSplash, path.join(dstDrawable, 'splash_screen.jpg'));
  }
  console.log('Copied FS File Manager app icons & splash screen into Android res/');
}

// 4. Configure blue status bar, fitsSystemWindows, and splash background in styles.xml
const stylesPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  const styleItems = [
    { name: 'android:statusBarColor', value: '#1D6FD8' },
    { name: 'android:windowLightStatusBar', value: 'false' },
    { name: 'android:fitsSystemWindows', value: 'true' },
  ];

  const themeMatch = styles.match(/<style name="AppTheme\.NoActionBar"[\s\S]*?<\/style>/);
  if (themeMatch) {
    let block = themeMatch[0];
    for (const item of styleItems) {
      const itemRegex = new RegExp(`<item name="${item.name}">[^<]*<\\/item>`);
      if (itemRegex.test(block)) {
        block = block.replace(itemRegex, `<item name="${item.name}">${item.value}</item>`);
      } else {
        block = block.replace(
          /<\/style>/,
          `        <item name="${item.name}">${item.value}</item>\n    </style>`
        );
      }
    }
    styles = styles.replace(themeMatch[0], block);
  }

  // Point launch splash theme to our generated launch_screen drawable
  const launchMatch = styles.match(/<style name="AppTheme\.NoActionBarLaunch"[\s\S]*?<\/style>/);
  if (launchMatch) {
    let block = launchMatch[0];
    const bgItem = `<item name="android:background">@drawable/launch_screen</item>`;
    if (/<item name="android:background">[^<]*<\/item>/.test(block)) {
      block = block.replace(/<item name="android:background">[^<]*<\/item>/, bgItem);
    } else {
      block = block.replace(/<\/style>/, `        ${bgItem}\n    </style>`);
    }
    const statusItem = `<item name="android:statusBarColor">#FFFFFF</item>`;
    if (/<item name="android:statusBarColor">/.test(block)) {
      block = block.replace(/<item name="android:statusBarColor">[^<]*<\/item>/, statusItem);
    } else {
      block = block.replace(/<\/style>/, `        ${statusItem}\n    </style>`);
    }
    const lightItem = `<item name="android:windowLightStatusBar">true</item>`;
    if (/<item name="android:windowLightStatusBar">/.test(block)) {
      block = block.replace(/<item name="android:windowLightStatusBar">[^<]*<\/item>/, lightItem);
    } else {
      block = block.replace(/<\/style>/, `        ${lightItem}\n    </style>`);
    }
    styles = styles.replace(launchMatch[0], block);
  }

  fs.writeFileSync(stylesPath, styles, 'utf8');
  console.log('Updated styles.xml with blue status bar, fitsSystemWindows, and launch splash');
}

// 5. Write MainActivity.java with FSNativeBridge (permissions + real filesystem + native Back button)
const javaBaseDir = path.join(root, 'android', 'app', 'src', 'main', 'java');
if (fs.existsSync(javaBaseDir)) {
  const pkgDir = path.join(javaBaseDir, ...APP_ID.split('.'));
  fs.mkdirSync(pkgDir, { recursive: true });
  const mainActivityPath = path.join(pkgDir, 'MainActivity.java');

  const mainActivityJava = `package ${APP_ID};

import android.Manifest;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.StatFs;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STORAGE_PERMISSIONS = 1001;
    private static final long RECYCLE_RETENTION_MS = 30L * 24L * 60L * 60L * 1000L;
    private OnBackPressedCallback backCallback;
    private FSLocalMediaServer mediaServer;${ENABLE_ADS ? '\n    private FSAdsController adsController;' : ''}

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (getWindow() != null) {
            getWindow().setStatusBarColor(Color.parseColor("#1D6FD8"));
            WindowInsetsControllerCompat controller =
                new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
            controller.setAppearanceLightStatusBars(false);
        }

        try {
            mediaServer = new FSLocalMediaServer();
            mediaServer.start();
        } catch (IOException ignored) {
            mediaServer = null;
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new FSNativeBridge(), "FSNativeBridge");${ENABLE_ADS ? '\n            adsController = new FSAdsController(this, webView);\n            webView.addJavascriptInterface(adsController, "FSAdsBridge");' : ''}
        }

        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(){return !!(window.__fsHandleBack && window.__fsHandleBack());})()",
                        result -> {
                            if (!"true".equals(result)) {
                                runOnUiThread(() -> {
                                    setEnabled(false);
                                    getOnBackPressedDispatcher().onBackPressed();
                                    setEnabled(true);
                                });
                            }
                        }
                    );
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    @Override
    public void onResume() {
        super.onResume();${ENABLE_ADS ? '\n        if (adsController != null) {\n            adsController.onResume();\n        }' : ''}
    }

    @Override
    public void onDestroy() {${ENABLE_ADS ? '\n        if (adsController != null) {\n            adsController.destroy();\n            adsController = null;\n        }' : ''}
        if (mediaServer != null) {
            mediaServer.stop();
            mediaServer = null;
        }
        super.onDestroy();
    }

    private String guessMimeType(String name) {
        String ext = detectExt(name);
        switch (ext) {
            case "mp4": case "m4v": return "video/mp4";
            case "webm": return "video/webm";
            case "mkv": return "video/x-matroska";
            case "mov": return "video/quicktime";
            case "avi": return "video/x-msvideo";
            case "3gp": return "video/3gpp";
            case "mp3": return "audio/mpeg";
            case "wav": return "audio/wav";
            case "flac": return "audio/flac";
            case "m4a": case "aac": return "audio/mp4";
            case "ogg": case "opus": return "audio/ogg";
            case "jpg": case "jpeg": return "image/jpeg";
            case "png": return "image/png";
            case "gif": return "image/gif";
            case "webp": return "image/webp";
            case "bmp": return "image/bmp";
            case "svg": return "image/svg+xml";
            case "avif": return "image/avif";
            case "pdf": return "application/pdf";
            case "apk": return "application/vnd.android.package-archive";
            default: return "application/octet-stream";
        }
    }

    private long computeSizeRecursive(File f) {
        if (f == null || !f.exists()) return 0L;
        if (!f.isDirectory()) return f.length();
        long sum = 0L;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) sum += computeSizeRecursive(c);
        }
        return sum;
    }

    private File getRecycleDir() {
        File dir = new File(Environment.getExternalStorageDirectory(), ".FSRecycleBin");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File getRecycleMetaFile() {
        return new File(getRecycleDir(), "metadata.json");
    }

    private synchronized JSONArray readRecycleMeta() {
        File meta = getRecycleMetaFile();
        if (!meta.exists()) return new JSONArray();
        try (FileInputStream in = new FileInputStream(meta);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            String raw = out.toString(StandardCharsets.UTF_8.name()).trim();
            if (raw.isEmpty()) return new JSONArray();
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    private synchronized void writeRecycleMeta(JSONArray arr) {
        try (FileOutputStream out = new FileOutputStream(getRecycleMetaFile(), false)) {
            out.write(arr.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {}
    }

    private synchronized int purgeExpiredRecycleInternal() {
        JSONArray current = readRecycleMeta();
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        int purged = 0;
        File binDir = getRecycleDir();
        for (int i = 0; i < current.length(); i++) {
            JSONObject obj = current.optJSONObject(i);
            if (obj == null) continue;
            long trashedAt = obj.optLong("trashedAt", now);
            String storedName = obj.optString("storedName", "");
            File stored = new File(binDir, storedName);
            if (now - trashedAt > RECYCLE_RETENTION_MS || storedName.isEmpty() || !stored.exists()) {
                if (!storedName.isEmpty() && stored.exists()) deleteRecursive(stored);
                purged++;
            } else {
                kept.put(obj);
            }
        }
        if (purged > 0) writeRecycleMeta(kept);
        return purged;
    }

    private String launchApkInstall(File apkFile) {
        try {
            if (!apkFile.exists() || !apkFile.isFile()) return jsonErr("APK file not found");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(() -> {
                    try {
                        Intent permIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())
                        );
                        permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(permIntent);
                    } catch (Exception ignored) {}
                });
                JSONObject res = new JSONObject();
                res.put("needsPermission", true);
                res.put("ok", true);
                return res.toString();
            }
            Uri uri = FileProvider.getUriForFile(
                MainActivity.this,
                getPackageName() + ".fileprovider",
                apkFile
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            runOnUiThread(() -> {
                try {
                    startActivity(intent);
                } catch (Exception ignored) {}
            });
            return jsonOk(new JSONObject());
        } catch (Exception e) {
            return jsonErr(e.getMessage());
        }
    }

    /** Tiny loopback-only HTTP server with HTTP 206 Range support for smooth video/audio streaming */
    private class FSLocalMediaServer {
        private final ServerSocket serverSocket;
        private final String token;
        private final ExecutorService executor;
        private volatile boolean running = true;

        FSLocalMediaServer() throws IOException {
            this.serverSocket = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            this.token = UUID.randomUUID().toString().replace("-", "");
            this.executor = Executors.newCachedThreadPool();
        }

        int getPort() {
            return serverSocket.getLocalPort();
        }

        String getToken() {
            return token;
        }

        void start() {
            Thread acceptThread = new Thread(() -> {
                while (running) {
                    try {
                        final Socket client = serverSocket.accept();
                        executor.submit(() -> handleClient(client));
                    } catch (IOException ignored) {
                        if (!running) break;
                    }
                }
            }, "FSMediaServer");
            acceptThread.setDaemon(true);
            acceptThread.start();
        }

        void stop() {
            running = false;
            try { serverSocket.close(); } catch (IOException ignored) {}
            executor.shutdownNow();
        }

        private Map<String, String> parseQuery(String query) {
            Map<String, String> map = new HashMap<>();
            if (query == null || query.isEmpty()) return map;
            String[] pairs = query.split("&");
            for (String pair : pairs) {
                int eq = pair.indexOf('=');
                if (eq <= 0) continue;
                try {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    map.put(k, v);
                } catch (Exception ignored) {}
            }
            return map;
        }

        private void writeSimpleResponse(OutputStream out, int code, String status, String msg) throws IOException {
            byte[] body = msg.getBytes(StandardCharsets.UTF_8);
            String headers = "HTTP/1.1 " + code + " " + status + "\\r\\n"
                + "Content-Type: text/plain; charset=utf-8\\r\\n"
                + "Access-Control-Allow-Origin: *\\r\\n"
                + "Content-Length: " + body.length + "\\r\\n"
                + "Connection: close\\r\\n\\r\\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.write(body);
            out.flush();
        }

        private void handleClient(Socket socket) {
            try (Socket s = socket;
                 BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII));
                 OutputStream out = new BufferedOutputStream(s.getOutputStream())) {

                String requestLine = reader.readLine();
                if (requestLine == null || requestLine.isEmpty()) return;
                String[] parts = requestLine.split(" ");
                if (parts.length < 2) return;
                String method = parts[0];
                String target = parts[1];

                String rangeHeader = null;
                String line;
                while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    if (line.regionMatches(true, 0, "Range:", 0, 6)) {
                        rangeHeader = line.substring(6).trim();
                    }
                }

                if ("OPTIONS".equalsIgnoreCase(method)) {
                    String headers = "HTTP/1.1 204 No Content\\r\\n"
                        + "Access-Control-Allow-Origin: *\\r\\n"
                        + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\\r\\n"
                        + "Access-Control-Allow-Headers: Range\\r\\n"
                        + "Connection: close\\r\\n\\r\\n";
                    out.write(headers.getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    return;
                }

                if (!"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method)) {
                    writeSimpleResponse(out, 405, "Method Not Allowed", "Method Not Allowed");
                    return;
                }

                int qIdx = target.indexOf('?');
                String route = qIdx >= 0 ? target.substring(0, qIdx) : target;
                Map<String, String> q = parseQuery(qIdx >= 0 ? target.substring(qIdx + 1) : "");
                if (!token.equals(q.get("token"))) {
                    writeSimpleResponse(out, 403, "Forbidden", "Forbidden");
                    return;
                }

                if ("/thumb".equals(route)) {
                    serveVideoThumb(out, q.get("path"), "HEAD".equalsIgnoreCase(method));
                    return;
                }

                if ("/app-icon".equals(route)) {
                    serveAppIcon(out, q.get("pkg"), "HEAD".equalsIgnoreCase(method));
                    return;
                }

                if ("/apk-icon".equals(route)) {
                    serveApkIcon(out, q.get("path"), "HEAD".equalsIgnoreCase(method));
                    return;
                }

                if (!"/media".equals(route)) {
                    writeSimpleResponse(out, 404, "Not Found", "Not Found");
                    return;
                }
                String filePath = q.get("path");
                if (filePath == null || filePath.isEmpty()) {
                    writeSimpleResponse(out, 400, "Bad Request", "Missing path");
                    return;
                }

                File file = new File(filePath);
                if (!isAllowedPath(file) || !file.exists() || !file.isFile()) {
                    writeSimpleResponse(out, 404, "Not Found", "File not found");
                    return;
                }

                long fileLength = file.length();
                long start = 0L;
                long end = Math.max(0L, fileLength - 1L);
                boolean isPartial = false;

                if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                    String spec = rangeHeader.substring(6).trim();
                    int comma = spec.indexOf(',');
                    if (comma >= 0) spec = spec.substring(0, comma).trim();
                    int dash = spec.indexOf('-');
                    if (dash >= 0) {
                        String sPart = spec.substring(0, dash).trim();
                        String ePart = spec.substring(dash + 1).trim();
                        try {
                            if (sPart.isEmpty() && !ePart.isEmpty()) {
                                long suffix = Long.parseLong(ePart);
                                start = Math.max(0L, fileLength - suffix);
                            } else {
                                if (!sPart.isEmpty()) start = Long.parseLong(sPart);
                                if (!ePart.isEmpty()) end = Long.parseLong(ePart);
                            }
                            if (end >= fileLength) end = fileLength - 1L;
                            if (start > end || start >= fileLength) {
                                String headers = "HTTP/1.1 416 Range Not Satisfiable\\r\\n"
                                    + "Content-Range: bytes */" + fileLength + "\\r\\n"
                                    + "Connection: close\\r\\n\\r\\n";
                                out.write(headers.getBytes(StandardCharsets.US_ASCII));
                                out.flush();
                                return;
                            }
                            isPartial = true;
                        } catch (NumberFormatException ignored) {}
                    }
                }

                long contentLength = fileLength == 0 ? 0L : (end - start + 1L);
                String mime = guessMimeType(file.getName());
                StringBuilder headers = new StringBuilder();
                headers.append(isPartial ? "HTTP/1.1 206 Partial Content\\r\\n" : "HTTP/1.1 200 OK\\r\\n");
                headers.append("Content-Type: ").append(mime).append("\\r\\n");
                headers.append("Accept-Ranges: bytes\\r\\n");
                headers.append("Access-Control-Allow-Origin: *\\r\\n");
                headers.append("Content-Length: ").append(contentLength).append("\\r\\n");
                if (isPartial) {
                    headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(fileLength).append("\\r\\n");
                }
                headers.append("Cache-Control: private, max-age=300\\r\\n");
                headers.append("Connection: close\\r\\n\\r\\n");
                out.write(headers.toString().getBytes(StandardCharsets.US_ASCII));
                out.flush();

                if ("HEAD".equalsIgnoreCase(method) || contentLength == 0L) return;

                try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                    raf.seek(start);
                    byte[] buf = new byte[64 * 1024];
                    long remaining = contentLength;
                    while (remaining > 0) {
                        int toRead = (int) Math.min(buf.length, remaining);
                        int read = raf.read(buf, 0, toRead);
                        if (read <= 0) break;
                        out.write(buf, 0, read);
                        remaining -= read;
                    }
                    out.flush();
                }
            } catch (IOException ignored) {
                // Client disconnected or seek canceled
            }
        }

        private void serveBytes(OutputStream out, String mime, byte[] data, boolean headOnly) throws IOException {
            String headers = "HTTP/1.1 200 OK\\r\\n"
                + "Content-Type: " + mime + "\\r\\n"
                + "Access-Control-Allow-Origin: *\\r\\n"
                + "Cache-Control: private, max-age=86400\\r\\n"
                + "Content-Length: " + data.length + "\\r\\n"
                + "Connection: close\\r\\n\\r\\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            if (!headOnly && data.length > 0) out.write(data);
            out.flush();
        }

        private void serveVideoThumb(OutputStream out, String filePath, boolean headOnly) throws IOException {
            if (filePath == null || filePath.isEmpty()) {
                writeSimpleResponse(out, 400, "Bad Request", "Missing path");
                return;
            }
            File file = new File(filePath);
            if (!isAllowedPath(file) || !file.exists() || !file.isFile()) {
                writeSimpleResponse(out, 404, "Not Found", "Video not found");
                return;
            }
            File cacheDir = new File(getCacheDir(), "vid_thumbs");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            String cacheKey = Integer.toHexString((file.getAbsolutePath() + ":" + file.lastModified() + ":" + file.length()).hashCode()) + "_" + file.length() + ".jpg";
            File cached = new File(cacheDir, cacheKey);
            if (!cached.exists()) {
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(file.getAbsolutePath());
                    Bitmap frame = retriever.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame == null) frame = retriever.getFrameAtTime(0L);
                    if (frame == null) {
                        writeSimpleResponse(out, 404, "Not Found", "No frame available");
                        return;
                    }
                    int maxDim = 320;
                    int w = frame.getWidth();
                    int h = frame.getHeight();
                    Bitmap scaled = frame;
                    if (w > maxDim || h > maxDim) {
                        float ratio = Math.min((float) maxDim / w, (float) maxDim / h);
                        scaled = Bitmap.createScaledBitmap(frame, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
                    }
                    try (FileOutputStream fos = new FileOutputStream(cached)) {
                        scaled.compress(Bitmap.CompressFormat.JPEG, 80, fos);
                    }
                    if (scaled != frame) scaled.recycle();
                    frame.recycle();
                } catch (Exception e) {
                    writeSimpleResponse(out, 404, "Not Found", "Thumbnail unavailable");
                    return;
                } finally {
                    try { retriever.release(); } catch (Exception ignored) {}
                }
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (FileInputStream fis = new FileInputStream(cached)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
            }
            serveBytes(out, "image/jpeg", baos.toByteArray(), headOnly);
        }

        private void serveAppIcon(OutputStream out, String pkg, boolean headOnly) throws IOException {
            if (pkg == null || pkg.isEmpty()) {
                writeSimpleResponse(out, 400, "Bad Request", "Missing pkg");
                return;
            }
            File cacheDir = new File(getCacheDir(), "app_icons");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            String safeKey = pkg.replaceAll("[^a-zA-Z0-9._-]", "_") + ".png";
            File cached = new File(cacheDir, safeKey);
            if (!cached.exists()) {
                try {
                    PackageManager pm = getPackageManager();
                    Drawable icon = pm.getApplicationIcon(pkg);
                    int size = 96;
                    Bitmap bmp;
                    if (icon instanceof BitmapDrawable && ((BitmapDrawable) icon).getBitmap() != null) {
                        Bitmap orig = ((BitmapDrawable) icon).getBitmap();
                        bmp = Bitmap.createScaledBitmap(orig, size, size, true);
                    } else {
                        bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                        Canvas canvas = new Canvas(bmp);
                        icon.setBounds(0, 0, size, size);
                        icon.draw(canvas);
                    }
                    try (FileOutputStream fos = new FileOutputStream(cached)) {
                        bmp.compress(Bitmap.CompressFormat.PNG, 90, fos);
                    }
                    bmp.recycle();
                } catch (Exception e) {
                    writeSimpleResponse(out, 404, "Not Found", "Icon unavailable");
                    return;
                }
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (FileInputStream fis = new FileInputStream(cached)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
            }
            serveBytes(out, "image/png", baos.toByteArray(), headOnly);
        }

        private void serveApkIcon(OutputStream out, String filePath, boolean headOnly) throws IOException {
            if (filePath == null || filePath.isEmpty()) {
                writeSimpleResponse(out, 400, "Bad Request", "Missing path");
                return;
            }
            File file = new File(filePath);
            if (!isAllowedPath(file) || !file.exists() || !file.isFile()) {
                writeSimpleResponse(out, 404, "Not Found", "APK not found");
                return;
            }
            File cacheDir = new File(getCacheDir(), "apk_icons");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            String cacheKey = Integer.toHexString((file.getAbsolutePath() + ":" + file.lastModified() + ":" + file.length()).hashCode()) + "_" + file.length() + ".png";
            File cached = new File(cacheDir, cacheKey);
            if (!cached.exists()) {
                try {
                    PackageManager pm = getPackageManager();
                    PackageInfo pi = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
                    if (pi == null || pi.applicationInfo == null) {
                        writeSimpleResponse(out, 404, "Not Found", "Invalid APK");
                        return;
                    }
                    pi.applicationInfo.sourceDir = file.getAbsolutePath();
                    pi.applicationInfo.publicSourceDir = file.getAbsolutePath();
                    Drawable icon = pi.applicationInfo.loadIcon(pm);
                    if (icon == null) {
                        writeSimpleResponse(out, 404, "Not Found", "No icon");
                        return;
                    }
                    int size = 96;
                    Bitmap bmp;
                    if (icon instanceof BitmapDrawable && ((BitmapDrawable) icon).getBitmap() != null) {
                        bmp = Bitmap.createScaledBitmap(((BitmapDrawable) icon).getBitmap(), size, size, true);
                    } else {
                        bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                        Canvas canvas = new Canvas(bmp);
                        icon.setBounds(0, 0, size, size);
                        icon.draw(canvas);
                    }
                    try (FileOutputStream fos = new FileOutputStream(cached)) {
                        bmp.compress(Bitmap.CompressFormat.PNG, 90, fos);
                    }
                    bmp.recycle();
                } catch (Exception e) {
                    writeSimpleResponse(out, 404, "Not Found", "APK icon unavailable");
                    return;
                }
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (FileInputStream fis = new FileInputStream(cached)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
            }
            serveBytes(out, "image/png", baos.toByteArray(), headOnly);
        }
    }

    private boolean checkStorageGranted() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.READ_EXTERNAL_STORAGE
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestLegacyOrMediaPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ActivityCompat.requestPermissions(
                this,
                new String[]{
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VIDEO,
                    Manifest.permission.READ_MEDIA_AUDIO
                },
                REQ_STORAGE_PERMISSIONS
            );
        } else {
            ActivityCompat.requestPermissions(
                this,
                new String[]{
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                },
                REQ_STORAGE_PERMISSIONS
            );
        }
    }

    private boolean isAllowedPath(File target) {
        try {
            String canonical = target.getCanonicalPath();
            String primary = Environment.getExternalStorageDirectory().getCanonicalPath();
            if (canonical.equals(primary) || canonical.startsWith(primary + File.separator)) {
                return true;
            }
            if (canonical.equals("/storage") || canonical.startsWith("/storage/")) {
                return true;
            }
            String cacheCanon = getCacheDir().getCanonicalPath();
            if (canonical.equals(cacheCanon) || canonical.startsWith(cacheCanon + File.separator)) {
                return true;
            }
        } catch (IOException ignored) {
            return false;
        }
        return false;
    }

    private boolean isZipMagic(File f) {
        if (f == null || !f.isFile() || f.length() < 22) return false;
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] h = new byte[4];
            if (fis.read(h) != 4) return false;
            return h[0] == 0x50 && h[1] == 0x4B &&
                ((h[2] == 0x03 && h[3] == 0x04) ||
                 (h[2] == 0x05 && h[3] == 0x06) ||
                 (h[2] == 0x07 && h[3] == 0x08));
        } catch (Exception ignored) {
            return false;
        }
    }

    private static final Set<String> KNOWN_ZIP_EXTS = new HashSet<>(Arrays.asList(
        "zip","zipx","apk","xapk","apkm","jar","war","ear","aar","ipa","crx","xpi",
        "docx","xlsx","pptx","odt","ods","odp","epub","cbz","fps","kmz","whl","egg","nupkg",
        "mcpack","mcaddon","mcworld","mctemplate","pk3","pk4","unitypackage","theme"
    ));

    private long[] countDirStats(File dir, int depth) {
        long bytes = 0L;
        long filesCount = 0L;
        long foldersCount = 0L;
        if (dir == null || depth > 12) return new long[]{0L, 0L, 0L};
        File[] children = dir.listFiles();
        if (children == null) return new long[]{0L, 0L, 0L};
        for (File c : children) {
            if (c.isDirectory()) {
                foldersCount++;
                long[] sub = countDirStats(c, depth + 1);
                bytes += sub[0];
                filesCount += sub[1];
                foldersCount += sub[2];
            } else {
                filesCount++;
                bytes += c.length();
            }
        }
        return new long[]{bytes, filesCount, foldersCount};
    }

    private String sanitizeName(String raw) {
        if (raw == null) return "";
        String cleaned = raw.trim().replace("/", "").replace("\\\\", "");
        if (cleaned.equals(".") || cleaned.equals("..")) return "";
        return cleaned;
    }

    private String jsonOk(JSONObject obj) {
        try {
            obj.put("ok", true);
        } catch (Exception ignored) {}
        return obj.toString();
    }

    private String jsonErr(String message) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", false);
            obj.put("error", message == null ? "Operation failed" : message);
        } catch (Exception ignored) {}
        return obj.toString();
    }

    private boolean deleteRecursive(File file) {
        if (!file.exists()) return true;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (!deleteRecursive(child)) return false;
                }
            }
        }
        return file.delete();
    }

    private void copyFileContent(File src, File dest) throws IOException {
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[16384];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
        }
    }

    private void copyRecursive(File src, File dest) throws IOException {
        if (src.isDirectory()) {
            if (!dest.exists() && !dest.mkdirs()) {
                throw new IOException("Could not create folder: " + dest.getName());
            }
            File[] children = src.listFiles();
            if (children != null) {
                for (File child : children) {
                    copyRecursive(child, new File(dest, child.getName()));
                }
            }
        } else {
            copyFileContent(src, dest);
        }
    }

    private File resolveUniqueTarget(File destDir, String name, boolean isDir) {
        File candidate = new File(destDir, name);
        if (!candidate.exists()) return candidate;
        int dot = !isDir ? name.lastIndexOf('.') : -1;
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        int i = 1;
        while (candidate.exists() && i < 1000) {
            candidate = new File(destDir, base + " (" + i + ")" + ext);
            i++;
        }
        return candidate;
    }

    private String detectExt(String name) {
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot == name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.US);
    }

    private boolean matchesCategory(File f, String category) {
        String ext = detectExt(f.getName());
        switch (category) {
            case "images":
                return Arrays.asList("jpg","jpeg","png","gif","webp","svg","bmp","heic","avif").contains(ext);
            case "audio":
                return Arrays.asList("mp3","wav","flac","aac","m4a","ogg","opus").contains(ext);
            case "videos":
                return Arrays.asList("mp4","mkv","mov","webm","avi","m4v").contains(ext);
            case "apks":
                return "apk".equals(ext);
            case "archives":
                return Arrays.asList("zip","rar","7z","tar","gz","bz2","xz").contains(ext);
            case "documents":
                return Arrays.asList("pdf","doc","docx","xls","xlsx","ppt","pptx","txt","md","csv","json","xml","yaml","yml","log","ini","cfg","conf","js","ts","tsx","jsx","html","css","py","java","kt","sh","sql","rtf").contains(ext);
            case "recent":
                return true;
            default:
                return false;
        }
    }

    private void scanDirForCategory(File dir, String category, int depth, List<File> out, int maxResults) {
        if (depth > 5 || out.size() >= maxResults) return;
        String name = dir.getName();
        if (depth > 0 && name.startsWith(".")) return;
        String abs = dir.getAbsolutePath();
        if (abs.contains("/Android/data") || abs.contains("/Android/obb")) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (out.size() >= maxResults && !"recent".equals(category)) break;
            if (f.isDirectory()) {
                scanDirForCategory(f, category, depth + 1, out, maxResults);
            } else if (!f.getName().startsWith(".") && matchesCategory(f, category)) {
                out.add(f);
            }
        }
    }

    public class FSNativeBridge {
        @JavascriptInterface
        public boolean isAndroid() {
            return true;
        }

        @JavascriptInterface
        public boolean hasStoragePermission() {
            return checkStorageGranted();
        }

        @JavascriptInterface
        public void requestStoragePermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
                    openAllFilesAccessSettings();
                } else {
                    requestLegacyOrMediaPermissions();
                }
            });
        }

        @JavascriptInterface
        public void openAllFilesAccessSettings() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Exception e) {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                        startActivity(intent);
                    }
                } else {
                    requestLegacyOrMediaPermissions();
                }
            });
        }

        @JavascriptInterface
        public String getStorageRoots() {
            JSONArray roots = new JSONArray();
            Set<String> seen = new HashSet<>();
            try {
                File primary = Environment.getExternalStorageDirectory();
                addVolumeEntry(roots, seen, "internal", "Internal Storage", primary);

                File[] extDirs = getExternalFilesDirs(null);
                if (extDirs != null) {
                    int sdIdx = 1;
                    for (File d : extDirs) {
                        if (d == null) continue;
                        String p = d.getAbsolutePath();
                        int marker = p.indexOf("/Android/data/");
                        if (marker > 0) {
                            File volRoot = new File(p.substring(0, marker));
                            if (!seen.contains(volRoot.getAbsolutePath()) && volRoot.exists() && volRoot.canRead()) {
                                String label = sdIdx == 1 ? "SD Card" : "SD Card " + sdIdx;
                                addVolumeEntry(roots, seen, "sdcard" + sdIdx, label, volRoot);
                                sdIdx++;
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}
            return roots.toString();
        }

        private void addVolumeEntry(JSONArray arr, Set<String> seen, String id, String label, File root) {
            try {
                String path = root.getCanonicalPath();
                if (seen.contains(path)) return;
                seen.add(path);
                StatFs stat = new StatFs(path);
                long total = stat.getTotalBytes();
                long avail = stat.getAvailableBytes();
                long used = Math.max(0L, total - avail);
                JSONObject o = new JSONObject();
                o.put("id", id);
                o.put("label", label);
                o.put("rootPath", path);
                o.put("capacityBytes", total);
                o.put("freeBytes", avail);
                o.put("usedBytes", used);
                arr.put(o);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String listDirectory(String dirPath) {
            try {
                File dir = new File(dirPath);
                if (!isAllowedPath(dir)) return jsonErr("Path outside storage");
                if (!dir.exists() || !dir.isDirectory()) return jsonErr("Folder not found");
                File[] files = dir.listFiles();
                if (files == null) {
                    return jsonErr("Cannot read folder (Android may restrict access here)");
                }
                JSONArray items = new JSONArray();
                for (File f : files) {
                    JSONObject item = new JSONObject();
                    boolean isDir = f.isDirectory();
                    item.put("name", f.getName());
                    item.put("path", f.getAbsolutePath());
                    item.put("isDirectory", isDir);
                    item.put("size", isDir ? 0L : f.length());
                    item.put("modifiedAt", f.lastModified());
                    item.put("readable", f.canRead());
                    if (isDir) {
                        String[] childNames = f.list();
                        if (childNames == null) {
                            item.put("itemCount", -1);
                            item.put("visibleItemCount", -1);
                        } else {
                            int vis = 0;
                            for (String cn : childNames) {
                                if (cn != null && !cn.startsWith(".")) vis++;
                            }
                            item.put("itemCount", childNames.length);
                            item.put("visibleItemCount", vis);
                        }
                    } else {
                        String ext = detectExt(f.getName());
                        if (KNOWN_ZIP_EXTS.contains(ext) || (!ext.equals("mp4") && !ext.equals("mkv") && !ext.equals("jpg") && !ext.equals("jpeg") && !ext.equals("png") && !ext.equals("webp") && !ext.equals("gif") && !ext.equals("mp3") && !ext.equals("wav") && !ext.equals("flac") && !ext.equals("pdf") && !ext.equals("txt") && !ext.equals("json") && !ext.equals("html") && f.length() >= 22 && isZipMagic(f))) {
                            item.put("isZipLike", true);
                        }
                    }
                    items.put(item);
                }
                JSONObject res = new JSONObject();
                res.put("items", items);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String createFolder(String parentPath, String name) {
            try {
                String safe = sanitizeName(name);
                if (safe.isEmpty()) return jsonErr("Invalid folder name");
                File parent = new File(parentPath);
                if (!isAllowedPath(parent) || !parent.isDirectory()) return jsonErr("Invalid parent folder");
                File target = resolveUniqueTarget(parent, safe, true);
                if (!target.mkdirs()) return jsonErr("Failed to create folder");
                JSONObject res = new JSONObject();
                res.put("path", target.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String createFile(String parentPath, String name) {
            try {
                String safe = sanitizeName(name);
                if (safe.isEmpty()) return jsonErr("Invalid file name");
                File parent = new File(parentPath);
                if (!isAllowedPath(parent) || !parent.isDirectory()) return jsonErr("Invalid parent folder");
                File target = resolveUniqueTarget(parent, safe, false);
                if (!target.createNewFile()) return jsonErr("Failed to create file");
                JSONObject res = new JSONObject();
                res.put("path", target.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String renameItem(String itemPath, String newName) {
            try {
                String safe = sanitizeName(newName);
                if (safe.isEmpty()) return jsonErr("Invalid name");
                File src = new File(itemPath);
                if (!isAllowedPath(src) || !src.exists()) return jsonErr("Item not found");
                File parent = src.getParentFile();
                if (parent == null) return jsonErr("Cannot rename root");
                File dest = new File(parent, safe);
                if (!src.renameTo(dest)) return jsonErr("Rename failed");
                JSONObject res = new JSONObject();
                res.put("path", dest.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String deleteItem(String itemPath) {
            try {
                File target = new File(itemPath);
                if (!isAllowedPath(target)) return jsonErr("Path outside storage");
                if (target.getCanonicalPath().equals(Environment.getExternalStorageDirectory().getCanonicalPath())) {
                    return jsonErr("Cannot delete storage root");
                }
                if (!deleteRecursive(target)) return jsonErr("Could not delete item");
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String moveItem(String srcPath, String destDirPath) {
            try {
                File src = new File(srcPath);
                File destDir = new File(destDirPath);
                if (!isAllowedPath(src) || !isAllowedPath(destDir)) return jsonErr("Path outside storage");
                if (!src.exists() || !destDir.isDirectory()) return jsonErr("Source or destination invalid");
                String srcCanon = src.getCanonicalPath();
                String destCanon = destDir.getCanonicalPath();
                if (src.isDirectory() && (destCanon.equals(srcCanon) || destCanon.startsWith(srcCanon + File.separator))) {
                    return jsonErr("Cannot move folder into itself");
                }
                File dest = resolveUniqueTarget(destDir, src.getName(), src.isDirectory());
                if (!src.renameTo(dest)) {
                    copyRecursive(src, dest);
                    deleteRecursive(src);
                }
                JSONObject res = new JSONObject();
                res.put("path", dest.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String copyItem(String srcPath, String destDirPath) {
            try {
                File src = new File(srcPath);
                File destDir = new File(destDirPath);
                if (!isAllowedPath(src) || !isAllowedPath(destDir)) return jsonErr("Path outside storage");
                if (!src.exists() || !destDir.isDirectory()) return jsonErr("Source or destination invalid");
                String srcCanon = src.getCanonicalPath();
                String destCanon = destDir.getCanonicalPath();
                if (src.isDirectory() && (destCanon.equals(srcCanon) || destCanon.startsWith(srcCanon + File.separator))) {
                    return jsonErr("Cannot copy folder into itself");
                }
                File dest = resolveUniqueTarget(destDir, src.getName(), src.isDirectory());
                copyRecursive(src, dest);
                JSONObject res = new JSONObject();
                res.put("path", dest.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String readTextFile(String filePath, int maxBytes) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f) || !f.isFile()) return jsonErr("File not found");
                int limit = maxBytes > 0 ? maxBytes : 2 * 1024 * 1024;
                boolean truncated = f.length() > limit;
                int toRead = (int) Math.min(f.length(), limit);
                ByteArrayOutputStream out = new ByteArrayOutputStream(toRead);
                try (FileInputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[8192];
                    int remaining = toRead;
                    while (remaining > 0) {
                        int n = in.read(buf, 0, Math.min(buf.length, remaining));
                        if (n <= 0) break;
                        out.write(buf, 0, n);
                        remaining -= n;
                    }
                }
                JSONObject res = new JSONObject();
                res.put("content", out.toString(StandardCharsets.UTF_8.name()));
                res.put("truncated", truncated);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String writeTextFile(String filePath, String content) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f)) return jsonErr("Path outside storage");
                byte[] data = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);
                try (FileOutputStream out = new FileOutputStream(f, false)) {
                    out.write(data);
                }
                JSONObject res = new JSONObject();
                res.put("size", data.length);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String readFileBase64(String filePath, int maxBytes) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f) || !f.isFile()) return jsonErr("File not found");
                int limit = maxBytes > 0 ? maxBytes : 18 * 1024 * 1024;
                if (f.length() > limit) {
                    return jsonErr("File is too large for inline preview. Tap Open With to view it natively.");
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream((int) f.length());
                try (FileInputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                }
                JSONObject res = new JSONObject();
                res.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                res.put("size", f.length());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String writeFileBase64(String dirPath, String fileName, String base64) {
            try {
                String safe = sanitizeName(fileName);
                if (safe.isEmpty()) return jsonErr("Invalid filename");
                File dir = new File(dirPath);
                if (!isAllowedPath(dir) || !dir.isDirectory()) return jsonErr("Invalid folder");
                File target = resolveUniqueTarget(dir, safe, false);
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                try (FileOutputStream out = new FileOutputStream(target)) {
                    out.write(data);
                }
                JSONObject res = new JSONObject();
                res.put("path", target.getAbsolutePath());
                res.put("size", data.length);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String openFileExternally(String filePath, String mimeType) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f) || !f.exists()) return jsonErr("File not found");
                Uri uri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    f
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, (mimeType == null || mimeType.isEmpty()) ? "*/*" : mimeType);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try {
                        startActivity(Intent.createChooser(intent, "Open with"));
                    } catch (Exception ignored) {}
                });
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String scanCategory(String category, int maxResults) {
            try {
                int limit = maxResults > 0 ? Math.min(maxResults, 500) : 200;
                List<File> found = new ArrayList<>();
                File rootDir = Environment.getExternalStorageDirectory();
                scanDirForCategory(rootDir, category == null ? "recent" : category, 0, found, "recent".equals(category) ? 600 : limit);
                if ("recent".equals(category)) {
                    Collections.sort(found, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                    if (found.size() > limit) found = found.subList(0, limit);
                }
                JSONArray items = new JSONArray();
                for (File f : found) {
                    JSONObject item = new JSONObject();
                    item.put("name", f.getName());
                    item.put("path", f.getAbsolutePath());
                    item.put("isDirectory", false);
                    item.put("size", f.length());
                    item.put("modifiedAt", f.lastModified());
                    item.put("readable", f.canRead());
                    items.put(item);
                }
                JSONObject res = new JSONObject();
                res.put("items", items);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String getMediaServerInfo() {
            if (mediaServer == null) return jsonErr("Media server unavailable");
            try {
                JSONObject res = new JSONObject();
                res.put("baseUrl", "http://127.0.0.1:" + mediaServer.getPort());
                res.put("token", mediaServer.getToken());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String installApk(String filePath) {
            File f = new File(filePath);
            if (!isAllowedPath(f)) return jsonErr("Path outside storage");
            return launchApkInstall(f);
        }

        @JavascriptInterface
        public String listZipEntries(String zipPath) {
            try {
                File f = new File(zipPath);
                if (!isAllowedPath(f) || !f.isFile()) return jsonErr("Archive not found");
                JSONArray items = new JSONArray();
                try (ZipFile zip = new ZipFile(f)) {
                    Enumeration<? extends ZipEntry> entries = zip.entries();
                    int count = 0;
                    while (entries.hasMoreElements() && count < 5000) {
                        ZipEntry entry = entries.nextElement();
                        JSONObject obj = new JSONObject();
                        obj.put("name", entry.getName());
                        obj.put("size", Math.max(0L, entry.getSize()));
                        obj.put("compressedSize", Math.max(0L, entry.getCompressedSize()));
                        obj.put("isDir", entry.isDirectory());
                        items.put(obj);
                        count++;
                    }
                }
                JSONObject res = new JSONObject();
                res.put("items", items);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public boolean isZipArchive(String filePath) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f) || !f.isFile()) return false;
                return isZipMagic(f);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String readZipEntryText(String zipPath, String entryName, int maxBytes) {
            try {
                File f = new File(zipPath);
                if (!isAllowedPath(f) || !f.isFile()) return jsonErr("Archive not found");
                int limit = maxBytes > 0 ? maxBytes : 2 * 1024 * 1024;
                try (ZipFile zip = new ZipFile(f)) {
                    ZipEntry entry = zip.getEntry(entryName);
                    if (entry == null || entry.isDirectory()) return jsonErr("Entry not found");
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    boolean truncated = false;
                    try (InputStream in = zip.getInputStream(entry)) {
                        byte[] buf = new byte[8192];
                        int total = 0;
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            if (total + n > limit) {
                                out.write(buf, 0, limit - total);
                                truncated = true;
                                break;
                            }
                            out.write(buf, 0, n);
                            total += n;
                        }
                    }
                    JSONObject res = new JSONObject();
                    res.put("content", out.toString(StandardCharsets.UTF_8.name()));
                    res.put("truncated", truncated);
                    return jsonOk(res);
                }
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String extractZipEntryToCache(String zipPath, String entryName) {
            try {
                File zipFile = new File(zipPath);
                if (!isAllowedPath(zipFile) || !zipFile.isFile()) return jsonErr("Archive not found");
                File outDir = new File(getCacheDir(), "zip_preview");
                if (!outDir.exists()) outDir.mkdirs();
                String baseName = entryName;
                int slash = baseName.lastIndexOf('/');
                if (slash >= 0) baseName = baseName.substring(slash + 1);
                String safeName = sanitizeName(baseName);
                if (safeName.isEmpty()) safeName = "entry";
                String prefix = Integer.toHexString((zipPath + "::" + entryName).hashCode());
                File target = new File(outDir, prefix + "_" + safeName);
                try (ZipFile zip = new ZipFile(zipFile)) {
                    ZipEntry entry = zip.getEntry(entryName);
                    if (entry == null || entry.isDirectory()) return jsonErr("Entry not found");
                    try (InputStream in = zip.getInputStream(entry);
                         FileOutputStream out = new FileOutputStream(target)) {
                        byte[] buf = new byte[32 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    }
                }
                JSONObject res = new JSONObject();
                res.put("path", target.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        private JSONObject readApkMetadata(File apkFile) throws Exception {
            PackageManager pm = getPackageManager();
            PackageInfo pi = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), PackageManager.GET_PERMISSIONS);
            if (pi == null) return null;
            if (pi.applicationInfo != null) {
                pi.applicationInfo.sourceDir = apkFile.getAbsolutePath();
                pi.applicationInfo.publicSourceDir = apkFile.getAbsolutePath();
            }
            String label = pi.packageName;
            if (pi.applicationInfo != null) {
                try {
                    CharSequence cs = pm.getApplicationLabel(pi.applicationInfo);
                    if (cs != null && cs.length() > 0) label = cs.toString();
                } catch (Exception ignored) {}
            }
            JSONObject obj = new JSONObject();
            obj.put("label", label);
            obj.put("packageName", pi.packageName == null ? "" : pi.packageName);
            obj.put("versionName", pi.versionName == null ? "1.0" : pi.versionName);
            long vCode = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            obj.put("versionCode", vCode);
            if (pi.applicationInfo != null) {
                if (Build.VERSION.SDK_INT >= 24) {
                    obj.put("minSdk", "API " + pi.applicationInfo.minSdkVersion);
                }
                obj.put("targetSdk", "API " + pi.applicationInfo.targetSdkVersion);
            }
            obj.put("size", apkFile.length());
            obj.put("modifiedAt", apkFile.lastModified());
            JSONArray perms = new JSONArray();
            if (pi.requestedPermissions != null) {
                for (String p : pi.requestedPermissions) {
                    if (p != null) perms.put(p);
                }
            }
            obj.put("permissions", perms);
            return obj;
        }

        @JavascriptInterface
        public String getApkInfo(String filePath) {
            try {
                File f = new File(filePath);
                if (!isAllowedPath(f) || !f.isFile()) return jsonErr("APK file not found");
                JSONObject info = readApkMetadata(f);
                if (info == null) return jsonErr("Could not parse APK package info");
                JSONObject res = new JSONObject();
                res.put("info", info);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String getZipApkInfo(String zipPath, String entryName) {
            try {
                String extRaw = extractZipEntryToCache(zipPath, entryName);
                JSONObject extObj = new JSONObject(extRaw);
                if (!extObj.optBoolean("ok", false)) return extRaw;
                File apk = new File(extObj.getString("path"));
                JSONObject info = readApkMetadata(apk);
                if (info == null) return jsonErr("Could not parse APK inside archive");
                JSONObject res = new JSONObject();
                res.put("info", info);
                res.put("cachedPath", apk.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String extractZipEntriesToDir(String zipPath, String entryPathsJson, String destDirPath) {
            try {
                File zipFile = new File(zipPath);
                File destDir = new File(destDirPath);
                if (!isAllowedPath(zipFile) || !zipFile.isFile()) return jsonErr("Archive not found");
                if (!isAllowedPath(destDir)) return jsonErr("Destination outside storage");
                if (!destDir.exists() && !destDir.mkdirs()) return jsonErr("Could not create destination folder");
                JSONArray requested = new JSONArray(entryPathsJson);
                List<String> targets = new ArrayList<>();
                for (int i = 0; i < requested.length(); i++) {
                    String s = requested.optString(i, "").replace('\\\\', '/').replaceAll("^/+", "");
                    if (!s.isEmpty()) targets.add(s);
                }
                if (targets.isEmpty()) return jsonErr("No entries selected");
                String destCanonical = destDir.getCanonicalPath() + File.separator;
                int extractedCount = 0;
                try (ZipFile zip = new ZipFile(zipFile)) {
                    Enumeration<? extends ZipEntry> entries = zip.entries();
                    while (entries.hasMoreElements()) {
                        ZipEntry entry = entries.nextElement();
                        String eName = entry.getName().replace('\\\\', '/').replaceAll("^/+", "");
                        String matchedBase = null;
                        for (String t : targets) {
                            if (t.endsWith("/")) {
                                if (eName.startsWith(t)) {
                                    int prevSlash = t.substring(0, t.length() - 1).lastIndexOf('/');
                                    matchedBase = prevSlash >= 0 ? eName.substring(prevSlash + 1) : eName;
                                    break;
                                }
                            } else if (eName.equals(t)) {
                                int slash = eName.lastIndexOf('/');
                                matchedBase = slash >= 0 ? eName.substring(slash + 1) : eName;
                                break;
                            }
                        }
                        if (matchedBase == null || matchedBase.isEmpty()) continue;
                        File outFile = new File(destDir, matchedBase);
                        String outCanonical = outFile.getCanonicalPath();
                        if (!outCanonical.startsWith(destCanonical)) continue;
                        if (entry.isDirectory()) {
                            outFile.mkdirs();
                            continue;
                        }
                        File parent = outFile.getParentFile();
                        if (parent != null && !parent.exists()) parent.mkdirs();
                        if (outFile.exists()) {
                            outFile = resolveUniqueTarget(parent != null ? parent : destDir, outFile.getName(), false);
                        }
                        try (InputStream in = zip.getInputStream(entry);
                             FileOutputStream out = new FileOutputStream(outFile)) {
                            byte[] buf = new byte[32 * 1024];
                            int n;
                            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        }
                        extractedCount++;
                    }
                }
                JSONObject res = new JSONObject();
                res.put("count", extractedCount);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public void setImmersiveFullscreen(boolean enabled) {
            runOnUiThread(() -> {
                if (getWindow() == null) return;
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                if (enabled) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.statusBars());
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    controller.show(WindowInsetsCompat.Type.statusBars());
                    getWindow().setStatusBarColor(Color.parseColor("#1D6FD8"));
                    controller.setAppearanceLightStatusBars(false);
                }
            });
        }

        private void collectDeepFiles(File dir, int depth, List<File> out, int limit) {
            if (dir == null || depth > 7 || out.size() >= limit) return;
            File[] children = dir.listFiles();
            if (children == null) return;
            for (File f : children) {
                if (out.size() >= limit) break;
                if (f.isDirectory()) {
                    String n = f.getName();
                    if (".".equals(n) || "..".equals(n)) continue;
                    collectDeepFiles(f, depth + 1, out, limit);
                } else if (f.isFile()) {
                    out.add(f);
                }
            }
        }

        private String computeQuickFingerprint(File f) {
            try {
                long len = f.length();
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                md.update(Long.toString(len).getBytes(StandardCharsets.UTF_8));
                byte[] buf = new byte[64 * 1024];
                try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                    int n = raf.read(buf);
                    if (n > 0) md.update(buf, 0, n);
                    if (len > buf.length) {
                        raf.seek(Math.max(0L, len - buf.length));
                        int n2 = raf.read(buf);
                        if (n2 > 0) md.update(buf, 0, n2);
                    }
                }
                byte[] digest = md.digest();
                StringBuilder hex = new StringBuilder(digest.length * 2);
                for (byte b : digest) hex.append(String.format("%02x", b));
                return hex.toString();
            } catch (Exception ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String analyzeFolder(String dirPath) {
            try {
                File dir = new File(dirPath);
                if (!isAllowedPath(dir) || !dir.isDirectory()) return jsonErr("Folder not found");
                File[] children = dir.listFiles();
                if (children == null) return jsonErr("Cannot read folder");
                JSONArray items = new JSONArray();
                long totalBytes = 0L;
                long fileCount = 0L;
                long folderCount = 0L;
                for (File f : children) {
                    boolean isDir = f.isDirectory();
                    long sz;
                    if (isDir) {
                        folderCount++;
                        long[] sub = countDirStats(f, 1);
                        sz = sub[0];
                        fileCount += sub[1];
                        folderCount += sub[2];
                    } else {
                        fileCount++;
                        sz = f.length();
                    }
                    totalBytes += sz;
                    JSONObject obj = new JSONObject();
                    obj.put("name", f.getName());
                    obj.put("path", f.getAbsolutePath());
                    obj.put("isDirectory", isDir);
                    obj.put("size", sz);
                    obj.put("modifiedAt", f.lastModified());
                    items.put(obj);
                }

                List<File> deepFiles = new ArrayList<>();
                collectDeepFiles(dir, 0, deepFiles, 4000);
                Map<Long, Integer> sizeCounts = new HashMap<>();
                for (File df : deepFiles) {
                    long sz = df.length();
                    if (sz > 0) {
                        Integer prev = sizeCounts.get(sz);
                        sizeCounts.put(sz, prev == null ? 1 : prev + 1);
                    }
                }
                int hashedCount = 0;
                JSONArray allFiles = new JSONArray();
                for (File df : deepFiles) {
                    long sz = df.length();
                    JSONObject obj = new JSONObject();
                    obj.put("name", df.getName());
                    obj.put("path", df.getAbsolutePath());
                    obj.put("isDirectory", false);
                    obj.put("size", sz);
                    obj.put("modifiedAt", df.lastModified());
                    Integer cnt = sizeCounts.get(sz);
                    if (cnt != null && cnt >= 2 && hashedCount < 250) {
                        String fp = computeQuickFingerprint(df);
                        if (!fp.isEmpty()) {
                            obj.put("dupHash", fp);
                            hashedCount++;
                        }
                    }
                    allFiles.put(obj);
                }

                JSONObject res = new JSONObject();
                res.put("totalBytes", totalBytes);
                res.put("fileCount", fileCount);
                res.put("folderCount", folderCount);
                res.put("items", items);
                res.put("allFiles", allFiles);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String extractZipEntryAndInstallApk(String zipPath, String entryName) {
            try {
                File zipFile = new File(zipPath);
                if (!isAllowedPath(zipFile) || !zipFile.isFile()) return jsonErr("Archive not found");
                File outDir = new File(getCacheDir(), "apk_install");
                if (outDir.exists()) {
                    File[] old = outDir.listFiles();
                    if (old != null) {
                        for (File o : old) deleteRecursive(o);
                    }
                } else {
                    outDir.mkdirs();
                }
                String baseName = entryName;
                int slash = baseName.lastIndexOf('/');
                if (slash >= 0) baseName = baseName.substring(slash + 1);
                String safeName = sanitizeName(baseName);
                if (safeName.isEmpty() || !safeName.toLowerCase(Locale.US).endsWith(".apk")) {
                    return jsonErr("Entry is not a valid APK");
                }
                File target = new File(outDir, safeName);
                try (ZipFile zip = new ZipFile(zipFile)) {
                    ZipEntry entry = zip.getEntry(entryName);
                    if (entry == null || entry.isDirectory()) return jsonErr("APK entry not found in archive");
                    try (InputStream in = zip.getInputStream(entry);
                         FileOutputStream out = new FileOutputStream(target)) {
                        byte[] buf = new byte[32 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                        }
                    }
                }
                return launchApkInstall(target);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String moveToRecycleBin(String itemPath) {
            try {
                purgeExpiredRecycleInternal();
                File src = new File(itemPath);
                if (!isAllowedPath(src) || !src.exists()) return jsonErr("Item not found");
                if (src.getCanonicalPath().equals(Environment.getExternalStorageDirectory().getCanonicalPath())) {
                    return jsonErr("Cannot delete storage root");
                }
                File binDir = getRecycleDir();
                String id = UUID.randomUUID().toString();
                String storedName = id + "_" + src.getName();
                File dest = new File(binDir, storedName);
                long size = computeSizeRecursive(src);
                boolean isDir = src.isDirectory();
                String origPath = src.getAbsolutePath();
                String origName = src.getName();
                if (!src.renameTo(dest)) {
                    copyRecursive(src, dest);
                    deleteRecursive(src);
                }
                JSONArray meta = readRecycleMeta();
                JSONObject entry = new JSONObject();
                entry.put("id", id);
                entry.put("name", origName);
                entry.put("storedName", storedName);
                entry.put("originalPath", origPath);
                entry.put("isDirectory", isDir);
                entry.put("size", size);
                entry.put("trashedAt", System.currentTimeMillis());
                meta.put(entry);
                writeRecycleMeta(meta);
                JSONObject res = new JSONObject();
                res.put("id", id);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String listRecycleBin() {
            try {
                purgeExpiredRecycleInternal();
                JSONArray meta = readRecycleMeta();
                JSONArray items = new JSONArray();
                for (int i = 0; i < meta.length(); i++) {
                    JSONObject o = meta.optJSONObject(i);
                    if (o == null) continue;
                    JSONObject clean = new JSONObject();
                    clean.put("id", o.optString("id"));
                    clean.put("name", o.optString("name"));
                    clean.put("originalPath", o.optString("originalPath"));
                    clean.put("isDirectory", o.optBoolean("isDirectory", false));
                    clean.put("size", o.optLong("size", 0L));
                    clean.put("trashedAt", o.optLong("trashedAt", System.currentTimeMillis()));
                    items.put(clean);
                }
                JSONObject res = new JSONObject();
                res.put("items", items);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String restoreFromRecycleBin(String id) {
            try {
                JSONArray meta = readRecycleMeta();
                JSONArray remaining = new JSONArray();
                File binDir = getRecycleDir();
                boolean restored = false;
                String restoredPath = "";
                for (int i = 0; i < meta.length(); i++) {
                    JSONObject o = meta.optJSONObject(i);
                    if (o == null) continue;
                    if (id.equals(o.optString("id"))) {
                        File stored = new File(binDir, o.optString("storedName", ""));
                        if (stored.exists()) {
                            String origPath = o.optString("originalPath", "");
                            File origFile = new File(origPath);
                            File parent = origFile.getParentFile();
                            if (parent == null || !isAllowedPath(parent)) {
                                parent = Environment.getExternalStorageDirectory();
                            }
                            if (!parent.exists()) parent.mkdirs();
                            File dest = resolveUniqueTarget(parent, o.optString("name", stored.getName()), stored.isDirectory());
                            if (!stored.renameTo(dest)) {
                                copyRecursive(stored, dest);
                                deleteRecursive(stored);
                            }
                            restoredPath = dest.getAbsolutePath();
                            restored = true;
                        }
                    } else {
                        remaining.put(o);
                    }
                }
                writeRecycleMeta(remaining);
                if (!restored) return jsonErr("Item not found in Recycle Bin");
                JSONObject res = new JSONObject();
                res.put("path", restoredPath);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String deleteRecycleBinItem(String id) {
            try {
                JSONArray meta = readRecycleMeta();
                JSONArray remaining = new JSONArray();
                File binDir = getRecycleDir();
                for (int i = 0; i < meta.length(); i++) {
                    JSONObject o = meta.optJSONObject(i);
                    if (o == null) continue;
                    if (id.equals(o.optString("id"))) {
                        File stored = new File(binDir, o.optString("storedName", ""));
                        if (stored.exists()) deleteRecursive(stored);
                    } else {
                        remaining.put(o);
                    }
                }
                writeRecycleMeta(remaining);
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String emptyRecycleBin() {
            try {
                JSONArray meta = readRecycleMeta();
                File binDir = getRecycleDir();
                for (int i = 0; i < meta.length(); i++) {
                    JSONObject o = meta.optJSONObject(i);
                    if (o == null) continue;
                    File stored = new File(binDir, o.optString("storedName", ""));
                    if (stored.exists()) deleteRecursive(stored);
                }
                writeRecycleMeta(new JSONArray());
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String purgeExpiredRecycleBin() {
            try {
                int purged = purgeExpiredRecycleInternal();
                JSONObject res = new JSONObject();
                res.put("purged", purged);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String listInstalledApps() {
            try {
                PackageManager pm = getPackageManager();
                List<PackageInfo> packages = pm.getInstalledPackages(0);
                JSONArray items = new JSONArray();
                for (PackageInfo pi : packages) {
                    ApplicationInfo ai = pi.applicationInfo;
                    if (ai == null) continue;
                    boolean isSystem = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                    CharSequence labelSeq = pm.getApplicationLabel(ai);
                    String label = labelSeq != null ? labelSeq.toString() : ai.packageName;
                    String apkPath = ai.sourceDir != null ? ai.sourceDir : "";
                    long apkSize = 0L;
                    if (!apkPath.isEmpty()) {
                        File apkFile = new File(apkPath);
                        if (apkFile.exists()) apkSize = apkFile.length();
                    }
                    long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                        ? pi.getLongVersionCode()
                        : pi.versionCode;
                    boolean canLaunch = pm.getLaunchIntentForPackage(ai.packageName) != null;

                    JSONObject obj = new JSONObject();
                    obj.put("packageName", ai.packageName);
                    obj.put("label", label);
                    obj.put("versionName", pi.versionName == null ? "" : pi.versionName);
                    obj.put("versionCode", versionCode);
                    obj.put("isSystem", isSystem);
                    obj.put("size", apkSize);
                    obj.put("installedAt", pi.firstInstallTime);
                    obj.put("updatedAt", pi.lastUpdateTime);
                    obj.put("apkPath", apkPath);
                    obj.put("canLaunch", canLaunch);
                    items.put(obj);
                }
                JSONObject res = new JSONObject();
                res.put("items", items);
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String launchApp(String packageName) {
            try {
                Intent launchIntent = getPackageManager().getLaunchIntentForPackage(packageName);
                if (launchIntent == null) return jsonErr("App cannot be launched directly");
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try { startActivity(launchIntent); } catch (Exception ignored) {}
                });
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String openAppInfo(String packageName) {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + packageName));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try { startActivity(intent); } catch (Exception ignored) {}
                });
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String uninstallApp(String packageName) {
            try {
                Intent intent = new Intent(Intent.ACTION_DELETE);
                intent.setData(Uri.parse("package:" + packageName));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try { startActivity(intent); } catch (Exception ignored) {}
                });
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }

        @JavascriptInterface
        public String backupAppApk(String packageName) {
            try {
                PackageManager pm = getPackageManager();
                ApplicationInfo ai = pm.getApplicationInfo(packageName, 0);
                if (ai.sourceDir == null || ai.sourceDir.isEmpty()) return jsonErr("APK source unavailable");
                File src = new File(ai.sourceDir);
                if (!src.exists()) return jsonErr("APK file not accessible");
                File backupDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "AppBackups");
                if (!backupDir.exists()) backupDir.mkdirs();
                PackageInfo pi = pm.getPackageInfo(packageName, 0);
                String label = String.valueOf(pm.getApplicationLabel(ai)).replaceAll("[^a-zA-Z0-9._ -]", "_").trim();
                if (label.isEmpty()) label = packageName;
                String ver = pi.versionName == null ? "1" : pi.versionName.replaceAll("[^a-zA-Z0-9._-]", "_");
                File dest = resolveUniqueTarget(backupDir, label + "_v" + ver + ".apk", false);
                copyFileContent(src, dest);
                JSONObject res = new JSONObject();
                res.put("path", dest.getAbsolutePath());
                return jsonOk(res);
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }
        @JavascriptInterface
        public String shareFiles(String pathsJson) {
            try {
                if (pathsJson == null || pathsJson.trim().isEmpty()) {
                    return jsonErr("No files selected");
                }
                JSONArray arr = new JSONArray(pathsJson);
                ArrayList<Uri> uris = new ArrayList<>();
                String singleMime = null;
                boolean mixedTypes = false;
                for (int i = 0; i < arr.length(); i++) {
                    String p = arr.optString(i, "");
                    if (p.isEmpty()) continue;
                    File f = new File(p);
                    if (!isAllowedPath(f) || !f.exists() || f.isDirectory()) continue;
                    Uri uri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        f
                    );
                    uris.add(uri);
                    String m = guessMimeType(f.getName());
                    if (singleMime == null) {
                        singleMime = m;
                    } else if (!singleMime.equals(m)) {
                        mixedTypes = true;
                    }
                }
                if (uris.isEmpty()) {
                    return jsonErr("Select files to share (or zip a folder first)");
                }
                String shareMime = (mixedTypes || singleMime == null || singleMime.isEmpty()) ? "*/*" : singleMime;
                final Intent intent;
                if (uris.size() == 1) {
                    intent = new Intent(Intent.ACTION_SEND);
                    intent.setType(shareMime);
                    intent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    intent.setType(shareMime);
                    intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try {
                        Intent chooser = Intent.createChooser(intent, uris.size() == 1 ? "Share file" : "Share files");
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(chooser);
                    } catch (Exception ignored) {}
                });
                return jsonOk(new JSONObject());
            } catch (Exception e) {
                return jsonErr(e.getMessage());
            }
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log(`Updated MainActivity.java with FSNativeBridge at ${mainActivityPath} [ads=${ENABLE_ADS}]`);

  const adsControllerPath = path.join(pkgDir, 'FSAdsController.java');
  if (ENABLE_ADS) {
    const adsControllerJava = `package ${APP_ID};

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.NonNull;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.appopen.AppOpenAd;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdOptions;
import com.google.android.gms.ads.nativead.NativeAdView;

public class FSAdsController {
    private static final String BANNER_UNIT_ID = "${ADMOB_BANNER_ID}";
    private static final String INTERSTITIAL_UNIT_ID = "${ADMOB_INTERSTITIAL_ID}";
    private static final String NATIVE_UNIT_ID = "${ADMOB_NATIVE_ID}";
    private static final String APP_OPEN_UNIT_ID = "${ADMOB_APP_OPEN_ID}";
    private static final int NATIVE_AD_HEIGHT_DP = 112;

    private final Activity activity;
    private final WebView webView;
    private boolean initialized = false;
    private boolean isShowingAppOpen = false;
    private boolean coldOpenAttempted = false;
    private long appOpenLoadedAt = 0L;

    private AppOpenAd appOpenAd;
    private InterstitialAd interstitialAd;
    private boolean loadingInterstitial = false;

    private AdView bannerView;
    private FrameLayout bannerContainer;

    private NativeAd nativeAd;
    private NativeAdView nativeAdView;
    private boolean nativeLoaded = false;

    public FSAdsController(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    private int dpToPx(float dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, dp, activity.getResources().getDisplayMetrics()
        ));
    }

    private void notifyJsNativeState() {
        final boolean loaded = nativeLoaded;
        final int height = loaded ? NATIVE_AD_HEIGHT_DP : 0;
        activity.runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                    "window.__fsOnNativeAdState && window.__fsOnNativeAdState(" + loaded + "," + height + ");",
                    null
                );
            }
        });
    }

    @JavascriptInterface
    public boolean isAdsEnabled() {
        return true;
    }

    @JavascriptInterface
    public void initialize() {
        activity.runOnUiThread(() -> {
            if (initialized) {
                notifyJsNativeState();
                return;
            }
            initialized = true;
            try {
                MobileAds.initialize(activity, status -> {
                    loadAppOpenAd();
                    loadInterstitialInternal();
                    loadNativeAdInternal();
                });
            } catch (Exception ignored) {}
        });
    }

    public void onResume() {
        if (bannerView != null) bannerView.resume();
    }

    @JavascriptInterface
    public void preloadInterstitial() {
        activity.runOnUiThread(this::loadInterstitialInternal);
    }

    private void loadInterstitialInternal() {
        if (loadingInterstitial || interstitialAd != null) return;
        loadingInterstitial = true;
        try {
            InterstitialAd.load(
                activity,
                INTERSTITIAL_UNIT_ID,
                new AdRequest.Builder().build(),
                new InterstitialAdLoadCallback() {
                    @Override
                    public void onAdLoaded(@NonNull InterstitialAd ad) {
                        interstitialAd = ad;
                        loadingInterstitial = false;
                        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                            @Override
                            public void onAdDismissedFullScreenContent() {
                                interstitialAd = null;
                                loadInterstitialInternal();
                            }
                            @Override
                            public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                                interstitialAd = null;
                                loadInterstitialInternal();
                            }
                        });
                    }
                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                        interstitialAd = null;
                        loadingInterstitial = false;
                    }
                }
            );
        } catch (Exception ignored) {
            loadingInterstitial = false;
        }
    }

    @JavascriptInterface
    public boolean showInterstitial() {
        final boolean canShow = interstitialAd != null;
        activity.runOnUiThread(() -> {
            if (interstitialAd != null) {
                try {
                    interstitialAd.show(activity);
                } catch (Exception ignored) {
                    interstitialAd = null;
                    loadInterstitialInternal();
                }
            } else {
                loadInterstitialInternal();
            }
        });
        return canShow;
    }

    private void loadAppOpenAd() {
        try {
            AppOpenAd.load(
                activity,
                APP_OPEN_UNIT_ID,
                new AdRequest.Builder().build(),
                new AppOpenAd.AppOpenAdLoadCallback() {
                    @Override
                    public void onAdLoaded(@NonNull AppOpenAd ad) {
                        appOpenAd = ad;
                        appOpenLoadedAt = System.currentTimeMillis();
                        if (!coldOpenAttempted) {
                            coldOpenAttempted = true;
                            showAppOpenInternal();
                        }
                    }
                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                        appOpenAd = null;
                    }
                }
            );
        } catch (Exception ignored) {}
    }

    private void showAppOpenInternal() {
        if (isShowingAppOpen || appOpenAd == null) return;
        long ageMs = System.currentTimeMillis() - appOpenLoadedAt;
        if (ageMs > 4L * 60L * 60L * 1000L) {
            appOpenAd = null;
            loadAppOpenAd();
            return;
        }
        isShowingAppOpen = true;
        appOpenAd.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                appOpenAd = null;
                isShowingAppOpen = false;
                loadAppOpenAd();
            }
            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                appOpenAd = null;
                isShowingAppOpen = false;
                loadAppOpenAd();
            }
        });
        try {
            appOpenAd.show(activity);
        } catch (Exception ignored) {
            isShowingAppOpen = false;
        }
    }

    @JavascriptInterface
    public boolean showAppOpen() {
        final boolean ready = appOpenAd != null && !isShowingAppOpen;
        activity.runOnUiThread(this::showAppOpenInternal);
        return ready;
    }

    @JavascriptInterface
    public void showBanner(final boolean visible) {
        activity.runOnUiThread(() -> {
            ViewGroup root = activity.findViewById(android.R.id.content);
            if (root == null) return;
            if (!visible) {
                if (bannerContainer != null) bannerContainer.setVisibility(View.GONE);
                return;
            }
            if (bannerView == null) {
                bannerContainer = new FrameLayout(activity);
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
                );
                bannerView = new AdView(activity);
                bannerView.setAdUnitId(BANNER_UNIT_ID);
                bannerView.setAdSize(AdSize.BANNER);
                bannerContainer.addView(bannerView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER
                ));
                root.addView(bannerContainer, lp);
                bannerView.loadAd(new AdRequest.Builder().build());
            }
            bannerContainer.setVisibility(View.VISIBLE);
        });
    }

    private void loadNativeAdInternal() {
        try {
            AdLoader loader = new AdLoader.Builder(activity, NATIVE_UNIT_ID)
                .forNativeAd(ad -> {
                    if (nativeAd != null) nativeAd.destroy();
                    nativeAd = ad;
                    nativeLoaded = true;
                    activity.runOnUiThread(() -> {
                        buildNativeAdView(ad);
                        notifyJsNativeState();
                    });
                })
                .withAdListener(new AdListener() {
                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                        nativeLoaded = false;
                        notifyJsNativeState();
                    }
                })
                .withNativeAdOptions(new NativeAdOptions.Builder().build())
                .build();
            loader.loadAd(new AdRequest.Builder().build());
        } catch (Exception ignored) {
            nativeLoaded = false;
            notifyJsNativeState();
        }
    }

    private void buildNativeAdView(NativeAd ad) {
        ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) return;
        if (nativeAdView != null) {
            root.removeView(nativeAdView);
            nativeAdView = null;
        }

        NativeAdView adView = new NativeAdView(activity);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#F8FAFC"));
        cardBg.setCornerRadius(dpToPx(14));
        cardBg.setStroke(dpToPx(1), Color.parseColor("#E2E8F0"));
        adView.setBackground(cardBg);

        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        int pad = dpToPx(10);
        row.setPadding(pad, pad, pad, pad);

        ImageView iconView = new ImageView(activity);
        int iconSize = dpToPx(44);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(iconSize, iconSize);
        iconLp.rightMargin = dpToPx(10);
        iconView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        if (ad.getIcon() != null && ad.getIcon().getDrawable() != null) {
            iconView.setImageDrawable(ad.getIcon().getDrawable());
            iconView.setVisibility(View.VISIBLE);
        } else {
            iconView.setVisibility(View.GONE);
        }
        row.addView(iconView, iconLp);
        adView.setIconView(iconView);

        LinearLayout textCol = new LinearLayout(activity);
        textCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams colLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);

        LinearLayout titleRow = new LinearLayout(activity);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView badge = new TextView(activity);
        badge.setText("AD");
        badge.setTextColor(Color.WHITE);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        badge.setTypeface(null, Typeface.BOLD);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#1D6FD8"));
        badgeBg.setCornerRadius(dpToPx(4));
        badge.setBackground(badgeBg);
        badge.setPadding(dpToPx(4), dpToPx(1), dpToPx(4), dpToPx(1));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        badgeLp.rightMargin = dpToPx(6);
        titleRow.addView(badge, badgeLp);

        TextView headline = new TextView(activity);
        headline.setText(ad.getHeadline() == null ? "" : ad.getHeadline());
        headline.setTextColor(Color.parseColor("#0F172A"));
        headline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        headline.setTypeface(null, Typeface.BOLD);
        headline.setSingleLine(true);
        headline.setEllipsize(TextUtils.TruncateAt.END);
        titleRow.addView(headline, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        adView.setHeadlineView(headline);

        textCol.addView(titleRow);

        TextView body = new TextView(activity);
        body.setText(ad.getBody() == null ? "" : ad.getBody());
        body.setTextColor(Color.parseColor("#475569"));
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        body.setMaxLines(2);
        body.setEllipsize(TextUtils.TruncateAt.END);
        textCol.addView(body);
        adView.setBodyView(body);

        row.addView(textCol, colLp);

        Button cta = new Button(activity);
        cta.setText(ad.getCallToAction() == null ? "Open" : ad.getCallToAction());
        cta.setAllCaps(false);
        cta.setTextColor(Color.WHITE);
        cta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        cta.setTypeface(null, Typeface.BOLD);
        GradientDrawable ctaBg = new GradientDrawable();
        ctaBg.setColor(Color.parseColor("#1D6FD8"));
        ctaBg.setCornerRadius(dpToPx(8));
        cta.setBackground(ctaBg);
        cta.setPadding(dpToPx(12), dpToPx(6), dpToPx(12), dpToPx(6));
        cta.setMinHeight(0);
        cta.setMinimumHeight(0);
        cta.setMinWidth(0);
        cta.setMinimumWidth(0);
        LinearLayout.LayoutParams ctaLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        ctaLp.leftMargin = dpToPx(8);
        row.addView(cta, ctaLp);
        adView.setCallToActionView(cta);

        adView.addView(row, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
        adView.setNativeAd(ad);
        adView.setVisibility(View.GONE);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dpToPx(NATIVE_AD_HEIGHT_DP)
        );
        root.addView(adView, lp);
        nativeAdView = adView;
    }

    @JavascriptInterface
    public boolean getNativeHomeAdLoaded() {
        return nativeLoaded;
    }

    @JavascriptInterface
    public int getNativeHomeAdHeightDp() {
        return nativeLoaded ? NATIVE_AD_HEIGHT_DP : 0;
    }

    @JavascriptInterface
    public void setNativeHomeAdRect(final int topDp, final int leftDp, final int widthDp, final int heightDp, final boolean visible) {
        activity.runOnUiThread(() -> {
            if (nativeAdView == null) return;
            if (!visible || !nativeLoaded || widthDp <= 0 || heightDp <= 0) {
                nativeAdView.setVisibility(View.GONE);
                return;
            }
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) nativeAdView.getLayoutParams();
            lp.width = dpToPx(widthDp);
            lp.height = dpToPx(heightDp);
            lp.leftMargin = dpToPx(leftDp);
            lp.topMargin = dpToPx(topDp);
            lp.gravity = Gravity.TOP | Gravity.START;
            nativeAdView.setLayoutParams(lp);
            nativeAdView.setVisibility(View.VISIBLE);
        });
    }

    @JavascriptInterface
    public void hideNativeHomeAd() {
        activity.runOnUiThread(() -> {
            if (nativeAdView != null) {
                nativeAdView.setVisibility(View.GONE);
            }
        });
    }

    public void destroy() {
        if (nativeAd != null) {
            nativeAd.destroy();
            nativeAd = null;
        }
        if (bannerView != null) {
            bannerView.destroy();
            bannerView = null;
        }
        nativeAdView = null;
        bannerContainer = null;
        interstitialAd = null;
        appOpenAd = null;
    }
}
`;
    fs.writeFileSync(adsControllerPath, adsControllerJava, 'utf8');
    console.log(`Generated FSAdsController.java with AdMob unit IDs at ${adsControllerPath}`);
  } else if (fs.existsSync(adsControllerPath)) {
    fs.unlinkSync(adsControllerPath);
    console.log('Removed FSAdsController.java for ad-free build');
  }
}


