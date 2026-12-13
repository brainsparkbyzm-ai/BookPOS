# BookPOS Google Play release setup

This repository now contains:
- A Google Play release workflow that builds a signed Android App Bundle (\`.aab\`).
- A Settings > BookPOS app updates link that opens the official Play Store listing.
- A store-listing draft in \`google-play/STORE-LISTING-DRAFT.md\`.

## Fixed Android app identity

- Application ID: \`com.bookpos.store\`
- Current web app version: \`1.2.8\`
- First suggested Play release: version name \`1.2.9\`, version code \`129\`

The application ID is permanent after the Play Store app record is created. Do not change it. Increase versionCode for every future Play release.

## 1. Create the Play Console developer account

Create/verify the Google Play Console developer account at https://play.google.com/console/signup.

Google currently lists a US$25 one-time registration fee. Identity and contact verification are required. New personal developer accounts created after November 13, 2023 must also complete a closed test with at least 12 opted-in testers continuously for 14 days before applying for production access. Check the current Play Console requirements for your chosen account type:
- https://support.google.com/googleplay/android-developer/answer/6112435
- https://support.google.com/googleplay/android-developer/answer/14151465

## 2. Create a private Android upload key

Run this in PowerShell on a trusted Windows PC with Java keytool available:

\`\`\`powershell
keytool -genkeypair -v -keystore .\\bookpos-upload.jks -alias bookpos-upload -keyalg RSA -keysize 4096 -validity 10000
\`\`\`

Choose strong passwords and store them safely. Keep at least one offline backup of \`bookpos-upload.jks\`. Never commit the keystore to GitHub and never send it in chat.

Copy its Base64 representation to the clipboard:

\`\`\`powershell
$bytes = [System.IO.File]::ReadAllBytes(".\\bookpos-upload.jks")
$base64 = [Convert]::ToBase64String($bytes)
Set-Clipboard $base64
\`\`\`

In GitHub, open:
**BookPOS repository → Settings → Secrets and variables → Actions → New repository secret**

Create these four repository secrets. Paste values directly into GitHub; do not paste them into ChatGPT or a source file.

- \`BOOKPOS_ANDROID_KEYSTORE_BASE64\` — the clipboard Base64 text
- \`BOOKPOS_ANDROID_STORE_PASSWORD\` — keystore password
- \`BOOKPOS_ANDROID_KEY_ALIAS\` — \`bookpos-upload\`
- \`BOOKPOS_ANDROID_KEY_PASSWORD\` — key password

For a new Play app, use Play App Signing. Google Play manages the app-signing key; this private keystore is the upload key used to authenticate your submitted App Bundles. Keep the upload key safe for future updates:
https://support.google.com/googleplay/android-developer/answer/9842756

## 3. Build the signed AAB

After all four repository secrets exist:

1. Open the repository's **Actions** tab.
2. Select **Build BookPOS Google Play release AAB**.
3. Choose **Run workflow**.
4. Enter version name \`1.2.9\` and version code \`129\` for the first suggested release, unless Play Console already has a higher version code.
5. Download the **BookPOS-Google-Play-AAB** artifact after the workflow succeeds.

Upload the \`.aab\` in Play Console under **Testing → Internal testing** first. Do not use the debug APK for a public Play release.

## 4. Complete the Play Store listing

Use \`google-play/STORE-LISTING-DRAFT.md\` as the starting copy. Before release, add:
- Public privacy policy URL and verified support contact.
- 512 × 512 app icon and 1024 × 500 feature graphic.
- Actual phone screenshots (and tablet screenshots if you declare tablet support).
- Accurate Data safety answers, content rating and target-audience declarations.
- App access instructions if any part of the app is gated.

The draft intentionally does not claim “no data collected”. BookPOS stores data locally by default, but the optional sync feature deliberately transmits store records (excluding the device-local sync token) to the business-configured sync server. Review all app behavior and third-party libraries before completing Data safety declarations.

## 5. How updates reach users

When a new AAB with a higher versionCode is reviewed and released, Google Play makes the update available to existing users. Users can update from the Play Store; automatic installation depends on their Play Store auto-update settings and device conditions.

The BookPOS Settings page also has **Check for updates in Google Play**, which opens the official listing. When an update is available to that user, Google Play shows the Update option there. The link only becomes useful after the app's Play Store listing is live.

Every update must be built and submitted as a new Play release with a higher versionCode. Changes to native Android code or plugins require a new AAB and Play review; do not assume that publishing a web source change alone updates installed APKs.
