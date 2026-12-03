# Security overview (for the owner)

The short version. The full explanation is in [security-model.md](security-model.md), and the
item-by-item check against OWASP ASVS level 2 is in [asvs-l2.md](asvs-l2.md).

## What protects what

| Threat | Protection |
|---|---|
| Someone on the internet | Nexus is **LAN / VPN only**: no port-forward and no public proxy. Remote access is through Tailscale. This is the most important protection. |
| A stolen password | Optional two-step sign-in: a code from an authenticator app is needed too (account page). Turn it on at least for admins. |
| Someone guessing passwords | Passwords of at least 10 characters, stored hashed. Sign-in is limited to 8 tries per minute per address. Every failed attempt is in the audit log. |
| Strangers creating accounts | Sign-up is closed after the first admin. New people need a single-use, expiring invite. Google sign-in (if on) only admits existing users or invitees. |
| Family members seeing each other's data | Every request is checked in one place (owner, or shared with view/edit). Admins get **no** automatic access to other people's data. |
| A malicious website using your signed-in browser | CSRF checks on every change, strict cookie settings, and a Content Security Policy. |
| A leaked database backup | Bank logins and Google / Home Assistant tokens are encrypted with `APP_ENCRYPTION_KEY`, which is **not** in the database. |
| A compromised container | Docker access only through an allow-listed proxy. The app installer has its own minimal database login and a read-only filesystem. |
| Known-vulnerable libraries | CI runs a dependency audit, OSV-Scanner and a secret scan on every change. |

## Your checklist

1. **Keep it off the internet.** Never port-forward `PANEL_PORT` on the router. Use Tailscale
   (see [guides/self-hosting.md](guides/self-hosting.md), section 7).
2. **Guard `.env`.** It holds `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET`:
   - readable only by you (`chmod 600 .env`);
   - never in git, never in a chat;
   - **backed up separately from the database dumps**. Losing the key makes stored bank and
     Google credentials unreadable. A dump plus the key together give everything away.
   - See [guides/backup-restore.md](guides/backup-restore.md).
3. **Update regularly.** Set a newer `NEXUS_VERSION`, then `docker compose pull && docker
   compose up -d`. Back up first.
4. **Look at Admin > Audit log** now and then: unexpected sign-ins, failed sign-ins from
   unknown addresses, new shares or invites.
5. **Turn on two-step sign-in** for your own (admin) account: **Account** (toolbar) >
   **Two-step sign-in** > **Turn on**. Keep the backup codes in a password manager.
6. **Invite with care.** Give **admin** only to people who should manage the server; everyone
   else is **member**. Revoke unused invites.
7. **Rotate secrets only when there is a reason** (suspected leak):
   - `BETTER_AUTH_SECRET`: **if anyone uses two-step sign-in, turn it off for them first**
     (Admin > Users > Turn off two-step). Their authenticator secrets and backup codes are
     encrypted with this secret and become unreadable, which would lock them out.
     Then change it in `.env` and restart. Everyone is signed out. Tokens
     stored from *Sign in with Google* become unreadable and are replaced at the next Google
     sign-in. Calendar, Tasks, banks and Home Assistant are not affected: they use
     `APP_ENCRYPTION_KEY`.
   - `APP_ENCRYPTION_KEY`: **do not just change it.** Every stored credential becomes
     unreadable, and bank logins, Google and Home Assistant must be connected again. Plan
     this, and take a backup first.
   - The Home Assistant token: create a new token in Home Assistant, enter it in Nexus, then
     delete the old one in Home Assistant.
   - Google: revoke at <https://myaccount.google.com/permissions>, then reconnect.

## Known limits

- Two-step sign-in is optional; nothing forces admins to use it.
- No password reset by e-mail.
- No "sign out other devices" button.
- Rate limits are per address and reset when Nexus restarts.

Details and planned options: [security-model.md](security-model.md) (Known limits) and
[evaluation-other-logins.md](evaluation-other-logins.md).
