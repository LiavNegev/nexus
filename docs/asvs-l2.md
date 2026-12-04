# OWASP ASVS 4.0.3, Level 2: checklist for Nexus

Status: **Met**, **Partly** or **N/A** (not applicable to a self-hosted LAN/VPN panel). "Where"
points at the code or document. Gaps are listed honestly. Nexus is a single-organisation,
LAN/VPN-only tool, so some L2 items for internet-facing systems are deliberately lighter.

Plain-language background: [security-model.md](security-model.md).

## V2 Authentication
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 2.1.1 | Passwords at least 12 characters (L2 text: 12) | Partly | `minPasswordLength: 10` in `apps/web/src/lib/auth.ts`; existing shorter passwords still work. Gap: 10, not 12 |
| 2.1.2 | Long passwords allowed (64+) | Met | Max 200 characters in the forms |
| 2.1.7 | Check against breached passwords | Partly | New passwords (registration, password change) are checked against a small built-in list of common passwords and against the person's own name/e-mail (`packages/core/src/password-strength.ts`). No big breach list or external service. Gap |
| 2.1.8 | Strength meter | N/A | A rule check with reasons, no meter |
| 2.2.1 | Anti-automation against credential stuffing | Met | 8 sign-ins/min per address (better-auth rate limit), tests in `tests/api/security.api.ts`. Gap: no per-account lockout |
| 2.2.3 | Notify user of authentication events | Partly | Audit log for admins (`auth.sign_in`, `auth.sign_in_failed`), no e-mail/push |
| 2.3.1 | System-generated initial passwords | N/A | Users choose passwords; invites carry no password |
| 2.5.x | Credential recovery | Partly | No self-service reset; admin issues a new invite. No password hints |
| 2.7.x | Out-of-band verifiers | N/A | None used |
| 2.8.x | One-time passwords / MFA | Met (optional) | TOTP two-step sign-in per user (ADR-018): RFC 6238, ±1 step; each code single use (2.8.4, `totp_used_code`); 5 tries per sign-in, 10 per account then 15 min lock; backup codes single use and encrypted; Google sign-in also asks for the code. Tests: `tests/api/two-factor.api.ts`. Gap: not mandatory for admins |
| 2.9.x | Cryptographic verifiers | N/A | Not used |
| 2.10.1 | No hard-coded service credentials | Met | gitleaks in the audit; secrets only in `.env` |
| 2.4.1 | Passwords stored with approved hash | Met | scrypt via better-auth |

## V3 Session management
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 3.1.1 | No session tokens in URLs | Met | Cookie or `Authorization` header only |
| 3.2.1 | New session on authentication | Met | better-auth creates a fresh token at sign-in |
| 3.2.3 | Tokens random, 64+ bits | Met | 32-character random ids |
| 3.3.1 | Logout invalidates the session | Met | Server-side delete; app uses `POST /auth/mobile/revoke` |
| 3.3.2 | Re-authentication timeout (L2: 12 h idle / 30 days) | Met | 30-day sessions renewed daily |
| 3.3.3 | Option to end other sessions after password change | Met | Changing the password (Settings, `POST /me/password`) always ends every other session. Test: `settings.api.ts` |
| 3.4.1-3.4.3 | Cookie `Secure`, `HttpOnly`, `SameSite` | Met | HttpOnly + SameSite=Lax always; Secure (and `__Secure-` prefix) when the panel URL is https. Test: `security.api.ts` |
| 3.4.4 | `__Host-` prefix | Partly | `__Secure-` used; not `__Host-`. Gap |
| 3.5.x | Token-based sessions | Met | Mobile bearer token = server-side session, revocable |
| 3.7.1 | Re-auth for sensitive transactions | Met | Password re-entry for app install/uninstall (`fresh-auth.ts`) |

## V4 Access control
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 4.1.1-4.1.3 | Enforced on a trusted server layer, least privilege | Met | `withUser` / `withModule` / `withAdmin`; route-guard test fails the build for an unguarded route |
| 4.1.5 | Fail securely | Met | No access answers 404 / 401 |
| 4.2.1 | No IDOR on records | Met | Data keyed by owner resolved through `authz.ts`; cross-user tests in `tests/api/access.api.ts` |
| 4.2.2 | Anti-CSRF on authenticated functions | Met | Origin / Sec-Fetch-Site check in `src/proxy.ts`; tests in `security.api.ts` |
| 4.3.1 | Admin interfaces protected | Met | Admin-only system modules; fresh password for installs |
| 4.3.2 | No directory browsing | Met | Next.js serves only built files |

