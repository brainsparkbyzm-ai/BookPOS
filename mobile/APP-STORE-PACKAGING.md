# BookPOS mobile packaging (Android / iOS)

BookPOS v1.2.5 is a responsive web application and installable PWA. The checked-in `capacitor.config.json` provides the configuration starting point for native Android/iOS wrappers; native projects and store submissions are not generated or signed by the web build.

## Android (Windows + Android Studio)

1. Install Node.js LTS and Android Studio with the Android SDK.
2. From the project root run:

   ```powershell
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npm run build
   npx cap sync android
   npx cap open android
   ```

3. In the generated Android project, verify camera permission (`android.permission.CAMERA`), camera permission rationale, app icon, package signing, and USB/Bluetooth printer support on target devices.
4. Build a signed Android App Bundle (`.aab`) in Android Studio and complete Google Play Console privacy/data-safety declarations and store listing.

## iOS (requires macOS + Xcode)

1. On macOS run:

   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/ios
   npx cap add ios
   npm run build
   npx cap sync ios
   npx cap open ios
   ```

2. Add `NSCameraUsageDescription` to the generated iOS `Info.plist`, test scanner permissions and printing on supported devices, configure signing, then archive and submit through App Store Connect.

## Important limitations

- A PWA can be installed from a supported browser without publishing to an app store.
- Publishing to Google Play or Apple App Store requires developer accounts, signing, privacy policy, screenshots, store review, and physical-device testing.
- Camera and receipt-printer behavior inside native WebViews must be verified on real Android/iOS devices; passing desktop browser tests does not prove native hardware support.
