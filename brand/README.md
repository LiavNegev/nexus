# Nexus brand kit

The Nexus logo (the "mark"), the app icons and the rules for using them. Everything here is generated from the SVG files in `brand/svg/`; never edit a PNG by hand.

## What is in here

| File | What it is for |
|---|---|
| `svg/nexus-mark.svg` | The transparent mark (silver and orange). Use on dark backgrounds. |
| `svg/nexus-mark-on-light.svg` | Same mark with lab-black strokes. Use on light backgrounds. |
| `svg/nexus-mark-mono.svg` | All white. For one-colour uses (stamps, themed icons). |
| `svg/nexus-icon.svg` | The mark on a rounded black tile. App icon with rounded corners. |
| `svg/nexus-icon-square.svg` | Same tile with square corners. Source for the Apple and Google store icons (the stores round the corners themselves). |
| `svg/nexus-icon-maskable.svg` | Square tile with the mark a little larger but still inside the safe zone. Android/PWA cuts it into a circle or squircle. |
| `svg/favicon.svg` | Browser tab icon: tile with a bigger mark so it stays readable when tiny. |
| `svg/android-adaptive-foreground.svg`, `svg/android-adaptive-monochrome.svg` | The Android launcher layers (108 unit canvas). The Android app uses hand-converted copies as vector drawables in `mobile/androidApp/src/main/res/drawable/`. |
| `png/` | Everything rendered to bitmaps by the script below: `favicon-16/32/48.png`, `favicon.ico`, `apple-touch-icon.png` (180, no transparency), `icon-192/512.png`, `icon-maskable-512.png`, `ios-appstore-1024.png` (no transparency, as Apple requires), `play-store-512.png`, and previews of the Android layers. |

## Regenerating

```bash
pnpm brand:icons
```

This renders `brand/png/` and copies the web files into place: `apps/web/src/app/icon.svg`, `favicon.ico`, `apple-icon.png` (Next.js serves these by file name) and `apps/web/public/icons/icon-*.png` (referenced by the web app manifest). Running it twice gives identical files. After changing an SVG, run it and commit the results. The Android vector drawables are not generated; update them by hand if the mark itself changes.

`sharp` (the image library) is a root dev dependency only because it already ships with Next.js; it is used solely to render brand PNGs.

## Colours

| Name | Hex | Use |
|---|---|---|
| lab-orange | `#FF6B1A` | The accent. Main action, selection, "live". |
| spark | `#FF9A4D` | Lighter orange for hover and glow. |
| ember | `#C2410C` | Orange that is dark enough for text on light backgrounds. |
| silver | `#D4D4D8` | Mark strokes and wordmark on dark. |
| steel | `#8E8E93` | Secondary text. |
| graphite | `#3A3A3C` | Borders and dividers on dark. |
| charcoal | `#1A1A1A` | Cards and raised surfaces on dark. |
| lab-black | `#0D0D0D` | The dark background and the icon tile. |

## Wordmark and tagline

The wordmark is real text, not an image, so it stays sharp and translatable:

- **NEXUS**: Space Grotesk, weight 700, letter-spacing 0.2em. Silver (`#D4D4D8`) on dark, lab-black (`#0D0D0D`) on light.
- **BY LIAV LAB** (tagline): Heebo, weight 600, about 12px, letter-spacing 0.3em. Lab-orange on dark, ember (`#C2410C`) on light.

## Rules

- The mark plus wordmark lockup never mirrors in right-to-left pages. Put `dir="ltr"` on it.
- Never recolour, stretch, rotate or add effects to the mark. Use the provided variants.
- Never place the transparent mark on orange or on a busy photo or pattern. Use the tile (`nexus-icon.svg`) instead.
- Minimum sizes: the tile 16px, the transparent mark 20px.
