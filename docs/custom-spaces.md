# Custom spaces

A **space** is a dashboard you build yourself. You choose widgets (a shopping list, today's agenda, a room in your house, the printer, your calorie count, server health) and arrange them on a grid. You can have as many spaces as you like, for example "Kitchen wall", "Work", "Server".

Spaces are **private**: only you can see your spaces. What a widget *shows* may come from somebody else (see "Shared widgets" below).

The Android app shows the same spaces. Nexus stores each layout on the server as a small JSON document, and the website and the app both draw it from that one document.

## Building a space

1. Open **Spaces** in the menu and type a name under "New space", then press Create.
2. Press **Edit** on the space. The editor shows the real grid with live widgets inside.
3. Press **Add widget**, pick a type, then pick *whose* data it should show (yours, or one that was shared with you). For a smart-home room or device you also pick the room or device.
4. Arrange it:
   - **Drag** the handle in the top corner of a widget to move it. Drag the small corner at the bottom to resize it. Everything snaps to the grid.
   - Or select a widget and use the **buttons** (move, wider, narrower, taller, shorter), or the **arrow keys** (hold Shift to resize).
   - Widgets cannot overlap and cannot leave the grid. The editor simply refuses those moves.
5. Select a widget to change its **title** and its settings (for example how many days the agenda shows).
6. Choose **4, 8 or 12 columns** for wide screens. Fewer columns means bigger widgets.
7. **Preview** shows how the space looks on a normal screen. **Save** stores a new version.

Phones always show the widgets **in one column, in reading order**: top to bottom, and within the same row from the start side to the end side (left to right in English, right to left in Hebrew). So the order you see on the wide grid is the order you scroll through on a phone.

### Viewing

Open a space from the list or from the home page. All widgets load with a single request and refresh every 30 seconds while the page is visible. Each widget has a small link icon to its full page (for example the full shopping list). If you have *edit* permission on the underlying module you can do the main action right in the widget: tick a shopping item, switch a light on or off.

## Shared widgets

When someone shares a module with you (for example their shopping list or their home), you can put a widget for it in your own space. The widget always shows **their** current data and respects what they allowed:

- **View** permission: you see the data, controls are disabled.
- **Edit** permission: you can also use the main action (tick an item, toggle a device).

Access is checked **every time the widget loads**, not only when you build the space. If the owner removes the share, the widget does not break the space: it turns into a grey card saying **"No access"**. The rest of the space keeps working. To get rid of it, edit the space and remove that widget. When you save, the server refuses a layout that still contains something you cannot use, so a revoked widget has to be removed before the next save (renaming or reordering spaces still works).

One widget failing (for example Home Assistant is switched off) shows "Not available right now" on that widget only; it retries by itself.

## Versions and restore

Every save creates a new numbered **version**; older versions are kept. In the editor, "Version history" lists them. **Restore this version** takes that old layout and saves it as a *new* version, so nothing is ever deleted and you can always go forward again.

If you edit the same space in two places (say the website and the phone) and the other one saves first, your save is refused politely: "Someone saved a newer version". Reload the latest version and make your change again. This protects you from silently overwriting each other's work.

## The layout format

The layout is a JSON document defined in `contracts/layout.schema.json` (the website, the Android app and the server all use that file). A small example:

```json
{
  "schemaVersion": 1,
  "columns": 12,
  "blocks": [
    { "id": "title", "type": "heading", "grid": { "x": 0, "y": 0, "w": 12, "h": 1 }, "config": { "text": "Home" } },
    {
      "id": "shop",
      "type": "shopping.list",
      "title": "Groceries",
      "grid": { "x": 0, "y": 1, "w": 6, "h": 4 },
      "source": { "instanceId": "0b6f3c9e-6f0e-4a54-9d57-2f6b3a2f8f10" },
      "config": { "showChecked": false }
    },
    {
      "id": "agenda",
      "type": "calendar.agenda",
      "grid": { "x": 6, "y": 1, "w": 6, "h": 4 },
      "source": { "instanceId": "5c1d0e3a-2b7a-4a43-8a8e-6d7c9a5f2c11" },
      "config": { "days": 3 }
    }
  ]
}
```

Field by field:

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Always `1` for now. |
| `columns` | Width of the grid on wide screens: `4`, `8` or `12`. |
| `blocks` | The widgets, at most 60. |
| `id` | A name for the block, unique inside the layout (letters, digits, `_`, `-`, up to 40). |
| `type` | The kind of widget (see below). An app that does not know a type shows an "Unsupported widget" card instead of failing. |
| `title` | Optional custom title (up to 80 characters). Without it the widget uses its default name. |
| `grid.x` | Column where the block starts, counted from the **start edge** (0 is the first column; right-to-left languages mirror it automatically). |
| `grid.y` | Row where it starts (0 is the top). |
| `grid.w` / `grid.h` | Width in columns (1 to 12) and height in rows (1 to 12). `x + w` must not exceed `columns`. |
| `source.instanceId` | Which module instance to read: yours or one shared with you. The server checks access on every read. |
| `config` | Settings that depend on the type. |

Rules checked by the server: ids are unique, every block fits inside the columns, blocks do not overlap, `source` is an instance you can read **and** belongs to the right module, and `server.stats` (and a `brief` of the `server` module) is for admins only.

## Widget types

Each widget's data is what `POST /api/v1/widgets/data` returns for it: `{ "type": ..., "permission": "owner|view|edit", "data": ... }`, or `{ "type": ..., "error": "not_found" | "unavailable" | "unsupported" }`. A `not_found` means "no access" (or the target is gone).

| Type | Module | Config | Data |
| --- | --- | --- | --- |
| `heading` | none | `text` (1 to 120 characters, required) | `{}` (the text comes from the layout) |
| `shopping.list` | shopping | `showChecked` (show items already in the cart, default false) | `{ categories, items }` as in the Shopping module; items have `state` `needed`, `in_cart` or `off` |
| `calendar.agenda` | calendar | `days` (1 to 14, default 3) | `{ events: [...] }` for today and the following days, from the calendars the owner selected |
| `tasks.list` | tasks | `taskListId`, `showCompleted` | Not available yet: shows "Not available" until Google Tasks arrives |
| `smartHome.room` | smartHome | `roomId` (required) | The room: `{ id, name, entities: [...] }` |
| `smartHome.entity` | smartHome | `entityId` such as `light.kitchen` (required) | The device: `{ entityId, domain, name, state, attributes, actions }` |
| `printer.status` | printer | `showCamera` (default false) | The printer status, as in the Printer module |
| `nutrition.today` | nutrition | none | see below |
| `finance.summary` | finance | none | see below |
| `server.stats` | none (the host) | none | see below. Admins only |
| `brief` | the module in `config.module` (none for `server`) | `module`: `calendar`, `tasks`, `server`, `shopping`, `finance`, `nutrition` or `printer` (required) | The module's brief, the same card as on the home page. See [Module briefs](briefs.md). `source` is required except for `server`, which is admins only |

### `nutrition.today` data

```ts
{
  day: string;                 // "2026-12-02", the day in Israel
  totals: { calories: number; protein: number; carbs: number; fat: number };  // eaten so far today
  goals: { calories: number | null; protein: number | null; carbs: number | null; fat: number | null } | null;  // null until goals are set
}
```

### `finance.summary` data

```ts
{
  balances: {                  // one entry per account kind and currency
    kind: "bank" | "card" | "investment";
    currency: string;          // "ILS"
    total: number;             // sum of the balances (accounts without a balance count as 0)
    accounts: number;          // how many accounts
  }[];
  month: {                     // the current calendar month in Israel, shekels only
    month: string;             // "2026-12"
    cardSpending: number;      // spent on credit cards
    bankIncome: number;        // money in to bank accounts
    bankExpenses: number;      // money out of bank accounts
  };
  balancesAt: string | null;   // newest balance reading, ISO date-time
}
```

Card spending and bank expenses are kept apart on purpose: paying the card bill from the bank would otherwise be counted twice.

### `server.stats` data

```ts
{
  sampledAt: string | null;    // when the background service last measured; null before the first sample
  cpuPct: number | null;
  cpuCount: number | null;
  memUsed: number | null;      // bytes
  memTotal: number | null;     // bytes
  load1: number | null;
  tempC: number | null;
  uptimeS: number | null;
  disks: { label: string; total: number; used: number }[];   // bytes
  containers: { total: number; running: number; unhealthy: number; restarting: number } | null;  // null if Docker is unreachable
}
```

A member who somehow sends a `server.stats` block (or a `brief` block with `module: "server"`) gets `not_found`, and the server refuses to save a layout containing one.

## Notes for operators

- Layout JSON lives in the table `space_versions` (one row per save); `spaces` holds the name, order and the current version number.
- The API is under `/api/v1/spaces` and `/api/v1/widgets/data`; see `contracts/openapi.yaml` (tag `spaces`).
- Saving needs the current version number (`baseVersion`). A save with an old number answers `409 version_conflict`. A save with unchanged layout only renames or reorders and does not create a version.
