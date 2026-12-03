/**
 * Google Calendar's eleven event colors, by the `colorId` the API uses. The colorId is what is
 * stored and synced, so color-coding done in Google keeps working both ways. On screen each one
 * is drawn in a Nexus color (`--event-N` in contracts/design-tokens.json, light and dark), never
 * in Google's own hex. `google` is kept only to match calendar colors to the nearest Nexus color.
 */
export const EVENT_COLORS = [
  { id: "11", key: "tomato", google: "#d50000" },
  { id: "4", key: "flamingo", google: "#e67c73" },
  { id: "6", key: "tangerine", google: "#f4511e" },
  { id: "5", key: "banana", google: "#f6bf26" },
  { id: "2", key: "sage", google: "#33b679" },
  { id: "10", key: "basil", google: "#0b8043" },
  { id: "7", key: "peacock", google: "#039be5" },
  { id: "9", key: "blueberry", google: "#3f51b5" },
  { id: "1", key: "lavender", google: "#7986cb" },
  { id: "3", key: "grape", google: "#8e24aa" },
  { id: "8", key: "graphite", google: "#616161" },
] as const;

/** Graphite: an event with no usable color. Not orange: orange is kept for selection and attention. */
const FALLBACK_ID = "8";
const IDS = new Set<string>(EVENT_COLORS.map((color) => color.id));

/** The CSS color for a colorId, light or dark following the theme. */
export const eventColorVar = (id: string) => `var(--event-${id})`;

/** Calendar id -> the calendar's color in Google (any hex). */
export type ColorMap = ReadonlyMap<string, string | null>;

function hsl(hex: string): [number, number, number] | null {
  const value = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

const GOOGLE_HSL = EVENT_COLORS.filter((color) => color.id !== FALLBACK_ID).map((color) => ({ id: color.id, hsl: hsl(color.google)! }));

/**
 * The Nexus color id nearest to any hex color (a calendar's own color in Google). Grays go to
 * graphite; everything else to the closest hue, with lightness and saturation as tie-breakers
 * (tomato vs flamingo, basil vs sage, blueberry vs lavender).
 */
export function nearestColorId(hex: string): string {
  const color = hsl(hex);
  if (!color || color[1] < 0.15) return FALLBACK_ID;
  const [h, s, l] = color;
  let best = FALLBACK_ID;
  let bestDistance = Infinity;
  for (const candidate of GOOGLE_HSL) {
    const [ch, cs, cl] = candidate.hsl;
    const hue = Math.min(Math.abs(h - ch), 360 - Math.abs(h - ch)) / 180;
    const distance = hue * 2 + Math.abs(l - cl) + Math.abs(s - cs) * 0.5;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate.id;
    }
  }
  return best;
}

/** The colorId an event is drawn in: its own when set, otherwise its calendar's (matched), otherwise graphite. */
export function eventColorId(event: { colorId: string | null; calendarId: string }, calendars: ColorMap): string {
  if (event.colorId && IDS.has(event.colorId)) return event.colorId;
  const calendar = calendars.get(event.calendarId);
  return calendar ? nearestColorId(calendar) : FALLBACK_ID;
}

/** The CSS color an event is drawn in. */
export function eventColor(event: { colorId: string | null; calendarId: string }, calendars: ColorMap): string {
  return eventColorVar(eventColorId(event, calendars));
}
