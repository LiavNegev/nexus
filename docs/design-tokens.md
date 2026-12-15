# Design tokens, dark mode and languages

## Where the tokens live (ADR-012)

`contracts/design-tokens.json` is the only source for colours (light and dark), radii, spacing
and type. It is architect-owned; a redesign changes only this file.

- **Web:** `node scripts/tokens-css.mjs` (`pnpm tokens`) writes `apps/web/src/app/tokens.css`:
  light colours on `:root`, dark colours on `:root[data-theme="dark"]`, plus `color-scheme`.
  Radii, spacing and type are emitted as `--token-radius-*`, `--token-space-*`,
  `--token-font-size-*` and so on (prefixed so they never clash with Tailwind's own theme
  variables). `globals.css` imports `tokens.css`; its Tailwind `@theme inline` block maps
  `--color-*` to those variables, so `bg-surface`, `text-muted`, `border-border` ... follow the theme.
- **Never edit `tokens.css` by hand.** `pnpm tokens:check` fails when it is stale; it is part of
  `pnpm contract:check`, so CI catches a forgotten `pnpm tokens`.
- A colour that is not in the token file must not be hard-coded in a component. Propose a token
  to the architect; until it exists it may live in `globals.css` with a comment.
- **Android** reads the same JSON file and generates its Kotlin theme from it (ADR-012), so a
  value changed here changes both clients.

## The Liav Lab palette: what each colour means (ADR-019)

The source brief is [design/redesign-brief.md](design/redesign-brief.md); the contrast figures
there are checked again when tokens change. One colour, one meaning:

| Token | Means | Examples |
|---|---|---|
| `accent` (Lab Orange `#FF6B1A` in both themes) | **"Orange is the spark":** only the current selection, the main action on a screen, and things that are live or need attention | current menu item (soft orange row + 3px bar on the start edge), primary buttons, unread count, focus ring, a print in progress, "update available" |
| `accent-soft` + `accent-soft-fg` | selected chips and rows | chosen category, current version |
| `accent-hover` | hover of orange things | primary button hover (spark `#FF9A4D`) |
| `accent-pressed` | orange while pressed | primary button `:active` (ember `#C2410C`) |
| `accent-ink` | orange used as **text, icon or thin line** on a non-orange background | "live" labels, active nav icon, update-available icon. Ember on light, lab orange on dark |
| `text` / `muted` / `border` / `surface-2` | everything else | links (text colour, underline on hover, chevron), segmented controls (gray thumb), chart lines (text colour, 8% area), meters (gray) |
| `success` | OK, running, income | LED of a running container, income bars, gains |
| `warning` | needs a look | meters from 80%, temperature from 75 °C |
| `danger` | real failures only, always with a glyph (▼, −, alert icon) | down container, meters from 90%, losses |

Rules that go with it:
- Colour is never the only signal: an LED always has a text label; money down has a sign or ▼.
- **Numbers** (metrics, times, sizes, amounts) use `font-mono tabular-nums` (JetBrains Mono,
  loaded with `next/font` at build time and served by the panel itself; Hebrew letters and ₪
  inside a number fall back to Heebo). On Android: `NexusNumbers`.
- **Money:** only `formatMoney` / `useMoney` and `<Money>` from `apps/web/src/lib/money.tsx`.
  `exact` (2 decimals) for the net-worth figure, balances, single transactions and tooltips;
  `whole` for summaries, changes, axes and widgets.
- **Status LEDs:** `<Led>` in `components/ui.tsx`: glowing dot for OK/live/warning/danger, hollow
  ring for stopped. Only things that are working right now pulse, and never with reduced motion.
- **Server meters:** `<SegmentedMeter>` (20 blocks).
- The brand lockup (`components/brand-lockup.tsx`: tile + live `NEXUS` text, plus `BY LIAV LAB` in
  the hero size) appears in the side menu, the phone top bar and above the auth forms. It is
  always `dir="ltr"`.
- With `prefers-reduced-motion: reduce`, `globals.css` turns off every transition and animation.

### Round 2 additions (ADR-019a, [design/redesign-brief-2.md](design/redesign-brief-2.md))
- **Calendar colours.** Google's `colorId` stays the stored value (colour-coding done in Google
  keeps working both ways); `event-1` … `event-11` say how each is drawn, light and dark. An event
  without a colorId takes its calendar's colour, matched to the nearest Nexus colour by hue
  (`nearestColorId` in `calendar/event-colors.ts`); grays and unknowns are graphite (`event-8`).
  Chips: 14% tint over `surface` (22% on hover), a 3px bar in the full colour, normal text colour.
- **Radii.** `rounded-sm/md/lg/xl` = the tokens 6/10/16/20px. Cards use the `card` utility
  (20px, border at 70%, a faint top highlight); segmented controls are pills (`rounded-full`).
