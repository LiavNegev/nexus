import type { AppDefinition } from "../types";

export const freshrss: AppDefinition = {
  id: "freshrss",
  name: "FreshRSS",
  tagline: { he: "קורא חדשות RSS", en: "RSS news reader" },
  description: {
    he: "כל האתרים, הבלוגים וערוצי היוטיוב שאתה עוקב אחריהם במקום אחד, בלי אלגוריתם ובלי פרסומות. מתעדכן כל 20 דקות.",
    en: "All the sites, blogs and YouTube channels you follow in one place, with no algorithm and no ads. Refreshes every 20 minutes.",
  },
  category: "tools",
  icon: "freshrss",
  homepage: "https://freshrss.org",
  featured: true,
  memoryMb: 100,
  ports: [{ name: "web", container: 80, default: 8087, protocol: "tcp" }],
  services: (ctx) => ({
    freshrss: {
      image: "freshrss/freshrss:latest",
      environment: { TZ: ctx.tz, CRON_MIN: "*/20" },
      data: [
        { dir: "data", container: "/var/www/FreshRSS/data" },
        { dir: "extensions", container: "/var/www/FreshRSS/extensions" },
      ],
      ports: ["web"],
    },
  }),
};

export const itTools: AppDefinition = {
  id: "it-tools",
  name: "IT-Tools",
  tagline: { he: "ארגז כלים למפתחים", en: "Developer toolbox" },
  description: {
    he: "עשרות כלים קטנים בדפדפן: מחולל סיסמאות ו-UUID, JSON, Base64, Cron, JWT, מחשבון רשתות ועוד. בלי מצב ובלי נתונים.",
    en: "Dozens of small browser tools: password and UUID generators, JSON, Base64, cron, JWT, subnet calculator and more. Stateless.",
  },
  category: "tools",
  icon: "it-tools",
  homepage: "https://it-tools.tech",
  featured: true,
  memoryMb: 30,
  ports: [{ name: "web", container: 80, default: 8088, protocol: "tcp" }],
  services: () => ({
    "it-tools": {
      image: "corentinth/it-tools:latest",
      ports: ["web"],
    },
  }),
};

export const excalidraw: AppDefinition = {
  id: "excalidraw",
  name: "Excalidraw",
  tagline: { he: "לוח ציור לשרטוטים", en: "Whiteboard for sketches" },
  description: {
    he: "לוח לבן בדפדפן לשרטוטים שנראים כמו ציור יד: תרשימים, רעיונות ותכנון. הציורים נשמרים בדפדפן או כקובץ.",
    en: "A browser whiteboard for hand-drawn looking sketches: diagrams, ideas and plans. Drawings stay in the browser or in a file.",
  },
  category: "tools",
  icon: "excalidraw",
  homepage: "https://excalidraw.com",
  memoryMb: 30,
  ports: [{ name: "web", container: 80, default: 8089, protocol: "tcp" }],
  services: () => ({
    excalidraw: {
      image: "excalidraw/excalidraw:latest",
      ports: ["web"],
    },
  }),
};

export const vaultwarden: AppDefinition = {
  id: "vaultwarden",
  name: "Vaultwarden",
  tagline: { he: "מנהל סיסמאות משלך", en: "Your own password manager" },
  description: {
    he: "שרת תואם Bitwarden: הסיסמאות שלך נשמרות אצלך בשרת, ועובדות עם אפליקציות ותוספי הדפדפן של Bitwarden.",
    en: "A Bitwarden-compatible server: your passwords stay on your server and work with the Bitwarden apps and browser extensions.",
  },
  category: "tools",
  icon: "vaultwarden",
  homepage: "https://github.com/dani-garcia/vaultwarden",
  featured: true,
  memoryMb: 50,
  ports: [{ name: "web", container: 80, default: 8222, protocol: "tcp" }],
  fields: [{ key: "signups", type: "boolean", label: { he: "לאפשר הרשמה של משתמשים חדשים", en: "Allow new users to sign up" }, default: true }],
  services: (ctx) => ({
    vaultwarden: {
      image: "vaultwarden/server:latest",
      environment: { TZ: ctx.tz, SIGNUPS_ALLOWED: ctx.fields.signups === true ? "true" : "false", WEBSOCKET_ENABLED: "true" },
      data: [{ dir: "data", container: "/data" }],
      ports: ["web"],
    },
  }),
  notes: {
    he: "Vaultwarden עובד רק בכתובת מאובטחת (HTTPS). אחרי ההתקנה צריך לפתוח לו כתובת כזאת דרך Tailscale, פקודה אחת בשרת. אחרי שיצרת את החשבון שלך, כדאי לסגור הרשמה: מסירים את האפליקציה בלי למחוק נתונים ומתקינים שוב בלי הסימון של הרשמה. הכספת נשארת.",
    en: "Vaultwarden works only over HTTPS. After installing, give it a secure address through Tailscale (one command on the server). Once your account exists, close sign-ups: uninstall keeping the data and install again with sign-ups unticked. The vault stays.",
  },
};
