# How sharing works

This page explains the ideas behind sharing in Nexus, so you can reason about who can see what.
The step-by-step instructions are in [guides/sharing.md](guides/sharing.md). The decision itself
is ADR-022 in [PLAN.md](PLAN.md).

## The short version

Everybody has their own complete Nexus: their own shopping list, calendar, tasks, finances,
nutrition log, smart home and printer. Nothing is shared by default, not even with an admin.
When you want someone else to see or change a part of yours, you **share that part with that
person**. Nexus checks, on every single request, whether the person is allowed.

## The words

| Word | Meaning | Example |
|---|---|---|
| **Owner** | The person whose data it is. The owner can always do everything with it. | Dana, who owns the family calendar connection. |
| **Instance** | One owner's copy of one module. Every user has exactly one instance of each module, created automatically. | "Dana's shopping list", "Dana's calendar". |
| **Item** | One part inside an instance: a single calendar, or a single task list. Shopping and the smart home have no separate items. | The calendar "Family" inside Dana's calendar. |
| **Share** | A record: "this person may *view* or *edit* this instance (or this item)". | "Noam can edit Dana's calendar *Family*." |
| **Grantee** | The person a share gives access to. | Noam. |

A share is for **the whole instance** (everything in it, including calendars or lists created
later) or for **one item**. You can give the same person several item shares, for example
"Family" as edit and "Work" as view. If a person has both a whole share and an item share, they
get the stronger permission for that item.

## View and edit

| Permission | What the person can do |
|---|---|
| **View only** | Look. Buttons that change things are hidden, and the server refuses changes. |
| **Can edit** | Everyday changes: tick shopping items, add or move events, complete tasks, switch lights. |
| (owner) | Everything above, plus connecting accounts (Google, Home Assistant token), changing who it is shared with, and smart locks. These **never** pass to a grantee. |

With item shares the permission is **per item**: edit on calendar "Family" does not allow changing
events on calendar "Work".

## What can be shared, and what cannot

| Shareable | How |
|---|---|
| **Shopping list** | Whole list only. |
| **Smart home** | Whole smart home only. |
| **Calendar** | Everything, or one calendar. |
| **Tasks** | Everything, or one task list. |

**Not shareable: finances, nutrition and the 3D printer.** They contain bank balances, a health log
and a device you control, and the owner decided they stay private. They have no Share button, and
the server refuses to share them (`not_shareable`). A person's finance data stays visible to that
person only.

Shopping and the smart home are shared whole because they are one list and one connection; there
is nothing smaller to pick. Items of a calendar or task list come from the owner's own Google
connection, so tasks can only be shared after the owner connected Google.

## Where you see it

**Shared** in the main menu has two sections.

- **Shared with me**: cards grouped by kind (shopping lists, calendars, task lists, smart home).
  Each card shows what it is, "Shared by (owner)" and your permission, and opens the module on
  that share. A page opened this way shows **only what was shared with you**: with one calendar
  shared you see one calendar; with one task list shared you see one list.
- **Shared by me**: each share with the person, what you shared and the permission. You can change
  the permission or stop sharing (you are asked to confirm).

Shared shopping lists, task lists and calendars refresh by themselves while the page is open (every
10 seconds while the tab is visible), so changes by other people appear without reloading. The
smart home updates live. The home page cards ("briefs") also show shared things, labelled
"shared by (owner)"; for an item share the card counts and lists only the shared items.

## Stopping a share

Press **Stop sharing** (or **Remove** in the Share dialog), or lower the permission. It applies
**from the very next request**: Nexus does not remember earlier decisions. A person can also leave
a share they received. A person without access gets "not found", never "not allowed", so they
cannot even tell something exists.

## What the audit log shows

**Admin > Audit log** records every share action: **share.create**, **share.update** (also a
permission change) and **share.delete** (also when a person leaves). Each line says who did it,
when, from which address and what it was about: the module, the item (calendar or list id), the
person and the permission. Passwords, tokens and bank data are never written to it.

## How the server enforces it (for the curious)

1. Every request that touches a module goes through one function, `resolveAccess` in
   `packages/core/src/authz.ts`. It reads the `shares` table every time (no caching) and answers
   either "no access" or what the caller has: owner, or view/edit for everything and/or for specific
   items.
2. "No access" always becomes a 404. Modules that cannot be shared only ever open for the owner,
   even if a stray share row existed.
3. The module's data is stored under the **owner's** user id. After a successful check the code
   uses that id to read or write, so sharing never copies data.
4. For calendars and task lists, the stores then filter to the shared items and refuse writes on
   items the person may only view.
5. Every API route is wrapped in `withModule`, `withUser` or `withAdmin`; a test fails if a route
   forgets. Other tests prove that strangers, view-only grantees and revoked grantees are refused.
