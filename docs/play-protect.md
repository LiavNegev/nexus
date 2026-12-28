# Play Protect and the Nexus app

This guide is for the owner of the server. It explains why Android warns about the Nexus app, what was fixed, what can
still show, and how to register the app with Google. The facts about Google were checked on **24 December 2026**;
links are at the end. Things we could not confirm are marked **Not confirmed**.

## 1. The short version

- Nexus is installed from your own server, not from Google Play. Google does not know the app or who made it, so Play
  Protect may warn. That is a normal check, not a sign of malware.
- The app was already a proper release build with one permanent key. A few things were tightened (section 3).
- **These fixes do not guarantee that the warning goes away.** No setting in the app can promise that.
- From January 2027 Google starts a worldwide rollout of a new rule: apps must be registered by their developer, or the
  phone needs a one-time setting. **Plan for this**, or app updates can stop installing one day (sections 5 and 6).
- Keep Play Protect switched on. Nothing here turns it off or works around it.

## 2. Why the warning shows

| What you may see | Why | What helps |
|---|---|---|
| "Play Protect hasn't seen this app before", or a request to **scan** the app or **send it for a security check** | Google has no record of this APK. Every new version is a new file. | Let it scan. Google says appeals do not remove the "send it for a security check" message. |
| "Install unknown apps" permission | Android asks this for every app that installs APKs: once for the browser, once for Nexus. | Expected. It is not from Play Protect. |
| "Built for an older version of Android" | The app targets an old Android version. | Not our case: Nexus targets Android 16 (API 36). |
| "This app can request access to sensitive data" and the install is **blocked** | The app asks to read SMS or notifications, or uses accessibility. | Not our case: Nexus asks for none of these. |
| "Harmful app blocked" | Google classified the app as harmful. | If it ever happens to Nexus, appeal (section 8). |

To let Play Protect send unknown apps by itself: Play Store > profile icon > **Play Protect** > **Settings** >
**Improve harmful app detection**. This sends the APK to Google. The APK holds no passwords and none of your data.

## 3. What was checked and what changed

All six releases still on the server were checked (123, 126, 131, 142, 144 and 149).

| Check | Found | Now |
|---|---|---|
| Release build, not debug | Correct in all six | Same, and the publish script refuses a debuggable APK |
| One permanent key | Correct: the same key in all six | Same, and the script refuses any other key |
| Package name | Correct: `io.github.liavnegev.nexus` | Same, and the script refuses another name |
| Signature format | **Only v2** | v2 and v3. v3 makes it possible to replace the key one day without breaking updates |
| Target Android version | Correct: 36, what Google Play requires since 31 August 2026 | Same, and the script refuses a lower number than the previous release |
| Permissions | **One not needed**: `FOREGROUND_SERVICE`, added by a library | Removed |
| Publish script | **Checked only that some signature exists** | Checks all of the above |
| Key or passwords in git | None found in the whole history | Same |
| Registered with Google | **No** | You can do it: section 6 |

The two changes inside the app (v3 and one permission less) are good practice. Google does not say that either one
removes a warning.

### Why not target Android 17 (API 37)?

An app that targets 37 cannot reach the home network until the user allows a new permission (`ACCESS_LOCAL_NETWORK`).
Nexus connects to your server over the home network, so this would add a permission and could break the connection.
API 36 meets Google's current requirement and does not cause the "older version" warning. Move to 37 later, together
with a proper permission screen in the app.

### The permissions that remain

| Permission | Why it is needed |
|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | Talk to your server; notice when the network changes |
| `REQUEST_INSTALL_PACKAGES` | Install updates from your server. Android still asks you to confirm |
| `POST_NOTIFICATIONS` | The "new version" notification, reminders and alerts. Android asks you first |
| `CAMERA` | Barcode scanning in Nutrition. Asked on the first scan |
| `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED` | From the WorkManager library: finish the 12-hour update check and the 15-minute notification check, and keep both after a restart. Nexus also uses the second to set its reminder alarms again |
| `com.google.android.c2dm.permission.RECEIVE` | From the Firebase library: the optional [update push](guides/firebase-push.md). Does nothing until you set up Firebase |
| `...DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Private to Nexus. It stops other apps from sending it internal messages |

Two more points were reviewed and left as they are:

- **Unencrypted `http://`** is allowed, because a server on a home network often has no certificate. The app's own code
  allows it only for private addresses and refuses it for anything public.
- **Parts other apps can start**: only the main screen is open to all. The other four come from libraries and are
  protected by permissions that ordinary apps cannot get (only Android, Google services or a USB debugging session).

## 4. The identity of the app

You need these values to register. They are public; anyone with the APK can read them.

