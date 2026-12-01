import type { AppDefinition } from "../types";

const media = (ctx: { mediaUid: number; mediaGid: number }) => `${ctx.mediaUid}:${ctx.mediaGid}`;

export const seerr: AppDefinition = {
  id: "seerr",
  name: "Seerr",
  tagline: { he: "בקשות לסרטים וסדרות", en: "Movie and TV requests" },
  description: {
    he: "מקום אחד לחפש ולבקש סרטים וסדרות. מתחבר ל-Jellyfin, ומעביר בקשות ל-Sonarr ול-Radarr שמורידים אותן לבד.",
    en: "One place to discover and request movies and shows. Connects to Jellyfin and hands requests to Sonarr and Radarr.",
  },
  category: "media",
  icon: "seerr",
  homepage: "https://github.com/seerr-team/seerr",
  featured: true,
  memoryMb: 300,
  ports: [{ name: "web", container: 5055, default: 5055, protocol: "tcp" }],
  services: (ctx) => ({
    seerr: {
      image: "ghcr.io/seerr-team/seerr:latest",
      environment: { LOG_LEVEL: "info", TZ: ctx.tz },
      // The image runs as node (1000).
      data: [{ dir: "config", container: "/app/config", owner: "1000:1000" }],
      ports: ["web"],
      // The arr stack's network: Sonarr, Radarr and Jellyfin by name, no ports needed.
      joinNetworks: ["arr"],
    },
  }),
  suggestWhen: {
    running: ["sonarr", "radarr", "jellyfin"],
    reason: {
      he: "יש לך Sonarr, Radarr ו-Jellyfin: Seerr נותן מסך אחד לבקש סרטים וסדרות, והם יורדו לבד.",
      en: "You run Sonarr, Radarr and Jellyfin: Seerr gives one screen to request movies and shows, and they download on their own.",
    },
  },
  notes: {
    he: "Seerr מחובר לרשת של ה-arr-stack, אז בכניסה הראשונה מחברים לפי שם: Jellyfin בכתובת jellyfin ופורט 8096, Sonarr בכתובת sonarr ופורט 8989, Radarr בכתובת radarr ופורט 7878. מפתחות ה-API נמצאים בהגדרות של כל אחד מהם.",
    en: "Seerr is on the arr stack's network, so on first open connect by name: Jellyfin at jellyfin port 8096, Sonarr at sonarr port 8989, Radarr at radarr port 7878. Each one's API key is in its settings.",
  },
};

export const jellystat: AppDefinition = {
  id: "jellystat",
  name: "Jellystat",
  tagline: { he: "סטטיסטיקות צפייה ל-Jellyfin", en: "Jellyfin watch statistics" },
  description: {
    he: "מה נצפה, מתי, על ידי מי ובאיזה מכשיר. היסטוריה וגרפים לשרת ה-Jellyfin.",
    en: "What was watched, when, by whom and on which device: history and charts for your Jellyfin server.",
  },
  category: "media",
  icon: "jellystat",
  homepage: "https://github.com/CyferShepard/Jellystat",
  memoryMb: 400,
  ports: [{ name: "web", container: 3000, default: 3010, protocol: "tcp" }],
  secrets: ["dbPassword", "jwtSecret"],
  services: (ctx) => ({
    jellystat: {
      image: "cyfershepard/jellystat:latest",
      environment: {
        POSTGRES_USER: "jellystat",
        POSTGRES_PASSWORD: ctx.secrets.dbPassword!,
        POSTGRES_IP: "db",
        POSTGRES_PORT: "5432",
        JWT_SECRET: ctx.secrets.jwtSecret!,
        TZ: ctx.tz,
      },
      data: [{ dir: "backup", container: "/app/backend/backup-data" }],
      ports: ["web"],
      dependsOn: { db: "service_healthy" },
    },
    db: {
      image: "postgres:16-alpine",
      environment: { POSTGRES_USER: "jellystat", POSTGRES_PASSWORD: ctx.secrets.dbPassword!, POSTGRES_DB: "jfstat" },
      data: [{ dir: "db", container: "/var/lib/postgresql/data" }],
      healthcheck: { test: ["CMD-SHELL", "pg_isready -U jellystat -d jfstat"], interval: "10s", timeout: "5s", retries: 10 },
    },
  }),
  suggestWhen: {
    running: ["jellyfin"],
    reason: { he: "יש לך Jellyfin: Jellystat מראה מה נצפה ומתי.", en: "You run Jellyfin: Jellystat shows what was watched and when." },
  },
  notes: {
    he: "בכניסה הראשונה יוצרים משתמש, ומחברים את Jellyfin עם כתובת ומפתח API (Jellyfin: לוח בקרה ← מפתחות API).",
    en: "On first open create a user, then connect Jellyfin with its address and an API key (Jellyfin: Dashboard → API Keys).",
  },
};

