# Settings

Open it from the person icon in the top bar > **Settings**. The page has an **Account** section and
a **Display** section for everyone, and a **Registration** section that only admins see. (The old
"My account" page now redirects here.)

Everything on this page changes **your own** account. There is no way to edit someone else's account
from here: the requests carry no user id, the server decides who you are from your session.

## Account

### Name and username
- **Display name**: what the panel shows for you.
- **Username** (optional): a handle such as `dana.levi`. 3 to 32 characters, lower-case letters,
  digits, dot, dash or underscore, starting and ending with a letter or digit. You may type capitals,
  they are stored in lower case. Two people cannot have the same one. It is **not** a sign-in name:
  you still sign in with your e-mail. Clear the field and save to remove it.

### E-mail address
You must type your **current password**. Then it depends on whether the panel can send e-mail
(see "SMTP" below):

- **With SMTP:** nothing changes yet. A confirmation link goes to the *new* address. It works once
  and for 24 hours. Opening it changes your address and marks it as verified. Asking again replaces
  the earlier link. You can open the link on any device, you do not need to be signed in there.
- **Without SMTP:** the change applies at once, because the panel has no way to prove the new address
  is yours. Type it carefully. The address is then marked "not verified" (the panel does not depend
  on that mark except when linking Google, which proves the address itself). The change is written to
  the audit log (old and new address).

### Password
Type your current password and the new one twice. A new password must:
- be 10 to 200 characters;
- mix at least two kinds of characters (lower case, upper case, digits, symbols), **or** be 16
  characters or longer (a long phrase of plain words is fine);
- not be a very common password;
- not contain your name, the first part of your e-mail, or your username.

**What it does to other sessions:** after the change, every other browser and device of yours is
signed out (including the Android app). The one you used stays signed in. Use this when you suspect
someone else has your password. If you sign in with Google only, there is no password to change.

Too many wrong current passwords in a few minutes lock the action for a while.

### Two-step sign-in and Google
Unchanged: see [two-factor.md](guides/two-factor.md) and [google-oauth.md](google-oauth.md).

## Display
Each choice is saved the moment you click it.

| Setting | Effect |
|---|---|
| Language | Hebrew (right to left) or English (left to right). Same as the header button. |
| Theme | Light, dark or follow the device. Same as the header button. |
| Time | 24-hour (14:30) or 12-hour (2:30 PM) in the calendar. |
| Numeric dates | Order of day, month and year where dates appear as numbers (task due dates, bank transactions, nutrition charts). |
| First day of the week | Sunday (default) or Monday in the calendar's month grid, week view and weekday headers. |

## Registration (admins only)
Admins see this section; members do not, and the server answers "not found" to a member who calls
the admin endpoints directly. A change applies to the very next request and is written to the
audit log.

| Mode | What happens | Trade-off on a LAN/VPN panel |
|---|---|---|
| **Invite only** (default) | New accounts only through an invite link you generate on this page. | Safest. You know who joins. |
| **Open** | A "Create account" link appears on the sign-in page. Anyone who can reach the panel can make a **member** account (never an admin). | Convenient for a short time, but everyone on your network or VPN can create an account. Members see only their own data and what is shared with them, yet an account is still a foothold, so close it again afterwards. Sign-ups are rate limited. |
| **Closed** | No new accounts at all. Invite links that are still open stop working (the invite page says so) until you change the mode back. | Use it when you want certainty that nobody can join, for example while you are away. |

The first administrator is always created on the setup page and is not affected by this setting.

**Invite links:** below the mode switch you can create an invite (optionally for one e-mail address,
for a member or an admin, valid 1 to 30 days) and revoke open ones. The link is shown once; send it to
the person yourself. The same list is also on the Admin page.

## SMTP (optional outgoing e-mail)
Only used for the e-mail-change confirmation. Set both in `.env` and restart the stack:

```
SMTP_URL=smtp://user:password@smtp.example.com:587
SMTP_FROM="Nexus <nexus@example.com>"
```

- `smtp://` connects in plain text and upgrades with STARTTLS when the server offers it (usual for
  port 587); `smtps://` uses TLS from the start (usual for port 465).
- The URL contains the password. Keep `.env` private. Special characters in the user name or
  password must be percent-encoded (`@` is `%40`).
- If sending fails, the e-mail change is not started and the person sees an error; the panel logs
  the reason (never the password).
- With either value missing, the panel sends nothing and the e-mail change applies at once.
- The link in the mail points to the panel's main address (`PANEL_URL`), so it must be reachable
  from the device where the person reads the mail.

## Audit log
These actions appear in Admin > Audit: password change, e-mail change (and request), account created
by open registration, and registration mode changes. Passwords and links are never recorded.
