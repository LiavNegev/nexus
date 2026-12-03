# Nexus redesign brief: Liav Lab palette

Hand this to Claude Code working in the `nexus` repo. All contrast figures are WCAG 2.x ratios computed from the hex values below.

## Ground rules

- **Tokens first.** Colors come only from `contracts/design-tokens.json` → `pnpm tokens` → `apps/web/src/app/tokens.css` (and the Android theme). Change that file and regenerate. Do not hard-code hex values in components. Run `pnpm tokens:check` before committing.
- Keep logical CSS (`ms-/me-/start/end`) and RTL as they are.
- **The principle: "Orange is the spark."** Orange marks only three things: (1) the current selection, (2) the primary action on a screen, (3) things that are live or need attention (unread count, focus ring). Everything else is gray. Aim for about 60% black, 30% grays, and 10% orange on any screen.

## 1. New token values (`contracts/design-tokens.json`)

### Dark (main appearance)

| token | value | role | contrast |
|---|---|---|---|
| bg | `#0D0D0D` | Lab Black, page background | |
| surface | `#1A1A1A` | Charcoal, cards | 1.12:1 vs bg, so cards need a border |
| surface-2 | `#242426` | added in-between step: hover, segmented-control track, input fill | |
| border | `#3A3A3C` | Graphite: card borders, dividers, track of progress bars | |
| text | `#D4D4D8` | Silver | 11.8:1 on surface, 13.2:1 on bg |
| muted | `#8E8E93` | Steel: labels, secondary text | 5.3:1 on surface, 4.75:1 on surface-2. **Never put it on Graphite (3.48:1)** |
| accent | `#FF6B1A` | Lab Orange | 6.1:1 on surface, 6.8:1 on bg |
| accent-fg | `#0D0D0D` | text on orange | 6.8:1. **Never white on orange (2.85:1, fails)** |
| accent-soft | `#2A1A10` | selected-row / selected-nav background | orange text on it 5.9:1, Silver 11.3:1 |
| accent-hover *(new)* | `#FF9A4D` | Spark: hover/pressed highlight of orange elements | 8.3:1 on surface |
| success *(new)* | `#4ADE80` | "OK / running / income" | 10.0:1 on surface |
| warning | `#FACC15` | yellow, kept clearly apart from orange | 11.4:1 |
| danger | `#FF4D6A` | rose-red, pulled away from orange's hue | 5.4:1 on surface; `#0D0D0D` on it 6.0:1 |
| danger-fg | `#0D0D0D` | | |
| carbs | `#38BDF8` | was orange, which now collides with the accent | 8.1:1 |
| protein | `#4ADE80` | | |
| fat | `#A78BFA` | | 6.4:1 |

Ember `#C2410C` is **not for text in dark mode** (3.4:1 on Charcoal). Use it only for pressed fills and shadows, or as the light-mode accent below.

Recompute the `-soft` tokens to match: warning-soft `#2E2608`, danger-soft `#3A1219`, plus a new `success-soft` `#10291A`.

### Light (must still exist: the app follows the system appearance)

| token | value | note |
|---|---|---|
| bg | `#F4F4F5` | |
| surface | `#FFFFFF` | |
| surface-2 | `#E9E9EB` | |
| border | `#D4D4D8` | Silver becomes the border in light mode |
| text | `#1A1A1A` | 15.8:1 |
| muted | `#5D5D63` | 6.5:1 on white, 5.4:1 on surface-2 |
| accent | `#C2410C` | **Ember is the light-mode accent**: 5.2:1 on white. Lab Orange on white is only 2.85:1, so it fails |
| accent-fg | `#FFFFFF` | 5.2:1 on Ember |
| accent-soft | `#FFE8D9` | text on it must be `#9A3412` (6.2:1). Ember on it is 4.39:1, too low for small text |
| success | `#15803D` | 5.0:1 |
| warning | `#A16207` | 4.9:1 |
| danger | `#BE123C` | 6.3:1 |
| carbs / protein / fat | `#0369A1` / `#15803D` / `#7C3AED` | |

Add `success` and `accent-hover` to `globals.css` `@theme inline` and to `scripts/tokens-css.mjs`, whatever the generator needs.

## 2. One color = one meaning (currently teal means link, active, OK, chart, and selected all at once)

