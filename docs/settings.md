# Settings

Open it from the person icon in the top bar > **Settings**, or from the phone's bottom bar. At the top are
two pages of their own, **Notifications** and **Bottom bar** (below). Then come an **Account** section and
a **Display** section for everyone, and a **Registration** section that only admins see. (The old
"My account" page now redirects here.)

Everything on this page changes **your own** account. There is no way to edit someone else's account
from here: the requests carry no user id, the server decides who you are from your session.

## Bottom bar
Which pages the bar at the bottom of the phone shows, and in which order. Drag a row by its handle, or use
the arrow buttons (or the arrow keys on the handle); the switch hides or shows it. It is saved at once, per
account, so the browser and the Android app show the same bar.

- The first row is on the **right** side of the bar, in both languages.
- **Settings cannot be hidden**, so everything else can always be brought back. It also stays in the menu of the person icon.
- A hidden page is not switched off. It still opens from the side menu on a computer and by its address.
- Only pages you have are listed (Server, Apps and Admin are for admins).

## Notifications
What Nexus tells you about. The settings belong to your account; the web and the Android app share them.
The master switch at the top stops all types below and everything that is pushed to a device.

| Type | When | Needs |
|---|---|---|
| Meal logging | At the time you set per meal, unless that meal already has something logged that day | nothing |
| Calendar events | The chosen time before the start, for the calendars you show in Nexus. Not for all-day events: they have no start time to count back from | Google connected |
| Tasks | Open tasks with a due date, on that day or some days before, at the time of day you choose. Google Tasks keeps no time, only a date | Google connected |
| Container down, Disk almost full | When the server page finds the problem | being an admin |
| Print finished, Print failed | When the printer's state changes. A print you cancelled is not a failure (see below) | a printer chosen on the printer page |

A type that cannot work is greyed out, with the reason next to it. Reminders are off until you switch them
on; server and printer alerts are on from the start.

### How it works
- The **worker** looks once a minute at what is due. Each reminder has a key that names its subject, for example
  `nutrition:meal:2026-12-28:lunch`, and a key is used once, ever. So a restart or a read reminder never repeats it.
  An event that is moved has a new key and reminds again.
- If the worker was down at the time, the reminder is still sent up to **10 minutes** late. After that it is dropped.
- **Calendar** reminders use the local copy, which is refreshed from Google every 5 minutes. An event added in Google
  just before its reminder time can be reminded of a few minutes late. **Tasks** are read from Google once a day per person, at the reminder time.
- The **printer** is read from Home Assistant once a minute, only for people who chose a printer and want these
  alerts. Nothing is ever changed there. No alert is made for the first state seen, or because Home Assistant does not answer.
  To know a cancelled print from a failed one, Nexus looks for the printer's "task was canceled" error in the
  history Home Assistant keeps. With the recorder off for that sensor, a cancelled print shows as failed.
- `GET /api/v1/notifications/upcoming` lists the reminders of the next 36 hours from the same code, for the Android app's alarms.

### On this browser (web push)
The button **Turn on for this browser** makes notifications appear on that computer or phone also when Nexus
is closed. It is per browser, and signing out ends it.

1. The browser asks its own push service (Google for Chrome, Mozilla for Firefox, Apple, Microsoft) for a secret address.
2. Nexus stores that address with your session. It accepts only addresses of those services.
3. For each new notification the worker sends an **encrypted** message there within seconds. The push service passes
   it on but cannot read it. Nexus signs it with its own key pair, made on first use; the private half is
   stored encrypted with `APP_ENCRYPTION_KEY`.

| The page says | Meaning |
|---|---|
| Needs HTTPS | Browsers allow this only on a secure address. Open Nexus at its https address |
| Not supported | The browser has no push. On an iPhone, add Nexus to the Home Screen first and open it from there |
| Blocked by the browser | Notifications were refused for this site. Allow them in the browser's site settings and reload |

The server needs to reach the internet for this. A push that a service refuses is not tried again; the
notification is always in the notification center. Nothing older than 15 minutes is pushed. Losing `APP_ENCRYPTION_KEY` means a new key pair:
delete the row `webPush.vapid` from `system_state`, and everyone turns the button on again.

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
