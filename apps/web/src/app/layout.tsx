import type { Metadata, Viewport } from "next";
import { Heebo, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { Splash } from "@/components/splash";
import { ServiceWorkerRegister } from "@/components/sw-register";
import { ThemeSync } from "@/components/theme-sync";
import { direction, type Locale } from "@/i18n/config";
import { getCurrentUser } from "@/lib/session";
import { initialHtmlTheme, resolveTheme, THEME_ATTRIBUTE } from "@/lib/theme";
import tokens from "../../../../contracts/design-tokens.json";
import "./globals.css";

const heebo = Heebo({ variable: "--font-heebo", subsets: ["hebrew", "latin"] });
// Numbers (metrics, times, sizes, amounts) in a mono face with tabular figures: the panel reads like an instrument.
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["400", "500", "700"] });

// Display face for titles and the brand: Latin only (Hebrew falls through to Heebo, see --font-display).
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], weight: "700" });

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
  // signed-out pages follow the OS (ADR-013).
  const user = await getCurrentUser().catch(() => null);
  const theme = resolveTheme(user?.theme);
  const [t, tBrand] = await Promise.all([getTranslations("loading"), getTranslations("brand")]);
  return (
    <html lang={locale} dir={direction(locale)} className={`${heebo.variable} ${mono.variable} ${spaceGrotesk.variable} h-full antialiased`} suppressHydrationWarning {...initialHtmlTheme(theme)}>
      <body className="min-h-full font-sans">
        {/* First thing in <body>: painted before the page under it and before any script runs. */}
        <Splash text={{ wordmark: tBrand("wordmark"), label: t("label"), slowTitle: t("slowTitle"), slowBody: t("slowBody"), retry: t("retry") }} />
        <ThemeProvider nonce={nonce} attribute={THEME_ATTRIBUTE} defaultTheme={theme} enableSystem disableTransitionOnChange>
          {user && <ThemeSync theme={theme} />}
          <NextIntlClientProvider>{children}</NextIntlClientProvider>
        </ThemeProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
