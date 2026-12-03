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
  to the architect; until it exists it may live in `globals.css` with a comment (today:
  `--danger-fg`).
- **Android** reads the same JSON file and generates its Kotlin theme from it (ADR-012), so a
  value changed here changes both clients.

## How dark mode is chosen (ADR-013)

- `user.theme` is `light`, `dark` or `system`; signed-out visitors always follow `system`.
- `next-themes` runs with `attribute="data-theme"` (and keeps the CSP nonce). The root layout
  renders the signed-in user's explicit choice onto `<html>` on the server, so there is no
  flash; for `system` the next-themes inline script resolves the OS setting before paint.
- The Tailwind `dark:` variant is `[data-theme="dark"]`.
- The theme button in the app shell applies the change at once and saves it with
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
