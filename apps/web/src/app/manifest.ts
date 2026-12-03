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
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
