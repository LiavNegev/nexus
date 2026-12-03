import en from "@panel/core/messages/en.json";
import he from "@panel/core/messages/he.json";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { LOCALE_COOKIE, resolveLocale } from "./config";

const messages = { he, en };

// The locale lives in a cookie, not in the URL, so links never change with language.
export default getRequestConfig(async () => {
  // A signed-in user's saved language wins; the cookie covers the sign-in pages and users
  // who never chose one (ADR-013).
  const user = await getCurrentUser().catch(() => null);
  const locale = resolveLocale(user?.locale, (await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, messages: messages[locale], timeZone: "Asia/Jerusalem" };
});
