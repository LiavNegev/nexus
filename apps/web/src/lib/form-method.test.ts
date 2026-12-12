import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every <form> must say method="post" (or use a React server action, which always posts).
 * Our forms are submitted by JavaScript, but if someone presses the button before the page's
 * script has loaded, the browser submits the form itself, and its default method is GET, which
 * puts every field, passwords included, into the address bar and the browser history.
 */
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return name.endsWith(".tsx") ? [full] : [];
  });
}

describe("forms", () => {
  it("never fall back to a GET submit", () => {
    const offenders: string[] = [];
    for (const file of tsxFiles(SRC)) {
      const source = readFileSync(file, "utf8");
      // The opening tag up to its closing ">" (attributes may span lines).
      for (const match of source.matchAll(/<form\b[^>]*>/g)) {
        const tag = match[0];
        if (/method="post"/.test(tag) || /\baction=\{/.test(tag)) continue;
        const line = source.slice(0, match.index).split("\n").length;
        offenders.push(`${path.relative(SRC, file)}:${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
