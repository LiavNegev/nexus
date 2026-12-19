# Trusted devices: reaching Nexus without Cloudflare's login code

Decision record: ADR-024 in [PLAN.md](../PLAN.md). Builds on [cloudflare.md](cloudflare.md) (ADR-023).

Your own phone and computer open `https://nexus.<domain>` with no Cloudflare one-time code.
Every other device on the internet is blocked before it reaches Nexus. Nexus's own sign-in
(30-day sessions, renewed each day you use it) stays behind both routes.

## The two routes

```mermaid
flowchart LR
  subgraph T[Tailscale on]
    D1[Phone / PC] -->|split DNS: nexus.<domain> = server's tailnet IP| C[Caddy on tailnet IP :443]
  end
  C -->|127.0.0.1:3080| N[Nexus]
  subgraph I[Internet, no Tailscale]
    D2[Phone / PC with device certificate] -->|https + client certificate| CF[Cloudflare edge]
  end
  CF -->|WAF: valid certificate? else 403| TUN[Tunnel] --> N
  APP[Android app] -->|/api/v1/* : exempt, bearer token| CF
```

1. **Tailscale (any network, home or abroad).** Tailscale gives each of your devices a private
   address and an encrypted link to the server. A tiny DNS server (CoreDNS) on the server answers
   only `nexus.<domain>` with the server's Tailscale address, and Tailscale's *split DNS* sends
   just that name to it. Caddy listens only on the Tailscale address, holds a real Let's Encrypt
   certificate for the name, and passes requests to Nexus. Cloudflare is not in the path, so it
   is fast and needs no login code.
2. **Internet.** A *client certificate* is a small file installed on the device that proves which
   device it is, like an ID card the browser shows during the connection's handshake. Cloudflare
   asks for it (zone mTLS) and a WAF rule blocks every request to `nexus.<domain>` without a valid,
   unrevoked one. Access has a Bypass policy, so the certificate replaces its login code.
3. **App path.** `/api/v1/*` is exempt from the certificate rule until the Android app learns to
   present one; there Nexus's own bearer token decides.

Why not a MAC address: it never leaves your local network, so neither Cloudflare nor the server
ever sees it (and phones randomise it).

## What runs where

| Piece | Where |
|---|---|
| Caddy + CoreDNS | `~/infra/nexus-direct` (Compose project `nexus-direct`, `network_mode: host`) |
| Caddy's Cloudflare token (DNS:Edit, one zone, no expiry) | `~/.config/nexus-secrets/cf-dns.token` |
| Device keys, certificates, `.p12` files and their password | `~/.config/nexus-secrets/devices/` |
| Split DNS | Tailscale admin > DNS > Nameservers: custom `<tailnet IP>`, restricted to `nexus.<domain>` |
| mTLS on the hostname | Cloudflare > SSL/TLS > Client Certificates > Hosts |
| Block rule | Cloudflare > Security > WAF > Custom rules ("Nexus: only devices with a client certificate") |
| Bypass policy | Zero Trust > Access > Applications > nexus > "Device certificate (WAF mTLS, ADR-024)" |

None of this is in the repository; never commit tokens, keys or `.p12` files.

The WAF rule expression:

```
(http.host eq "nexus.<domain>" and not starts_with(http.request.uri.path, "/api/v1/")
 and (not cf.tls_client_auth.cert_verified or cf.tls_client_auth.cert_revoked))
```

## Adding a device

On the server (replace `NAME`, e.g. `tablet`):

```bash
cd ~/.config/nexus-secrets/devices
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -keyout NAME.key -out NAME.csr -subj "/CN=nexus-NAME/O=nexus"
```

Paste `NAME.csr` into Cloudflare > SSL/TLS > Client Certificates > Create Certificate > "Use my
private key and CSR", save the certificate it shows as `NAME.crt`, then pack it for the device:

```bash
openssl pkcs12 -export -inkey NAME.key -in NAME.crt -name "Nexus NAME" \
  -passout file:p12-password.txt -out nexus-NAME.p12
tailscale file cp nexus-NAME.p12 <device-name>:     # arrives in the device's Downloads
```

- **Android:** Settings > Security and privacy > More security settings > Install from device
  storage > **VPN and app user certificate** (not "CA certificate").
- **Windows:** double-click the `.p12` > Current User > automatic store. Check with
  `Get-ChildItem Cert:\CurrentUser\My | Where-Object Subject -like '*nexus*'` (HasPrivateKey: True).

The first visit asks which certificate to use; pick "Nexus NAME".

## Removing a device

Cloudflare > SSL/TLS > Client Certificates > the device's certificate > **Revoke**. The WAF rule
checks revocation, so it is locked out at once. Delete its files in `devices/` too.

## Troubleshooting

| What you see | Cause | Fix |
|---|---|---|
| Phone with Tailscale on still goes through Cloudflare | Android **Private DNS** (e.g. AdGuard) sends every lookup past Tailscale | Expected: it takes the certificate route. For the direct route set Private DNS to Automatic |
| Browser goes through Cloudflare although Tailscale is on | The browser's own "secure DNS" bypasses Tailscale | Turn it off, or accept the certificate route |
| "No connection" (Nexus page) right after switching DNS settings | The device remembered the Tailscale address and Tailscale is off | Airplane mode on/off (answers live 60 s) |
| "Sorry, you have been blocked" with the certificate installed, **no certificate prompt**, in Brave/Chrome on a PC | The browser connected over **HTTP/3 (QUIC)**, and Chromium does not send client certificates over QUIC. Cloudflare's DNS advertises HTTP/3, so it happens from the first request, even in a private window | `brave://flags/#enable-quic` (or `chrome://flags/#enable-quic`) > Disabled > Relaunch. Alternative: turn HTTP/3 off for the whole zone (Speed > Optimization > Protocol), which affects every hostname of the zone |
| Blocked, and the certificate is not under `Cert:\CurrentUser\My` | Imported into Local Machine or not at all | Import the `.p12` again as Current User |

## Undo

1. Access > nexus > delete the "Device certificate" Bypass policy (the login code returns).
2. WAF > delete the custom rule. SSL/TLS > Client Certificates > Hosts: remove `nexus.<domain>`.
3. Tailscale admin: remove the split-DNS nameserver. `cd ~/infra/nexus-direct && docker compose down`.