## V5 Validation, sanitization, encoding
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 5.1.3-5.1.4 | Input validated, strict schemas | Met | zod on request bodies, `.strict()` on sensitive ones |
| 5.2.x | Sanitization / sandbox | Met | React escapes output; CSP blocks injected scripts |
| 5.3.1 | Output encoding | Met | React; JSON responses |
| 5.3.4-5.3.5 | Parameterised queries | Met | Drizzle ORM / bound parameters |
| 5.3.8 | OS command injection | Met | Docker access through the allow-list proxy; no shell strings from input |
| 5.5.x | Deserialization | Met | JSON only |
| 5.1.5 | URL redirects only to allowed targets | Met | Login `?next=` accepts same-origin relative paths only (`safeNextPath`); mobile redirect fixed to `nexus://auth` |

## V7 Error handling and logging
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 7.1.1-7.1.2 | No credentials or sensitive data in logs | Met | Logs carry ids and messages, never tokens, codes or passwords; audit `meta` is restricted to labels |
| 7.2.1 | Log authentication decisions | Met | `auth.sign_in`, `auth.sign_in_failed`, `auth.sign_out`, `auth.password_change` |
| 7.2.2 | Log access-control failures | Partly | 403 CSRF and 429 are not logged individually. Gap |
| 7.3.1 | Log injection protection | Met | Structured DB rows; values length-limited |
| 7.3.3-7.3.4 | Log protection / time source | Partly | Same database as the data, so not tamper-proof; server timestamps |
| 7.4.1 | Generic error messages | Met | `{"error":"internal_error"}` with 500; no stack traces to clients |

## V8 Data protection
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 8.1.x | Sensitive data identified, minimal | Met | Documented in security-model.md |
| 8.2.1-8.2.2 | No client-side caching of sensitive data | Partly | Token responses send `Cache-Control: no-store`; other API responses rely on defaults. Service worker caches only the offline page |
| 8.3.1 | Sensitive data not in URLs | Met | Secrets travel in bodies; mobile code is in a custom-scheme redirect (one-time, 60 s) |
| 8.3.4 | Sensitive data classified | Met | Credentials encrypted AES-256-GCM (`crypto.ts`) |
| 8.3.7 | Encryption of sensitive data at rest | Met | Bank, calendar, HA credentials and OAuth tokens encrypted; passwords hashed |
| 8.3.8 | Key management | Partly | One key from `.env`; no rotation tooling. Gap |

## V9 Communications
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 9.1.1 | TLS for all connectivity | Partly | HTTPS through `tailscale serve` or the Cloudflare tunnel (TLS ends at Cloudflare, then the connector reaches Nexus over localhost); plain HTTP is possible on the LAN |
| 9.1.2-9.1.3 | Strong TLS configuration | N/A | Terminated by Tailscale |
| 9.2.x | Server-side TLS to other services | Partly | Google and bank APIs over HTTPS; the Home Assistant URL may be plain HTTP on the LAN (user's choice) |
| HSTS | Strict-Transport-Security | Met | Added only when `x-forwarded-proto` is https (so also behind the Cloudflare tunnel, which sets it) |

## V13 API and web service
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 13.1.1 | Same encoding/parsing across components | Met | JSON, zod |
| 13.1.3 | API URLs expose no secrets | Met | |
| 13.1.4 | Authorisation at the right layer | Met | Per route wrappers |
| 13.2.1 | HTTP methods restricted | Met | Route handlers export only their methods |
| 13.2.3 | CSRF protection for cookie APIs | Met | See 4.2.2 |
| 13.2.5 | Content type checked | Partly | JSON bodies are parsed leniently; CSRF safety does not depend on it |
| 13.2.6 | Rate limiting | Met | `packages/core/src/rate-limit.ts`; 600/min on `/api/v1`, 120/min without credentials; keyed by the real TCP peer, or by `CF-Connecting-IP` only from `TRUSTED_PROXY_IPS` (ADR-023) |
| 13.3 | SOAP / GraphQL | N/A | |

## V14 Configuration
| ASVS | Item | Status | Where / how, gaps |
|---|---|---|---|
| 14.1.x | Build is repeatable, dependencies pinned | Met | pnpm lockfile, Docker multi-stage |
| 14.2.1 | Dependencies free of known vulnerabilities | Partly | `pnpm audit` clean except an ignored transitive item (see SECURITY_AUDIT A18); scheduled CI scan is proposed, not yet added |
| 14.3.x | Unneeded features removed, no debug in production | Met | `next start` in production; errors hidden |
| 14.4.1 | Content-Type headers with charset | Met | Next.js defaults |
| 14.4.3 | CSP | Met | Nonce-based, `src/proxy.ts` and `packages/core/src/security.ts`. Gap: `style-src 'unsafe-inline'` |
| 14.4.4 | `X-Content-Type-Options: nosniff` | Met | All responses, including static files |
| 14.4.5 | HSTS | Met | Over HTTPS only |
| 14.4.6 | Referrer-Policy | Met | `strict-origin-when-cross-origin` |
| 14.4.7 | Anti-framing | Met | `frame-ancestors 'none'` + `X-Frame-Options: DENY` |
| 14.5.x | HTTP request validation (Origin, CORS) | Met | No CORS headers are sent, so other origins cannot read responses |
