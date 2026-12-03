# People and sharing

**Goal:** let family members use Nexus with their own accounts, and share exactly the parts you
choose (a shopping list, a calendar, the smart home) with view or edit rights.

**You need:** an admin account (the first account, made on `/setup`, is an admin).

## How it works (read this first)

- **Everyone has their own space.** Each person has their own shopping list, calendar
  connection, tasks, finances, nutrition log, smart home connection and printer. Nobody sees
  anyone else's by default, **not even an admin**.
- **You share one module at a time** (for example "my shopping list") with one person, as
  **View only** or **Can edit**. Sharing your shopping list does not share your calendar.
- **Shared things show up** on the other person's home page under **Shared with me**, with a
  banner such as *"Shared by Dana · can edit"* when they open it.
- **Admin-only areas:** **Server**, **Apps** (the app store and containers) and **Admin**
  (users, invites, audit log). Members never see them.
- If someone has no access to something, Nexus answers "not found". It never reveals that the
  item exists.

## 1. Invite a person (admin)

1. Open **Admin > Invites**.
2. Optional: enter their **Email**. Then only that address can use the invite. Leave it empty
   for "any email".
3. Pick the **Role**:
   - **member** for family members;
   - **admin** only for people who should manage the server too.
4. Set **Valid for (days)** and press **Create invite link**.
5. **Copy the link now.** For security it is shown only once. Send it to the person (a chat
   message is fine). They must open it from your LAN or Tailscale.
6. They open the link, choose a name and a password (at least 10 characters), and are signed
   in. If Google sign-in is on, they can press **Accept with Google** instead
   (see [../google-oauth.md](../google-oauth.md)).

**Check it worked:** in **Admin > Invites** the status changes from **Open** to **Used**, and
the person appears under **Admin > Users**.

*Why an invite link and not open sign-up?* Nexus holds private data. Only people you chose can
get an account. Each link works once and expires.

## 2. Share something

1. Open the module you want to share, for example **Shopping**.
2. Press **Share** (top of the page; only the owner sees it).
3. **Add a person…**, pick who, pick **View only** or **Can edit**, press **Add**.

| Permission | They can |
|---|---|
| **View only** | Look. No buttons that change anything are shown. |
| **Can edit** | Do everyday changes, such as ticking items, adding events or switching lights. |

Some actions stay with the **owner** even with **Can edit**, because they involve credentials:
connecting accounts (Google, bank logins, the Home Assistant token), changing who it is shared
with, and locking or unlocking smart locks.

## 3. Change or stop sharing

- **Change the permission:** open the module > **Share**, and change the permission next to
  the person.
- **Stop sharing:** open the module > **Share** > **Remove** next to the person. They lose
  access at once. Widgets for it in their spaces show "no access".

## 4. Roles and accounts (admin)

- **Admin > Users** lists everyone. You can change a role or delete a user.
- **Deleting a user** asks for your password and permanently deletes their account and their
  data.
- There must always be at least one admin, and you cannot delete yourself.
- **Lost phone for two-step sign-in:** **Turn off two-step** next to the person (needs your
  password) lets them sign in with their password again. See [two-factor.md](two-factor.md).
- **Forgotten password:** there is no "reset by e-mail". Delete the account and send a new
  invite, or, if they can still sign in, they change it themselves.

## 5. The audit log (admin)

**Admin > Audit log** shows who did what and from which address:
- sign-ins and failed sign-ins;
- invites and shares;
- connecting accounts;
- container and app actions.

Look at it after anything unusual.

## Troubleshooting

| Problem | Fix |
|---|---|
| The invite link says it is invalid | It was already used, expired, or revoked. Create a new one. |
| "This invite is for another email" | The invite was made for a specific address. Create one without an email, or with theirs. |
| They don't see what you shared | They should open their **home page** (Shared with me). Check the share is still listed under **Share**. |
| A shared calendar says "the owner has not connected this yet" | The owner has to connect Google first; guests use the owner's connection. |
