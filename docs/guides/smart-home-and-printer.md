# Smart home and 3D printer: the first 10 minutes

**Goal:** see your Home Assistant devices by room in Nexus, and your Bambu Lab A1 printer's
status.

**You need:**
- Home Assistant reachable from the Nexus server.
- For the printer, the community **Bambu Lab** integration (`ha-bambulab`) installed in Home
  Assistant.

Nexus never changes Home Assistant or printer settings. It reads states, and runs a short list
of safe actions on devices: lights, switches, covers, climate, scenes.

## 1. Connect Home Assistant (about 3 minutes)

1. In Home Assistant: your **Profile > Security** tab > **Long-lived access tokens** >
   **Create token**. Name it *Nexus* and copy it. It is shown only once.
2. In Nexus: **Smart home**. In **Home Assistant address**, enter the address you use to open
   Home Assistant, with the port and no path (e.g. `http://192.0.2.20:8123`).
3. Paste the token into **Long-lived access token** and press **Test and connect**.

**Check it worked:** your areas from Home Assistant appear as rooms with their devices.
Switching a light in Home Assistant updates Nexus within a second or two (live updates).

*Where does the token go?* It is stored encrypted on your server (`APP_ENCRYPTION_KEY`), and
only the Nexus server talks to Home Assistant. Browsers and the phone app never see the token.
To revoke it, delete the token in Home Assistant.

More detail, including what Nexus reads, what it never changes, and troubleshooting:
[../integrations/home-assistant.md](../integrations/home-assistant.md).

## 2. See the printer (about 5 minutes)

1. Install **Bambu Lab** (`ha-bambulab`) in Home Assistant (through HACS) and add your A1 there.
   This is a Home Assistant change you do yourself; Nexus does not do it.
2. In Nexus: **3D printer** > **Find printer**. Nexus searches your Home Assistant (the
   connection from step 1) for Bambu printers.
3. Under **Pick your printer**, choose yours and press **Use this printer**.
   - If it says *"No Bambu printer found"*, the integration isn't installed or set up in Home
     Assistant yet.
   - If it says *"Home Assistant is not connected"*, do step 1 first.

**Check it worked:** state, progress, temperatures and the AMS lite trays are shown, plus a
camera snapshot if the integration provides one.

**Pause, resume and stop** only appear when the printer really offers them. In the A1's default
mode they don't, and that is expected: Nexus shows *"Control needs LAN Only + Developer Mode on
the printer"* instead of a button that would fail. How to enable full control (and its trade-offs) is in
[../integrations/bambu.md](../integrations/bambu.md).

## 3. Share and put them on a space

- **Share** on the Smart home or 3D printer page lets a family member see (**View only**) or
  use (**Can edit**) them. Locks stay owner-only. See [sharing.md](sharing.md).
- Add **Room**, **Device** or **3D printer** widgets to a space:
  [custom-spaces-tutorial.md](custom-spaces-tutorial.md).
