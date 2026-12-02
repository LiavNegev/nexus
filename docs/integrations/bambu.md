# Bambu Lab A1 printer in Nexus

Nexus shows your Bambu Lab A1 Combo **through Home Assistant**. Nexus never talks to the
printer directly and **never changes any printer setting**. Everything below that changes
the printer or Home Assistant is something *you* do, if and when you want to.

## How it fits together
```
Bambu A1 ──(cloud or LAN)──▶ Home Assistant + "Bambu Lab" integration ──▶ Nexus (/printer)
```
The community integration **ha-bambulab** turns the printer into Home Assistant entities
(progress, temperatures, AMS trays, camera, buttons). Nexus reads those entities with the
Home Assistant token you already gave it (see `home-assistant.md`).

## What you get, depending on printer mode

Since firmware **A1 01.05.00.00**, Bambu Lab restricts third-party control. So:

| Printer mode | Status in Nexus (progress, temps, AMS, layers, time left) | Camera | Pause / resume / stop |
|---|---|---|---|
| Normal (cloud), Developer Mode **off** — your current setup | ✅ | ✅ (needs the printer's IP in the integration) | ❌ not offered |
| LAN Only + **Developer Mode on** | ✅ | ✅ | ✅ |

Nexus checks this automatically (a *capability check*): the control buttons appear only if
Home Assistant actually exposes working Pause/Resume/Stop entities for the printer.
Otherwise the printer page is status-only and says why.

## Step 1 — status only (recommended start, nothing changes on the printer)
1. In Home Assistant, install **HACS** if you don't have it (hacs.xyz).
2. HACS → search **"Bambu Lab"** → install → restart Home Assistant
   (needs Home Assistant 2025.1.1 or newer).
3. Settings → Devices & services → Add integration → **Bambu Lab** → choose
   **Bambu Cloud**, sign in with your Bambu account, and enter the printer's local IP
   (needed for the A1 camera).
4. In Nexus → Printer → **Find printer**, pick it. Done.

## Step 2 (optional) — full control: LAN Only + Developer Mode
Only do this if you want pause/resume/stop from Nexus. Trade-off:

- **You lose all Bambu cloud features**: the Bambu Handy app, remote monitoring, and
  printing from the cloud. Bambu Studio / OrcaSlicer still print over your LAN using the
  printer's access code.
- The printer then accepts unsigned local MQTT commands from anyone on your LAN who knows
  the **access code** (shown on the printer). Keep your LAN/VPN trusted and don't share the
  code. Nexus stays LAN/VPN-only.

Steps (exact menu labels vary with firmware — check on your printer's screen and Bambu's
wiki "LAN Only mode / Developer mode" article):
1. On the A1 screen open **Settings** (gear) → the network/WLAN page → turn on
   **LAN Only Mode**.
2. On the same page turn on **Developer Mode** (it appears once LAN Only Mode is on).
3. Note the **access code** and the printer's **serial number** (looks like
   `a1b2c3d4e5f6a1b2`, not `3DP-000-000`) and **IP address**.
4. In Home Assistant, remove the Bambu Lab integration entry and add it again choosing
   **LAN Mode** with serial, IP and access code.
5. In Nexus the Pause / Resume / Stop buttons appear automatically.

To undo: turn Developer Mode and LAN Only Mode off on the printer and re-add the
integration in cloud mode.

## What Nexus reads
Print status and stage, progress %, remaining time, current/total layer, nozzle and bed
temperature (current + target), AMS lite trays 1–4 (color, material, remaining), and the
camera snapshot (proxied by the server, so the Home Assistant token never reaches your
browser or phone).

## Sharing
The printer is a module instance like any other: you can share it **view** (status only)
or **edit** (may also pause/resume/stop, if the capability exists) with specific users.

## Troubleshooting
- *"No Bambu printer found in Home Assistant"*: the integration isn't installed or the
  printer entities are disabled.
- *Controls missing*: expected unless Developer Mode is on (see table).
- *Camera empty on A1*: add the printer's IP in the integration options.
