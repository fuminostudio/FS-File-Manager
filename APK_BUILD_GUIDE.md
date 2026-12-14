# Building FS File Manager APK with GitHub Actions

This repository is configured to build an installable Android `.apk` automatically whenever you push to GitHub.

## App Details
- **App Name:** FS File Manager
- **Package Name:** `com.fuminostudio.filemanager`
- **Starting Version:** `v0.10.0` (auto-increments to `v0.10.1`, `v0.10.2`, etc. on each subsequent push)

## First-Time GitHub Setup
1. Push this project to a GitHub repository on the `main` (or `master`) branch.
2. In your GitHub repository, go to **Settings → Actions → General → Workflow permissions**.
3. Select **Read and write permissions** and click **Save**.
   *(Required so the workflow can commit the bumped version back to the repo and publish GitHub Releases.)*

## Downloading the APK
After pushing:
1. Open the **Actions** tab and wait for **Build Android APK** to finish.
2. Download the compiled `FS-File-Manager-v0.10.x.apk` directly from either:
   - The **Releases** page on the right side of your repo (permanent download link), or
   - The **Artifacts** section at the bottom of the workflow run.

## How Automatic Versioning Works
- On the **first push**, the workflow detects that tag `v0.10.0` does not exist yet and builds **`v0.10.0`**.
- On **every subsequent push**, `scripts/bump-version.mjs` automatically increments the patch version (`v0.10.1`, `v0.10.2`, …), updates `version.json` and `package.json`, commits the bump with `[skip ci]` (to prevent infinite loops), increments Android `versionCode`, builds the new `.apk`, and creates a matching GitHub Release.
- To jump to a minor/major version (e.g. `0.11.0` or `1.0.0`), simply edit `version.json` before pushing.

## Optional: Signed Release APK
By default, GitHub Actions builds a ready-to-install debug APK. To also produce a Play Store–ready signed release APK, add these repository secrets under **Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64` — Base64-encoded contents of your `.jks` / `.keystore` file
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `KEY_PASSWORD` (set as `ANDROID_KEY_PASSWORD`)
