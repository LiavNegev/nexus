// i18n guard (ADR-013):
//   (a) packages/core/messages/he.json and en.json have the same keys and the same ICU
//       placeholders per key;
//   (b) no hard-coded user-visible text in apps/web/src .tsx files (JSX text, aria-label,
//       title, placeholder, alt, ... string attributes, string literals in {...}).
// Known exceptions live in scripts/i18n-allowlist.mjs. Run with `pnpm i18n:check`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Attributes whose string value a user reads. */
export const TEXT_ATTRIBUTES = new Set(["aria-label", "aria-description", "aria-placeholder", "aria-roledescription", "title", "placeholder", "alt", "label"]);

/** Flatten nested messages into dotted keys; arrays use their index as the key segment. */
export function flatten(value, prefix = "", out = {}) {
  if (typeof value === "string") out[prefix] = value;
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

/** Index of the brace that closes the one opened at `start`. */
function closingBrace(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return text.length - 1;
}

/**
 * Names of the ICU arguments in a message: {name}, {name, number}, {name, plural, ...},
 * including those inside plural/select branches. Branch selectors (one, other, =0) are not
 * arguments, so languages may use different plural categories.
 */
export function placeholders(message) {
  const names = new Set();
  const collect = (text) => {
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== "{") continue;
      const end = closingBrace(text, i);
      const inner = text.slice(i + 1, end);
      const comma = inner.indexOf(",");
      const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
      if (/^[A-Za-z_]\w*$/.test(name)) names.add(name);
      const rest = comma === -1 ? "" : inner.slice(comma + 1);
      if (/^\s*(plural|select|selectordinal)\s*,/.test(rest)) {
        // Only the text inside each branch's braces can hold more arguments.
        const body = rest.slice(rest.indexOf(",") + 1);
        for (let j = 0; j < body.length; j++) {
          if (body[j] !== "{") continue;
          const close = closingBrace(body, j);
          collect(body.slice(j + 1, close));
          j = close;
        }
      }
      i = end;
    }
  };
  collect(message);
  return [...names].sort();
}

/** Problems between two message files: missing keys on either side, placeholder mismatches. */
export function compareMessages(he, en) {
  const a = flatten(he);
  const b = flatten(en);
  const problems = [];
  for (const key of Object.keys(a)) if (!(key in b)) problems.push(`missing in en.json: ${key}`);
  for (const key of Object.keys(b)) if (!(key in a)) problems.push(`missing in he.json: ${key}`);
  for (const key of Object.keys(a)) {
    if (!(key in b)) continue;
    const pa = placeholders(a[key]).join(",");
    const pb = placeholders(b[key]).join(",");
    if (pa !== pb) problems.push(`placeholder mismatch in ${key}: he {${pa}} vs en {${pb}}`);
  }
  return problems;
}

const hasLetters = (s) => /\p{L}/u.test(s);

/** Text made only of allowed terms (brand names, units) is fine. */
function isAllowedText(text, terms) {
  let rest = text;
  for (const term of [...terms].sort((x, y) => y.length - x.length)) rest = rest.split(term).join(" ");
  return !hasLetters(rest);
}

/** String pieces an expression can show: literals, ternary branches, ||/&&/?? operands, template text. */
function literalsOf(e) {
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return literalsOf(e.expression);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e];
  if (ts.isTemplateExpression(e)) return [e.head, ...e.templateSpans.map((s) => s.literal)];
  if (ts.isConditionalExpression(e)) return [...literalsOf(e.whenTrue), ...literalsOf(e.whenFalse)];
  if (ts.isBinaryExpression(e) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) {
    return [...literalsOf(e.left), ...literalsOf(e.right)];
  }
  return [];
}

/** Hard-coded user-visible text in one .tsx source: [{line, text}]. */
export function scanSource(source, terms = []) {
  const file = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const report = (node, text) => {
    const t = text.replace(/\s+/g, " ").trim();
    // A URL example in a placeholder is data, not prose.
    if (!hasLetters(t) || /^https?:\/\/\S+$/.test(t) || isAllowedText(t, terms)) return;
    found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text: t });
  };
  const reportExpression = (expression) => {
    for (const lit of literalsOf(expression)) report(lit, lit.text);
  };
  const visit = (node) => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isJsxAttribute(node)) {
      if (TEXT_ATTRIBUTES.has(node.name.getText(file)) && node.initializer) {
        const init = node.initializer;
        if (ts.isStringLiteral(init)) report(init, init.text);
        else if (ts.isJsxExpression(init) && init.expression) reportExpression(init.expression);
      }
    } else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      // {"text"} or {cond ? "a" : "b"} as a child
      reportExpression(node.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      yield* walk(full);
    } else if (name.endsWith(".tsx")) yield full;
  }
}

async function main() {
  const { allowedTerms, allowedFiles } = await import("./i18n-allowlist.mjs");
  const read = (f) => JSON.parse(readFileSync(path.join(root, "packages/core/messages", f), "utf8"));
  const problems = compareMessages(read("he.json"), read("en.json")).map((p) => `messages: ${p}`);

  const stale = new Set(Object.keys(allowedFiles));
  for (const file of walk(path.join(root, "apps/web/src"))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const findings = scanSource(readFileSync(file, "utf8"), allowedTerms);
    const allowedHere = allowedFiles[rel] ?? [];
    if (rel in allowedFiles) stale.delete(rel);
    for (const f of findings) if (!allowedHere.includes(f.text)) problems.push(`${rel}:${f.line}: hard-coded text "${f.text}"`);
  }
  for (const rel of stale) problems.push(`i18n-allowlist.mjs lists ${rel}, which no longer exists`);

  if (problems.length) {
    console.error(problems.join("\n"));
    console.error(`\n${problems.length} i18n problem(s).`);
    process.exit(1);
  }
  console.log("i18n check passed.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
