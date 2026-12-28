# v2 plan

Status: draft by the architect, 2026-12-02. Work packages (WPs) are built on branches,
reviewed, then merged to `main`.

## 1. Architecture

```mermaid
flowchart LR
  subgraph Clients
    B[Browser - Next.js UI]
    A[Android app - KMP/Compose]
  end
  subgraph Server["Homelab (LAN/VPN only)"]
    W[web: Next.js<br/>UI + REST /api/v1<br/>OpenAPI contract]
    K[worker: pg-boss jobs]
    P[docker-proxy<br/>allow-list]
    G[app-agent]
    D[(PostgreSQL 17)]
  end
  HA[Home Assistant<br/>REST + WebSocket]
  GO[Google APIs<br/>OAuth, Calendar, Tasks]
  BK[Israeli banks]
  BL[Bambu A1 via HA<br/>Bambu Lab integration]

  B -- cookie session --> W
  A -- bearer token (PKCE login) --> W
  W --> D
  K --> D
  W --> P
  G --> D
  W -- server-side only --> HA
  HA --- BL
  W --> GO
  K --> GO
  K --> BK
```

Principles: the server is the only thing that talks to Google, Home Assistant and banks;
clients only ever talk to `/api/v1`, described by `contracts/openapi.yaml`. Every request
is authorised per user **and** per share in one place (`packages/core/src/authz.ts`).

## 2. Data model changes

```mermaid
erDiagram
  user ||--o{ module_instance : owns
  module_instance ||--o{ share : "shared via"
  user ||--o{ share : receives
  user ||--o{ invite : creates
  user ||--o{ space : owns
  space ||--o{ space_version : "history"
  user ||--o{ audit_log : actor
  module_instance ||--o{ integration_secret : holds

  user { text id PK; text role "admin|member"; text locale "he|en"; text theme }
  module_instance { uuid id PK; text owner_id FK; text module; text name; jsonb settings }
  share { uuid id PK; uuid instance_id FK; text grantee_id FK; text permission "view|edit" }
  invite { uuid id PK; text email; text token_hash; text role; timestamptz expires_at; timestamptz used_at }
  space { uuid id PK; text owner_id FK; text name; int current_version }
  space_version { uuid space_id FK; int version; jsonb layout }
  audit_log { bigint id PK; text actor_id; text action; text target; jsonb meta; inet ip; timestamptz at }
  integration_secret { uuid instance_id FK; text kind; text value_enc }
```

- **Module instance** = one shareable thing a user owns: a shopping list, a calendar
  connection, a Tasks connection, a Home Assistant connection, a printer, a nutrition
  log, a finance workspace. See ADR-003a: data tables are **not** changed.
- **Migration (no data reset, `0011_v2_sharing.sql`):** creates the new tables, adds
  `role/locale/theme` to `user`, makes existing users `admin`, and inserts one instance
  per user and module. Tested on a restored copy of
  the live DB in the dev stack before Stop 3.
- **System modules** (server stats, containers, app store) are not shareable: admin-only.
- New tables: `audit_log`, `invite`, `share`, `module_instance`, `space`, `space_version`,
  `integration_secret` (HA token, Bambu code — encrypted with `APP_ENCRYPTION_KEY`).

## 3. ADRs

**ADR-001 Work outside the live folder.** Live = `~/home-panel` (built in place by
Compose). Dev = `~/dev/home-panel` + Compose project `nexus-v2dev` with its own DB
volume and port 3180. Prevents any accidental live rebuild.

**ADR-002 Evolve, don't rewrite.** Keep Next.js / better-auth / Drizzle / pg-boss. The v1
code is tested and well-structured; a rewrite would break "existing pages keep working".

