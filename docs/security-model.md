# Nexus security model

Written for the person who runs the server, not for a developer. It explains what protects
what, where the limits are, and what you must keep safe. The checklist version, mapped to the
OWASP ASVS standard, is in [asvs-l2.md](asvs-l2.md).

## The big picture

Nexus is built to live on your home network or behind your own VPN (Tailscale). It can also
be published on the internet through a Cloudflare Tunnel guarded by Cloudflare Access
([deploy/cloudflare.md](deploy/cloudflare.md), ADR-023). That is an opt-in; never forward the
port on your router. Everything below is a second line of defence for the case where something
on your network is hostile (a guest's phone, a compromised laptop, a malicious web page open
on the same network, a mistake in an app you installed from the app store), and, when published,
for the case where Access is misconfigured or bypassed.

## Layer by layer

### 1. Network: LAN / VPN only
The panel listens on one port (3080 by default). Do not forward it on your router. Reach it
from outside only through the VPN. If you use `tailscale serve`, you get HTTPS with a real
certificate for free (see `docs/HTTPS_PLAN.md`). Over plain HTTP on the LAN, anyone on the
same network can in principle watch the traffic, so prefer the HTTPS address.

**Internet exposure (optional, ADR-023).** With the tunnel, the public address has two locks:
Cloudflare Access first (an allow-list of e-mail addresses), then Nexus's own sign-in. One
deliberate hole: the path `/api/v1/*` is set to *Bypass* in Access so the Android app can reach
its API. Cloudflare states that a Bypass policy enforces no Access controls and requests are
not logged, so on that path Nexus is the only gate. That is why every `/api/v1` route except a
short, test-enforced list requires a session or bearer token, and why the password sign-in
(`/api/auth/*`), the web pages and the app's browser sign-in page stay behind Access. The
session cookie is `Secure` when `PANEL_URL` is https; plain-http browser sign-in on the LAN
then no longer works (use the https name).

### 2. Signing in and sessions
- Passwords are stored only as salted hashes (scrypt, done by better-auth). Nobody, including
  you, can read them back.
- New passwords must have at least 10 characters (the first user and invited users). Older,
  shorter passwords keep working until changed.
- A sign-in creates a *session*: a random token kept in the database and in a browser cookie.
  The cookie is `HttpOnly` (page scripts cannot read it), `SameSite=Lax` (not sent on
  cross-site form posts) and `Secure` when the panel address is `https://`.
- Sessions last 30 days and are renewed at most once a day while you use them. Signing out
  deletes the session on the server.
- Sign-up is closed after the first user. By default everyone else joins through an invite link
  created by an admin; the link is single-use and expires. An admin can switch registration to
  `open` (anyone who can reach the panel may create a member account, rate limited, strength
  checked) or `closed` (no new accounts, invites stop working). Default and fallback is
  invite only. The generic sign-up endpoint of the login library stays shut in every mode.
  See [settings.md](settings.md).
- Changing the password or the e-mail needs the current password (same lockout as above). A
  password change signs out every other session of that person. A new password must pass a
  strength check (length, not common, not built from your name or e-mail). Without SMTP an
  e-mail change applies at once and is audited; with SMTP it waits for a single-use link
  (24 hours, only its SHA-256 stored).
- Sensitive actions (installing or removing apps, reboot, shutdown) ask for the password again, with a lockout
  after 5 wrong tries.
- **Sign in with Google** (optional, off by default, HTTPS address only; see
  [google-oauth.md](google-oauth.md)). Google proves who you are; Nexus still decides who may
  enter. A Google sign-in only succeeds for an existing account with the same e-mail (which
  Google must have verified), or through a valid invite. Anyone else is refused and nothing is
  created. The invite travels through the Google round trip in a signed, `HttpOnly` cookie that
  expires after 10 minutes, so the invite token never appears in a URL or a log. Only the
  `openid email profile` scopes are requested. Google's tokens are stored encrypted. Unlinking
  Google needs a password on the account, so nobody can lock themselves out.
