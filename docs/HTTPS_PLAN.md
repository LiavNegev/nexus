# HTTPS plan (proposal — needs approval, ⛔ Stop 2)

Google sign-in (and Google OAuth in general) requires a redirect URI on **HTTPS with a
real hostname**; Google rejects `http://192.168.x.x`. The panel must stay LAN/VPN-only.
Nothing in this document has been implemented.

## What already exists
Tailscale on the server runs `tailscale serve`:
`https://<host>.<tailnet>.ts.net:8443` → `http://127.0.0.1:3080`, **tailnet only**.
Tailscale provides a valid Let's Encrypt certificate for that name. Only devices logged
into your tailnet can resolve and reach it.

## Option A — use the existing Tailscale HTTPS name (recommended)
- No DNS, proxy, certificate, firewall or router change. Zero new services.
- Steps (owner): in Google Cloud Console → Credentials → your OAuth client, add the
  redirect URI `https://<host>.<tailnet>.ts.net:8443/api/auth/callback/google`
  (and keep the calendar one). Put the client ID/secret in `.env`, add the address to
  `PANEL_TRUSTED_ORIGINS`, set `FEATURE_GOOGLE_LOGIN=true`.
- Trade-off: Google login works only when you open the panel through the Tailscale name
  (also at home, if the device runs Tailscale). Plain-IP access keeps email/password.
- The Android app can use the same address.

## Option B — your own domain, internal-only (if you want a nicer name)
- `panel.home.<your-domain>` resolved **only** inside the LAN/VPN: a DNS record on your
  local resolver (or a public A record pointing at a private IP — reachable from nowhere
  else, but it reveals the private IP).
- Certificate from Let's Encrypt via **DNS-01** (no inbound port needed): Caddy or Traefik
  with your DNS provider's API token (e.g. Cloudflare, free).
- A reverse proxy container on 443 in front of the panel, bound to the LAN interface.
- Changes needed: DNS record, a new proxy container on port 443, a DNS API token —
  all infra changes requiring your approval. Port 80 on the host is already used by nginx.

## Recommendation
Option A now (no infra change, free, VPN-only by design). Option B later only if you want
access from non-Tailscale devices on the LAN with Google login.

## Until approved
`FEATURE_GOOGLE_LOGIN` stays `false`; the login page shows email/password only.

## Other sign-in providers (evaluation)
| Provider | Verdict |
|---|---|
| **Passkeys (WebAuthn)** | Best next step: phishing-proof, no third party, works on LAN. Needs HTTPS + stable hostname (same as Google; Option A fits). better-auth has a passkey plugin. Recommend after v2. |
| **GitHub** | Easy (OAuth app, free), but family members rarely have GitHub accounts. Low value. |
| **Facebook** | Requires app review/business verification for anything beyond test users, and privacy concerns. Not recommended. |
| **Apple** | Needs a paid Apple Developer account ($99/yr — out of the "no paid services" rule for now). App Store guideline 4.8: an iOS app offering third-party login (Google) must also offer Sign in with Apple **or** an equivalent privacy-focused login option. Email/password + passkeys may satisfy "equivalent" depending on review; plan Sign in with Apple when the iOS app ships. |
