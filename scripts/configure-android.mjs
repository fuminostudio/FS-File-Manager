import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const versionData = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8'));

const APP_NAME = 'FS File Manager';
const APP_ID = 'com.fuminostudio.filemanager';
const VERSION_NAME = String(versionData.version || '0.10.0').replace(/^v/, '');
const VERSION_CODE = Number(versionData.buildNumber) || 1000;

// 1. Patch android/app/build.gradle (applicationId, versionName, versionCode)
const appGradlePath = path.join(root, 'android', 'app', 'build.gradle');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');
  gradle = gradle.replace(/applicationId\s+["'][^"']+["']/, `applicationId "${APP_ID}"`);
  gradle = gradle.replace(/namespace\s+["'][^"']+["']/, `namespace "${APP_ID}"`);
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${VERSION_CODE}`);
  gradle = gradle.replace(/versionName\s+["'][^"']+["']/, `versionName "${VERSION_NAME}"`);
  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(`Updated build.gradle -> ${APP_ID} v${VERSION_NAME} (${VERSION_CODE})`);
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

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Updated AndroidManifest.xml with storage permissions and FileProvider');
}

// 3b. Write res/xml/file_paths.xml for FileProvider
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
}

// 4. Configure blue status bar & fitsSystemWindows in styles.xml so content sits below the status bar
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
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Updated styles.xml with blue status bar and fitsSystemWindows');
  }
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
import android.content.pm.PackageManager;
import android.graphics.Color;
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
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STORAGE_PERMISSIONS = 1001;
    private OnBackPressedCallback backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (getWindow() != null) {
            getWindow().setStatusBarColor(Color.parseColor("#1D6FD8"));
            WindowInsetsControllerCompat controller =
                new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
            controller.setAppearanceLightStatusBars(false);
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.addJavascriptInterface(new FSNativeBridge(), "FSNativeBridge");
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
        } catch (IOException ignored) {
            return false;
        }
        return false;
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
                    item.put("name", f.getName());
                    item.put("path", f.getAbsolutePath());
                    item.put("isDirectory", f.isDirectory());
                    item.put("size", f.isDirectory() ? 0L : f.length());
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
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log(`Updated MainActivity.java with FSNativeBridge at ${mainActivityPath}`);
}