| Meaning | Before | After |
|---|---|---|
| Current nav item | teal fill + teal border | `bg-accent-soft`, orange icon + label, and a **3px orange bar on the start edge** (right side in RTL). No full border |
| Text links ("לכל ההתראות", "לרשימה", "ליומן") | teal | `text-text` with an underline on hover plus a chevron (`ChevronLeft` in RTL). Not orange |
| Status OK ("פעיל", running service dot) | teal | `success` dot **plus the text label**, always both |
| Selected segment (24 שעות / 3 חודשים) | teal tint | `bg-surface-2` thumb + `text-text` font-medium. Track `border`. No orange |
| Chart line / area | teal | single-series chart: `text` (Silver) line, area fill Silver at 8% opacity. Orange only for the hovered point and crosshair |
| Progress / meter bars | teal | `muted` fill normally, `warning` at ≥80%, `danger` at ≥90%, with the percent shown as text |
| Unread notification badge | red | **orange** with `accent-fg` text (an unread count is attention, not an error). Red is reserved for real failures |
| Errors, down services, negative money | red | `danger` + glyph (▼, −, or an alert icon). Never color alone |

## 3. Layout & content fixes

1. **Home → remove the "מודולים" grid.** It repeats the sidebar 1:1, and every card says "פעיל". Replace it with nothing, or with glanceable values per module (tasks due today, today's spend, the 3D printer's job state). If a module status is kept, show the badge only when it is *not* active (disabled / error).
2. **Sidebar grouping (12 flat items).** Split it into 3 titled groups with small `muted` uppercase-style headers:
   - **חיים:** יומן, משימות, כספים, תזונה, קניות
   - **בית ומעבדה:** שרת, אפליקציות, בית חכם, מדפסת תלת-ממד
   - **מערכת:** מרחבים, ניהול

   "בית" stays on top, ungrouped.
3. **"בית" and "מרחבים" use the same grid icon.** Give "מרחבים" a different one, e.g. `Boxes` or `LayoutPanelLeft`.
4. **Header:** move Sign out, language, and theme into a menu on the account icon. Keep only Notifications and Account in the bar. Sign out should not sit as a one-click icon next to everyday controls.
5. **Money formatting is inconsistent** (`6,352.35₪`, `₪ 40,326`, `-14,092 ₪`). Use one helper: `new Intl.NumberFormat(locale, { style: "currency", currency: "ILS" })` everywhere. Use the same decimals rule in each context (cents in the net-worth hero, none in summaries).
6. **Range controls:** use the same set and wording on every chart on a page. "חודש" vs "החודש" differ between two charts on the finances page, and one has "הכל" while the other doesn't.
7. **Finance curves:** `net-worth.tsx:144` and `cash-flow.tsx:188` use `curve="smooth"`. A balance changes in jumps at transactions, so use `curve="step"` for net worth. That tells the truth about the data and removes the "wave" look.
8. **Server page:** the temperature card is the only one without a meter. Add one (e.g. 30–90°C scale with warning/danger thresholds) so the four stat cards share one structure.
9. **Chart axis text** is `text-[11px]` and the badge is `text-[10px]`. Raise the axes to 12px (`text-xs`). Keep the badge at 11px bold minimum.

## 4. The signature: make it look like *Liav Lab*, not a template

Swapping teal for orange on near-black on its own lands on another very common generated look ("near-black + one vermilion accent"). The palette is legitimate because it is the brand. The UI needs one element that belongs to a homelab:

- **Numbers in a mono utility face.** Every metric, time, size, and amount (CPU %, `6.7 GB`, `22:00`, `₪`) goes in a monospace with tabular figures, e.g. **JetBrains Mono** or **IBM Plex Mono** via `next/font`, as `--font-mono` → `font-mono tabular-nums`. Hebrew text stays in Heebo. This alone turns the panel into an instrument.
- **LED-style status.** Status dots become 8px "LEDs" with a faint glow (`box-shadow: 0 0 6px currentColor`) for running/OK. Use a hollow ring for stopped. With `prefers-reduced-motion: no-preference` only, a slow 2s pulse on things that are *actively working* (printer printing, a backup running). Nothing else animates.
- **Segmented meters on the server page.** CPU, RAM, temp, and disks become 20-segment bars (small rounded blocks with 2px gaps) instead of smooth pills, filled per the meter colors above. Keep the numeric value next to it.
- **Wordmark:** the sidebar title uses the "split on graphite" treatment once (e.g. `NEX` Silver + `US` orange, or the Liav Lab mark), and nowhere else.

Restraint: these are the only decorative moves. Cards stay flat (no gradients, no glow except the LEDs), radii stay as tokens define (`md` 10 / `lg` 16).

## 5. Quality floor (check before merging)

- Run every screen in light and dark, at 200% browser zoom, and at the phone layout (`< 48rem`).
- Focus ring: `outline 2px var(--accent)` (already in `globals.css`) → orange in dark (6.1:1), Ember in light (5.2:1). Verify it shows on every control.
- `prefers-reduced-motion` disables the LED pulse and chart transitions.
- `pnpm tokens:check && pnpm typecheck && pnpm lint && pnpm test`.

## Order of work

1. Tokens (section 1) + regenerate
2. Color meanings (section 2)
3. Layout & content (section 3)
4. Signature (section 4)
5. Quality floor (section 5)
