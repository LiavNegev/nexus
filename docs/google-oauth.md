# Connecting Google (Calendar, Tasks and sign-in)

Nexus talks to your Google account for **Google Calendar**, **Google Tasks** and, if you turn
it on, **Sign in with Google**. Google
requires every app to identify itself with an *OAuth client* that you create once in Google
Cloud Console. This page walks through it. No programming is needed.

> Google only sends people back to **https** addresses. Nexus therefore connects through
> your Tailscale HTTPS address, `https://<host>.<tailnet>.ts.net:8443` (see `docs/HTTPS_PLAN.md`,
> Option A). The panel stays reachable only from your own network and Tailscale.
> Open the panel at that address when you press "Connect Google".

> **Public address (Cloudflare Tunnel, ADR-023):** if Nexus is published at
> `https://nexus.example.com` ([deploy/cloudflare.md](deploy/cloudflare.md)), also add the
> redirect URIs `https://nexus.example.com/api/v1/calendar/oauth/callback` and
> `https://nexus.example.com/api/auth/callback/google`, plus the JavaScript origin
> `https://nexus.example.com`. Keep the Tailscale ones below until you stop using that address.
> Nexus uses the first `https://` address among `PANEL_URL` and `PANEL_TRUSTED_ORIGINS`.

## 1. Create (or reuse) the OAuth client

1. Open <https://console.cloud.google.com/> and pick (or create) a project.
2. **APIs & Services > Library**: enable both
   - **Google Calendar API**
   - **Google Tasks API**
3. **APIs & Services > OAuth consent screen**: type *External*, and **publish** it
   ("Publish app", status *In production*). If it stays in *Testing*, Google drops the
   connection every 7 days. Nexus does not need Google's verification for a handful of
   family members; Google just shows an "unverified app" warning once, which you can
   click through ("Advanced > Go to ... (unsafe)").
4. **APIs & Services > Credentials > Create credentials > OAuth client ID**, type
   **Web application** (or open your existing one).
5. Under **Authorized redirect URIs** add, with your real Tailscale name:
   - `https://<host>.<tailnet>.ts.net:8443/api/v1/calendar/oauth/callback`  (Calendar and Tasks)
   - `https://<host>.<tailnet>.ts.net:8443/api/auth/callback/google`  (Sign in with Google,
     section 4; harmless to add even if you never turn it on)
6. Save, then copy the **Client ID** and **Client secret**.

## 2. Tell Nexus about the client

In the `.env` file next to `docker-compose.yml` on the server:

```
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
```

The panel must also know its HTTPS address: it is the first `https://` entry among `PANEL_URL`
and `PANEL_TRUSTED_ORIGINS`, for example

```
PANEL_URL=http://192.0.2.10:3080
PANEL_TRUSTED_ORIGINS=https://<host>.<tailnet>.ts.net:8443
```

Then restart: `docker compose up -d`.

With this in place every user simply presses **Connect Google** (Calendar page) and
approves; nobody has to paste a client. Users who already saved **their own** client in the
panel keep using it, nothing changes for them. (If no `https://` address is configured the
Calendar page says so.)

## 3. Connect, or reconnect to add Tasks

- **First time:** open the panel at the Tailscale HTTPS address, go to **Calendar**, press
  **Connect Google**, approve.
- **You connected before Tasks existed:** the connection does not include Tasks yet. The Tasks
  panel shows *"Reconnect Google to enable Tasks"*. Press the button and approve again; this
  takes a few seconds and your calendars stay as they are. People you share Tasks with see
  *"The owner hasn't enabled Tasks yet"* until you have done this.
- Tasks has its own sharing. Sharing Tasks does not share your calendar and the other way
  round; guests use the owner's Google connection, so only the owner has to connect.

## 4. Sign in with Google (optional)

People can sign in with their Google account instead of a password. It is **off** until you
turn it on, and it only works through the Tailscale HTTPS address.

**Turn it on** (in `.env`, then `docker compose up -d`):

```
FEATURE_GOOGLE_LOGIN=true
```

It switches on only when all three are true: the flag is `true`, `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` are set (section 2), and an `https://` address is configured. If one is
missing, the login page simply shows no Google button.

**Who can sign in with Google.** Google never creates accounts on its own:

- **Someone who already has a Nexus account**, with the same e-mail address as their Google
  account: the first Google sign-in links Google to their account. From then on either way
  works. Google must confirm it has verified that e-mail address, otherwise Nexus refuses.
- **Someone you invite** (Admin > Invites): the invite page has an **Accept with Google** button.
  The account is created with the role from the invite, and the invite is used up. If the
  invite is for a specific e-mail address, the Google account must have that address.
- **Anyone else** sees *"No Nexus account for this Google account. Ask the admin for an
  invite."*. Nothing is created.
- The very first account (the `/setup` page) is always created with an e-mail and password.

**What Google shares for sign-in:** only your name, e-mail address and profile picture (scopes
`openid email profile`). Signing in does **not** give Nexus access to your calendar or tasks;
those are connected separately on the Calendar page (section 3).

**Unlink Google:** the person icon in the top bar > **Settings** > **Unlink Google**. This is only possible
while the account also has a password, so nobody can lock themselves out.

**The Android app** signs in through the phone's browser, so the Google button works there too.

All of this is written to the audit log (Admin > Audit log): Google sign-ins, failed attempts,
linking and unlinking.

## What the permissions mean

| Permission asked | What Nexus does with it |
|---|---|
| `calendar.calendarlist.readonly` | Reads the list of your calendars (names, colors). |
| `calendar.events` | Reads, creates, edits and deletes events. |
| `tasks` | Reads, creates, edits and deletes task lists and tasks. |
| `openid email profile` (sign-in only) | Learns who you are: name, e-mail, picture. Nothing else. |

Nexus cannot read your mail, Drive files or contacts. Tokens are stored encrypted on your
server (`APP_ENCRYPTION_KEY`).

## Revoking access

- In the panel: Calendar > Calendars > **Disconnect from Google** (also revokes the token).
- In Google: <https://myaccount.google.com/permissions> > Nexus (or the name of your
  OAuth client) > **Delete all connections**.

## Troubleshooting

- *"redirect_uri_mismatch"*: the address in step 1.5 does not exactly match (scheme, host,
  port 8443, path). Fix it in Google Cloud Console; changes can take a few minutes.
- *The connection stops after a week*: the consent screen is still in *Testing*; publish it.
- *The Calendar page says Google needs the HTTPS address*: add the Tailscale address to
  `PANEL_TRUSTED_ORIGINS` and open the panel through it.
- *Connect returns to a page where you are signed out*: Google returns to the https address, and
  the browser session there is separate from the plain-IP address. Sign in there once.
- *Google sign-in says "No Nexus account for this Google account"*: that Google e-mail
  has no Nexus account. Ask the admin for an invite, or sign in with your password and check
  that your Nexus e-mail is the same as your Google e-mail.
- *There is no Google button on the login page*: the flag is off, the client is missing, or
  you opened the panel at the plain-IP address. Use the Tailscale HTTPS address.
