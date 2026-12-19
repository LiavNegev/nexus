import "server-only";
import en from "@panel/core/messages/en.json";
import he from "@panel/core/messages/he.json";

/**
 * The page the Chrome Custom Tab ends on after linking Google for the Android app (ADR-025).
 * Plain HTML with no script: the person just closes the tab. Texts come from the message files.
 */
export function linkResultPage(ok: boolean, preferred: "he" | "en" | null, acceptLanguage: string | null): Response {
  const locale = preferred ?? (acceptLanguage?.toLowerCase().startsWith("en") ? "en" : "he");
  const m = (locale === "en" ? en : he).mobileAuth;
  const title = ok ? m.googleLinkedTitle : m.googleLinkFailedTitle;
  const body = ok ? m.googleLinkedBody : m.googleLinkFailedBody;
  const html = `<!doctype html><html lang="${locale}" dir="${locale === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${title}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:1.5rem;text-align:center}main{max-width:28rem}h1{font-size:1.4rem}</style></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
