# Building, signing and publishing the Nexus Android app

This guide is for the owner of the server. You do not need to be a developer.

The short version:

1. The server builds the app and signs it with **your release key**.
2. A script puts the signed file in a folder on the server.
3. The Nexus server offers that file to your phones.
4. Phones check for new versions by themselves and install them after you confirm.

The app does not talk to Google, Home Assistant or your bank. It talks only to your Nexus server.

## Words used here

| Word | Meaning |
|---|---|
| **APK** | The Android app file (`.apk`). |
| **Signing key** | A secret file that proves an APK came from you. Phones only accept an update that has the same key. |
| **versionCode** | A whole number that must go up with every release. Phones install only a higher number. |
| **Release folder** | The folder on the server that holds the signed APKs and `latest.json`. |

## 1. What you need

| Need | Notes |
|---|---|
| Java 21 (JDK) | `java -version` must print 21. |
| Android SDK | In `~/Android/Sdk`, with `platform-tools`, `platforms;android-37.1` and `build-tools;36.0.0`. Accept the licences once with `sdkmanager --licenses`. |
| Internet on the server | Gradle downloads libraries the first time. The phones do not need it. |
| About 4 GB free RAM and 5 GB free disk | The build uses up to 3 GB of RAM. |

You do not install Gradle. The repository includes the Gradle wrapper (`./gradlew`).

The app is built against Android 16 (API 36) and runs on Android 8.0 (API 26) and newer.
The build needs Android 37.1 because the newest Compose libraries require it.

## 2. The release signing key

The release key is **not** in the repository. It lives in your home folder:

```
~/.config/nexus/
  nexus-release.jks              the key itself (a keystore file)
  android-signing.properties     the settings the build reads (file names and passwords)
```

### Keep the files safe

1. Make the folder and both files private to your user:

   ```bash
   chmod 700 ~/.config/nexus
   chmod 600 ~/.config/nexus/nexus-release.jks ~/.config/nexus/android-signing.properties
   ```

2. Keep an **offline backup** of both files and of the passwords. Use an encrypted USB stick
   or a password manager. Keep it somewhere other than this server.
3. Never paste these files or their contents into chat, e-mail, a ticket or the repository.

**Why this matters:** if you lose the key, you cannot publish updates that existing phones
accept. Every phone must then uninstall the app and install it again once, and the phone
loses its sign-in. [play-protect.md](play-protect.md), section 9, shows how to make the backup.

### What the properties file contains

`android-signing.properties` has four lines. The names are fixed; the values are yours:

| Line | What it holds |
|---|---|
| `storeFile` | The full path to `nexus-release.jks`. |
| `storePassword` | The password of the keystore file. |
| `keyAlias` | The name of the key inside the keystore. |
| `keyPassword` | The password of that key. |

The build reads this file from `~/.config/nexus/`. If the file is missing, the release APK is
built **unsigned**, and the publish script refuses to publish it.

### Only if you have no key yet

Create the key once. Do not create a new key if you already use one. A new key breaks updates.

```bash
mkdir -p ~/.config/nexus && chmod 700 ~/.config/nexus
keytool -genkeypair -v -keystore ~/.config/nexus/nexus-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias nexus
chmod 600 ~/.config/nexus/nexus-release.jks
```

`keytool` asks you for the passwords. Write them down in your password manager. Then create
`android-signing.properties` with the four lines above and run `chmod 600` on it.

## 3. Version numbers

You do not set the version by hand.

* **versionCode** = the number of git commits in the repository (`git rev-list --count HEAD`).
  It only goes up, so every new commit makes a newer release.
* **versionName** = `0.2.<versionCode>`, for example `0.2.245`. It is only text for humans.

To test a special name once, you can add `-PnexusVersionName=...` to the Gradle command.

**Important:** a new build from the same commit has the same versionCode. Phones do not see it
as an update. Make a new commit before you publish a new version.

## 4. Building

### 4.1 Debug build (for testing only)