- **Two-step sign-in** (optional, per person, on the account page; ADR-018). After the
  password (or Google), a 6-digit code from an authenticator app is needed.
  - **Limits:** each code works once, even within its 90-second window. A pending sign-in
    ends after 5 wrong codes, and an account locks for 15 minutes after 10.
  - **Backup codes:** there are 10 single-use codes for a lost phone, encrypted at rest with
    `BETTER_AUTH_SECRET`.
  - **Trusted devices:** "trust this device" skips the code on that browser for 30 days.
  - **Changes need the password:** turning it on or off, and new backup codes.
  - **Lost phone and codes:** an admin can turn it off for someone. That needs the admin's
    password and signs the person out everywhere.
  - **Audit:** every step is in the audit log.
- better-auth's own checks on where a sign-in may return to (`callbackURL`) and where a request
  comes from are pinned on in `apps/web/src/lib/auth.ts`. The library would otherwise switch
  them off whenever a `TEST` environment variable is set.

### 3. The Android app
The app never sees your password. It opens the panel in the phone's browser, you sign in
there, press **Allow**, and the panel hands the app a one-time code (valid 60 seconds, usable
once). The app swaps the code for a long-lived session token, proving it is the same app that
started the request (this is the "PKCE" method). The token is a normal session: you see it as
"Android" in the audit log and the app can sign itself out. Only the exact link `nexus://auth`
is ever used as the return address, so a crafted link cannot send the code elsewhere.

### 4. CSRF protection
*The risk:* your browser attaches your session cookie to every request to the panel, even one
triggered by a different web page, and even one from another port on the same server (the
app-store apps live on other ports of the same machine, which browsers treat as "same site").
*The defence:* every write request (`POST`, `PATCH`, `PUT`, `DELETE`) to `/api/**` that
carries a session cookie must say it came from the panel itself, using the browser-set
`Origin` or `Sec-Fetch-Site` headers. Otherwise it is refused with `403 {"error":"csrf"}`.
Requests from the Android app use a bearer token instead of a cookie, so there is nothing for
an attacker to ride on, and they are exempt. If you reach the panel through an extra address,
list it in `PANEL_TRUSTED_ORIGINS`.

### 5. Browser security headers
Every response carries: a Content-Security-Policy (only scripts that carry a fresh random
per-request value may run, which blocks most injected-script attacks), `X-Frame-Options: DENY`
and `frame-ancestors 'none'` (the panel cannot be embedded in another page, which stops
click-jacking), `nosniff`, a strict Referrer-Policy, a Permissions-Policy that switches off
camera, microphone, location and payment, and `Cross-Origin-Opener-Policy`. `Strict-Transport-Security`
is added only on HTTPS requests. One deliberate softening: styles may be inline (`style-src
'unsafe-inline'`) because the interface sets sizes and colours that way; inline styles cannot
run code.

### 6. Rate limits
Guessing passwords or invite links is slowed down by limits per client address:

| What | Limit |
|---|---|
| Sign-in and sign-up | 8 per minute |
| Invite lookup and accept | 10 per minute |
| Mobile code exchange | 10 per minute |
| Starting an update, reboot or shutdown | 20 per minute |
| Any other `/api/v1` call | 600 per minute |

Too many requests get `429` with a `Retry-After` header. Counters live in the web
process's memory: they reset when the container restarts, and they work because there is only
one web process (no Redis needed). **Which address is "the client".** A browser or script can send any `X-Forwarded-For` or
`CF-Connecting-IP` header it likes, and Next.js keeps a client-sent `X-Forwarded-For`. So Nexus
never believes those by themselves. A small preload (`apps/web/peer-guard.cjs`) records the
address that actually opened the TCP connection into a header the client cannot set. That
address is the client, **unless** it is listed in `TRUSTED_PROXY_IPS` (the tunnel connector or
Tailscale serve on the Docker host, seen by the container as the Compose network's gateway
address). Only then the proxy's report is believed: `CF-Connecting-IP`, else `X-Forwarded-For`
from the right. The result is used by the rate limits, the audit log and better-auth's own
limits; an IPv6 visitor is counted by its /64. If the connection address is unknown (running
`next dev`) everyone shares one bucket, the safe direction. Requests with neither a token nor a
session cookie get an extra, tighter limit (120 per minute) on `/api/v1`. There is no per-account
lockout for the main login, only the per-address limit.

