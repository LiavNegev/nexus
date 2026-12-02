// Generates apps/web/src/app/tokens.css from contracts/design-tokens.json (ADR-012).
//   node scripts/tokens-css.mjs          write the file
//   node scripts/tokens-css.mjs --check  exit 1 when the file on disk is stale
// No dependencies, so it runs before `pnpm install` finishes and in CI.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TOKENS_PATH = path.join(root, "contracts/design-tokens.json");
export const CSS_PATH = path.join(root, "apps/web/src/app/tokens.css");

/** next-themes is configured with attribute="data-theme"; keep this in step with layout.tsx. */
export const DARK_SELECTOR = ':root[data-theme="dark"]';

const px = (n) => `${n}px`;

function colorLines(colors) {
  return Object.entries(colors).map(([name, value]) => `  --${name}: ${value};`);
}

/** Pure: token object in, CSS text out. */
export function generate(tokens) {
  const out = [
    "/* GENERATED from contracts/design-tokens.json by scripts/tokens-css.mjs. Do not edit; run `pnpm tokens`. */",
    "",
    ":root {",
    "  color-scheme: light;",
    ...colorLines(tokens.color.light),
    // Prefixed so they never collide with Tailwind's own --radius-*, --spacing, --font-* theme variables.
    ...Object.entries(tokens.radius).map(([k, v]) => `  --token-radius-${k}: ${px(v)};`),
    ...Object.entries(tokens.space).map(([k, v]) => `  --token-space-${k}: ${px(v)};`),
    ...Object.entries(tokens.font.size).map(([k, v]) => `  --token-font-size-${k}: ${px(v)};`),
    ...Object.entries(tokens.font.weight).map(([k, v]) => `  --token-font-weight-${k}: ${v};`),
    ...Object.entries(tokens.font.family).map(([k, v]) => `  --token-font-family-${k}: "${v}";`),
    "}",
    "",
    `${DARK_SELECTOR} {`,
    "  color-scheme: dark;",
    ...colorLines(tokens.color.dark),
    "}",
    "",
  ];
  return out.join("\n");
}

export function isStale(tokens, current) {
  return generate(tokens) !== current;
}

function main() {
  const tokens = JSON.parse(readFileSync(TOKENS_PATH, "utf8"));
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(CSS_PATH, "utf8");
    } catch {
      // missing counts as stale
    }
    if (isStale(tokens, current)) {
      console.error("tokens.css is out of date with contracts/design-tokens.json. Run `pnpm tokens`.");
      process.exit(1);
    }
    console.log("tokens.css is up to date.");
    return;
  }
  writeFileSync(CSS_PATH, generate(tokens));
  console.log(`wrote ${path.relative(root, CSS_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
