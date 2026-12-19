# Reaching Nexus from the internet with Cloudflare Tunnel and Access

Decision record: ADR-023 in [PLAN.md](../PLAN.md). Nothing here opens a port on your router.
Do these steps in order; the order matters for safety (step 2 before step 3).

This page assumes you own a domain that is already on Cloudflare (it is a "zone" in your
account) and that Nexus runs with Docker Compose on a server where you can edit `.env`.
Throughout, `nexus.example.com` stands for the name you choose, and `<team>` for your
Cloudflare Zero Trust team name. Never paste real account, zone or tunnel IDs into this
repository.

## How the pieces fit

```mermaid
flowchart LR
  B[Browser or phone] -->|https| CF[Cloudflare edge]
  CF -->|Access: who are you?| ACC{Access policy}
  ACC -->|allowed e-mail| CF
  CF -->|outbound tunnel, opened by cloudflared| CD[cloudflared on the server]
  CD -->|http://localhost:3080| WEB[Nexus web container]
  APP[Nexus Android app] -->|https, /api/v1/* only, bearer token| CF
```

- **Tunnel**: a small program (`cloudflared`) on your server opens an outbound connection to
  Cloudflare. Visitors reach Nexus through that connection, so no inbound port is needed.
- **Access**: Cloudflare asks visitors to prove who they are (for example by e-mailing a
  one-time code) *before* a request reaches your server. Nexus keeps its own sign-in behind it:
  two locks.
- **Access exception for the app**: the Android app cannot show Cloudflare's login page, so
  the path `/api/v1/*` skips Access. There Nexus alone decides, with the app's own token (see
  "Why the app path skips Access" below).
- **DNS**: a proxied record that points `nexus.example.com` at the tunnel. Cloudflare creates
  it for you when you add the route.
- **Nexus config**: three variables in `.env` so Nexus knows its public address and which
  proxy to believe about visitors' real addresses.

