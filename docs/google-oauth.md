# Connecting Google (Calendar and Tasks)

Nexus talks to your Google account for **Google Calendar** and **Google Tasks**. Google
requires every app to identify itself with an *OAuth client* that you create once in Google
Cloud Console. This page walks through it. No programming is needed.

> Google only sends people back to **https** addresses. Nexus therefore connects through
> your Tailscale HTTPS address, `https://<host>.<tailnet>.ts.net:8443` (see `docs/HTTPS_PLAN.md`,
> Option A). The panel stays reachable only from your own network and Tailscale.
> Open the panel at that address when you press "Connect Google".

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
   - `https://<host>.<tailnet>.ts.net:8443/api/auth/callback/google`  (for the Google sign-in
     feature that comes later; adding it now saves a second visit)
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

## What the permissions mean

| Permission asked | What Nexus does with it |
|---|---|
| `calendar.calendarlist.readonly` | Reads the list of your calendars (names, colors). |
| `calendar.events` | Reads, creates, edits and deletes events. |
| `tasks` | Reads, creates, edits and deletes task lists and tasks. |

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
