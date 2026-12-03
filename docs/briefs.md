# Module briefs

A **brief** is the small card a module shows on the home page: two or three numbers and a few
lines, so you can see how the house is doing without opening every page. The calendar card
("today and tomorrow") was the first one; every module with something to summarise now has one.
Decision record: ADR-020 in [PLAN.md](PLAN.md). The exact shape is in `contracts/openapi.yaml`
(schemas `Brief`, `BriefTile`; paths `/briefs` and `/briefs/{module}`).

## What each module shows

| Module | Figures | Lines | Notes |
| --- | --- | --- | --- |
| Calendar | events today | today and tomorrow, as before | not connected until Google is linked |
| Tasks | due today, overdue | up to 3 titles, overdue first | shares the Google connection of the calendar page |
| Server (admins only) | CPU %, memory %, fullest disk %, uptime | containers running and stopped | |
| Shopping | how many are still to buy | first 3 names, then "+N more" | items already in the cart are not counted |
| Finances | balance, spending this month | none | amounts are hidden until you tap them, see below |
| Nutrition | calories today, with a bar against your daily goal | which meals are logged | without a goal it is just the number |
| 3D printer | % done, time left | the job name | while idle it says "Idle" |
| Smart home, App store | none | none | plain link cards (they opt out of briefs) |

## Status: the light and the words

Every card ends with a small light and a text label (never colour alone):

- **All good** (green): data is fresh and nothing is wrong.
- **Needs attention** (yellow): something works but deserves a look. Examples: CPU, memory or the
  fullest disk is above 85%; a container is restarting, unhealthy or crashed; Docker cannot be
  reached; the printer is offline; one bank connection failed to sync but another worked.
- **Problem** (red): the card could not do its job. Examples: the printer's last print failed;
  every bank connection failed; the module could not be read at all (reason "Not available right now").
- **Not connected** (hollow ring): nothing is set up yet. The card says "Not connected yet" and has
  a **Set up** button. Tasks send you to the calendar page, because Google is connected there. If
  the module is shared with you, you only see a note: connecting accounts is the owner's job.

The reason next to the label comes from a fixed list (`briefs.reasons` in the translation files):
`not_connected`, `sync_failed`, `resource_high`, `container_down`, `unavailable`, `print_failed`,
`offline`. A broken integration never breaks the page: the server turns the failure into a status
and a reason, and every card loads on its own, so one slow module never holds the others up.

A "container is down" means restarting, unhealthy, or stopped with a real error. A container that
finished cleanly (like the one-shot `migrate`) or that you stopped on purpose is not counted.

## How often a card refreshes

Each brief tells the browser how often to ask again (`refreshSeconds`), and the browser only asks
while the tab is visible. When you come back to a hidden tab it refreshes at once.

| Module | Seconds |
| --- | --- |
| Server | 30 |
| 3D printer | 30 (15 while printing) |
| Shopping | 60 |
| Tasks, nutrition | 120 |
| Calendar | 300 |
| Finances | 600 |

Each card also says when its data was last updated ("Updated 2 minutes ago"). For the server that
is the last sample from the background service; for finances, the last successful bank sync. If
a refresh fails the card keeps the last numbers and shows "Could not refresh" with a retry.

## Privacy mode (finances)

The finance brief is marked `private`. Its amounts are blurred, and screen readers hear "Hidden"
instead of the numbers. Tap or click the card's figures (or focus them and press Enter or Space)
to show them; tap again to hide. This is **not remembered**: every time the page loads, they are
hidden again. It is a guard against someone glancing at your screen, not access control: the
numbers do reach your browser.

## Sharing

Briefs follow the same rules as everything else (ADR-003). You see your own modules first, then the
modules other people shared with you, each labelled **Shared by (name)** and showing that person's
data. If you ask for something you have no access to, the answer is "not found", the same as for
something that does not exist. System modules (server, app store) are for admins only; a member's
page does not list them and the server brief answers "not found".

## Adding a brief to a space

In the space editor choose **Add widget**, then **Module brief**, pick the module, and (except for
the server) pick whose instance to show: yours or one shared with you. It is the same card as on the
home page. In the layout JSON it looks like this (`source` is left out for `server`):

```json
{ "id": "b1", "type": "brief", "grid": { "x": 0, "y": 0, "w": 4, "h": 3 },
  "source": { "instanceId": "<uuid>" }, "config": { "module": "shopping" } }
```

Inside a space the cards refresh with the rest of the space (every 30 seconds).

## For developers

- Builders: `packages/core/src/briefs/` (one file per module; `getBrief`, `listBriefTiles`).
- API routes: `apps/web/src/app/api/v1/briefs/`.
- Card: `apps/web/src/components/briefs/` (`BriefView` draws; `BriefCard` fetches for the home page).
- Adding a module's brief: write a builder returning a `Brief`, register it in `briefs/index.ts`,
  add the module to `BRIEF_MODULES` (`spaces/grid.ts`), `briefs.<module>.figures.*` strings in both
  language files, and propose the contract change to the architect.
