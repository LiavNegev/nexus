// The part of ICU MessageFormat our notification texts use: {name}, {n, plural, =0 {..} one {..}
// other {..}} with #, and {x, select, ..}. The worker writes push texts from the same message files
// as the web, where next-intl does this; a test holds the two to the same result.

// Isolates: a name in the other language keeps its own direction and does not reorder the sentence.
const ISOLATE = ["\u2068", "\u2069"] as const;

type Values = Record<string, string | number>;

function closingBrace(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  throw new Error("Unbalanced braces in message");
}

function branches(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (let i = 0; i < text.length; ) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const close = closingBrace(text, open);
    found.set(text.slice(i, open).trim(), text.slice(open + 1, close));
    i = close + 1;
  }
  return found;
}

export function formatMessage(message: string, values: Values, locale: string, hash?: number): string {
  let out = "";
  for (let i = 0; i < message.length; i++) {
    const char = message[i]!;
    if (char === "#" && hash !== undefined) out += new Intl.NumberFormat(locale).format(hash);
    else if (char !== "{") out += char;
    else {
      const close = closingBrace(message, i);
      const [name, type, ...rest] = message.slice(i + 1, close).split(",");
      const value = values[name!.trim()] ?? "";
      if (type === undefined) out += typeof value === "string" && value ? ISOLATE[0] + value + ISOLATE[1] : String(value);
      else {
        const options = branches(rest.join(","));
        const plural = type.trim() === "plural";
        const branch = (plural ? (options.get(`=${value}`) ?? options.get(new Intl.PluralRules(locale).select(Number(value)))) : options.get(String(value))) ?? options.get("other") ?? "";
        out += formatMessage(branch, values, locale, plural ? Number(value) : hash);
      }
      i = close;
    }
  }
  return out;
}
