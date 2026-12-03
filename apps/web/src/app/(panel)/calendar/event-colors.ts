/** Google Calendar's eleven event colors, by the `colorId` the API uses. */
export const EVENT_COLORS = [
  { id: "11", key: "tomato", hex: "#d50000" },
  { id: "4", key: "flamingo", hex: "#e67c73" },
  { id: "6", key: "tangerine", hex: "#f4511e" },
  { id: "5", key: "banana", hex: "#f6bf26" },
  { id: "2", key: "sage", hex: "#33b679" },
  { id: "10", key: "basil", hex: "#0b8043" },
  { id: "7", key: "peacock", hex: "#039be5" },
  { id: "9", key: "blueberry", hex: "#3f51b5" },
  { id: "1", key: "lavender", hex: "#7986cb" },
  { id: "3", key: "grape", hex: "#8e24aa" },
  { id: "8", key: "graphite", hex: "#616161" },
] as const;

const BY_ID = new Map<string, string>(EVENT_COLORS.map((color) => [color.id, color.hex]));
// A real colour, not a CSS variable: the readable text colour is computed from it. Graphite
// (Google's own gray), not orange: orange is kept for selection and attention.
const FALLBACK = "#616161";

/** Calendar id -> the calendar's color in Google. */
export type ColorMap = ReadonlyMap<string, string | null>;

/** An event's own color when it has one, otherwise its calendar's color. */
export function eventColor(event: { colorId: string | null; calendarId: string }, calendars: ColorMap): string {
  return (event.colorId && BY_ID.get(event.colorId)) || calendars.get(event.calendarId) || FALLBACK;
}

/** Black or white, whichever is readable on the given background color. */
export function textOn(hex: string): string {
  const value = hex.replace("#", "");
  if (value.length !== 6) return "#ffffff";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(value.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  // Contrast against white is (1.05 / (L + 0.05)); switch to dark text when white would be too faint.
  return luminance > 0.4 ? "#1a1a1a" : "#ffffff";
}
