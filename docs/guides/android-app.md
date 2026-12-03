# The Android app

**Goal:** Nexus on your phone: your spaces, shopping list, tasks and devices, also when the
signal drops.

**You need:**
- an Android phone (Android 8 or newer);
- the phone on your LAN or on Tailscale;
- the APK file (`dist/nexus-debug.apk`), built on the server.

## Steps

1. **Get the app onto the phone.** Build and install it as described in
   [../building-the-apk.md](../building-the-apk.md) (sections 2 and 3). You can use a USB
   cable, or download it over your LAN or VPN.
2. **Enter the server address.** On first start the app asks for it.
   - **Recommended:** the Tailscale HTTPS address, `https://<host>.<tailnet>.ts.net:8443`.
     It works at home and away (with Tailscale on).
   - A plain `http://192.0.2.10:3080` address only works in this debug build. The
     release build of the app accepts only `https://`.
3. **Sign in.** The app opens the panel's sign-in page in the phone's browser. Sign in there
   (password, or Google if it is enabled, plus your code if
   [two-step sign-in](two-factor.md) is on), then press **Allow**. The browser hands you back to
   the app. The app never sees your password.
4. You land on **Home**, which shows:
   - your spaces;
   - **Shared with me**;
   - the modules.

**Check it worked:** your spaces open and show the same widgets as on the web, stacked in one
column.

## Good to know

- **Offline:** the app keeps the last data it loaded. Without a connection it shows that data
  with an "offline" note. Changes need a connection.
- **Language and direction** follow the app setting (Hebrew right-to-left, English
  left-to-right).
- **Signing out** in the app ends that phone's session on the server. An admin can see app
  sign-ins in **Admin > Audit log**.
- **Lost phone:** there is no button yet to sign out one device from the web, and changing your
  password does not sign out other devices (see "Known limits" in
  [../security-model.md](../security-model.md)). What protects you meanwhile:
  - the app's token is stored encrypted on the phone;
  - Nexus only answers on your LAN or Tailscale, so remove the lost phone from your tailnet in
    the Tailscale admin console.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Can't reach the server" | Is Tailscale on? Open the same address in the phone's browser first. |
| The browser doesn't return to the app after **Allow** | Start sign-in from the app again, not from a browser bookmark: the one-time code only works for the request the app started, for 60 seconds. |
| Data looks old | Pull down to refresh. The note at the top tells you when it was loaded. |

More: [../building-the-apk.md](../building-the-apk.md) section 7.
