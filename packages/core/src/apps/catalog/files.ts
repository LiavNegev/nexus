import type { AppDefinition } from "../types";

export const paperlessNgx: AppDefinition = {
  id: "paperless-ngx",
  name: "Paperless-ngx",
  tagline: { he: "ארכיון מסמכים סרוקים", en: "Scanned document archive" },
  description: {
    he: "סורקים או מעלים מסמכים (קבלות, חוזים, מכתבים), והוא מזהה טקסט בעברית ובאנגלית, מתייג ומאפשר חיפוש בכל המילים.",
    en: "Scan or upload documents (receipts, contracts, letters); it reads Hebrew and English text, tags them and makes every word searchable.",
  },
  category: "files",
  icon: "paperless-ngx",
  homepage: "https://docs.paperless-ngx.com",
  featured: true,
  memoryMb: 1000,
  ports: [{ name: "web", container: 8000, default: 8000, protocol: "tcp" }],
  fields: [
    { key: "adminUser", type: "string", label: { he: "שם משתמש למנהל", en: "Admin username" }, default: "admin", maxLength: 32 },
    { key: "adminPassword", type: "password", label: { he: "סיסמה למנהל", en: "Admin password" }, minLength: 8 },
  ],
  secrets: ["secretKey"],
  services: (ctx) => ({
    "paperless-ngx": {
      image: "ghcr.io/paperless-ngx/paperless-ngx:latest",
      environment: {
        PAPERLESS_REDIS: "redis://redis:6379",
        PAPERLESS_SECRET_KEY: ctx.secrets.secretKey!,
        PAPERLESS_TIME_ZONE: ctx.tz,
        PAPERLESS_OCR_LANGUAGE: "heb+eng",
        PAPERLESS_OCR_LANGUAGES: "heb",
        PAPERLESS_ADMIN_USER: String(ctx.fields.adminUser),
        PAPERLESS_ADMIN_PASSWORD: ctx.secrets.adminPassword ?? "",
        USERMAP_UID: "1000",
        USERMAP_GID: "1000",
      },
      data: [
        { dir: "data", container: "/usr/src/paperless/data" },
        { dir: "media", container: "/usr/src/paperless/media" },
        { dir: "export", container: "/usr/src/paperless/export" },
        { dir: "consume", container: "/usr/src/paperless/consume" },
      ],
      ports: ["web"],
      dependsOn: { redis: "service_started" },
    },
    redis: {
      image: "redis:7-alpine",
      data: [{ dir: "redis", container: "/data" }],
    },
  }),
  notes: {
    he: "ההפעלה הראשונה לוקחת כמה דקות (התקנת עברית לזיהוי טקסט). קבצים שמונחים ב-/opt/panel-apps/paperless-ngx/data/consume נקלטים לבד.",
    en: "The first start takes a few minutes (installing Hebrew text recognition). Files dropped in /opt/panel-apps/paperless-ngx/data/consume are imported automatically.",
  },
};

export const stirlingPdf: AppDefinition = {
  id: "stirling-pdf",
  name: "Stirling-PDF",
  tagline: { he: "כלי PDF בדפדפן", en: "PDF tools in the browser" },
  description: {
    he: "מיזוג, פיצול, סיבוב, דחיסה, המרה וזיהוי טקסט ב-PDF, הכל על השרת שלך בלי להעלות קבצים לאתרים.",
    en: "Merge, split, rotate, compress, convert and OCR PDFs, all on your server without uploading files to websites.",
  },
  category: "files",
  icon: "stirling-pdf",
  homepage: "https://www.stirlingpdf.com",
  memoryMb: 600,
  ports: [{ name: "web", container: 8080, default: 8085, protocol: "tcp" }],
  services: (ctx) => ({
    "stirling-pdf": {
      image: "stirlingtools/stirling-pdf:latest",
      environment: { DOCKER_ENABLE_SECURITY: "false", SYSTEM_DEFAULTLOCALE: "he-IL", TZ: ctx.tz },
      data: [
        { dir: "configs", container: "/configs" },
        { dir: "tessdata", container: "/usr/share/tessdata" },
      ],
      ports: ["web"],
    },
  }),
};

export const syncthing: AppDefinition = {
  id: "syncthing",
  name: "Syncthing",
  tagline: { he: "סנכרון תיקיות בין מכשירים", en: "Folder sync between devices" },
  description: {
    he: "מסנכרן תיקיות בין השרת, המחשב והטלפון ישירות ביניהם, בלי ענן. מתאים לגיבוי תמונות או מסמכים לשרת.",
    en: "Syncs folders between the server, your computer and your phone directly, without a cloud. Good for backing up photos or documents to the server.",
  },
  category: "files",
  icon: "syncthing",
  homepage: "https://syncthing.net",
  featured: true,
  memoryMb: 150,
  ports: [
    { name: "web", container: 8384, default: 8384, protocol: "tcp" },
    { name: "sync", container: 22000, default: 22000, protocol: "tcp" },
    { name: "sync-udp", container: 22000, default: 22000, protocol: "udp" },
    { name: "discovery", container: 21027, default: 21027, protocol: "udp" },
  ],
  services: (ctx) => ({
    syncthing: {
      image: "syncthing/syncthing:latest",
      environment: { PUID: "1000", PGID: "1000", TZ: ctx.tz },
      data: [{ dir: "data", container: "/var/syncthing" }],
      ports: ["web", "sync", "sync-udp", "discovery"],
    },
  }),
  notes: {
    he: "קבעו סיסמה לממשק בהגדרות (Settings ← GUI). תיקיות מסונכרנות נשמרות תחת /opt/panel-apps/syncthing/data.",
    en: "Set a GUI password in Settings → GUI. Synced folders live under /opt/panel-apps/syncthing/data.",
  },
};

export const filebrowser: AppDefinition = {
  id: "filebrowser",
  name: "File Browser",
  tagline: { he: "ניהול קבצים בדפדפן", en: "File manager in the browser" },
  description: {
    he: "גלישה בתיקיית המדיה של השרת מהדפדפן: העלאה, הורדה, שינוי שם, העברה ומחיקה של קבצים, ושיתוף בקישור.",
    en: "Browse the server's media folder from the browser: upload, download, rename, move and delete files, and share by link.",
  },
  category: "files",
  icon: "filebrowser",
  homepage: "https://filebrowser.org",
  memoryMb: 50,
  ports: [{ name: "web", container: 80, default: 8090, protocol: "tcp" }],
  services: (ctx) => {
    const owner = `${ctx.mediaUid}:${ctx.mediaGid}`;
    return {
      filebrowser: {
        image: "filebrowser/filebrowser:latest",
        // As the media user, so new files belong to the arr stack like the rest of the library.
        user: owner,
        data: [
          { dir: "config", container: "/config", owner },
          { dir: "database", container: "/database", owner },
        ],
        media: [{ host: "/srv/data/media", container: "/srv", readOnly: false }],
        ports: ["web"],
      },
    };
  },
  notes: {
    he: "שם המשתמש הוא admin, והסיסמה הראשונית נכתבת פעם אחת בלוג של הקונטיינר: בפאנל, שרת ← filebrowser ← לוגים. כדאי להחליף אותה מיד.",
    en: "The user is admin; the first password is printed once in the container's log (panel: Server → filebrowser → logs). Change it right away.",
  },
};
