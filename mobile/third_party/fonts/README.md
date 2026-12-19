# Fonts bundled in the app

The app uses the same typefaces as the web panel (`apps/web/src/app/layout.tsx`):

| File (`shared/src/commonMain/composeResources/font/`) | Typeface | Used for |
|---|---|---|
| `heebo_variable.ttf` | Heebo | All text, Hebrew and Latin |
| `jetbrains_mono_variable.ttf` | JetBrains Mono | Numbers (tabular) |
| `space_grotesk_variable.ttf` | Space Grotesk | Brand wordmark and display titles (Latin; Hebrew falls back to Heebo) |

All three come from the google/fonts repository (`ofl/<name>/`), are variable fonts (one file covers every weight),
and are licensed under the SIL Open Font License 1.1; the licence texts are next to this file.
