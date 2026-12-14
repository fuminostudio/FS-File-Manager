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
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`Added ${missing.length} storage permissions to AndroidManifest.xml`);
  }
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

// 5. Write MainActivity.java with FSNativeBridge for real Android runtime storage & All Files Access permissions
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
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STORAGE_PERMISSIONS = 1001;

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
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log(`Updated MainActivity.java with FSNativeBridge at ${mainActivityPath}`);
}