The server does not change in any other way: the LAN address (`http://<server>:3080`) and the
Tailscale address keep working for the API and for the app (see "What changes for browsers on
the LAN" for the one exception).

## 0. Before you start

- Cloudflare Zero Trust is set up on your account (a team name chosen).
- A tunnel already runs on this server, managed in the dashboard ("remotely managed"), with
  `cloudflared` on the host. If you have none, create one first:
  [Create a remotely managed tunnel](https://developers.cloudflare.com/tunnel/setup/).
- Know your server's LAN address and Nexus port (`PANEL_PORT`, default 3080).

## 1. Prepare Nexus (it still works on the old addresses)

Do this now or at cutover; it is safe either way.

1. Find the address the web container sees the tunnel connector at. `cloudflared` runs on the
   host and talks to the published port, so Docker presents it to the container as the
   **gateway of the Compose network**:

   ```bash
   docker network inspect <project>_app --format '{{(index .IPAM.Config 0).Gateway}}'
   ```

   `<project>` is your `COMPOSE_PROJECT_NAME` (for example `nexus`). The answer looks like
   `172.18.0.1`. Connections from other computers on your LAN to port 3080 keep their own
   address, so they can never be mistaken for this one. If the Compose project is ever
   recreated, Docker may pick another subnet: repeat this command and update the value.

2. Edit `.env` (placeholders shown; keep your own LAN and Tailscale addresses):

   ```bash
   PANEL_URL=https://nexus.example.com
   PANEL_TRUSTED_ORIGINS=http://192.0.2.10:3080,https://<host>.<tailnet>.ts.net:8443
   TRUSTED_PROXY_IPS=172.18.0.1
   ```

   - `PANEL_URL` is the address Nexus builds links, e-mails, redirects and Google callbacks
     from, and the one that decides cookie security (see below).
   - `PANEL_TRUSTED_ORIGINS` lists every *other* address you still use. Requests that change
     data from an address that is in neither list get `403 csrf`.
   - `TRUSTED_PROXY_IPS` is who may tell Nexus the visitor's real address
     (`CF-Connecting-IP`). Use the gateway from step 1.1, not a wide range. Leave it empty and
     every visitor through the tunnel looks like one address and shares one rate-limit bucket.
3. Apply it: `docker compose up -d` (this recreates only the `web` container).

### What changes for browsers on the LAN

With `PANEL_URL=https://...` Nexus marks its session cookies **Secure**. Browsers refuse to
keep a Secure cookie that arrives over plain `http://` (except for `localhost`). Signing in in
a browser at `http://192.0.2.10:3080` therefore stops working after cutover: the sign-in page
loads, but you are signed out again on the next click. What to use instead:

- the public address `https://nexus.example.com` (from home too; it goes out to Cloudflare and
  back, which is fine), or
- your Tailscale HTTPS address (`https://<host>.<tailnet>.ts.net:8443`), which stays in
  `PANEL_TRUSTED_ORIGINS`.

Not affected: the **Android app** and any script using a bearer token (no cookies), the health
check, and Docker's own checks. Until you cut over (`PANEL_URL` still `http://...`), cookies are
not Secure and the LAN keeps working exactly as before.

## 2. Create the Access application (before the tunnel route)

Cloudflare's warning, which is why this comes first: *"If you do not have an Access
application in place, the published application will be available to anyone on the
Internet."* Docs:
[Self-hosted applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/).

1. Create the policy once, so you can reuse it: Cloudflare dashboard > **Zero Trust** >
   **Access controls** > **Policies** > **Add a policy**. Name it e.g. `Nexus owners`.
   **Action**: *Allow*. Under **Include** choose **Emails** and list the addresses that may
   open Nexus. Save. ("All Access applications are deny by default": anyone not matching is
   refused.) Docs: [Access policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/).
2. **Zero Trust** > **Access controls** > **Applications** > **Create new application** >
   **Self-hosted and private**.
3. Name it `Nexus`. Under **Add public hostname** enter the subdomain `nexus` and choose your
   domain. Leave the path empty (this covers the whole site).
4. Attach the `Nexus owners` policy. Choose the login methods you want (Cloudflare's one-time
   PIN sent by e-mail needs no setup; Google is possible if you configured it as an identity
   provider). Save.

### 2b. The second application: let the app's API path skip Access

The Android app cannot complete Cloudflare's browser login, so give it one exception.

1. **Create new application** > **Self-hosted and private** again. Name it `Nexus API`.
2. **Add public hostname**: the same subdomain and domain, and set **Path** to `api/v1/*`.
3. Policy: create a new policy with **Action** *Bypass* and **Include** > **Everyone**.
   Save the application.

Read this before you do it. Cloudflare says: *"Bypass does not enforce any Access security
controls and requests are not logged."* Everything under `https://nexus.example.com/api/v1/`
is then open to the whole internet as far as Cloudflare is concerned, and only Nexus's own
checks stand in the way. When two applications match a request, the more specific path wins, so
`/api/v1/*` uses the bypass and every other path (the web pages, the password sign-in at
`/api/auth/*`, the app's browser sign-in page `/oauth/mobile/*`) stays behind Access.
Docs: [Policies, Bypass](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)
and [Application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/).
Cloudflare recommends testing first; the checklist below does that.

#### Why the app path skips Access (and why this is acceptable)

- Every `/api/v1` route needs a Nexus session or bearer token, except these, which are the
  only public ones (a test, `apps/web/src/lib/route-guard.test.ts`, fails if a new one appears):
  `health` (up/down only), `registration` (shows or hides "Create account"), `register` (works
  only while an admin opened registration; invite-only by default), `me/email/verify` and
  `invites/{token}` plus `invites/{token}/accept` (the single-use token is the credential),
  `auth/mobile/token` (a single-use code that can only be obtained by signing in through the
  browser, which is behind Access), `auth/mobile/login` and `auth/mobile/login/two-factor`
  (the app's own e-mail + password sign-in, ADR-025), `mobile/app` and `mobile/app/apk` (the
  newest app version and its file; nothing private), and `calendar/oauth/callback` (Google's
  return address; it checks your session and a state cookie).
- Password guessing: the web form at `/api/auth/*` is behind Access. **Since ADR-025 the app
  sign-in `auth/mobile/login` is reachable through the `/api/v1` bypass**, so it is the one
  password door on the public path. It is held by: 20 tries per 15 minutes per address and per
  e-mail, the same 10-failure / 15-minute account lockout as the web login, the same answer and
  timing for an unknown e-mail and a wrong password, two-step sign-in (5 tries per challenge),
  and an audit row for every failure. If you want it closed from the internet, add a WAF rule
  that blocks `/api/v1/auth/mobile/login*` unless the request comes over Tailscale or carries a
  device certificate; the app still signs in at home and over Tailscale.
- Limits per real visitor address: 600 requests a minute for `/api/v1`, and 120 a minute for
  requests that carry no token and no session cookie, plus the stricter ones for invites and
  the mobile token (see [security-model.md](../security-model.md)).

## 3. Add the tunnel route

1. Dashboard > **Networking** > **Tunnels** > select your tunnel > **Routes** > **Add route** >
   **Published application**.
2. **Subdomain** `nexus`, **Domain** your domain, **Service URL** `http://localhost:3080`
   (use your `PANEL_PORT`). Save. Cloudflare creates the proxied DNS record by itself; you do
   not add one by hand. Other routes of the tunnel are not touched.
   Docs: [Published applications](https://developers.cloudflare.com/tunnel/routing/).

`localhost:3080` works because `cloudflared` runs on the host and Nexus publishes that port.

## 4. Send plain http to https (only for this hostname)

A "Redirect Rule" limited to the hostname:

1. Dashboard > select your domain > **Rules** > **Redirect Rules** > **Create rule**.
2. Name `Nexus http to https`. Use **Edit expression** and enter
   `(http.host eq "nexus.example.com" and not ssl)` (that is: hostname equals your Nexus name
   and the request came in over plain http).
3. **Then**: choose **Dynamic**, enter the expression
   `concat("https://", http.host, http.request.uri)` (it keeps the path and the query string),
   status **301**. Deploy. The dashboard's field labels vary slightly between versions; the
   expression is what counts.
   Docs: [Redirect Rules](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/).

Why not the zone-wide **Always Use HTTPS** switch? It changes every hostname of the domain,
including ones that may rely on plain http or a different setup. The rule above touches only
Nexus. Nexus itself does not redirect http to https; Cloudflare does.

## 5. Google sign-in and Calendar

Add to the OAuth client in Google Cloud Console (keep the existing LAN/Tailscale ones until you
no longer use them), see [google-oauth.md](../google-oauth.md):

- Authorized redirect URIs:
  - `https://nexus.example.com/api/v1/calendar/oauth/callback` (Calendar and Tasks)
  - `https://nexus.example.com/api/auth/callback/google` (Sign in with Google)
- Authorized JavaScript origins: `https://nexus.example.com`

Nexus uses the first `https://` address among `PANEL_URL` and `PANEL_TRUSTED_ORIGINS`; with the
public address as `PANEL_URL` that is the one.

## 6. The Android app

- Open the app's connection screen and enter `https://nexus.example.com` as the server address.
- Sign-in opens the browser. There Cloudflare Access asks for your e-mail first (one-time code),
  then Nexus's own sign-in and consent page appear, and the browser hands a single-use code
  back to the app. The app then talks to `/api/v1/*` with its own token, which is the part that
  skips Access. If you signed in to Access recently the browser reuses that session.
- The old LAN address (`http://<server>:3080`) still works in the app.

## 7. Verify (do it in this order)

1. Open `https://nexus.example.com` in a private window: you must see **Cloudflare's Access
   login**, not Nexus. Complete it; then Nexus's sign-in page appears.
2. Sign in to Nexus. Check that a page change and a "save" action work (this proves the Secure
   cookie and the CSRF origin check).
3. From a terminal outside your network (or a phone on mobile data):
   `curl -i https://nexus.example.com/api/v1/me` must answer `401` from Nexus (JSON), not a
   Cloudflare login page; `curl https://nexus.example.com/api/v1/health` answers from Nexus (not a login page); `curl -i https://nexus.example.com/api/auth/get-session` must be an Access
   redirect/denial, not Nexus.
4. The Android app connects and shows data.
5. `curl -i http://nexus.example.com/` answers a `301` to `https://`.
6. Open your other hostnames on the same domain: nothing changed there.
7. In Nexus, Admin > Audit log: your sign-in line shows your real public address, not
   `172.x.x.x`. If it shows the gateway, `TRUSTED_PROXY_IPS` does not match (see
   Troubleshooting).

## Troubleshooting

- *Audit log and rate limits show the same `172.x.x.x` for everyone*: `TRUSTED_PROXY_IPS` is
  empty or wrong. Re-run the `docker network inspect` command and compare.
- *`403 csrf` on saving*: the address you typed is not in `PANEL_URL` or
  `PANEL_TRUSTED_ORIGINS` (scheme, host and port must match exactly).
- *Signed out on every click on the LAN IP*: expected after cutover, see above.
- *Google says `redirect_uri_mismatch`*: compare with step 5 character by character.
- *Cloudflare shows error 1033 or 502*: the tunnel is down or the Service URL is wrong; check
  `docker ps` and the tunnel's status in the dashboard.

## Rollback

1. Dashboard > **Networking** > **Tunnels** > your tunnel > **Routes**: delete the `nexus`
   route (the site disappears from the internet at once; the DNS record goes with it).
2. Optionally disable or delete the two Access applications (`Nexus`, `Nexus API`).
3. In `.env` set `PANEL_URL` back to the LAN address (for example `http://192.0.2.10:3080`),
   leave `TRUSTED_PROXY_IPS` as is or empty, run `docker compose up -d`. Cookies are no longer
   Secure, so plain-http sign-in on the LAN works again. Existing users, data and the app's
   tokens are untouched.
4. Remove the Redirect Rule if you no longer need it.