| | |
|---|---|
| Package name | `io.github.liavnegev.nexus` |
| Certificate SHA-256 | `41:95:EC:57:8C:F3:39:ED:E0:F6:B8:B2:0D:BD:41:BC:18:31:FF:E8:24:02:09:EF:92:0F:99:43:85:3A:BA:02` |
| Same value without colons | `4195ec578cf339ede0f6b8b20dbd41bc1831ffe8240209ef920f9943853aba02` |

To read them from a published APK yourself:

```bash
~/Android/Sdk/build-tools/36.0.0/apksigner verify --print-certs ~/nexus-mobile-releases/nexus-<versionCode>.apk
```

## 5. Google's new rule: developer verification

Google wants every app on a certified Android phone to be linked to a known developer.

| Date | What happens |
|---|---|
| 30 September 2026 | Started in Brazil, Indonesia, Singapore and Thailand, only for installs from certain app stores. Direct installs were not affected. |
| January 2027 | Worldwide rollout starts with seven app stores, then grows "over several months" to all countries and **all installation sources**. |

**Not confirmed:** the date for Israel, and the date for apps installed directly like Nexus. Google gave neither.

Once the rule reaches your phone, an app that is not registered can be installed **or updated** only with the advanced
setting (option B below) or over a USB cable with `adb`.

### Your options

| | A. Limited account | B. Advanced setting on the phone | C. Full account |
|---|---|---|---|
| Cost | **Free** | **Free** | **25 USD, once** |
| Government ID | No | No | Yes, and proof of address |
| Phones | Up to 50, each one approved by you | Each phone does the setup | No limit |
| Works for the current Nexus? | **Probably not**, see below | Yes | Yes |

**The catch with A.** Google's help page says: *"You can only register new package names that have never been seen
before on Android."* Nexus is already installed on phones, so Google may refuse the name. **Not confirmed**: only the
console can tell. Do not rename the app to get around this. A new name is a new app: every phone would have to install
it again and sign in again, and updates from the old app would stop.

**Recommendation:** nothing is urgent today. Try A, because it is free. If the name is refused, use B. Pay for C only
if you want no extra steps on the phones; that is your decision, because the project rule is "no paid services".

**Before you choose A:** Google's pages disagree about moving to a full account later. The FAQ says a limited account
can move to full. The help page says you cannot switch and must make a new account.

**Not confirmed:** that registering removes the Play Protect scan messages in section 2. They are separate checks.

## 6. Register the app, step by step (A or C)

Button names can change. Have the values from section 4 ready.

### 6.1 Open the account

1. Turn on **2-Step Verification** for the Google account you will use.
2. Go to <https://android.google.com/developerconsole> and sign up. Choose a **personal** account.
3. Choose **limited distribution** (free) or **full distribution** (25 USD; prepaid cards are not accepted).
4. Link a Google payments profile. Google takes your legal name and address from it. A limited account needs it too,
   but has no fee.
5. Full account only: upload the ID and the proof of address, and confirm your e-mail and phone. The fee is not
   returned if the details are wrong.
6. Wait until the home page shows no open verification step. Registration is blocked until then.

### 6.2 Enter the package name and key

1. Open **Package names** > **Register package name**.
2. Enter `io.github.liavnegev.nexus` and a friendly name, for example `Nexus`. Select **Next**.
3. Select or add the key: the SHA-256 value from section 4. **Compare the whole value.**
4. If the console says the name is already in use or not allowed (likely with a limited account), stop. Use option B.

### 6.3 Prove that the key is yours

Google gives you a short text (a "snippet"). You put it in an APK signed with your key and upload that APK. The key and
its passwords stay on your server. **Never upload `nexus-release.jks` anywhere.**

1. In the console select **Upload APK** and copy the snippet.
2. On the server, create the file. The name must be exactly this:

   ```bash
   cd ~/dev/home-panel
   mkdir -p mobile/androidApp/src/main/assets
   nano mobile/androidApp/src/main/assets/adi-registration.properties
   ```

   Paste the snippet, save with Ctrl+O and Enter, and leave with Ctrl+X.
3. Build and check:

   ```bash
   (cd mobile && ./gradlew :androidApp:assembleRelease)
   apk=mobile/androidApp/build/outputs/apk/release/androidApp-release.apk
   scripts/publish-apk.sh --check "$apk"
   unzip -p "$apk" assets/adi-registration.properties
   ```

   You should see `checks passed` and then your snippet.
4. Copy the APK to your computer, for example with `scp`, and upload it in the console.
5. Remove the file, so that it does not end up in git or in a normal release:

   ```bash
   rm mobile/androidApp/src/main/assets/adi-registration.properties
   ```

