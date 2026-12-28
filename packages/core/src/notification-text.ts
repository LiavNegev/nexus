import en from "../messages/en.json";
import he from "../messages/he.json";
import { formatMessage } from "./message-format";

// The sentence of a notification, the same in the notification center and in a push.

export interface TextOptions {
  locale: "he" | "en";
  timeFormat: "24h" | "12h";
  dateFormat: "dmy" | "mdy" | "ymd";
  timeZone: string;
}

export interface TextInput {
  module: string;
  kind: string;
  params: Record<string, string | number>;
  createdAt: Date;
}

const catalogs = { he, en };

function lookup(root: unknown, path: string): string | null {
  const found = path.split(".").reduce<unknown>((node, key) => (node && typeof node === "object" && Object.hasOwn(node, key) ? (node as Record<string, unknown>)[key] : undefined), root);
  return typeof found === "string" ? found : null;
}

/** "14:30", with the date in front when it is not the day the notification was made ("29/12 14:30"). */
function eventTime(iso: string | number | undefined, createdAt: Date, { locale, timeFormat, dateFormat, timeZone }: TextOptions): string {
  const at = new Date(iso ?? NaN);
  if (Number.isNaN(at.getTime())) return "";
  const time = new Intl.DateTimeFormat(locale, { timeZone, ...(timeFormat === "12h" ? { hour: "numeric", minute: "2-digit", hourCycle: "h12" } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }).format(at);
  const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  if (day(at) === day(createdAt)) return time;
  const [, month, date] = day(at).split("-");
  return `${dateFormat === "dmy" ? `${date}/${month}` : dateFormat === "mdy" ? `${month}/${date}` : `${month}-${date}`} ${time}`;
}

/** A kind without a translation still shows, as its raw key. */
export function notificationText(input: TextInput, options: TextOptions): string {
  const texts = catalogs[options.locale].notifications;
  const message = lookup(texts.kinds, input.kind);
  if (!message) return input.kind;
  const params = { ...input.params };
  if (input.kind === "calendar.eventSoon") params.time = eventTime(params.at, input.createdAt, options);
  // Google allows events and tasks without a title, and a printer does not always name its job.
  const unnamed = lookup(texts.unnamed, input.kind.split(".")[0]!);
  for (const key of ["title", "name"]) if (unnamed && params[key] === "") params[key] = unnamed;
  return formatMessage(message, params, options.locale);
}

/** The name of the area it came from, as in the navigation. */
export const notificationTitle = (module: string, locale: "he" | "en"): string => lookup(catalogs[locale].modules, `${module}.name`) ?? "Nexus";
