import en from "@panel/core/messages/en.json";
import he from "@panel/core/messages/he.json";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "./config";

const messages = { he, en };

// The locale lives in a cookie, not in the URL, so links never change with language.
export default getRequestConfig(async () => {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieValue) ? cookieValue : defaultLocale;
  return { locale, messages: messages[locale], timeZone: "Asia/Jerusalem" };
});
