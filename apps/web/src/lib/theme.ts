// Theme choice helpers shared by the server layout and the switcher (ADR-013). No server-only
// imports, so unit tests and client components can use it.
export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];

/** The html attribute next-themes writes and tokens.css / the Tailwind `dark` variant read. */
export const THEME_ATTRIBUTE = "data-theme";

export function isTheme(value: unknown): value is Theme {
  return themes.includes(value as Theme);
}

/** A signed-in user's saved theme; signed-out visitors (null) follow the system. */
export function resolveTheme(userTheme: string | null | undefined): Theme {
  return isTheme(userTheme) ? userTheme : "system";
}

/**
 * What the server writes on <html> so the first paint is right without a script: an explicit
 * choice is applied directly; "system" is left to next-themes' inline script, which reads the
 * OS setting before paint.
 */
export function initialHtmlTheme(theme: Theme): { "data-theme"?: "light" | "dark"; style?: { colorScheme: "light" | "dark" } } {
  return theme === "system" ? {} : { "data-theme": theme, style: { colorScheme: theme } };
}
