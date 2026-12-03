# Other ways to sign in: an evaluation

Status: evaluation only (2026-12-03). Nothing on this page is built. Today Nexus offers an
e-mail and password, plus optional **Sign in with Google** ([google-oauth.md](google-oauth.md)).

## What matters for Nexus
- **It runs on your own network.** It is reachable only on the LAN and through Tailscale, and
  serves a handful of family members, not the public.
- **No paid services** (project rule).
- **Few outside parties.** Every sign-in provider learns when someone signs in.
- **HTTPS.** Every option below needs the Tailscale HTTPS address
  (`https://<host>.<tailnet>.ts.net:8443`, see [HTTPS_PLAN.md](HTTPS_PLAN.md)). Providers only
  send people back to https addresses. Browsers only allow passkeys on https pages (or
  `localhost`).
- **Upkeep.** The sign-in library, better-auth 1.7.22, already includes these providers:
  Apple, Facebook, GitHub and Google. It also ships plugins for **two-factor** and **magic
  link**. It does **not** include a passkey plugin; passkeys would need an extra package.

## The options

| Option | Fit for a family homelab | Effort | Privacy | Cost |
|---|---|---|---|---|
| **GitHub** | Only useful for people who have a GitHub account; most family members don't | Low: a free "OAuth app" on github.com plus one provider entry, the same invite rules as Google | GitHub learns each sign-in | Free |
| **Facebook** | Fits people who use Facebook, but it is a poor match for a private tool | Medium: a Meta developer app, a privacy-policy URL, and Meta's app settings to keep valid | Meta learns each sign-in | Free |
| **Apple** | Fits iPhone users. Only relevant together with an iOS app | High: needs a **paid Apple Developer Program membership**, plus keys that expire and must be renewed | Good: Apple can hide the real e-mail, but a hidden "relay" address would not match the invite e-mail | **Paid**, which breaks the "no paid services" rule |
| **Passkeys** | Very good: Face ID, fingerprint or a PIN on the phone or laptop, no third party at all | Medium: an extra, separately maintained package, plus a "register a passkey" step on the account page | Best: no outside party is involved; nothing leaves your network | Free |

## Notes per option
- **GitHub.** It works exactly like Google: the same invite-only rules, the same `callbackURL`
  checks and the same audit lines. Worth adding only if family members actually use GitHub.
- **Facebook.** It adds a large outside party to a private tool for little gain over Google.
- **Apple.** The yearly fee rules it out under the current rules. Apple's App Store rules ask
  iOS apps that offer third-party logins to also offer a privacy-focused option, such as Sign
  in with Apple. Check the current rules if an iOS build is ever published to the App Store
  with Google login (see [building-the-apk.md](building-the-apk.md)). An app installed only
  on your own devices is not affected.
- **Passkeys.** They resist phishing by design: a passkey only works on the exact address it
  was made for. They don't depend on any outside service. The catch is that each device must
  register its own passkey, or sync it through the phone's password manager. The panel needs
  to stay reachable on one stable https address, because a passkey made for one address does
  not work on another (for example the plain LAN IP).

## Recommendation
1. **Keep** e-mail plus password, and Google (optional), as they are.
2. **Next, if a second factor or a password-free login is wanted: passkeys.** They are the best
   security and privacy fit for a private homelab, at no cost and with no outside party.
   Before adopting, check that the extra package is maintained. Then add it behind a flag, the
   same way as Google.
3. **Done (2026-12-03): better-auth's two-factor plugin** (authenticator-app codes, backup
   codes), optional per user. See ADR-018 in [PLAN.md](PLAN.md) and
   [guides/two-factor.md](guides/two-factor.md).
4. **Skip** Facebook and Apple (Apple costs money). Add **GitHub** only on request; it is cheap
   to add because Google's invite rules carry over unchanged.