export const audiobookshelf: AppDefinition = {
  id: "audiobookshelf",
  name: "Audiobookshelf",
  tagline: { he: "ספרי שמע ופודקאסטים", en: "Audiobooks and podcasts" },
  description: {
    he: "שרת לספרי שמע ולפודקאסטים, עם אפליקציות לטלפון שזוכרות איפה עצרת. משתמש בתיקיית audiobooks שכבר קיימת אצלך.",
    en: "A server for audiobooks and podcasts, with phone apps that remember where you stopped. Uses your existing audiobooks folder.",
  },
  category: "media",
  icon: "audiobookshelf",
  homepage: "https://www.audiobookshelf.org",
  memoryMb: 300,
  ports: [{ name: "web", container: 80, default: 13378, protocol: "tcp" }],
  // Runs as the media user, never root: other containers can write to /srv/data, and a
  // root container with a writable media folder would follow a link planted there.
  // Only existing folders are mounted from /srv/data (a missing one fails the install).
  services: (ctx) => ({
    audiobookshelf: {
      image: "ghcr.io/advplyr/audiobookshelf:latest",
      environment: { TZ: ctx.tz },
      user: media(ctx),
      data: [
        { dir: "config", container: "/config", owner: media(ctx) },
        { dir: "metadata", container: "/metadata", owner: media(ctx) },
        { dir: "podcasts", container: "/podcasts", owner: media(ctx) },
      ],
      media: [{ host: "/srv/data/media/audiobooks", container: "/audiobooks", readOnly: false }],
      ports: ["web"],
    },
  }),
  suggestWhen: {
    running: ["jellyfin"],
    reason: {
      he: "יש לך כבר תיקיית ספרי שמע ליד Jellyfin: Audiobookshelf מנגן אותם עם מעקב התקדמות.",
      en: "You already keep audiobooks next to Jellyfin: Audiobookshelf plays them with progress tracking.",
    },
  },
};

export const navidrome: AppDefinition = {
  id: "navidrome",
  name: "Navidrome",
  tagline: { he: "שרת מוזיקה אישי", en: "Personal music server" },
  description: {
    he: "Spotify משלך: מנגן את המוזיקה מהשרת בדפדפן ובאפליקציות Subsonic לטלפון. התיקייה היא /srv/data/media/music.",
    en: "Your own Spotify: streams the server's music to the browser and Subsonic phone apps. The folder is /srv/data/media/music.",
  },
  category: "media",
  icon: "navidrome",
  homepage: "https://www.navidrome.org",
  memoryMb: 150,
  ports: [{ name: "web", container: 4533, default: 4533, protocol: "tcp" }],
  services: (ctx) => ({
    navidrome: {
      image: "deluan/navidrome:latest",
      // The whole media folder, read-only, so a missing "music" folder is never created by Docker
      // (Lidarr creates it later, as the media user).
      environment: { ND_LOGLEVEL: "info", ND_MUSICFOLDER: "/media/music", TZ: ctx.tz },
      user: media(ctx),
      data: [{ dir: "data", container: "/data", owner: media(ctx) }],
      media: [{ host: "/srv/data/media", container: "/media", readOnly: true }],
      ports: ["web"],
    },
  }),
  suggestWhen: {
    running: ["lidarr"],
    reason: { he: "Lidarr מוריד מוזיקה: Navidrome מנגן אותה.", en: "Lidarr downloads music: Navidrome plays it." },
  },
};

export const lidarr: AppDefinition = {
  id: "lidarr",
  name: "Lidarr",
  tagline: { he: "Sonarr של מוזיקה", en: "Sonarr for music" },
  description: {
    he: "מנהל ספריית מוזיקה ומוריד אלבומים דרך Prowlarr ו-qBittorrent, בדיוק כמו Sonarr ו-Radarr. עובד על /srv/data.",
    en: "Manages a music library and fetches albums through Prowlarr and qBittorrent, like Sonarr and Radarr. Works on /srv/data.",
  },
  category: "media",
  icon: "lidarr",
  homepage: "https://lidarr.audio",
  memoryMb: 300,
  ports: [{ name: "web", container: 8686, default: 8686, protocol: "tcp" }],
  services: (ctx) => ({
    lidarr: {
      image: "lscr.io/linuxserver/lidarr:latest",
      environment: { PUID: String(ctx.mediaUid), PGID: String(ctx.mediaGid), UMASK: "002", TZ: ctx.tz },
      data: [{ dir: "config", container: "/config" }],
      media: [{ host: "/srv/data", container: "/data", readOnly: false }],
      ports: ["web"],
    },
  }),
  suggestWhen: {
    running: ["sonarr", "radarr", "prowlarr"],
    reason: {
      he: "יש לך Sonarr, Radarr ו-Prowlarr: Lidarr משלים את ה-arr-stack למוזיקה.",
      en: "You run Sonarr, Radarr and Prowlarr: Lidarr completes the arr stack for music.",
    },
  },
  notes: {
    he: "ב-Lidarr מוסיפים את Prowlarr ואת qBittorrent לפי כתובת השרת, ותיקיית שורש /data/media/music.",
    en: "In Lidarr add Prowlarr and qBittorrent by the server's address, and the root folder /data/media/music.",
  },
};
