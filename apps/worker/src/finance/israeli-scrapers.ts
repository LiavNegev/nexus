import type { Credentials, SyncErrorType, SyncResult } from "@panel/core/finance";
import { CompanyTypes, createScraper, type ScraperOptions } from "israeli-bank-scrapers";
import { mapAccount, readMarkedError } from "./scraper-mapping";
import { PanelYahavScraper } from "./yahav";

// Banks and card companies, through the open-source israeli-bank-scrapers
// library: it drives a headless browser through each site's own login.

const COMPANY = {
  yahav: CompanyTypes.yahav,
  visaCal: CompanyTypes.visaCal,
  max: CompanyTypes.max,
} as const;

export type ScraperProvider = keyof typeof COMPANY;

export function isScraperProvider(provider: string): provider is ScraperProvider {
  return provider in COMPANY;
}

// The library's error codes, mapped to ours.
const ERROR_TYPES: Record<string, SyncErrorType> = {
  INVALID_PASSWORD: "invalid_credentials",
  CHANGE_PASSWORD: "change_password",
  ACCOUNT_BLOCKED: "blocked",
  TIMEOUT: "timeout",
  TWO_FACTOR_RETRIEVER_MISSING: "otp_required",
  GENERIC: "provider_error",
  GENERAL_ERROR: "provider_error",
  UNKNOWN_ERROR: "unknown",
};

export async function scrapeWithLibrary(provider: ScraperProvider, credentials: Credentials, startDate: Date): Promise<SyncResult> {
  const options: ScraperOptions = {
    companyId: COMPANY[provider],
    startDate,
    // Each installment payment is its own row, on the month it is charged.
    combineInstallments: false,
    showBrowser: false,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    // The container runs as an unprivileged user, where Chromium's own sandbox cannot start.
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    defaultTimeout: 60_000,
    timeout: 120_000,
    verbose: false,
  };

  const scraper =
    provider === "yahav"
      ? new PanelYahavScraper(
          {
            ...options,
            // Present an ordinary Chrome instead of "HeadlessChrome", which sites can single out.
            preparePage: async (page) => page.setUserAgent((await page.browser().userAgent()).replace("HeadlessChrome", "Chrome")),
          },
          { log: (line) => console.log(`[finance] yahav login: ${line}`) },
        )
      : createScraper(options);

  let result;
  try {
    // The cast is safe: credentials were validated against the provider's own field list.
    result = await scraper.scrape(credentials as never);
  } catch (error) {
    return { ok: false, errorType: "unknown", message: error instanceof Error ? error.message : String(error) };
  }

  if (!result.success) {
    const message = result.errorMessage || result.errorType || "The provider returned no details";
    const marked = readMarkedError(message);
    if (marked) return { ok: false, ...marked };
    return { ok: false, errorType: ERROR_TYPES[result.errorType ?? ""] ?? "unknown", message };
  }

  return { ok: true, accounts: (result.accounts ?? []).map(mapAccount) };
}
