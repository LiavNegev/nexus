# Building and installing the Nexus Android app

This guide is for someone who is **not** a developer. You build the app once on the server
(or any Linux/macOS machine), copy one file to your phone, and sign in.

The app is a thin client: it talks only to your own Nexus server (`/api/v1`) and never to
Google, Home Assistant or your bank directly. It works over your home network or VPN.

## 1. What you need

| Need | Notes |
|---|---|
| Java 21 (JDK) | `java -version` must print 21 |
| Android SDK | `~/Android/Sdk` with `platform-tools`, `platforms;android-37.1` and `build-tools;36.0.0`. Licenses accepted (`sdkmanager --licenses`). |
| Internet on the build machine | Gradle downloads libraries the first time (a few hundred MB). The phone does not need it. |
| About 4 GB free RAM, 5 GB disk | The build uses up to 3 GB. |

Nothing else is installed system-wide: the build uses the checked-in Gradle wrapper.

Why `android-37.1`: the newest stable Compose and AndroidX libraries refuse to compile
against anything older. The app still *targets* Android 16 (API 36) and runs on Android 8.0
(API 26) and newer.

## 2. Build

```bash
export ANDROID_HOME=$HOME/Android/Sdk
cd mobile
./gradlew clean :shared:allTests :androidApp:assembleDebug
mkdir -p ../dist && cp androidApp/build/outputs/apk/debug/androidApp-debug.apk ../dist/nexus-debug.apk
```

* `:shared:allTests` runs the unit tests (sign-in security, layouts, offline cache, ...).
  If a test fails, the build stops: do not install that APK.
* The first build takes several minutes. Later builds take under a minute.
* The result is `dist/nexus-debug.apk` (about 16 MB). `dist/` is ignored by git.

The API client and the colour theme are **generated at build time** from
`contracts/openapi.yaml` and `contracts/design-tokens.json`. Never edit generated code;
change the contract and rebuild.

## 3. Install on your phone

### Option A: USB cable (`adb`)

1. On the phone: Settings, About phone, tap *Build number* 7 times. Then Settings, System,
   Developer options, turn on **USB debugging**.
2. Plug the phone in and accept the "Allow USB debugging?" prompt.
3. On the build machine:

   ```bash
   $ANDROID_HOME/platform-tools/adb devices          # your phone must be listed
   $ANDROID_HOME/platform-tools/adb install -r dist/nexus-debug.apk
   ```

### Option B: download over your LAN/VPN (no cable)

1. On the build machine, temporarily serve the `dist/` folder. Bind it to the LAN or VPN
   address only, never `0.0.0.0` on a machine reachable from the internet:

   ```bash
   cd dist
   python3 -m http.server 8099 --bind <LAN-or-VPN-IP-of-this-machine>
   ```

2. On the phone (connected to the same network or VPN) open
   `http://<that-IP>:8099/nexus-debug.apk` in the browser and download it.
3. Android asks to **allow installing unknown apps** for that browser: allow it, open the
   file, tap *Install*. Afterwards switch the permission off again.
4. **Stop the web server** (Ctrl+C) when done.

Check the file before you install: the downloaded size must match `ls -l dist/nexus-debug.apk`.

## 4. First run

1. **Server address.** Enter your Nexus address, for example
   `https://nexus.your-tailnet.ts.net` or, for the development backend over LAN/VPN,
   `http://<server-ip>:3180`. The app checks `GET /api/v1/health` before it continues.
   * The **debug** APK (what this guide builds) accepts `http://` so you can test on the LAN.
   * A **release** build accepts `https://` only (enforced both in the app and by Android's
     network security policy).
2. **Sign in.** Tap *Sign in with browser*. Chrome opens a Custom Tab on your server's page.
   Sign in there (e-mail and password, or Google when the server has it enabled), approve,
   and you are returned to the app automatically. The app never sees your password.