**ADR-003 Sharing model = instance + share rows, checked centrally** (refined by ADR-022: shares are per item).
`authorize(user, instanceId, "view"|"edit")` returns the instance or throws 404 (not 403,
so ids don't leak). Owner always has edit; admins get no implicit access to other users'
data. Every route takes the instance id from the URL; list endpoints return own +
shared instances. Cross-user tests are mandatory per module.

**ADR-003a One instance per owner and module (v2).** Data tables stay keyed by the
owner's `user_id`; a share points at a `module_instance`, and access resolves
instance → owner id, which the existing store functions already take. The migration is
therefore additive (new tables + one instance row per user and module); no existing row
is rewritten. Several instances per module (e.g. two shopping lists) is a later change
that adds `instance_id` to data tables. Module endpoints take an optional
`?instance=<uuid>`; omitted = the caller's own instance.

**ADR-004 Invite-only registration, admin bootstrap.** `/setup` keeps creating the first
user, now as admin. Admins create single-use invite links (token stored hashed, 7-day
expiry). Sign-up — email or Google — needs a valid invite. `PANEL_ALLOW_SIGNUP` removed.

**ADR-005 Google login through better-auth's Google provider (OIDC, PKCE + state)** with
a server-level OAuth client from env (`GOOGLE_CLIENT_ID/SECRET`). Behind the flag
`FEATURE_GOOGLE_LOGIN` until the HTTPS plan is approved; Google only signs in users who
already exist or hold an invite. Calendar/Tasks connections can use the same env client
(per-user DB clients from v1 keep working).

**ADR-006 Contract-first OpenAPI 3.1** in `contracts/openapi.yaml`, owned by the
architect. CI: lint (Redocly CLI), generate TS types (`openapi-typescript`) and check
they're up to date, and API tests validate responses against the spec. Kotlin client is
generated from the same file.

**ADR-007 Mobile = Kotlin Multiplatform + Compose Multiplatform, Android target only.**
Verified 2026-12-02 on kotlinlang.org "Supported platforms": Compose Multiplatform is
**Stable** on Android and iOS; KMP core Stable on both. So iOS can be added later from
the same code. `commonMain` must not use Android-only APIs (enforced by module layout).

**ADR-008 Mobile sign-in = system browser + PKCE.** The app opens
`/oauth/mobile/authorize?code_challenge=…` in Custom Tabs; the user signs in there
(email/password or Google); the server redirects to `nexus://auth?code=…`; the app
exchanges code + verifier at `/api/v1/auth/mobile/token` for a bearer session token
(better-auth `bearer` plugin). No passwords inside the app.

**ADR-009 Home Assistant is server-side only.** The web process holds one WebSocket per
HA connection (subscribe_events/state_changed) and relays to clients via Server-Sent
Events; actions use REST `services`. Rooms come from HA's area registry and can be
overridden in our `rooms` table. The HA token never reaches a client.

**ADR-010 Bambu through Home Assistant.** With Developer Mode off, direct LAN MQTT
control is not available; the community "Bambu Lab" HA integration exposes progress,
temperatures, AMS and camera as entities. We read those. Pause/resume/stop are shown only
if the matching HA entities exist and are available (capability check). We never change
printer or HA settings; the integration's installation is the owner's action.

**ADR-011 (superseded by ADR-022: spaces removed) Custom spaces = versioned JSON layout** (`contracts/layout.schema.json`,
`schemaVersion: 1`): blocks `{id, type, source:{instanceId, …}, config, grid:{x,y,w,h}}`.
Every save creates a new `space_version`. Server validates the layout and that each
block's source instance is readable by the user. Web and Android render the same schema.

**ADR-012 Design tokens in one JSON file** (`contracts/design-tokens.json`, light + dark)
→ generated CSS variables for web and a Kotlin theme for Android. No visual redesign.

**ADR-013 Per-user locale and theme** stored on `user`; cookie remains the fallback before
login. ESLint rule forbids physical CSS directions (`left/right`, `ml-/mr-`, `pl-/pr-`).

**ADR-014 Security middleware:** Origin/`Sec-Fetch-Site` check on all non-GET
`/api/v1` requests (CSRF), security headers (CSP, frame-ancestors none, nosniff,
Referrer-Policy, Permissions-Policy), in-memory rate limiter (single web instance, so no
Redis), audit log for sign-in, invites, shares, credential changes, container/app
actions. CI runs `pnpm audit` + gitleaks + OSV scanner.

**ADR-015 Distribution = GHCR images.** Tag `v*` → GitHub Actions builds `web`, `worker`,
`agent` images and pushes `ghcr.io/<owner>/nexus-*:<version>` and `latest`.
`docker-compose.yml` uses those images; `docker-compose.build.yml` builds locally.

**ADR-016 Dev stack is defanged.** The dev stack's docker-proxy runs with
`DOCKER_PROXY_READONLY=true` (no start/stop) and the app-agent is disabled (profile), so
testing v2 can never stop or install containers on the live host.

**ADR-018 Two-step sign-in (TOTP), added after v2.0.0 at the owner's request.** better-auth's
`twoFactor` plugin: authenticator-app codes (RFC 6238) plus 10 single-use backup codes; optional per
user; turned on, off and re-coded only with the password; "trust this device" for 30 days.
No new service; one small dependency (`uqr`, zero-dependency QR encoder, rendered as plain SVG
so the CSP stays strict). Three gaps in the plugin are closed in our code:
1. Google sign-in bypassed the second step (the plugin only guards password sign-in). The
   callback now drops the session and starts the same challenge.
2. A TOTP code could be reused within its ~90 s window. Used codes are now claimed atomically
   in `totp_used_code` (ASVS 2.8.4).
3. The audit log had no record of the second step. It now logs challenges, results, enable,
   disable, new codes, and the admin reset.

Recovery when both phone and codes are lost: an admin turns it off for that user (needs the
admin's password; signs them out everywhere; audited). Secrets and backup codes are encrypted by
better-auth with `BETTER_AUTH_SECRET`, so that secret must not be rotated casually.

**ADR-019 Liav Lab redesign, at the owner's request (2026-12-03).** The owner's brief
(`docs/design/redesign-brief.md`) is the scope. New palette in `contracts/design-tokens.json`
(near-black, grays, Lab Orange; Ember as the light-mode accent because Lab Orange fails contrast on
white), plus new tokens `accent-hover`, `accent-soft-fg`, `success`, `success-soft`, and font
family `mono`. "One colour = one meaning" (docs/design-tokens.md): orange only for selection,
the main action and live/attention; links, segmented controls, charts and meters go gray; OK is
green with a label; errors are red with a glyph. Layout changes from the brief: home loses the
modules grid (the menu already lists every module), the menu is grouped (Life / Home & lab /
System), Spaces gets its own icon, sign out, language and theme move into an account menu,
one money formatter, one set of chart ranges per page, step curves for balances, a meter on the
temperature card. Signature: numbers in JetBrains Mono (served by `next/font` at build time, no
runtime call to Google; no npm dependency), LED status dots, 20-block meters on the server page,
the split wordmark once. Two small choices the brief left open:
1. `accent-soft-fg` is a token, not a one-off: the brief says Ember on `accent-soft` is too low
   in light mode (4.39:1) and names `#9A3412`.
2. Light `warning-soft` is `#FFFBEB`, so warning text on it stays above 4.5:1.

The Android app takes the palette from the same JSON, plus the LED, gray meters, mono numbers,
the wordmark on the setup screen, and a neutral sign-out button. The LED pulse is web-only for now.

**ADR-019a Redesign round 2, the owner's feedback (2026-12-03).** `docs/design/redesign-brief-2.md`
overrides round 1 where they conflict. Undone from round 1: language and theme are one-click
buttons in the header again (only sign out stays in the account menu); the finance charts are
smooth again (the monotone path that never overshoots, the even-spacing helper back), now with an
orange glowing line over an orange fade; the home page gets its modules grid back (the owner said
round 1 removed features they like, and that grid was the other removal). New: the calendar keeps
Google's `colorId` as the stored value but draws each one in a Nexus colour (`event-1` to
`event-11` tokens; calendar colours are matched to the nearest one by hue), chips are a 14% tint
with a 3px bar, title first; phones show only the calendar on the calendar tab; cards are 20px
(`radius.xl`), segmented controls are pills; Tailwind's `rounded-sm/md/lg/xl` now come from the
radius tokens; one page-wide pointer listener drives a CSS-only cursor glow (`.glow`); the tasks
error has an icon and a "Try again" button. Choices the brief left open:
1. Header order is read literally, from the end edge: Notifications, Language, Theme, Account.
2. The cursor glow also replaces the outline box on side-menu items when focused by keyboard (the
   brief asked for no outline box); the global focus ring moved into the base layer so a component
   can do that. Every other control keeps the orange outline.
3. Weekend tint is Friday and Saturday (the Israeli weekend).
4. Android gets the 20dp cards and the event colour bar in the agenda widget; the cursor glow is web-only (no pointer on a phone).

**ADR-020 Module briefs on the home page (2026-12-04).** Owner's request: every module shows a
short brief on the home page; the calendar card is the reference. Contract: `Brief` and
`BriefTile` (`/briefs`, `/briefs/{module}`), plus the layout block type `brief`, so the same card
can be placed in a space. Decisions:
1. Briefs are built in `packages/core/src/briefs/` on top of the existing readers (the widget
   loaders' stores), and every read goes through the same authorisation as widgets
   (`resolveAnyAccess` for shareable modules, role for server). No new integration code.
2. A brief never throws for an integration problem: it returns `status: error` with a `reason`,
   or `not_configured`. The home page loads each tile on its own (client side, own interval from
   `refreshSeconds`), so one slow or broken integration cannot hold up the page.
3. The briefs replace the home "Modules" grid: every module still has a card that links to its
   page. smartHome and apps opt out and stay plain link tiles. Shared instances appear as briefs
   labelled "shared by X" (they replace the "Shared with me" cards on home).
4. The calendar card keeps its look (today and tomorrow), fed by the brief's `detail`.
5. Finance figures are `private`: blurred until tapped, every time the page loads (nothing is
   stored). The numbers still reach the browser; this is a shoulder-surfing guard, not access control.

**ADR-021 Settings page (2026-12-04).** One page, `/settings`, with Account, Display and (admins
only) Registration; `/account` redirects there and keeps two-step sign-in and Google sections.
1. Username: optional, unique, lower-case, 3-32 characters; a display handle, not a sign-in name
   (the owner did not ask for username sign-in).
2. E-mail change needs the current password. Optional SMTP (`SMTP_URL`, `SMTP_FROM`; new
   dependency `nodemailer`, the standard Node mailer, actively maintained): with it, a single-use
   link (24 h, stored hashed in `verification`) goes to the new address; without it, the change
   applies at once. Both are audited.
3. Password change needs the current password, runs the strength check
   (`packages/core/src/password-strength.ts`: length, variety, not a common password, not the
   person's own name or e-mail), and signs out every other session.
4. Display: language, theme, 24h/12h clock, numeric date order, first day of the week (Sunday by
   default), stored on the user and applied by a client provider in the panel layout.
5. Registration mode lives in `system_state` (`registration.mode`), default `invite_only` (what
   the panel does today). `open` adds a public "Create account" page (role member, rate
   limited, same strength check); `closed` also refuses accepting invites. First-admin setup is
   not affected. Changes are audited and take effect at once. Admin endpoints check the role on
   the server (404 for members), as everywhere else.

**ADR-022 Sharing replaces Spaces (2026-12-04).** Owner's correction: user-designed spaces
(layouts, widget blocks, editor) were a misunderstanding and are removed. What the owner wants
is that every user has a full, independent Nexus and shares specific items with specific people.
1. **One model, the existing one, refined.** Sharing stays `module_instances` + `shares`
   (ADR-003/003a, central authz). A share now names an **item**: `shares.item_key` is null for
   the whole instance (shopping list, smart home, or every calendar / task list including later
   ones) or one calendar (`calendars.id`) / one Google task list (its id). One row per item and
   grantee (`UNIQUE NULLS NOT DISTINCT (instance_id, item_key, grantee_id)`), permission view or
   edit. A grantee with item shares sees and changes only those items; a whole-instance share
   sees everything in it. No second system.
2. **Shareable now:** shopping, calendar, tasks, smart home (`SHAREABLE_MODULES`). Finances,
   nutrition and the printer still have one instance per user (`INSTANCE_MODULES`: their
   settings and secrets hang off it) but are private. Migration 0014 records any existing share
   of those modules in the audit log (`share.delete`, reason `module_not_shareable`) and removes
   it.
3. **Shared area** in the navigation: "Shared with me" (grouped by module, each with its owner)
   and "Shared by me" (grantee, permission, change or revoke), from `GET /sharing`. Items are
   picked from `GET /instances/{id}/items`. Shares only with existing users (registration
   policy unchanged). Create, permission change and revoke are audited.
4. **Live:** authorisation is checked on every request, so a revoke or downgrade applies to the
   very next one. Shared lists refresh while open (polling, as the pages already do; the smart
   home keeps its SSE stream); no new realtime infrastructure.
5. **Briefs** stay on the home page only (no longer a widget). Shared items appear there as
   briefs labelled "shared by X".
6. **Spaces removed end to end:** pages, API (`/spaces*`, `/widgets/data`), the layout contract
   (`contracts/layout.schema.json`), the Android space screens. Migration 0014 copies every saved
   space with its current layout into `retired_spaces` (kept, unread) before 0015 drops the
   tables, so no data is silently lost.

**ADR-023 Public URL through Cloudflare Tunnel + Access (2026-12-04).** Owner's decision: Nexus
gets `https://nexus.<domain>` with no router ports opened. This changes rule 1 of CLAUDE.md
(the panel used to be LAN/VPN-only). Facts from Cloudflare's official documentation
(developers.cloudflare.com, read 2026-12-04):
1. **Tunnel:** add a published-application route `nexus.<domain> → http://localhost:3080` to the
   server's existing remotely managed tunnel (Networking > Tunnels > Routes). Its DNS record
   (proxied CNAME) is created automatically. Existing routes are not touched. Cloudflare
   recommends creating the Access application first, "If you do not have an Access application
   in place, the published application will be available to anyone on the Internet."
2. **Access:** a self-hosted application for `nexus.<domain>` with an Allow policy for the
   owner's chosen e-mail addresses ("All Access applications are deny by default"). Login
   method: Cloudflare's one-time PIN or Google, the owner's choice. Nexus keeps its own sign-in
   and authorisation behind it.
3. **Mobile app vs Access.** Options:
   - (a) A second Access application on the path `nexus.<domain>/api/v1/*` with a Bypass policy;
     the app uses its Nexus bearer token there. Cloudflare: "Bypass does not enforce any Access
     security controls and requests are not logged", and recommends testing first.
   - (b) The app logs in to Access in the browser and sends the Access token: no official
     documentation for passing the Access JWT from a native client (only service credentials and
     Managed OAuth are documented for non-browser clients). Rejected.
   - (c) Documented alternatives: *service tokens* (machine identity, a shared secret in every
     phone; intended "when no human is involved"); *Managed OAuth* (Access becomes an OAuth
     server, opaque 15-minute tokens + refresh, RFC 8707 client required, collides with Nexus's
     own `Authorization: Bearer`, plan availability not stated); *Cloudflare One Client (WARP)
     identity* (an extra agent on each phone, the owner already uses Tailscale); *mTLS* ("not
     included in the Free plan"). Rejected for now.
   - **Decision: (a), narrowed to `/api/v1/*`.** Everything else, including the password sign-in
     (`/api/auth/*`), the web pages and the app's browser sign-in page (`/oauth/mobile/*`),
     stays behind Access, so password guessing from the internet must pass Access first. On the
     bypassed path Nexus is the gate: every `/api/v1` route already requires a session or bearer
     token except health, registration status/sign-up (invite-only by default), the e-mail
     verification link (single-use token) and the mobile token exchange (single-use PKCE code
     that can only be obtained after passing Access in the browser). Rate limits use the real
     client IP.
4. **Single sign-on via Access (evaluated, not built).** Nexus could trust
   `Cf-Access-Jwt-Assertion` (RS256, keys from `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`
   matched by `kid`, check `iss`, `aud` = the application's AUD tag, `exp`, `nbf`; "Checking that
   the header exists is not sufficient"; keys rotate every 6 weeks) and sign the matching user in
   by e-mail. Not now: the bypassed API receives no assertion (Nexus auth stays anyway), LAN and
   Tailscale requests have none (password sign-in stays), and an e-mail mismatch between Access and
   Nexus would sign in the wrong person or nobody. Can be added later as an opt-in
   (`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`).
5. **App config:** `PANEL_URL=https://nexus.<domain>` (secure cookies follow from the https base
   URL); the LAN/Tailscale addresses stay in `PANEL_TRUSTED_ORIGINS` until cutover. After
   cutover the browser signs in on the https name only (secure cookies are not kept on plain
   http). Real client IP: Cloudflare sends `CF-Connecting-IP` and recommends it over
   `X-Forwarded-For`; Nexus trusts it only for requests that arrive from the tunnel's own address,
   never from other clients.
6. **HTTP to HTTPS:** a redirect rule scoped to `nexus.<domain>` only. The zone-wide "Always Use
   HTTPS" is off today and turning it on would change the other hostnames of the zone.
7. **Google OAuth:** add `https://nexus.<domain>/api/auth/callback/google` and
   `https://nexus.<domain>/api/v1/calendar/oauth/callback` as redirect URIs and
   `https://nexus.<domain>` as a JavaScript origin; keep the LAN ones until cutover.
8. Applying anything to Cloudflare or the live server waits for the owner's approval.

**ADR-024 Trusted devices: direct over Tailscale, client certificate over the internet (2026-12-19).**
Owner's decision: the owner's own devices reach `nexus.<domain>` without Cloudflare Access's
one-time code, while every other device is shut out. This replaces the Access login of ADR-023
with a device check; rule 1 of CLAUDE.md is updated to match. Guide: `docs/deploy/trusted-devices.md`.
1. **Tailscale (any network):** split DNS in the tailnet sends only `nexus.<domain>` to a CoreDNS
   on the server's Tailscale address, which answers with that address. Caddy, bound only to the
   Tailscale addresses, serves the name with a Let's Encrypt certificate obtained by DNS-01
   (a Cloudflare token limited to DNS:Edit on the one zone) and proxies to `127.0.0.1:3080`.
   Cloudflare is not involved. Caddy drops `Cf-Connecting-Ip` from clients; Nexus already trusts
   the Docker gateway it arrives from (`TRUSTED_PROXY_IPS`). Not exposed on the LAN or internet.
   Caveat: a device with Android Private DNS (or a browser's own secure DNS) bypasses Tailscale
   DNS and takes the internet path below instead.
2. **Internet:** zone-level mTLS (SSL/TLS > Client Certificates, included in the Free plan; the
   Access mTLS rule is not) is enabled for `nexus.<domain>`. One certificate per device, issued by
   the Cloudflare-managed CA from a CSR made on the server (the private key never leaves it until
   it is packed into a password-protected `.p12` for the device). A WAF custom rule blocks
   `nexus.<domain>` unless `cf.tls_client_auth.cert_verified` and not `cert_revoked`. The Access
   application keeps its Owner allow policy, plus a Bypass policy for Everyone, so the WAF rule
   is the gate in front of Nexus's own sign-in (30-day sessions, renewed on use). Caveat found in
   testing: Chromium browsers do not send client certificates over HTTP/3 (QUIC), which Cloudflare
   advertises through DNS; on such a browser turn QUIC off (`brave://flags/#enable-quic`), or turn
   HTTP/3 off for the zone.
3. **Exception:** `/api/v1/*` is exempt from the certificate rule, so the current Android app keeps
   working with its bearer token (the same trust model as ADR-023 (a); that bypass application had
   never been created, so before this ADR the app path was behind Access too). To be closed when
   the app presents the device certificate (Android KeyChain).
4. **Revoking a device:** revoke its certificate in SSL/TLS > Client Certificates; the WAF rule
   checks `cert_revoked`. Undo the whole change: delete the Bypass policy (Access login returns),
   then the WAF rule.
5. Rejected: MAC addresses (never leave the local network), Cloudflare One Client/WARP posture (a
   second VPN app next to Tailscale on Android), a longer Access session (not bound to a device).


**ADR-025 The Android app stands on its own (2026-12-19).** Owner's decision after using the
first APK: the app must do everything the web panel does, without opening the browser.
1. **Native parity.** Every panel page has a native screen in the app (shopping, calendar,
   tasks, finance, nutrition, smart home, printer, server, app store, admin, notifications,
   shared, account), using the generated API client. Replaces "full pages live on the web".
2. **In-app sign-in.** `POST /api/v1/auth/mobile/login` (e-mail + password) answers a bearer
   session, or a 5-minute single-use challenge for `/auth/mobile/login/two-factor` (TOTP or a
   backup code, 5 tries). Same rate limits and audit as the web login; the same answer for a
   wrong e-mail and a wrong password. Supersedes the app side of ADR-008; the PKCE endpoints
   stay on the server for now. The one browser hop left: linking a Google account (Google
   forbids its consent screen inside an app). "Sign in with Google" is web-only.
3. **Several addresses.** The app keeps a list (e.g. LAN `http://192.168.1.100:3080`,
   Tailscale address or `https://nexus.<domain>`), probes `/api/v1/health` on each and uses the
   fastest that answers, again on every network change. One token works on all of them (same
   server). A bare host tries `https://` then, for private hosts only, `http://`.
4. **Cleartext only to private hosts.** The release app permits cleartext at the platform level
   and enforces in code that `http://` goes only to 10/8, 172.16/12, 192.168/16, 100.64/10
   (Tailscale), `.local`, `.ts.net`, localhost and IPv6 ULA/link-local. Trade-off accepted: a
   home LAN has no certificate; anything public must be https.
5. **Self-hosted updates.** The server offers the newest signed APK at `GET /api/v1/mobile/app`
   (+ `/apk`) from a read-only releases folder filled by `scripts/publish-apk.sh`. The app checks
   on open, every 12 h (WorkManager), and on a Firebase Cloud Messaging push that the worker sends
   to registered devices (`PUT /me/devices`) when the version rises; it downloads, checks the
   sha256 and installs through PackageInstaller. FCM is free; without `google-services.json` /
   the server's service-account file the push is off and the periodic check still works.
   Release signing key lives outside the repo (`~/.config/nexus/`).

**ADR-026 The app remembers where you were; one bottom bar for every language (2026-12-23).** Owner's request.
- **Modes.** Each screen's tab, filter, open list and view switch is saved on the device (web: `localStorage`
  through `components/use-remembered.ts`; Android: the `view` store through `ui/Remembered.kt`), never on the
  server. A saved value that no longer exists shows the default. Not saved on purpose: search text, the date being
  looked at (calendar and nutrition open on today), open dialogs.
- **Last screen.** Reopened less than 3 hours after the last use: the last screen, else Home. The time counts from
  the last use, not from opening the screen. Web: applies to a new tab or app launch at `/`; a refresh or a link to
  a page stays on that page, and a browser tab left open is never moved. A screen this account can no longer open
  falls back to its module, then Home.
- **Sign-out** (and an ended session) clears all of it. Shopping check-offs waiting for a connection are kept.
- **Bottom bar.** Always laid out right to left with Home on the far right, in every language; only the labels are
  translated. The desktop sidebar follows the language as before.

**ADR-027 The full food database, searched on the server (2026-12-24).** Owner's request. The first import took only a
hand-picked list of 280 foods; now it takes everything. Guide: `docs/nutrition-food-database.md`.
- **Sources.** Every food and measure of the Ministry of Health dataset, plus the Israeli products of Open Food Facts from
  its nightly export (its rules forbid bulk use of the API). The API is asked for one product only, when a person scans
  a barcode we do not have. ODbL attribution is shown wherever its values are.
- **Search on the server**, in pages, over names folded by `foldForSearch` and stored by the import. No Postgres extension:
  12,000 rows are scanned in about 10 ms. `GET /nutrition/base-foods` stays small for older apps.
- **Units.** Entries still store g, ml or units. mg and kg are typed units only. A food's weight per unit is optional;
  with it units and grams convert, without it the food is logged by units with per-unit values.
- **Saved meals** log as one entry with the totals of the portions eaten. A meal keeps the numbers it was saved with;
  saving it again takes the foods' current values. Past days never change.

**ADR-028 Server control: updates, power and live graphs through a host service (2026-12-24).** Owner's request.
- **Why a host service.** Updating Nexus, cloudflared or Docker stops the containers that would run the update, and apt and
  reboot need root. So a small systemd service, `nexus-host` (`apps/host`, no npm dependencies), runs on the server itself.
  It is copied to `/usr/local/lib/nexus-host` (root-owned) by `scripts/install-host-service.sh`; root never runs code from the repo.
- **What it accepts.** HTTP on a Unix socket, mounted into `web` only (`/run/nexus-host`); no TCP port. A fixed list of actions;
  parameters are enums or names that must match an existing container. No shell, no free-form command, no path from a client.
  Programs start from argument arrays. `web` checks admin, asks the password again for reboot and shutdown, and writes the audit line.
- **Jobs.** One at a time, each in its own transient systemd unit, with state and log on disk (`/var/lib/nexus-host`), so a job
  outlives `web`, Docker and the service itself. Clients poll `/server/jobs/{id}` and treat errors meanwhile as "reconnecting".
- **Container update.** Compose containers only, same tag only; the Compose files are never edited. Stop, back up writable data
  (kept outside the container, last 3 per container), pull, recreate, wait for health; on failure restore the old image and data.
  Data that is too large or shared is not copied: the person sees which, and must accept it. Another major version of a database is refused.
- **Nexus update.** `git pull --ff-only` of the live checkout, as its owner, only after a verified backup and a pushed tag.
  Rollback = previous images and commit; the database is not rolled back by itself (migrations only add).
- **Debian.** `apt-get upgrade --with-new-pkgs` (needed for kernels). Simulated first: stops if anything would be removed or the release would change.
- **403 for members.** Every `/server` API route answers 403 `forbidden` to a signed-in member (owner's requirement), no longer 404.
  `/apps` and `/admin` keep 404.
- **Live graphs.** `GET /server/live` (server-sent events) samples only while someone watches and stores nothing.
- **Tests.** `NEXUS_HOST_CONFIG` can set `dryRunHost` (apt, power, components are simulated) and `onlyContainers` (a name prefix), used by the dev stack.

**ADR-029 Recipes, meals as one food, bottom bar order and notification settings (2026-12-28).** Owner's request.
- **A recipe is a saved meal** (`nutrition_meals.kind = recipe`) with instructions and a cooked weight. One table, one editor
  core, one way to log. Values per 100 g use the cooked weight; without it, the sum of the ingredients, marked as an estimate.
  Millilitres count as grams in that sum. When an ingredient has no weight and the whole was not weighed, only servings can be logged.
- **Meals and recipes are search hits** only with `include=meals`: installed apps do not know that kind of hit.
- **An older app that saves a recipe** does not send the new fields; what is not sent stays.
- **The meal slot** offered is always the one closest to the time; the slot kept on a saved meal is a label and a sort order.
- **Bottom bar and notification settings** are stored per user on the server (`user_preferences`), so the web and the phone agree.
  Settings is an item of the bar that cannot be hidden.
- **Notification types** that are off are not created at all. The master switch also stops every push. Server types are for admins
  only, as the server module is. Reminders (meals, calendar, tasks) start switched off; server and printer alerts start on.
- **The app when closed.** There is no Firebase project (it needs the owner's Google account), so the app does not depend on one: a background job asks the server
  about every 15 minutes and sets local alarms for the reminders of the next 36 hours. Reminders are on time; server and printer
  alerts can be up to about 15 minutes late, more when Android saves battery. With Firebase set up, a push wakes the app at once.
- **Web push** (VAPID keys made by the server, private key encrypted in `system_state`) works on the HTTPS address only.
- **Printer** state is read from Home Assistant, never written. No printer connected = the type is shown as unavailable.

## 4. Work packages

| WP | Title | Owner | Depends on | Scope (dirs) |
|---|---|---|---|---|
| WP0 | Contracts & dev stack: OpenAPI skeleton, layout schema, tokens, DB schema for users/instances/shares/invites/audit/spaces, dev compose, CI skeleton | architect | — | `contracts/`, `packages/db/src/schema`, compose, `.github/` |
| WP1 | Auth & sharing core: roles, invites, bootstrap, `authz.ts`, instance migration + backfill, refactor existing routes to instances, admin-only system modules, cross-user tests | sonnet | WP0 | `packages/core/src/authz*`, `apps/web/src/app/api/v1/**`, `apps/web/src/lib/**` |
| WP2 | Security hardening: middleware (CSRF/Origin, headers, rate limit), audit log writes, encrypt better-auth OAuth tokens, CI vuln scan | sonnet | WP1 | `apps/web/src/middleware.ts`, `packages/core/src/audit*`, `.github/workflows/ci.yml` |
| WP3 | Google: env client, Google login (flag), Tasks CRUD + panel next to calendar | sonnet | WP1 | `packages/core/src/google-*`, `apps/web/src/app/(panel)/calendar/**`, tasks routes |
| WP4 | Smart home: HA adapter (REST+WS), rooms, SSE, UI | sonnet | WP1 | `packages/core/src/smart-home*`, `apps/web/src/app/(panel)/smart-home/**` |
| WP5 | Printer via HA, capability-gated controls, `docs/integrations/bambu.md` | sonnet | WP4 | `packages/core/src/printer*`, `(panel)/printer/**` |
| WP6 | Custom spaces: API, widget registry, renderer, visual editor, "Shared with me" | sonnet | WP1 | `packages/core/src/spaces*`, `(panel)/spaces/**`, `components/widgets/**` |
| WP7 | i18n & tokens: per-user locale/theme, string audit, logical-CSS lint, tokens→CSS, dark mode | sonnet | WP0 | `apps/web/src/i18n`, `globals.css`, `messages/*` |
| WP8 | Android app (KMP): generated Ktor client, PKCE auth, offline cache, space renderer, RTL/LTR, debug APK | sonnet | WP1, WP6 schema | `mobile/` |
| WP9 | Distribution: Dockerfile, compose (GHCR + build), release workflow, clean-machine test | architect | WP2 | `docker/`, compose, `.github/workflows/release.yml` |
| WP10 | Docs & tutorials | sonnet + architect | all | `docs/`, `README.md` |

Parallel waves (max 3, disjoint scopes): WP0 → WP1 → {WP2, WP3, WP7} → {WP4, WP6, WP8}
→ {WP5, WP9} → WP10 → final review → ⛔ Stop 3.

## 5. Risks
| Risk | Mitigation |
|---|---|
| Instance migration corrupts or orphans existing data | Additive migration, backfill in a transaction, row-count checks, tested on a restored live copy; rollback = restore pre-deploy dump + previous images |
| Authorization gap in some route | Single `authorize()` helper, route inventory test that fails if a route lacks it, cross-user tests per module |
| Google login requires HTTPS + real hostname | Feature flag; `docs/HTTPS_PLAN.md`; implementing needs ⛔ Stop 2 |
| Google Tasks needs a new scope | User re-consents once on the calendar page (owner action) |
| HA WebSocket in a Next.js process | One connection per HA instance, reconnect with backoff; SSE to clients |
| Bambu integration not installed in HA | Capability check shows "not available" + setup guide |
| Dev stack touching live host | ADR-016 (read-only docker proxy, no agent) |
| Mobile build heavy on the server | Gradle daemon limits; build only in WP8 |
| Encryption key loss | Documented backup of `.env` separately from DB backups |
