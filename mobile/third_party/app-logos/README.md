# App logos bundled in the app

`shared/src/commonMain/composeResources/drawable/app_logo_*.webp` are copies of the web panel's logos
(`apps/web/public/app-icons/*.svg`), plus the panel's own icon. They come from homarr-labs/dashboard-icons
(Apache-2.0, licence text next to this file) and remain the trademarks of their projects.

Do not edit them by hand. After adding or changing a logo on the web, run `pnpm brand:app-logos` and build a new APK.
