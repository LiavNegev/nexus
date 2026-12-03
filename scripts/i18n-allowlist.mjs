// Exceptions for scripts/i18n-check.mjs.

/** Words that may appear as literal text: brand names, protocol names and units. */
export const allowedTerms = ["Nexus", "Google", "Home Assistant", "Bambu", "Docker", "CPU", "RAM", "GB", "MB", "KB", "kg", "kcal", "px", "ms", "HTTP", "URL", "ID", "OK", "PIN", "AM", "PM", "°C", "°F", "%"];

/**
 * Exact texts per file that WP7 may not translate because another work package owns the file.
 * WP7 follow-up — architect: translate these and delete the entries.
 */
export const allowedFiles = {
  // calendar is being reworked in another work package. "Client ID"/"Client Secret" are Google
  // Cloud console field names, but they should still come from messages.
  "apps/web/src/app/(panel)/calendar/connect-panel.tsx": ["Client ID", "Client Secret"],
};
