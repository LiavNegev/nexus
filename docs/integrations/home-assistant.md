# Home Assistant in Nexus

Nexus can show the rooms and devices of your Home Assistant (HA) and run a short list of safe
actions: turn lights and switches on or off, dim a light, move shutters, set the air
conditioner, run a scene, start the vacuum. Nexus talks to HA over your home network, from the
Nexus server. Your phone or browser never talks to HA directly and never sees the access token.

## What Nexus reads and does

**Reads**
- Every device ("entity") and its current state, so the tiles are always up to date.
- Your *areas* (Settings, then Areas in HA). Each area becomes a room in Nexus. A device takes the
  area of the entity, or else the area of the device it belongs to. Devices with no area appear
  under "Unassigned".

**Does** (only when a person with edit access presses a button)
- lights, switches, fans: on, off, brightness
- covers (shutters, blinds): open, close, stop, set position
- climate (air conditioner): target temperature, mode
- media players: on, off, play/pause
- vacuum: start, return to dock
- scenes, scripts, buttons: run
- locks: lock, unlock. **Only the owner** of the Nexus home can do this; people you share with
  can never operate locks.

**Shown but never controlled:** sensors and binary sensors (temperature, doors, motion...).

**Not shown at all:** people, device trackers (who is home and where), updates, zones, sun,
automations, and anything you hid or disabled in HA. Diagnostic and configuration entities are
skipped too, to keep the screen clean.

## What Nexus never changes in HA

Nexus does not create, edit or delete anything in HA: not areas, devices, entities, automations,
integrations, users or settings. Renaming, hiding or reordering rooms in Nexus only changes how
Nexus displays them; it is stored in the Nexus database. The only things sent to HA are the
actions listed above, as normal service calls, exactly as if you pressed the button in HA.

## Connecting

1. In HA open your **Profile** (your name at the bottom of the sidebar), then the **Security** tab.
2. Scroll to **Long-lived access tokens** and press **Create token**. Name it `Nexus`.
3. Copy the token. HA shows it only once.
4. In Nexus open **Smart home**. Enter the HA address, for example `http://192.168.1.10:8123`
   (the address you use to open HA, with the port, no path), paste the token and press **Test and
   connect**.

Nexus first tests the address and token. If the test fails nothing is saved. Once connected you will
see your rooms.

Tip: create a separate token for Nexus. If you ever want to cut Nexus off, delete that token in HA.

## Sharing

You can share your smart home with another Nexus user as *view* (they see rooms and states, no
buttons) or *edit* (they can run actions, and rename/hide/reorder rooms). Locks always stay
owner-only. Only the owner can connect or disconnect HA.

## Troubleshooting

| What you see | Meaning and fix |
|---|---|
| "Could not reach Home Assistant at this address" | Wrong address or port, HA is off, or the Nexus server cannot reach it. Open the same address from the Nexus server. Use `http://` unless HA really has HTTPS. |
| "Home Assistant rejected this token" | The token was copied incompletely, or deleted in HA. Create a new one. |
| "No rooms in Home Assistant" | HA has no areas yet, or no visible devices in them. Create areas in HA. |
| A device is missing | It is hidden or disabled in HA, is of a type Nexus does not show, or is a diagnostic entity. |
| A device is under "Unassigned" | Give it (or its device) an area in HA. |
| Tiles do not update live | Nexus keeps one live connection to HA and reconnects by itself (waiting up to a minute between attempts). Reload the page. |
| A button does nothing / "The action failed" | HA refused or the device is unavailable. Try the same action in HA. |
| It worked, then "rejected the token" | The token was deleted or HA was restored from an old backup. Create a new token and connect again. |

## Security

- The token is encrypted (AES-256-GCM) with the server key `APP_ENCRYPTION_KEY` before it is stored.
  It is never sent to a browser, shown again, written to logs, or included in error messages.
- The address (not secret) is stored in the module settings. Only the owner can change it.
- Nexus sends the token only to the exact address you entered, and does not follow redirects.
- Nexus is for your LAN or VPN only. Do not expose it, or HA through it, to the internet.
- Disconnecting deletes the stored token. Also delete the token inside HA to fully revoke it.

## For developers

Code: `packages/core/src/home-assistant/` (client, mapping, store, live connection), routes in
`apps/web/src/app/api/v1/smart-home/`, the shared live connection in `apps/web/src/lib/ha-hub.ts`.
Other modules (the 3D printer) read HA through `getHomeAssistantForOwner(db, ownerId)` from
`@panel/core/home-assistant/store`. Tests run against an in-process fake HA
(`fake-ha.testutil.ts`); the database-backed tests need `TEST_DATABASE_URL`.
