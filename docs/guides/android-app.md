# The Android app

**Goal:** Nexus on your phone: your daily briefs (calendar, tasks, shopping, finances and more) and
settings, also when the signal drops.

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
   [two-step sign-in](two-factor.md) is on), then press **Allow**. A page appears with a
   **Return to the Nexus app** button: tap it and you are back in the app (Android only opens an
   app after a tap, not from an automatic redirect). The app never sees your password.
4. You land on **Home**, which shows:
   - **At a glance**: the same module cards as the web home page (calendar, tasks, finances,
     nutrition, shopping, 3D printer, and the server for admins). Smart home and Apps are plain
     links. A card shared with you says who shared it.
   - **Settings** (top right).

**Check it worked:** the cards fill in one by one.

## Home cards (briefs)

- Each card loads and refreshes on its own, on the same schedule as the web panel. If one
  module fails, only that card says so (with **Try again**); the others keep working.
- **Finances** stay hidden (`••••••`) until you tap the card. Tap again to hide them. They are
  hidden again each time the card is shown.
- **Open** and **Set up** open that page of the web panel in the phone's browser: full module
  pages and connecting an account (bank, Google, printer) live on the web.
- Pull down to refresh everything at once.

## Settings

The **Settings** button on Home has the same sections as the web panel's Settings page
([../settings.md](../settings.md)):

- **Account:** name and username, e-mail address, password. Changing the e-mail or the password
  asks for your current password. After a password change every other device and browser is
  signed out; the app stays signed in (it receives a new token from the server).
- **Display:**
  - **Language** and **theme** are a choice of this phone only.
  - **Time** (24-hour or 12-hour), **numeric dates** and **first day of the week** are saved on
    the server, so the web panel follows them too.
- **Registration** (admins only): open, invite only or closed. Invite links themselves are
  created in the web panel.
- Two-step sign-in and Google linking are managed in the web panel.

## Good to know

- **Offline:** the app keeps the last data it loaded. Without a connection it shows that data
  with an "offline" note. Changes need a connection.
- **Language and direction** follow the app setting (Hebrew right-to-left, English
  left-to-right).
- **Signing out** in the app ends that phone's session on the server. An admin can see app
  sign-ins in **Admin > Audit log**.
- **Lost phone:** change your password (web panel or another phone: Settings > Password). That
  signs out every other device, the lost phone included. Also:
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