3. **Home** shows your spaces, things shared with you, and the module list. Open a space to
   see its widgets. Pull down to refresh.

### How sign-in works (for the curious)

PKCE with the S256 method: the app invents a random secret, sends only its hash to the
server, and later proves it knows the secret when it swaps the one-time code for a token.
The `state` value is checked so a forged return link is rejected. The token is stored
encrypted with a key held in the Android Keystore. *Sign out* revokes the token on the
server and deletes it from the phone. If the server ever answers "not signed in" (401), the
app wipes the token and shows the sign-in page.

### Language and theme

Settings has *Language* (system / Hebrew / English) and *Theme* (system / light / dark).
Hebrew switches the whole app to right-to-left. "System" uses the language saved on your
account on the server, otherwise the phone's language.

### Offline

The last successful answers (spaces, layouts, widget data, your profile, instances) are
kept on the phone. When the server cannot be reached you see them with an
"offline · last updated ..." banner. Changes (ticking an item) need a connection.

## 5. Known limits (version 0.1)

* Debug-signed APK only. Not on the Play Store. Android may show a "built for an older
  version" or Play Protect warning for sideloaded apps; that is normal.
* Phone layout only: blocks are stacked in reading order (top to bottom, then start to end);
  the multi-column grid is for the web app.
* Editing is limited to ticking shopping items, completing tasks and switching devices on or
  off. Creating spaces and editing layouts is done in the web app.
* *Nutrition*, *Finance* and *Server* widgets show the numbers the server sends as a plain
  list until the contract defines their exact shape.
* "Shared with me" lists what was shared; shared items appear on screen through spaces.
* Fonts use the system font (the web app's Heebo is not bundled yet).
* Not tested against a live backend yet: the server side of mobile sign-in
  (`/oauth/mobile/authorize`, `/api/v1/auth/mobile/*`) was being built in parallel.

## 6. Why this will work on Google Play and the App Store later

* **One code base.** The app is Kotlin Multiplatform with Compose Multiplatform. Everything
  except a handful of small platform files (secure storage, opening the browser, random
  numbers) lives in `shared/src/commonMain`. Adding iOS means adding an `iosMain` for those
  few files; the screens, the API client, sign-in logic and tests are reused.
* **Standards-based sign-in.** System browser plus PKCE is what both stores' policies and
  Google's OAuth rules expect; there is no embedded web view and no password handling.
* **Secure by default.** Release builds are HTTPS-only, backups are off, the token is in the
  Keystore (Keychain on iOS), and no addresses or keys are baked into the app.
* **Play Store checklist (later).** Build an Android App Bundle (`:androidApp:bundleRelease`),
  sign it with your own upload key (kept outside the repository, referenced from
  `local.properties`/environment, never committed), fill in the Data safety form (account
  e-mail and name, app activity; all stored on your own server).
* **Apple.** App Store rule 4.8 requires "Sign in with Apple" (or an equivalent
  privacy-preserving login) when an app offers a *third-party social login such as Google*.
  Our sign-in happens on the server's own page. If the server offers e-mail and password
  only, the rule does not apply; if Google login is switched on, a Sign in with Apple option
  must be added to the server's login page before an iOS release. Building for iOS also
  needs a Mac with Xcode and an Apple developer account; that is not possible on this server.

## 7. Updating, and troubleshooting

* Update: pull the latest code, run the build command, install again (`adb install -r`
  keeps your settings; sign-in survives because the debug key stays the same on this machine).
* "Could not reach the server": check the VPN/Wi-Fi, the address and the port. In the debug
  build `http://` is allowed; in release it is not.
* "does not look like a Nexus server": the address answered but `/api/v1/health` did not
  return `{"status":"ok"}`. Check for a missing port or a reverse proxy in front.
* Browser does not return to the app: the server must redirect to exactly `nexus://auth`.
* Build error about "compile against version 37.1": run
  `sdkmanager "platforms;android-37.1"`.
