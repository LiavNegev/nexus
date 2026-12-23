// Turns the web's app logos (apps/web/public/app-icons/*.svg) into the copies the Android app bundles.
// Compose cannot draw SVG files on Android, and bundled logos need no network, sign-in or cache.
// Run with `pnpm brand:app-logos` after adding or changing a logo. Running it twice changes nothing.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "apps/web/public/app-icons");
const target = join(root, "mobile/shared/src/commonMain/composeResources/drawable");
// The largest logo is 56 dp (app page); 192 px keeps it sharp on the densest phones.
const SIZE = 192;

const logos = readdirSync(source)
  .filter((file) => file.endsWith(".svg"))
  .map((file) => [basename(file, ".svg"), join(source, file)]);
// The panel's own containers use the panel icon, as on the web.
logos.push(["home-panel", join(root, "apps/web/src/app/icon.svg")]);

mkdirSync(target, { recursive: true });
let bytes = 0;
for (const [slug, svg] of logos) {
  const { width, height } = await sharp(svg).metadata();
  // Rasterise at the final size at once: scaling a small bitmap up would blur it.
  const density = Math.min(2400, Math.max(72, (72 * SIZE) / Math.max(width, height)));
  const image = await sharp(readFileSync(svg), { density })
    .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90, alphaQuality: 100, effort: 6 })
    .toBuffer();
  // Android resource names allow no "-".
  writeFileSync(join(target, `app_logo_${slug.replaceAll("-", "_")}.webp`), image);
  bytes += image.length;
}
console.log(`${logos.length} logos, ${Math.round(bytes / 1024)} KB`);