6. Google sends an e-mail when it is done. The status on the **Packages** page becomes **Registered**.

### 6.4 Limited account only: approve each phone

A phone that you did not approve cannot install or update the app once the rule applies to it.

1. In the console open **Devices** and enter a name for the phone.
2. Scan the QR code with that phone, or send its owner the link. A link works for 7 days.
3. The phone shows a code. Enter it in the console and select **Add device**.

## 7. Option B: the advanced setting on a phone

Needed only once the rule reaches the phone, and only if the app is not registered. It lets the phone install apps from
**any** unverified developer, so use it only on phones whose owner understands that.

1. Turn on developer options: *Settings > About phone*, tap **Build number** seven times. (Brands differ.)
2. Open *Settings > System > Developer options* and turn on **Allow apps from unverified developers**.
3. Follow the screens: confirm that nobody is pressuring you, and restart the phone.
4. Wait 24 hours, then confirm with your fingerprint, face or PIN.
5. Choose **indefinitely**. If you choose 7 days, later Nexus updates will fail.
6. You can turn developer options off afterwards. The setting stays.

The phone still shows a warning at install. Tap **Install anyway** only for an APK from your own server.

## 8. If Play Protect calls Nexus harmful

1. First check that the APK is really yours: `scripts/publish-apk.sh --check <file.apk>`.
2. Fill in the [appeal form](https://support.google.com/googleplay/android-developer/contact/protectappeals). It asks for
   your e-mail, the package name, an explanation, and the SHA-256 of the APK **after you uploaded it to VirusTotal**.
   VirusTotal shares uploaded files with security companies.
3. Confirm your e-mail with the link you get. Google does not reply with its decision, and the decision is final.

The SHA-256 of the APK file (the `sha256` in `latest.json`) is not the certificate SHA-256 from section 4.

## 9. Back up the key

| File | What it is |
|---|---|
| `~/.config/nexus/nexus-release.jks` | The permanent signing key |
| `~/.config/nexus/android-signing.properties` | The build settings, **including the passwords as plain text** |

**If you lose the key, phones cannot update Nexus.** Everyone must uninstall and start again, and you cannot register
the package. If someone else gets the key and the passwords, they can make a fake update. The normal server backup
(`scripts/backup-live.sh`) does **not** include these files.

1. Make one encrypted file. `gpg` asks for a new, long password. Do not reuse a password that is inside the file.

   ```bash
   umask 077
   tar -C ~/.config -cf - nexus | gpg --symmetric --cipher-algo AES256 -o ~/nexus-signing-key.tar.gpg
   ```

2. Test that it opens. This lists the names only; you should see both files.

   ```bash
   gpg -d ~/nexus-signing-key.tar.gpg | tar -tf -
   ```

3. Copy it to **two** USB sticks and keep them in different places, not next to the server.
4. Save the `gpg` password in your password manager. Save the passwords from `android-signing.properties` there too.
5. Delete the copy on the server: `rm ~/nexus-signing-key.tar.gpg`.

To restore on a new server:

```bash
gpg -d nexus-signing-key.tar.gpg | tar -C ~/.config -xf -
chmod 700 ~/.config/nexus && chmod 600 ~/.config/nexus/*
```

If the home folder has a different name, correct the `storeFile` path in `android-signing.properties`. Then build a
release and run `scripts/publish-apk.sh --check` on it. It passes only with the right key.

## 10. Sources

Google's pages, read on 24 December 2026:

- [Developer Guidance for Google Play Protect Warnings](https://developers.google.com/android/play-protect/warning-dev-guidance)
  and [Play Protect help](https://support.google.com/googleplay/answer/2812853)
- [Expanding Android developer verification in 2027](https://developer.android.com/blog/posts/android-developer-verification-2027) (19 November 2026)
- [Developer verification overview](https://developer.android.com/developer-verification/guides) and
  [FAQ](https://developer.android.com/developer-verification/guides/faq)
- [Limited distribution guide](https://developer.android.com/developer-verification/guides/limited-distribution) and
  [help page](https://support.google.com/android-developer-console/answer/17131204) (the "never been seen" rule)
- [Choose a distribution](https://support.google.com/android-developer-console/answer/16640817) and
  [sign-up and fee](https://support.google.com/android-developer-console/answer/16604405)
- [Registering package names](https://support.google.com/android-developer-console/answer/16640821) (the snippet)
- [Allow apps from unverified developers](https://support.google.com/android/answer/17588095)
- [Target API level requirement](https://developer.android.com/google/play/requirements/target-sdk) and
  [local network permission](https://developer.android.com/privacy-and-security/local-network-permission)

Some Google pages still say 20 devices instead of 50. The November 2026 post says it was raised to 50.