### 7. Who may see what (sharing)
Every user owns their own copy of each module (shopping, calendar, finance, ...). Another
user sees yours only if you share it, as "view" or "edit". Connecting accounts, changing
credentials and sharing always stay with the owner. A request for something you may not
access gets "not found", the same answer as for something that does not exist. Server
control and the app store are for admins only. A test fails the build if an API route is added
without one of these checks.

### 8. Secrets at rest (the encryption key)
Bank logins, Google OAuth client and tokens, and the Home Assistant token are encrypted in the
database with AES-256-GCM using the key `APP_ENCRYPTION_KEY` from your `.env`. Passwords are
hashed, not encrypted. Google sign-in tokens stored by the login system are encrypted too
(access and refresh tokens by better-auth using `BETTER_AUTH_SECRET`; the id token with
`APP_ENCRYPTION_KEY`). The database alone is therefore useless without the keys, and the keys
alone are useless without the database. Secrets never travel back to the browser and are never
written to logs or the audit log.

### 9. The audit log
Admins see it under Admin. It records who did what and from which address: sign-in, failed
sign-in (with the e-mail typed), sign-out, password change, mobile app sign-in/out, invites,
role changes, sharing, bank/calendar/Home Assistant connections, container start/stop/restart,
updates, reboot and shutdown, and app install/remove/actions. It never stores passwords, tokens or credentials. It is an
ordinary database table: an attacker with database access could edit it, so it is for
accountability and incident review, not tamper-proof evidence.

### 10. Docker socket isolation
Controlling containers means access to the Docker socket, which is equal to root on the
host. Only two small services hold it: an **allow-list proxy** (it forwards just the few
calls the panel needs: list, start, stop, restart, logs, and refuses everything else) and the
**app agent**, which can only install apps from the built-in catalog, runs with dropped
capabilities and a read-only file system. The web app itself has no socket access, so a bug in
the web app cannot hand out root on the host directly. In the development stack the proxy is
read-only and the agent is off.

### 11. The host service (updates, reboot)
Updates and power need root on the server itself. A separate service, `nexus-host`, does that; it is optional and
installed by hand ([deploy/host-service.md](deploy/host-service.md), ADR-028).
- **No network port.** It listens on a Unix socket that is mounted into the `web` container only.
- **A fixed list of actions**, with parameters that are fixed words or names of existing containers. No terminal, no
  shell, no command from outside.
- **Admins only.** Members get `403 forbidden` on every `/server` route (the app store and admin pages keep "not found").
  Reboot and shutdown ask for the password again, with the usual lockout.
- **Audited**, refused attempts included: container, component and Debian updates, checks for updates, reboot and shutdown.
- **Its code is a root-owned copy.** Changing the git checkout does not change what root runs.

What this means honestly: someone who fully takes over the web container could start these actions, including a
reboot, but nothing else on the server.

## What to back up
1. The database (the `db-data` volume or a `pg_dump`).
2. **Your `.env`**, above all `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET`. Without the
   encryption key the stored bank and calendar credentials cannot be decrypted and must be
   re-entered. Keep the backup of `.env` somewhere other than next to the database backup.

Never commit `.env`, and rotate a key only on purpose (changing `BETTER_AUTH_SECRET` signs
everyone out; changing `APP_ENCRYPTION_KEY` makes stored credentials unreadable).

## Known limits
Two-step sign-in is optional, not enforced for admins. No password reset by e-mail (an admin
resets access through a new invite), no per-account lockout, no list of active sessions in the
UI. See the gaps column in
[asvs-l2.md](asvs-l2.md).
