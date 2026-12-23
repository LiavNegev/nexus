// Which logo to show for a Docker container, from its image and name. Core only
// returns a slug; each client decides where the picture comes from (the web app
// serves /app-icons/<slug>.svg, the Android app bundles copies: `pnpm brand:app-logos`).
//
// The logos are from homarr-labs/dashboard-icons (Apache-2.0) and remain the
// trademarks of their projects.

export const APP_ICON_SLUGS = [
  "adguard-home",
  "audiobookshelf",
  "bazarr",
  "caddy",
  "cloudflare",
  "excalidraw",
  "filebrowser",
  "flaresolverr",
  "freshrss",
  "gluetun",
  "grafana",
  "home-assistant",
  "immich",
  "it-tools",
  "jellyfin",
  "jellyseerr",
  "jellystat",
  "lidarr",
  "mariadb",
  "minecraft",
  "mongodb",
  "mysql",
  "navidrome",
  "nextcloud",
  "nginx",
  "ntfy",
  "overseerr",
  "paperless-ngx",
  "pi-hole",
  "plex",
  "portainer",
  "postgres",
  "prowlarr",
  "qbittorrent",
  "radarr",
  "readarr",
  "recyclarr",
  "redis",
  "sabnzbd",
  "seerr",
  "sonarr",
  "stirling-pdf",
  "syncthing",
  "tailscale",
  "tautulli",
  "traefik",
  "transmission",
  "uptime-kuma",
  "valkey",
  "vaultwarden",
  "watchtower",
] as const;

/** A logo file, or the panel's own icon. */
export type AppIconSlug = (typeof APP_ICON_SLUGS)[number] | "home-panel";

export type AppIcon = { kind: "icon"; slug: AppIconSlug } | { kind: "emoji"; value: string };

const KNOWN = new Set<string>(APP_ICON_SLUGS);

/** Image repositories (full path or last part) and container names whose logo has another name. */
const ALIASES: Record<string, AppIconSlug> = {
  "immich-server": "immich",
  "immich-machine-learning": "immich",
  "immich-microservices": "immich",
  "minecraft-server": "minecraft",
  "minecraft-bedrock-server": "minecraft",
  "mc-backup": "minecraft",
  "mc-proxy": "minecraft",
  "cloudflare-ddns": "cloudflare",
  cloudflared: "cloudflare",
  postgresql: "postgres",
  "pgvecto-rs": "postgres",
  "pms-docker": "plex",
  pihole: "pi-hole",
  adguardhome: "adguard-home",
  homeassistant: "home-assistant",
  "qbittorrent-nox": "qbittorrent",
  "portainer-ce": "portainer",
  "portainer-ee": "portainer",
  "vaultwarden/server": "vaultwarden",
  "louislam/uptime-kuma": "uptime-kuma",
  mongo: "mongodb",
};

/** Reduces an image reference to its repository path: no registry, tag or digest, lower case. */
export function imageRepository(image: string): string {
  let ref = image.trim().toLowerCase().split("@")[0]!;
  // A tag is a ":" after the last "/" (a ":" before it belongs to a registry port).
  const lastSlash = ref.lastIndexOf("/");
  const tagColon = ref.indexOf(":", lastSlash + 1);
  if (tagColon !== -1) ref = ref.slice(0, tagColon);
  const parts = ref.split("/");
  // The first part is a registry when it looks like a host: has a dot or a port, or is localhost.
  if (parts.length > 1 && /[.:]|^localhost$/.test(parts[0]!)) parts.shift();
  return parts.join("/");
}

function lookup(key: string): AppIconSlug | null {
  // Own keys only: a container named "constructor" must not find Object.prototype.
  if (Object.hasOwn(ALIASES, key)) return ALIASES[key]!;
  return KNOWN.has(key) ? (key as AppIconSlug) : null;
}

/** "sonarr-4k" → sonarr-4k, sonarr; "immich_server" → immich-server, immich. */
function nameCandidates(name: string): string[] {
  const parts = name.toLowerCase().replace(/_/g, "-").split("-").filter(Boolean);
  const candidates: string[] = [];
  for (let length = parts.length; length >= 1; length--) candidates.push(parts.slice(0, length).join("-"));
  return candidates;
}

const EMOJI_HINTS: [emoji: string, pattern: RegExp][] = [
  ["🗄️", /postgres|mysql|maria|mongo|sql|database|\bdb\b|-db$/],
  ["💾", /backup|restic|borg|duplicati/],
  ["📝", /note|wiki|docs|obsidian/],
  ["🌐", /dns|ddns|proxy|nginx|traefik|caddy/],
  ["🔐", /vpn|wireguard|openvpn|auth|vault/],
  ["🎬", /media|movie|video|tv|stream/],
  ["🎵", /music|audio|sound|navidrome/],
  ["🖼️", /photo|gallery|image/],
  ["⬇️", /torrent|download|nzb/],
  ["✉️", /mail|smtp|imap/],
  ["📈", /monitor|metric|grafana|prometheus|stats/],
  ["🎮", /game|minecraft|steam/],
];

/**
 * The logo for a container. `ownPanel` marks the panel's own containers, which
 * get the panel icon unless their image is a known app (its database stays Postgres).
 */
export function appIconFor(container: { image: string; name: string; ownPanel?: boolean }): AppIcon {
  const repository = imageRepository(container.image);
  const basename = repository.split("/").at(-1) ?? repository;
  const slug = lookup(repository) ?? lookup(basename) ?? nameCandidates(container.name).map(lookup).find((found) => found !== null) ?? null;
  if (slug) return { kind: "icon", slug };
  if (container.ownPanel) return { kind: "icon", slug: "home-panel" };

  const haystack = `${repository} ${container.name.toLowerCase()}`;
  const hint = EMOJI_HINTS.find(([, pattern]) => pattern.test(haystack));
  return { kind: "emoji", value: hint?.[0] ?? "📦" };
}

/**
 * A logo for a whole stack: the panel's own icon for its stack, the app's logo
 * when the stack is named after one ("immich"), or the shared logo when every
 * container in it runs the same app. Otherwise nothing.
 */
export function stackIconFor(project: string | null, containers: { protected: boolean; icon: AppIcon }[]): AppIcon | null {
  if (!project) return null;
  if (containers.some((c) => c.protected)) return { kind: "icon", slug: "home-panel" };
  const byName = appIconFor({ image: project, name: project });
  if (byName.kind === "icon") return byName;
  const first = containers[0]?.icon;
  return first?.kind === "icon" && containers.every((c) => c.icon.kind === "icon" && c.icon.slug === first.slug) ? first : null;
}
