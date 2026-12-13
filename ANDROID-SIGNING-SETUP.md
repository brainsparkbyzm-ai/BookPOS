# BookPOS Android signing setup

The Android workflow has two modes:

- **Preview mode:** used while signing secrets are absent. The resulting debug APK is for evaluation only; it is not suitable for reliable in-place updates.
- **Signed release mode:** used when all four repository Actions secrets below are configured. The workflow creates a signed APK and an Android App Bundle (AAB).

## Create the permanent signing key on Windows

Run this in PowerShell on a trusted computer with Android Studio / JDK installed:

```powershell
keytool -genkeypair -v -keystore .\BookPOS-Android-Release.jks -storetype JKS -keyalg RSA -keysize 4096 -validity 10000 -alias bookpos
```

Choose a strong keystore password and key password when prompted. Keep the `BookPOS-Android-Release.jks` file and passwords in a secure offline backup. Do not commit this file to GitHub or send it in a public issue.

Convert the keystore to Base64 for the first GitHub secret:

```powershell
$BookPOSKeyBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path '.\BookPOS-Android-Release.jks')))
$BookPOSKeyBase64 | Set-Clipboard
```

## Add these GitHub repository secrets

Open **Settings → Secrets and variables → Actions → New repository secret** in the BookPOS repository and add:

| Secret name | Value |
|---|---|
| `BOOKPOS_ANDROID_KEYSTORE_BASE64` | Paste the Base64 value copied above |
| `BOOKPOS_ANDROID_STORE_PASSWORD` | Keystore password |
| `BOOKPOS_ANDROID_KEY_ALIAS` | `bookpos` |
| `BOOKPOS_ANDROID_KEY_PASSWORD` | Key password |

After all four secrets are saved, the **Build BookPOS Windows EXE and Android APK** and **Build BookPOS Google Play release AAB** workflows can both use them. All release workflows use the same BOOKPOS_ANDROID_* secret names and bookpos alias.

## Important before public launch

1. Do not distribute the current preview/debug APK for live store use. A preview APK signed by the temporary CI debug certificate cannot be updated by a later build signed with the permanent key.
2. Before switching from a preview APK, export a BookPOS backup. Android may require uninstalling the preview before installing the signed app, and uninstalling can remove its local app data.
3. Keep the same package ID (`com.bookpos.store`), signing key and increasing version code for every direct APK update.
4. When publishing to Google Play later, configure Play App Signing deliberately. To support updates between the website APK and Play Store builds, arrange for the Play app-signing certificate to match the direct-distribution signing identity. Do not let a different Google-managed key silently replace it without planning the migration.
