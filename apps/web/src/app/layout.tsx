import type { Metadata, Viewport } from "next";
import { Heebo, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { Suspense, type ReactNode } from "react";
import { Splash } from "@/components/splash";
import { SplashView } from "@/components/splash-view";
import { ServiceWorkerRegister } from "@/components/sw-register";
import { ThemeSync } from "@/components/theme-sync";
import { direction, type Locale } from "@/i18n/config";
import { LAUNCHED_KEY } from "@/lib/launch";
import { SESSION_DEADLINE_MS, settleWithin, TIMED_OUT } from "@/lib/deadline";
import { getCurrentUser, type SessionUser } from "@/lib/session";
import { initialHtmlTheme, resolveTheme, THEME_ATTRIBUTE } from "@/lib/theme";
import tokens from "../../../../contracts/design-tokens.json";
import "./globals.css";

const heebo = Heebo({ variable: "--font-heebo", subsets: ["hebrew", "latin"] });
// Numbers (metrics, times, sizes, amounts) in a mono face with tabular figures: the panel reads like an instrument.
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["400", "500", "700"] });

// Display face for titles and the brand: Latin only (Hebrew falls through to Heebo, see --font-display).
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], weight: "700" });

/** The saved theme of a user whose session arrived after the page frame was sent. */
async function LateThemeSync({ lookup }: { lookup: Promise<SessionUser | null> }) {
  const user = await lookup;
  return user ? <ThemeSync theme={resolveTheme(user.theme)} /> : null;
}

const RELAUNCH_SCRIPT = `try{if(sessionStorage.getItem(${JSON.stringify(LAUNCHED_KEY)}))document.documentElement.classList.add("nx-relaunch")}catch(e){}`;

// Every page depends on the signed-in user and the locale cookie.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { default: "Nexus", template: "%s · Nexus" },
    description: (await getTranslations("app"))("tagline"),
    appleWebApp: { capable: true, title: "Nexus", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: tokens.color.light.bg },
    { media: "(prefers-color-scheme: dark)", color: tokens.color.dark.bg },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = (await getLocale()) as Locale;
  // Set by src/proxy.ts; the theme bootstrap script needs it to run under the CSP.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Signed-in users' saved theme is rendered on <html> here, so the first paint has no flash;
  // signed-out pages follow the OS (ADR-013). The lookup gets SESSION_DEADLINE_MS: if the database
  // is stuck, the page must not stay blank, so the splash goes out first (see below).
  const lookup = getCurrentUser().catch(() => null);
  const early = await settleWithin(lookup, SESSION_DEADLINE_MS);
  const known = early !== TIMED_OUT;
  const user = known && early.ok ? early.value : null;
  const theme = resolveTheme(user?.theme);
  const [t, tBrand] = await Promise.all([getTranslations("loading"), getTranslations("brand")]);
  const splashText = { wordmark: tBrand("wordmark"), label: t("label"), slowTitle: t("slowTitle"), slowBody: t("slowBody"), retry: t("retry") };
  return (
    <html lang={locale} dir={direction(locale)} className={`${heebo.variable} ${mono.variable} ${spaceGrotesk.variable} h-full antialiased`} suppressHydrationWarning {...(known ? initialHtmlTheme(theme) : {})}>
      <head>
        {/* Before the first paint: a refresh later in the same visit gets the page loader, not the
            launch animation (components/splash.tsx). Runs under the CSP through the nonce. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: RELAUNCH_SCRIPT }} />
      </head>
      <body className="min-h-full font-sans">
        {/* First thing in <body>: painted before the page under it and before any script runs. */}
        <Splash text={splashText} />
        <ThemeProvider nonce={nonce} attribute={THEME_ATTRIBUTE} defaultTheme={theme} enableSystem disableTransitionOnChange>
          {known ? (
            <>
              {user && <ThemeSync theme={theme} />}
              <NextIntlClientProvider>{children}</NextIntlClientProvider>
            </>
          ) : (
            // The session lookup is slow (database stuck or restarting). Send the page frame now with
            // a stand-in that looks like the splash, so the splash fading out after hydration never
            // reveals an empty page, and that turns into "taking too long" + reload after 10 s. Until
            // the user is known, next-themes applies the theme this browser saved last time (its
            // localStorage copy, kept in step by ThemeSync), so the saved theme still shows.
            <Suspense fallback={<SplashView text={splashText} standIn />}>
              <LateThemeSync lookup={lookup} />
              <NextIntlClientProvider>{children}</NextIntlClientProvider>
            </Suspense>
          )}
        </ThemeProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
