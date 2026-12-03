# Two-step sign-in

**Goal:** make a stolen password useless on its own. With two-step sign-in on, signing in also
needs a 6-digit code from an app on your phone.

**You need:**
- your Nexus password;
- an authenticator app on your phone, for example Google Authenticator, Microsoft
  Authenticator, Aegis (Android, open source) or the one built into your password manager.

It is optional and per person. Turn it on at least for admin accounts.

## Turn it on (about 2 minutes)

1. Open the person icon in the top bar > **Settings** (Account section) > **Two-step sign-in** > **Turn on**.
2. Enter your password.
3. In your authenticator app, add a new account and **scan the QR code**. If you can't scan,
   press **Can't scan? Type this key instead** and type the key into the app.
4. Type the 6-digit code the app shows and press **Turn on**.
5. **Save the 10 backup codes** that appear: press **Copy** and paste them into a password
   manager (or print them). They are shown only this once. Then press **I saved them**.

**Check it worked:** the card says *"On: signing in needs your password and a code from your
phone"*, and **Admin > Users** shows **On** in the **Two-step** column.

## Signing in

1. Enter your e-mail and password as usual (or use **Continue with Google**).
2. On the **Two-step sign-in** page, type the current code from the app.
3. Optional: tick **Trust this device for 30 days**. That browser then skips the code for 30
   days. Don't tick it on shared computers.

The Android app signs you in through this same page in the phone's browser, so it asks for the
code too.

## Lost your phone?

- **You still have backup codes:** on the code page press **Use a backup code instead** and
  type one. Each code works once. Then go to **Account > Two-step sign-in**, press **Turn
  off**, and **Turn on** again with your new phone.
- **Codes running out?** **Account > Two-step sign-in > New backup codes** (needs your
  password) makes 10 new ones; the old ones stop working.
- **No phone and no backup codes:** ask an admin.
  1. The admin opens **Admin > Users**, presses **Turn off two-step** next to your name and
     enters *their own* password.
  2. You are signed out everywhere and can sign in with your password only.
  3. Turn it on again.

## Turn it off

**Account > Two-step sign-in > Turn off**, then enter your password.

## Good to know

- **Each code works once**, and codes change every 30 seconds. If one is refused, wait for
  the next.
- **Wrong codes:** after 5 wrong codes, sign in with your password again. After 10 wrong codes
  the account waits 15 minutes.
- **Codes keep failing?** Check that the time on your phone is set automatically. The codes
  depend on the clock.
- **Everything is in the audit log** (admins): codes asked for, right and wrong codes, turning
  it on and off, new backup codes, and admin resets.
- **For the server owner:** the secrets are encrypted with `BETTER_AUTH_SECRET`. Before
  changing that value, turn two-step sign-in off for everyone who uses it (see
  [../security-overview.md](../security-overview.md)).

## Troubleshooting

| Problem | Fix |
|---|---|
| "That code is not right" | Use the code currently shown; check the phone's clock is automatic. |
| "This sign-in has expired" | The code page is valid for 10 minutes. Sign in again. |
| "Too many wrong codes on this account" | Wait 15 minutes. |
| **Turn on** is greyed out | Your account has no password (Google only). Two-step sign-in is turned on and off with a password. |
