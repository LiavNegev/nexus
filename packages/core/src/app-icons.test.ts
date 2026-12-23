import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_ICON_SLUGS, appIconFor, imageRepository, stackIconFor, type AppIcon } from "./app-icons";

describe("imageRepository", () => {
  it.each([
    ["lscr.io/linuxserver/sonarr:latest", "linuxserver/sonarr"],
    ["ghcr.io/immich-app/immich-server:v3.0.2", "immich-app/immich-server"],
    ["postgres:17-alpine", "postgres"],
    ["registry.local:5000/team/app:1.2", "team/app"],
    ["localhost/app", "app"],
    ["jellyfin/jellyfin@sha256:abcdef", "jellyfin/jellyfin"],
    ["Valkey/Valkey:9", "valkey/valkey"],
    ["home-panel-worker", "home-panel-worker"],
  ])("%s → %s", (image, repository) => {
    expect(imageRepository(image)).toBe(repository);
  });
});

describe("appIconFor", () => {
  const icon = (image: string, name: string, ownPanel = false) => appIconFor({ image, name, ownPanel });

  it("knows every container on the homelab", () => {
    expect(icon("lscr.io/linuxserver/sonarr:latest", "sonarr-4k")).toEqual({ kind: "icon", slug: "sonarr" });
    expect(icon("lscr.io/linuxserver/radarr:latest", "radarr")).toEqual({ kind: "icon", slug: "radarr" });
    expect(icon("lscr.io/linuxserver/qbittorrent:5.2.4_v2.0.15-ls481", "qbittorrent")).toEqual({ kind: "icon", slug: "qbittorrent" });
    expect(icon("recyclarr/recyclarr:8.8.1", "recyclarr")).toEqual({ kind: "icon", slug: "recyclarr" });
    expect(icon("ghcr.io/immich-app/immich-machine-learning:v3.0.2", "immich_machine_learning")).toEqual({ kind: "icon", slug: "immich" });
    expect(icon("ghcr.io/immich-app/postgres:14-vectorchord0.4.3-pgvectors0.2.0", "immich_postgres")).toEqual({ kind: "icon", slug: "postgres" });
    expect(icon("valkey/valkey:9", "immich_redis")).toEqual({ kind: "icon", slug: "valkey" });
    expect(icon("itzg/minecraft-server:java25", "mc-fans")).toEqual({ kind: "icon", slug: "minecraft" });
    expect(icon("itzg/mc-backup", "mc-backup")).toEqual({ kind: "icon", slug: "minecraft" });
    expect(icon("favonia/cloudflare-ddns:1", "mc-ddns")).toEqual({ kind: "icon", slug: "cloudflare" });
    expect(icon("jellyfin/jellyfin:latest", "jellyfin")).toEqual({ kind: "icon", slug: "jellyfin" });
  });

  it("gives the panel's own containers the panel icon, but keeps Postgres for its database", () => {
    expect(icon("home-panel-worker", "home-panel-worker-1", true)).toEqual({ kind: "icon", slug: "home-panel" });
    expect(icon("home-panel-web", "home-panel-web-1", true)).toEqual({ kind: "icon", slug: "home-panel" });
    expect(icon("postgres:17-alpine", "home-panel-db-1", true)).toEqual({ kind: "icon", slug: "postgres" });
  });

  it("falls back to the container name, then to an emoji", () => {
    expect(icon("someone/custom-build", "sonarr-anime")).toEqual({ kind: "icon", slug: "sonarr" });
    expect(icon("haierkeys/fast-note-sync-service:3.6.0", "fast-note-sync-service")).toEqual({ kind: "emoji", value: "📝" });
    expect(icon("acme/thing", "thing")).toEqual({ kind: "emoji", value: "📦" });
  });

  it("is not fooled by names on Object.prototype", () => {
    expect(icon("acme/constructor", "constructor")).toEqual({ kind: "emoji", value: "📦" });
    expect(icon("tensorchord/pgvecto-rs:pg14-v0.2.0", "immich_postgres")).toEqual({ kind: "icon", slug: "postgres" });
  });

  it("has a logo file for every slug it can return", () => {
    const folder = fileURLToPath(new URL("../../../apps/web/public/app-icons/", import.meta.url));
    const missing = APP_ICON_SLUGS.filter((slug) => !existsSync(`${folder}${slug}.svg`));
    expect(missing).toEqual([]);
  });

  it("has a bundled logo in the Android app for every slug (run `pnpm brand:app-logos`)", () => {
    const folder = fileURLToPath(new URL("../../../mobile/shared/src/commonMain/composeResources/drawable/", import.meta.url));
    const missing = [...APP_ICON_SLUGS, "home-panel"].filter((slug) => !existsSync(`${folder}app_logo_${slug.replaceAll("-", "_")}.webp`));
    expect(missing).toEqual([]);
  });
});

describe("stackIconFor", () => {
  const box = (slug: string | null, own = false) => ({
    protected: own,
    icon: (slug ? { kind: "icon", slug } : { kind: "emoji", value: "📦" }) as AppIcon,
  });

  it("prefers the panel icon, then the stack name, then a logo all containers share", () => {
    expect(stackIconFor("home-panel", [box("postgres", true)])).toEqual({ kind: "icon", slug: "home-panel" });
    expect(stackIconFor("immich", [box("postgres"), box("valkey")])).toEqual({ kind: "icon", slug: "immich" });
    expect(stackIconFor("games", [box("minecraft"), box("minecraft")])).toEqual({ kind: "icon", slug: "minecraft" });
  });

  it("gives nothing for mixed stacks and loose containers", () => {
    expect(stackIconFor("mixed", [box("sonarr"), box("radarr")])).toBeNull();
    expect(stackIconFor("mixed", [box(null)])).toBeNull();
    expect(stackIconFor(null, [box("sonarr")])).toBeNull();
  });
});
