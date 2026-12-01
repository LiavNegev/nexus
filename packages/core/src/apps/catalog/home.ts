import type { AppDefinition } from "../types";

export const uptimeKuma: AppDefinition = {
  id: "uptime-kuma",
  name: "Uptime Kuma",
  tagline: { he: "ניטור זמינות לשירותים", en: "Uptime monitoring" },
  description: {
    he: "בודק כל דקה שהשירותים שלך עונים (אתרים, פורטים, Docker), ומתריע כשמשהו נופל. כולל דפי סטטוס.",
    en: "Checks every minute that your services answer (sites, ports, Docker) and alerts when something goes down. Includes status pages.",
  },
  category: "home",
  icon: "uptime-kuma",
  homepage: "https://github.com/louislam/uptime-kuma",
  featured: true,
  memoryMb: 200,
  ports: [{ name: "web", container: 3001, default: 3001, protocol: "tcp" }],
  services: (ctx) => ({
    "uptime-kuma": {
      image: "louislam/uptime-kuma:2",
      environment: { TZ: ctx.tz },
      data: [{ dir: "data", container: "/app/data" }],
      ports: ["web"],
    },
  }),
  suggestWhen: {
    minContainers: 8,
    reason: {
      he: "רצים אצלך יותר מ-8 קונטיינרים: Uptime Kuma יגיד לך כשאחד מהם מפסיק לענות.",
      en: "You run more than 8 containers: Uptime Kuma tells you when one stops answering.",
    },
  },
};

export const ntfy: AppDefinition = {
  id: "ntfy",
  name: "ntfy",
  tagline: { he: "התראות לטלפון", en: "Push notifications to your phone" },
  description: {
    he: "שולחים הודעה בבקשת HTTP פשוטה ומקבלים אותה באפליקציה בטלפון. מתאים להתראות מ-Uptime Kuma, מסקריפטים ומהשרת.",
    en: "Send a message with a plain HTTP request and get it in the phone app. Good for alerts from Uptime Kuma, scripts and the server.",
  },
  category: "home",
  icon: "ntfy",
  homepage: "https://ntfy.sh",
  memoryMb: 50,
  ports: [{ name: "web", container: 80, default: 8090, protocol: "tcp" }],
  services: (ctx) => ({
    ntfy: {
      image: "binwiederhier/ntfy:latest",
      command: ["serve"],
      environment: { NTFY_CACHE_FILE: "/var/cache/ntfy/cache.db", NTFY_ATTACHMENT_CACHE_DIR: "/var/cache/ntfy/attachments", TZ: ctx.tz },
      data: [
        { dir: "cache", container: "/var/cache/ntfy" },
        { dir: "config", container: "/etc/ntfy" },
      ],
      ports: ["web"],
    },
  }),
  suggestWhen: {
    running: ["uptime-kuma"],
    reason: { he: "יש לך Uptime Kuma: ntfy מעביר את ההתראות שלו לטלפון.", en: "You run Uptime Kuma: ntfy delivers its alerts to your phone." },
  },
};

export const homeAssistant: AppDefinition = {
  id: "home-assistant",
  name: "Home Assistant",
  tagline: { he: "הבית החכם במקום אחד", en: "Your smart home in one place" },
  description: {
    he: "מחבר את כל המכשירים החכמים בבית (אורות, מזגנים, חיישנים, מצלמות) למסך אחד ולאוטומציות.",
    en: "Connects every smart device at home (lights, AC, sensors, cameras) to one screen and to automations.",
  },
  category: "home",
  icon: "home-assistant",
  homepage: "https://www.home-assistant.io",
  featured: true,
  memoryMb: 600,
  ports: [{ name: "web", container: 8123, default: 8123, protocol: "tcp" }],
  services: (ctx) => ({
    "home-assistant": {
      image: "ghcr.io/home-assistant/home-assistant:stable",
      environment: { TZ: ctx.tz },
      data: [{ dir: "config", container: "/config" }],
      // Not on the host network, which would reach the panel's internal networks: devices
      // are added by their address instead of being found automatically.
      ports: ["web"],
    },
  }),
  notes: {
    he: "בכניסה הראשונה יוצרים משתמש. Home Assistant רץ ברשת משלו ולא ברשת של השרת, אז מכשירים מוסיפים לפי כתובת ה-IP שלהם; גילוי אוטומטי ברשת (mDNS) לא יעבוד.",
    en: "On first open create a user. Home Assistant runs on its own network, not the server's, so add devices by their IP address; automatic discovery (mDNS) won't work.",
  },
};

export const adguardHome: AppDefinition = {
  id: "adguard-home",
  name: "AdGuard Home",
  tagline: { he: "חוסם פרסומות לכל הבית", en: "Ad blocking for the whole home" },
  description: {
    he: "שרת DNS שחוסם פרסומות ומעקב לכל מכשיר בבית, בלי להתקין כלום עליהם. כולל סטטיסטיקות על מה נחסם.",
    en: "A DNS server that blocks ads and trackers for every device at home, with nothing to install on them. Shows what was blocked.",
  },
  category: "home",
  icon: "adguard-home",
  homepage: "https://adguard.com/adguard-home/overview.html",
  memoryMb: 100,
  ports: [
    { name: "web", container: 3000, default: 3000, protocol: "tcp" },
    { name: "dns", container: 53, default: 53, protocol: "tcp", fixed: true },
    { name: "dns-udp", container: 53, default: 53, protocol: "udp", fixed: true },
  ],
  services: () => ({
    "adguard-home": {
      image: "adguard/adguardhome:latest",
      data: [
        { dir: "work", container: "/opt/adguardhome/work" },
        { dir: "conf", container: "/opt/adguardhome/conf" },
      ],
      ports: ["web", "dns", "dns-udp"],
    },
  }),
  notes: {
    he: "באשף ההתקנה, בשדה \"Admin Web Interface\" לשנות את הפורט מ-80 ל-3000, אחרת הממשק לא ייפתח מהכפתור. בסוף מגדירים בראוטר את כתובת ה-IP של השרת כשרת ה-DNS.",
    en: "In the setup wizard, change the Admin Web Interface port from 80 to 3000, or the open button won't reach it. Then set the server's IP address as the DNS server in your router.",
  },
};