A debug build uses a different key (Android's own debug key). Use it only for quick tests on
your own phone. Do not publish it.

```bash
export ANDROID_HOME=$HOME/Android/Sdk
cd ~/dev/home-panel/mobile
./gradlew clean :shared:allTests :androidApp:assembleDebug
mkdir -p ../dist
cp androidApp/build/outputs/apk/debug/androidApp-debug.apk ../dist/nexus-debug.apk
```

* `:shared:allTests` runs the unit tests. If a test fails, the build stops. Do not install that APK.
  One of them, `PullRefreshTest`, pulls a real page down and checks the vibration and the logo loader. It uses Robolectric,
  which runs Android's own code on the server without a phone or an emulator. The first run downloads that code, so it needs internet.
* The first build takes several minutes. Later builds are much faster.
* `dist/` is ignored by git.

### App logos

The logos in the app store and on the Server page are inside the APK (about 250 KB), so they show without a
connection and the phone never asks another site for them. They are made from the web's logos. After adding a logo in
`apps/web/public/app-icons/`, run `pnpm brand:app-logos` and build a new APK; `pnpm test` fails if one is missing. Until
the phone has that APK, a new app shows its first letter.

### 4.2 Release build

Use the publish script (section 5). It runs the tests, builds the signed release APK and
publishes it.

To build the release APK by hand, for a check only:

```bash
cd ~/dev/home-panel/mobile
./gradlew :androidApp:assembleRelease
```

The file is in `androidApp/build/outputs/apk/release/`. If its name contains `unsigned`, the
signing key file is missing or wrong (section 2).

## 5. Publishing a release

Run the script from the repository:

```bash
cd ~/dev/home-panel
scripts/publish-apk.sh -n "Short note about what changed"
```

The `-n` note is optional. Phones show it in the update card.

The script does these steps and nothing more. It never deploys or restarts anything.

1. Runs the unit tests and builds the release APK.
2. Checks the APK and stops if it is not signed (v2 and v3), is signed with another key, is a debug build, has another
   package name, or targets an older Android version than the previous release.
3. Reads the versionCode and versionName from the APK itself.
4. Copies the APK to the release folder as `nexus-<versionCode>.apk`.
5. Writes `latest.json` in the same folder. It writes a temporary file first, then renames it,
   so the server never reads half a file.
6. Keeps the **3 newest** APKs and deletes older ones.

To run only the checks on an APK, without building or publishing:

```bash
scripts/publish-apk.sh --check path/to/file.apk
```

It prints `checks passed`, or `ERROR:` with the reason. Releases up to 149 do not pass: they have no v3 signature.

### Where the files land

The default release folder is `~/nexus-mobile-releases`. To use another folder, set
`MOBILE_RELEASES_HOST_DIR` before you run the script (the same name the server uses below).

**The server must read the same folder.** Set this in the `.env` file that the server's
Docker Compose stack uses:

```
MOBILE_RELEASES_HOST_DIR=/home/<you>/nexus-mobile-releases
```

Use the full path to the same folder. If you do not set it, the server looks in
`./mobile-releases` next to its compose file, and it will say that no version is published.

No restart is needed for a new APK. The server reads `latest.json` each time a phone asks.

### What is in latest.json

| Field | Meaning |
|---|---|
| `versionCode` | The number phones compare with their own. |
| `versionName` | The human version, for example `0.2.245`. |
| `sha256` | A fingerprint of the APK. The phone checks it before it installs. |
| `size` | The file size in bytes. |
| `publishedAt` | When it was published (UTC). |
| `notes` | The text you gave with `-n`. |
| `file` | The APK file name in the same folder. |

## 6. First install on your phone

You need the release file on the server first (section 5). Do this once per phone.

1. **Remove the old debug app.** The debug app is signed with a different key, so Android will
   not update it. Open *Settings > Apps > Nexus > Uninstall*. You will sign in again after this.
2. **Open the download link in the phone's browser.**
   * On your home Wi-Fi: `http://<server-ip>:3080/api/v1/mobile/app/apk`
   * Over Tailscale: `https://<host>.<tailnet>.ts.net:8443/api/v1/mobile/app/apk`
3. **Allow the browser to install apps, once.** Android asks: *Install unknown apps*. Allow it
   for that browser. You can switch it off again afterwards.
4. **Open the file and tap Install.**
5. Open **Nexus** and enter your server address. The guide
   [guides/android-app.md](guides/android-app.md) explains the addresses.

To check the download: the file size on the phone should match the `size` value in
`latest.json`.

## 7. Later updates

You do not need to do this again on the phone. After the first install, the app:

* checks for a new version when you open it, and every 12 hours;
* gets a push message when a new version is published, if Firebase is set up
  ([guides/firebase-push.md](guides/firebase-push.md)).

The app downloads the new file, checks the `sha256` fingerprint and asks you to install it.
Android asks once for the permission *Install unknown apps* for Nexus.

## 8. Troubleshooting

| Problem | What to check |
|---|---|
| The script says the APK is unsigned | `~/.config/nexus/android-signing.properties` is missing, or a path in it is wrong. |
| The script says *signed with another key* | Restore the original key from your backup. Do not change the fingerprint in the script: phones would refuse the update. |
| The script says a test failed | Do not publish. Read the test name in the output and fix it first. |
| The phone says *No app version is published* | `MOBILE_RELEASES_HOST_DIR` does not point to the folder the script wrote to. Check both paths. |
| The phone says *Install failed* after an update | The key changed, or the versionCode did not go up. Use a new commit. |
| The phone does not see a new version | Wait 12 hours or open the app. Check the Updates card in *Settings*. |
| `adb install` says *signatures do not match* | The phone has a build with another key (often the old debug app). Uninstall it once. |

### Fallback: copy with a USB cable

If the download link does not work, copy the file with `adb`:

```bash
$HOME/Android/Sdk/platform-tools/adb devices
$HOME/Android/Sdk/platform-tools/adb install -r ~/nexus-mobile-releases/nexus-<versionCode>.apk
```

Your phone must be listed by `adb devices`. Turn on *USB debugging* first.

### Fallback: temporary web server

You can also serve the folder for a few minutes with `python3 -m http.server`. Bind it to the
home-network address of the server only, never to `0.0.0.0`. Stop it with Ctrl+C when you are
done. Use this only when the server's own download link is not available.
