export const locales = ["he", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "he";
export const LOCALE_COOKIE = "panel_locale";

export function isLocale(value: string | undefined): value is Locale {
  return locales.includes(value as Locale);
}

export function direction(locale: Locale): "rtl" | "ltr" {
  return locale === "he" ? "rtl" : "ltr";
}

/**
 * Which language to show: the signed-in user's saved choice first, then the cookie (the only
 * thing known before sign-in), then the default (ADR-013).
 */
export function resolveLocale(userLocale: Locale | null | undefined, cookieValue: string | undefined): Locale {
  if (userLocale && isLocale(userLocale)) return userLocale;
  return isLocale(cookieValue) ? cookieValue : defaultLocale;
}
