# The Android app

**Goal:** Nexus on your phone. The app works on its own. You sign in inside the app, and you
use every module there. You do not need the web panel for daily use.

**You need:**
- an Android phone (Android 8 or newer);
- the phone on your home Wi-Fi, or on Tailscale;
- the app installed. See [../building-the-apk.md](../building-the-apk.md), section 6.

## 1. Add your server addresses

The first time you open the app, it asks for the server address.

1. Type the address. You do not need to type `http://` or `https://`.
   For example, type `192.168.1.100:3080`.
   * The app first tries `https://`.
   * For a home address (a `192.168...` or `10...` address, or a `.local` name), the app then
     tries `http://` as well. Home networks have no certificate, so this is needed.
2. Add the **second address too**: your Tailscale address, for example
   `<host>.<tailnet>.ts.net:8443`. You can add more than one address.
3. Keep the **home address first** in the list.

How the app chooses:

* The app checks all addresses at once. It uses the first one in the list that answers.
  So at home it uses the home address, and away it uses Tailscale.
* When your phone changes network (Wi-Fi to mobile data, for example), the app checks again.
* You stay signed in. The same sign-in works on every address.

Rules you should know:

* **`http://` is refused for public addresses.** A plain `http://` address works only for
  private addresses (home network, Tailscale, `localhost`, and names ending in `.local`,
  `.lan` or `.ts.net`). For anything on the public internet, use `https://`.
* **Type only the address.** Do not add a path such as `/panel`. The app uses the root of the
  address.

## 2. Sign in inside the app

1. Type your **e-mail** and **password**. Tap **Sign in**.
2. If two-step sign-in is on for your account, the app asks for a code:
   * a **6-digit code** from your authenticator app, or
   * one of your **backup codes**.
   The code works once. It expires after a few minutes. After 5 wrong tries, start again.
3. You are signed in. The app does not open a browser for this.

Wrong e-mail and wrong password give the same message. This is on purpose.

For how two-step sign-in is set up, see [two-factor.md](two-factor.md).

## 3. Link your Google account (one time)

Google does not allow its sign-in page inside an app. So linking Google is the one step that
opens the browser.

1. Open **Calendar** (or **Tasks**, which uses the same connection).
2. Tap **Link Google account**.
3. The browser opens once. Sign in to Google and allow access.
4. Tap **Return to the Nexus app**, or switch back to the app yourself.

You do this once. After that, Calendar and Tasks work in the app.

## 4. The menu

Open the menu at the top left. It lists the modules:

| Menu item | What it is |
|---|---|
| Shopping | Shopping lists. |
| Calendar | Your Google calendars. |
| Tasks | Google Tasks. |
| Finance | Bank and card totals. Hidden until you open it. |
| Nutrition | Food and daily goals. |
| Smart home | Home Assistant devices and rooms. |
| Printer | 3D printer status. |
| Server | Server health and containers. Admins only. |
| Apps | The app store (Docker apps). Admins only. |
| Administration | Users and registration. Admins only. |
| Notifications | Messages from the server. |
| Shared | Lists and calendars shared with you, and what you shared. |
| Account | Your name, e-mail, password and two-step sign-in. |
| Settings | Language, theme, time format, and updates. |

Notes:

* The menu shows only the modules that are switched on in the server.
* Admin items show only for admin accounts.

## 5. Updates

The app can update itself. You confirm the install on the phone.

* **Automatic check:** the app checks for a new version when you open it, and every 12 hours.
* **Push message:** if Firebase is set up on the server, the phone gets a notification as soon
  as a new version is published. See [firebase-push.md](firebase-push.md). Without Firebase, the
  12-hour check still works.
* **Settings > Updates** has these buttons and switches:
  * **Check for updates**: checks now.
  * **Download and install**: downloads the new version, checks its fingerprint, and starts the
    install.
  * **Check automatically**: turn the automatic checks on or off.
* **First install of an update:** Android asks once to allow installing apps from Nexus. Allow
  it. Then tap **Install** on the Android screen.

If the fingerprint of the downloaded file does not match, the app throws the file away and says so.

## 6. Good to know

* **Offline:** the app keeps the last data it loaded. Without a connection, it shows that data
  and says it is offline. Changes need a connection.
* **Refreshing a page:** pull the page down. The phone gives one short click when you have pulled far
  enough; let go and the page reloads. The Nexus logo loops over the page until the new data is in
  (20 seconds at most). If the server does not answer, the last data stays.
* **Language and direction:** Hebrew shows the app right to left. English shows it left to right.
  Set this in Settings.
* **Signing out** ends the session of this phone on the server.
* **Lost phone:** change your password from another device. That signs out every other device,
  including the lost phone. Then remove the phone from your Tailscale network in the Tailscale
  admin console.

## 7. Troubleshooting

| Problem | What to do |
|---|---|
| "Can't reach the server" | Check Wi-Fi or Tailscale. Open the same address in the phone's browser. |
| The address is refused | You typed `http://` for a public address. Use `https://`. |
| "Does not look like a Nexus server" | The address answered, but it is not Nexus. Check the port. |
| Sign-in code does not work | Check the time on the phone. Codes need the right time. |
| No click when pulling down | Turn on touch feedback (touch vibration) in the phone's sound and vibration settings, and turn off battery saver. The app follows those settings. |
| Data looks old | Pull down to refresh. The note at the top shows when it was loaded. |

More: [../building-the-apk.md](../building-the-apk.md), section 8.
