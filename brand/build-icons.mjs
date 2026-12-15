// Renders every raster brand file from brand/svg/ and copies the ones the web app serves into place.
// Run with `pnpm brand:icons`. Output is deterministic, so running it twice changes nothing.
import { mkdirSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svgDir = join(root, "brand/svg");
const pngDir = join(root, "brand/png");
const webApp = join(root, "apps/web/src/app");
const webPublic = join(root, "apps/web/public");
const LAB_BLACK = "#0D0D0D";
const written = [];

mkdirSync(pngDir, { recursive: true });

// High density so the thin strokes are rasterised crisply before sharp scales down to the target size.
async function render(svgName, size, { opaque = false } = {}) {
  let img = sharp(readFileSync(join(svgDir, svgName)), { density: 1200 }).resize(size, size);
  // App Store and iOS touch icons must not carry an alpha channel.
  if (opaque) img = img.flatten({ background: LAB_BLACK }).removeAlpha();
  return img.png({ compressionLevel: 9 }).toBuffer();
}

function save(path, buf) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buf);
  written.push(path.replace(root + "/", ""));
}

// An ICO file is a small header, one directory entry per image, then the PNG images themselves.
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, buf }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size, 0);
    e.writeUInt8(size, 1);
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(buf.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += buf.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.buf)]);
}

const favicons = [];
for (const size of [16, 32, 48]) {
  const buf = await render("favicon.svg", size);
  favicons.push({ size, buf });
  save(join(pngDir, `favicon-${size}.png`), buf);
}
const ico = buildIco(favicons);
save(join(pngDir, "favicon.ico"), ico);

save(join(pngDir, "apple-touch-icon.png"), await render("nexus-icon-square.svg", 180, { opaque: true }));
save(join(pngDir, "icon-192.png"), await render("nexus-icon.svg", 192));
save(join(pngDir, "icon-512.png"), await render("nexus-icon.svg", 512));
save(join(pngDir, "icon-maskable-512.png"), await render("nexus-icon-maskable.svg", 512));
save(join(pngDir, "ios-appstore-1024.png"), await render("nexus-icon-square.svg", 1024, { opaque: true }));
save(join(pngDir, "play-store-512.png"), await render("nexus-icon-square.svg", 512));
save(join(pngDir, "android-foreground-432.png"), await render("android-adaptive-foreground.svg", 432));
save(join(pngDir, "android-monochrome-432.png"), await render("android-adaptive-monochrome.svg", 432));

// Copy what the web app serves: Next picks up icon.svg, favicon.ico and apple-icon.png by file name;
// the PWA icons are plain static files referenced by the manifest.
const copies = [
  [join(svgDir, "favicon.svg"), join(webApp, "icon.svg")],
  [join(pngDir, "favicon.ico"), join(webApp, "favicon.ico")],
  [join(pngDir, "apple-touch-icon.png"), join(webApp, "apple-icon.png")],
  [join(pngDir, "icon-192.png"), join(webPublic, "icons/icon-192.png")],
  [join(pngDir, "icon-512.png"), join(webPublic, "icons/icon-512.png")],
  [join(pngDir, "icon-maskable-512.png"), join(webPublic, "icons/icon-maskable-512.png")],
];
for (const [from, to] of copies) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  written.push(to.replace(root + "/", ""));
}

console.log(`Wrote ${written.length} files:\n` + written.map((f) => `  ${f}`).join("\n"));
