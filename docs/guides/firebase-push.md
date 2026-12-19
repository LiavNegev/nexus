# Firebase push for app updates (optional)

**Goal:** when you publish a new Android app version, every phone with Nexus gets a
notification right away.

**Cost:** free. Firebase Cloud Messaging (FCM) is a free Google service. Use the **Spark** plan.

**Without this setup** the app still works. Each phone checks for updates when it opens and
every 12 hours.

## How it works

1. Your phone registers itself with the Nexus server for push messages.
2. Every **5 minutes**, the Nexus worker (a background process on the server) reads
   `latest.json` in the release folder.
3. If the version in `latest.json` is **higher** than the last one the worker announced, it
   sends a push message to every registered phone.
4. The worker remembers the version it announced. Each release is pushed once. If Firebase
   fails for some phones, the worker tries again on the next run.
5. Phones that no longer exist are removed from the list.

The push only says "a new version exists". The phone then checks, downloads and asks you to
install it. See [android-app.md](android-app.md), section 5.

## Two secret files

| File | Where it goes | Secret? |
|---|---|---|
| `google-services.json` (app settings) | `mobile/androidApp/google-services.json` in the repository. Git ignores it. | Not secret, but private to you. Never commit it. |
| Service-account key (a JSON file with a private key) | Outside the repository, for example `~/.config/nexus-secrets/firebase.json`. | **Yes, secret.** Treat it like a password. |

Never paste either file into chat, e-mail or a ticket. Never commit either one.

## Step 1: Create the Firebase project

1. Open <https://console.firebase.google.com> and sign in with your Google account.
2. Click **Create a project** (or **Add project**).
3. Type a name, for example `nexus`. Click **Continue**.
4. **Google Analytics:** switch it **off**. Click **Create project**. Wait, then click
   **Continue**.

Button names can change a little. Look for the same action.

## Step 2: Add the Android app

1. On the project overview page, click the **Android** icon (the robot), or **Add app**.
2. **Android package name:** type exactly `io.github.liavnegev.nexus`.
3. **App nickname** is optional. Type `Nexus` if you like.
4. Leave the **SHA-1** field empty. It is not needed for push messages.
5. Click **Register app**.

## Step 3: Download the app settings file

1. Click **Download google-services.json**.
2. Copy the file to the repository on the server:

   ```bash
   cp ~/Downloads/google-services.json ~/dev/home-panel/mobile/androidApp/google-services.json
   ```

   Change the path if your download went somewhere else.
3. You can skip the remaining console pages (the "add the SDK" steps). The repository already
   has them.

The build only uses this file when it exists. Without it, the app builds with push turned off.

## Step 4: Create the service-account key

1. In the Firebase console, click the **gear icon** next to *Project overview*. Click
   **Project settings**.
2. Open the **Service accounts** tab.
3. Click **Generate new private key**, then **Generate key**. A JSON file downloads.
4. Move the file to a private place on the server, outside the repository:

   ```bash
   mkdir -p ~/.config/nexus-secrets
   mv ~/Downloads/<downloaded-file>.json ~/.config/nexus-secrets/firebase.json
   chmod 600 ~/.config/nexus-secrets/firebase.json
   ```

5. Do not open the file in an editor that syncs to the cloud. Do not copy it anywhere else.

If you lose this key, delete it in the same console page and create a new one. Then replace
the file and restart the worker (step 6).

## Step 5: Point the server at the key

Open the `.env` file of the **live server stack** (the folder with the Docker Compose file
for Nexus). Add or change these two lines. Use the real path on your server:

```
FIREBASE_SERVICE_ACCOUNT_HOST_FILE=/home/<you>/.config/nexus-secrets/firebase.json
FIREBASE_SERVICE_ACCOUNT_FILE=/run/firebase.json
```

What they mean:

* `FIREBASE_SERVICE_ACCOUNT_HOST_FILE` is the file on the server's disk. Compose mounts it
  into the worker.
* `FIREBASE_SERVICE_ACCOUNT_FILE` is the path **inside** the worker. Keep it as
  `/run/firebase.json`, as in `.env.example`.

## Step 6: Restart the worker (the owner's decision)

> **Warning:** this changes the live server. Only do it when you decide to. Nothing in this
> guide does it for you.

Only the worker needs the new setting. From the folder with the live Compose file, run:

```bash
docker compose up -d worker
```

Use `up -d`, not only `restart`. `restart` does not load a new `.env` value or a new mount.

## Step 7: Check that it works

1. Look at the worker log:

   ```bash
   docker compose logs --tail=50 worker
   ```

2. If you see `FIREBASE_SERVICE_ACCOUNT_FILE is not set: push is off`, the setting did not
   reach the worker. Check step 5 and run step 6 again.
3. The worker logs a line only when it sends a push. The next time you publish a **new**
   version (a new commit, then `scripts/publish-apk.sh`), wait up to 5 minutes. Then look for:

   ```
   [mobile.push-app-update] v<versionCode>: sent <n>, failed 0, removed 0 dead token(s)
   ```

**Phones must have a build with the settings file.** A phone registers for push only if its
installed app was built with `google-services.json`. So after step 3, publish a new version
and install it once on each phone. Use the first-install steps in
[../building-the-apk.md](../building-the-apk.md), section 6, or `adb install -r`. Later
updates then arrive by push.

**A new build from the same commit does not trigger a push.** The versionCode must go up,
so make a new commit before you publish.

## Troubleshooting

| Problem | What to check |
|---|---|
| Log says *push is off* | Step 5 is missing or wrong, or the worker was not recreated (step 6). |
| Log says *failed 1* or more | Firebase refused some messages. Check that the key is for this project and the file is not damaged. The worker retries on the next run. |
| No push, but the log is clean | Did the phone install a build with `google-services.json`? Did the versionCode go up? |
| Key file not found in the worker | `FIREBASE_SERVICE_ACCOUNT_HOST_FILE` has a wrong path, or the file is not readable by Docker. Check `chmod 600` and the path. |

## Related

* [../building-the-apk.md](../building-the-apk.md): build, sign and publish.
* [android-app.md](android-app.md): how updates look on the phone.