- **Cursor glow.** Add `glow` to interactive surfaces (buttons, nav items, segmented controls,
  link cards, calendar chips, chart cards). `components/glow-tracker.tsx` (mounted once) sets
  `--mx/--my` on the hovered element; the light itself is CSS (`globals.css`). Only on devices with
  a real pointer; keyboard focus shows it centred; touch gets a static glow while pressed.
- **Finance charts** (`curve="smooth"`): orange line with a soft glow, orange fade to 0, dashed
  grid at 60%; straight-line charts (server) keep the text-colour line.

## How dark mode is chosen (ADR-013)

- `user.theme` is `light`, `dark` or `system`; signed-out visitors always follow `system`.
- `next-themes` runs with `attribute="data-theme"` (and keeps the CSP nonce). The root layout
  renders the signed-in user's explicit choice onto `<html>` on the server, so there is no
  flash; for `system` the next-themes inline script resolves the OS setting before paint.
- The Tailwind `dark:` variant is `[data-theme="dark"]`.
- The theme button in the top bar (cycles System, Light, Dark) applies the change at once and saves it with
  `PATCH /api/v1/me {theme}`. `ThemeSync` makes the saved value win over the copy next-themes
  keeps in localStorage (for example after changing it on another device).
- Pure helpers (`apps/web/src/lib/theme.ts`, `resolveLocale` in `src/i18n/config.ts`) hold the
  rules and are unit tested.

## Languages

- Hebrew (default, RTL) and English (LTR). The signed-in user's `user.locale` decides; the
  `panel_locale` cookie is the fallback before sign-in; then Hebrew. The language button saves
  with `PATCH /api/v1/me {locale}`, which also sets the cookie. `<html lang dir>` follow the
  locale.
- **Adding a string:** add the key to both `packages/core/messages/he.json` and `en.json`
  (same key, same ICU placeholders; only add, keep the order), then use `t("namespace.key")`.
  Never put user-visible text in JSX, `aria-label`, `title`, `placeholder` or `alt`.
- **`pnpm i18n:check`** verifies the two files have the same keys and placeholders, and flags
  hard-coded text in `.tsx` files. Brand names and units are allowed in
  `scripts/i18n-allowlist.mjs`; so are the few listed exceptions that are waiting for follow-up.
- **RTL rules:** use logical CSS only: `ms-/me-/ps-/pe-/start-/end-/text-start/text-end/
  border-s/border-e/rounded-s/rounded-e`, never `ml-/mr-/pl-/pr-/left-/right-`, and no inline
  `marginLeft`, `paddingRight`, `left`, `right`. ESLint (`local/logical-css`) enforces this.
  Genuinely physical things (a chart's left-to-right time axis) get an
  `eslint-disable-next-line` with the reason. Mirror directional icons with `rtl:-scale-x-100`.
- Dates and numbers use `Intl` with the active locale, never a fixed `he-IL`/`en-US`.


## Brand pass: buttons, orange text, type scale

**Orange buttons are solid in both themes:** `accent` `#FF6B1A` with `accent-fg` `#0D0D0D`
(6.82:1), hover `accent-hover` `#FF9A4D` (9.24:1), pressed `accent-pressed` `#C2410C` (3.75:1 with
the dark text; accepted because it is a momentary state, same as the brief's 3:1 for large UI
state changes). Use `Button` or the `btn-primary` class (`globals.css`) for anything that looks
like a primary button, including links. Disabled is a real state: `surface-2` background, `muted`
text, 1px border, no glow, `cursor-not-allowed`. Never fade the orange with opacity.

**Orange as text:** `#FF6B1A` on white is only 2.85:1, so text, icons and thin lines use
`text-accent-ink` / `stroke-accent-ink` / `border-accent-ink`: ember `#C2410C` on light (5.18:1 on
white, 4.71:1 on `bg`, 4.39:1 on `accent-soft`), lab orange on dark (6.82:1 on `bg`, 6.11:1 on
`surface`, 5.44:1 on `surface-2`). Fills, focus rings and chart strokes stay `accent`.

**Type scale** (utility classes in `globals.css`; display face = Space Grotesk 700 for Latin with
Heebo as the Hebrew fallback, numbers JetBrains Mono):

| Class | Use |
|---|---|
| `type-page-title` | the page `<h1>`: 1.5rem on phones, 1.75rem/2rem from 48rem, display 700 |
| `type-card-title` | a card heading: 1rem display 700 |
| `type-kpi` | a big number: 2rem mono, tabular, 700 |
| `type-label` | small caption: 0.75rem, medium, `muted` (no uppercase, Hebrew has no case) |

**Charts:** the main series is `accent` (lab orange) in both themes, grid lines `border`, axis
labels `muted`, secondary series `muted` gray.
