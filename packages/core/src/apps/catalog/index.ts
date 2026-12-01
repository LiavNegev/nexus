import type { AppDefinition } from "../types";
import { filebrowser, paperlessNgx, stirlingPdf, syncthing } from "./files";
import { adguardHome, homeAssistant, ntfy, uptimeKuma } from "./home";
import { audiobookshelf, jellystat, lidarr, navidrome, seerr } from "./media";
import { excalidraw, freshrss, itTools, vaultwarden } from "./tools";

/** Every app the store can install, in display order. */
export const CATALOG: readonly AppDefinition[] = [
  seerr,
  jellystat,
  lidarr,
  audiobookshelf,
  navidrome,
  homeAssistant,
  uptimeKuma,
  ntfy,
  adguardHome,
  paperlessNgx,
  stirlingPdf,
  syncthing,
  filebrowser,
  vaultwarden,
  freshrss,
  itTools,
  excalidraw,
];

const BY_ID = new Map(CATALOG.map((app) => [app.id, app]));

export function getApp(id: string): AppDefinition | undefined {
  return BY_ID.get(id);
}
