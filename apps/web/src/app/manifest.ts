import type { MetadataRoute } from "next";
import tokens from "../../../../contracts/design-tokens.json";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nexus",
    short_name: "Nexus",
    description: "Nexus — self-hosted home & life management panel",
    start_url: "/",
    display: "standalone",
    background_color: tokens.color.dark.bg,
    theme_color: tokens.color.dark.bg,
    // Static PNGs rendered by `pnpm brand:icons` (brand/README.md); "maskable" has extra padding for round/squircle crops.
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
