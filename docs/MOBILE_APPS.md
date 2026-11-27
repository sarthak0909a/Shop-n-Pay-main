# Downloadable Android and iOS apps: Shop'n'Pay

The `android/` and `ios/` projects package the existing frontend with Capacitor 8.
The interface ships inside the app rather than loading a hosted website into
the WebView. The FastAPI backend and PostgreSQL still run on a server.

| Target | Installable distribution |
| --- | --- |
| Android testing | Download an APK and install it on a device |
| Android public release | Upload a signed Android App Bundle (AAB) to Google Play |
| iOS testing | Install through TestFlight, or run from Xcode on a registered device |
| iOS public release | Upload an archive to App Store Connect and release through the App Store |

An iOS simulator build is not installable on an iPhone. An unsigned IPA is not
a general-purpose iPhone download. The native source projects are included;
signing accounts and a working backend URL must be configured to distribute
working apps. No release binaries or store listings have been published yet.

## 1. Connect a hosted backend

Deploy the backend using the [Render hosting guide](DEPLOY_RENDER.md) or the
main README's self-hosted HTTPS instructions, then verify
`https://YOUR-HOST/ready` returns `status: ready`. Provider API keys remain in
the server's environment. The phone never runs PostgreSQL or FastAPI itself.

Update the deployed backend's `.env` to allow the exact native WebView origins:

```dotenv
CORS_ORIGINS=["https://localhost","capacitor://localhost"]
```

Preserve other frontend origins in that array if you also serve a separate web
frontend. Restart the web service after changing it. Existing `.env` files may
still contain the older localhost-only CORS settings; edit those explicitly.
The new defaults and `.env.example` include both native origins.

When building, export the public backend origin as `MOBILE_API_URL`:

**Windows PowerShell**

```powershell
$env:MOBILE_API_URL="https://YOUR-HOST"
```

**macOS/Linux**

```bash
export MOBILE_API_URL="https://YOUR-HOST"
```

Use only the HTTPS origin, without `/api`, credentials, query parameters or a
fragment. `localhost` and `127.0.0.1` would point at the phone, so builds reject
them. The Node build does not read the backend `.env` file. Set this variable
again in each new terminal. It is public configuration, not a provider key.

`npm run mobile:build` copies `frontend/` into ignored `dist/mobile/`, embeds
this origin, bundles the native bridge, applies Shop'n'Pay branding and excludes
the web service worker. It leaves the browser frontend's API configuration
unchanged. The native shell is available without internet; existing saved text
results remain available, while new searches need the hosted backend.

## 2. Android APK on Windows, macOS or Linux

Install:

- Node.js 22 or newer.
- Android Studio 2025.2.1 or newer.
- Android SDK Platform 36 and Android SDK Build-Tools 36.0.0 from SDK Manager.
- A Java 21 JDK; Android Studio supplies a suitable JDK.

The project supports Android API 24+ and targets API 36. Use a current Android
System WebView on test devices.

From the project root in PowerShell:

```powershell
npm ci
$env:MOBILE_API_URL="https://YOUR-HOST"
npm run mobile:android
```

This builds the assets, syncs plugins and opens the existing `android/` project.
Let Android Studio finish its Gradle sync and install missing SDK components.
Select a connected phone with USB debugging enabled, or an emulator, then Run.

To generate a downloadable debug APK from the terminal after the SDK is set up:

```powershell
npm run mobile:build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug
```

On macOS/Linux the final command is:

```bash
bash android/gradlew -p android assembleDebug
```

The resulting file is:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Copy the APK to your Android device, open it and permit installation from that
download source when Android asks. Debug APKs are for testing; Google Play
uses a release build signed with your own key.

### Android APK through GitHub Actions

The repository includes `.github/workflows/android-apk.yml`. Once the native
changes have been committed and pushed:

1. Open the repository's **Actions → Build Android APK** workflow.
2. Select **Run workflow** and enter the real HTTPS backend origin.
3. After a successful build, download the **Shop-n-Pay-android-debug** artifact.
4. Extract `app-debug.apk` from the artifact ZIP and install it on Android.

This runs on a GitHub-hosted Android build environment and does not require a
local Android SDK. Private-repository artifacts require repository access;
they are retained for 14 days. This workflow builds a test APK, not a signed
Google Play release, and has not been run for this project yet.

### Google Play release

In Android Studio choose **Build → Generate Signed App Bundle / APK → Android
App Bundle**, configure your signing key, and select `release`. Keep the key
and passwords outside source control. Create the app in your Google Play
Console account, upload the signed AAB to an internal testing track, then
promote the reviewed version for public release. Increment `versionCode` in
`android/app/build.gradle` for subsequent uploads.

## 3. iPhone/iPad with Xcode and TestFlight

iOS builds require a Mac (or a macOS build service), Xcode 26+ and Node.js 22+.
The project uses Swift Package Manager, so CocoaPods is not required. The
minimum deployment target is iOS 15.

On the Mac, open a terminal at the project root:

```bash
npm ci
export MOBILE_API_URL="https://YOUR-HOST"
npm run mobile:ios
```

In Xcode:

1. Open the **App** target's **Signing & Capabilities** tab.
2. Select your Apple development team and configure automatic signing.
3. Select an iPhone simulator or a connected device and Run.
4. For TestFlight/App Store, select a generic iOS device destination and choose
   **Product → Archive**.
5. In Organizer choose **Distribute App → App Store Connect**, then upload.
6. In App Store Connect, select the uploaded build for TestFlight testing or
   an App Store release. Apple Developer Program membership is needed for
   TestFlight/App Store distribution.

The shared app identifier is `io.github.vaibhavi2k3.shopnpay`. Register it with
your developer account. If a different identifier is needed, update it
consistently in `capacitor.config.json`, Android's namespace/application ID,
Java package path, resource strings and the Xcode target before your first
store upload. Keep each store identifier stable after publishing.

The launcher display name is **Shop'n'Pay** on both platforms. Launcher icons
and splash screens use the shopping-bag artwork. Regenerate artwork, if
needed, with `python scripts/generate_icons.py --native`.

## 4. Changes, testing and release information

After editing shared frontend code, run `npm run mobile:sync` with the correct
`MOBILE_API_URL` before building either native project. Changing the hosted API
origin also requires rebuilding and redistributing the binary. Native web
assets, SDK paths and build outputs are ignored by Git; `npm ci` followed by
the build/sync commands reconstructs them from source.

```shell
npm run test:mobile
npm run test:browser -- --workers=2
```

The build tests use a temporary output directory and do not overwrite your
configured mobile build. Browser tests cover the shared interface. Actual
device checks should include keyboard behaviour, screen rotation, notches,
offline/reconnect, cancelling and resuming searches, opening/returning from a
merchant page and Android Back. Android Back collapses an open details section
or backgrounds the app. Product links open in the platform browser sheet.

Store submissions also need your screenshots, support/contact details and a
privacy policy that describes shopping-query storage and the Gemini/SerpApi
integrations you enable. The current app compares products and opens merchant
listings; Razorpay demo checkout is browser-only and should not be presented
as a supported in-app payment flow until tested on native devices. Store releases go
through each store's review process.
